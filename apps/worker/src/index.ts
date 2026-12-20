// EduCore worker: pg-boss consumers for SMS, documents and scheduled maintenance (spec 4.1, D20).
// Same codebase as the API, separate process. Usage: pnpm dev:worker / pnpm start:worker.
import "./load-dotenv.js";
import { PgBoss } from "pg-boss";
import { pino } from "pino";
import { z } from "zod";
import { createPrisma } from "@educore/db";
import { createSmsProvider } from "@educore/sms";
import { processSms } from "./processors/sms.js";
import { createFileStore } from "@educore/storage";
import { storeReceiptPdf } from "./processors/receipt.js";
import { storeReportCardPdf } from "./processors/reportCard.js";
import { expireFeatures, purgeExpired } from "./processors/maintenance.js";

const QUEUES = [
  "sms.send",
  "pdf.receipt",
  "pdf.report-cards",
  "bills.bulk",
  "import.run",
  "export.run",
  "features.grace",
  "purge.expired",
] as const;

const env = z
  .object({
    NODE_ENV: z.string().default("development"),
    DATABASE_URL: z.string().url(),
    SMS_PROVIDER: z.enum(["console", "orange", "twilio"]).default("console"),
    SMS_FALLBACK_PROVIDER: z.enum(["", "console", "orange", "twilio"]).default(""),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  })
  .parse(process.env);

const log = pino({ level: env.LOG_LEVEL });
const db = createPrisma(env.DATABASE_URL, { max: 5 });
if (env.NODE_ENV === "production" && [env.SMS_PROVIDER, env.SMS_FALLBACK_PROVIDER].includes("console"))
  throw new Error("SMS_PROVIDER console sends nothing; use orange or twilio in production.");
// Provider keys are read from the environment by the SMS package and never logged.
const sms = createSmsProvider(process.env, log);
// Where PDFs are kept (D67); local folder in development, S3 bucket in production.
const files = createFileStore(process.env);

async function main() {
  const boss = new PgBoss({
    connectionString: env.DATABASE_URL,
    schema: "pgboss",
    max: 4,
    createSchema: false,
  });
  boss.on("error", (e) => log.error({ err: e }, "pg-boss error"));
  await boss.start();
  for (const q of QUEUES) await boss.createQueue(q).catch(() => undefined);

  await boss.work<{ schoolId: string; smsId: string }>("sms.send", async ([job]) => {
    const outcome = await processSms(db, sms, job!.data);
    if (typeof outcome === "object") {
      // Quiet hours or a retry (1, 5, 30 minutes). One waiting job per message and wake-up time.
      await boss.sendAfter(
        "sms.send",
        job!.data,
        { singletonKey: `wait:${job!.data.smsId}:${outcome.retryAt.getTime()}` },
        outcome.retryAt,
      );
    }
    log.info(
      { smsId: job!.data.smsId, outcome: typeof outcome === "object" ? "waiting" : outcome },
      "sms.send",
    );
  });

  const noBrowser =
    "PDF skipped: install Playwright Chromium (or set PDF_BROWSER_CHANNEL=chrome) to make PDFs";
  await boss.work<{ schoolId: string; paymentId: string; remake?: boolean }>("pdf.receipt", async ([job]) => {
    const outcome = await storeReceiptPdf(db, files, job!.data);
    if (outcome === "no_browser") log.warn({ paymentId: job!.data.paymentId }, noBrowser);
    else log.info({ paymentId: job!.data.paymentId, outcome }, "pdf.receipt");
  });

  await boss.work<{ schoolId: string; cardId: string }>("pdf.report-cards", async ([job]) => {
    const outcome = await storeReportCardPdf(db, files, job!.data);
    if (outcome === "no_browser") log.warn({ cardId: job!.data.cardId }, noBrowser);
    else log.info({ cardId: job!.data.cardId, outcome }, "pdf.report-cards");
  });

  await boss.work("features.grace", async () => {
    const n = await expireFeatures(db, new Date().toISOString().slice(0, 10));
    log.info({ changed: n }, "features.grace");
  });
  await boss.work("purge.expired", async () => log.info(await purgeExpired(db), "purge.expired"));

  // Jobs that are planned but not built yet: they fail loudly instead of pretending to work.
  for (const q of ["bills.bulk", "import.run", "export.run"] as const) {
    await boss.work(q, async () => {
      throw new Error(`Job ${q} is not built yet (see docs/implementation-roadmap.md)`);
    });
  }

  await boss.schedule("features.grace", "15 2 * * *", null, { tz: "Africa/Monrovia" });
  await boss.schedule("purge.expired", "40 3 * * *", null, { tz: "Africa/Monrovia" });
  log.info("EduCore worker started");

  const stop = async () => {
    log.info("Worker stopping");
    await boss.stop({ graceful: true, timeout: 10_000 });
    await db.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  log.error({ err: e }, "Worker failed to start");
  process.exit(1);
});
