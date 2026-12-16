// EduCore worker: pg-boss consumers for SMS, documents and scheduled maintenance (spec 4.1, D20).
// Same codebase as the API, separate process. Usage: pnpm dev:worker / pnpm start:worker.
import "./load-dotenv.js";
import { PgBoss } from "pg-boss";
import { pino } from "pino";
import { z } from "zod";
import { createPrisma } from "@educore/db";
import { createSmsProvider } from "./providers/sms.js";
import { processSms } from "./processors/sms.js";
import { buildReceiptPdf } from "./processors/receipt.js";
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
    DATABASE_URL: z.string().url(),
    SMS_PROVIDER: z.string().default("console"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  })
  .parse(process.env);

const log = pino({ level: env.LOG_LEVEL });
const db = createPrisma(env.DATABASE_URL, { max: 5 });
const sms = createSmsProvider(env.SMS_PROVIDER, log);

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
      await boss.sendAfter(
        "sms.send",
        job!.data,
        { singletonKey: `retry:${job!.data.smsId}` },
        outcome.retryAt,
      );
    }
    log.info(
      { smsId: job!.data.smsId, outcome: typeof outcome === "object" ? "waiting" : outcome },
      "sms.send",
    );
  });

  await boss.work<{ schoolId: string; paymentId: string }>("pdf.receipt", async ([job]) => {
    const pdf = await buildReceiptPdf(db, job!.data);
    if (!pdf)
      log.warn(
        { paymentId: job!.data.paymentId },
        "Receipt PDF skipped: install Playwright Chromium to render PDFs",
      );
    else
      log.info(
        { paymentId: job!.data.paymentId, bytes: pdf.length },
        "Receipt PDF rendered (storage upload is not built yet)",
      );
  });

  await boss.work("features.grace", async () => {
    const n = await expireFeatures(db, new Date().toISOString().slice(0, 10));
    log.info({ changed: n }, "features.grace");
  });
  await boss.work("purge.expired", async () => log.info(await purgeExpired(db), "purge.expired"));

  // Jobs that are planned but not built yet: they fail loudly instead of pretending to work.
  for (const q of ["pdf.report-cards", "bills.bulk", "import.run", "export.run"] as const) {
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
