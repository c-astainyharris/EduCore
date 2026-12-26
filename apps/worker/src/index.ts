// EduCore worker: pg-boss consumers for SMS, documents and scheduled maintenance (spec 4.1, D20).
// Same codebase as the API, separate process. Usage: pnpm dev:worker / pnpm start:worker.
import "./load-dotenv.js";
import { PgBoss } from "pg-boss";
import { pino } from "pino";
import { z } from "zod";
import { createPrisma } from "@educore/db";
import { flushErrorReporting, initErrorReporting, reportError } from "@educore/observability";
import { createSmsProvider } from "@educore/sms";
import { processSms } from "./processors/sms.js";
import { createFileStore } from "@educore/storage";
import { storeReceiptPdf } from "./processors/receipt.js";
import { storeReportCardPdf } from "./processors/reportCard.js";
import { expireFeatures, purgeExpired } from "./processors/maintenance.js";
import { buildDataExport } from "./processors/export.js";
import { processBillsBulk } from "./processors/bills.js";
import { processImportRun } from "./processors/import.js";

const QUEUES = [
  "sms.send",
  "pdf.receipt",
  "pdf.report-cards",
  "export.run",
  "features.grace",
  "purge.expired",
  "bills.bulk",
  "import.run",
] as const;

const env = z
  .object({
    NODE_ENV: z.string().default("development"),
    DATABASE_URL: z.string().url(),
    SMS_PROVIDER: z.enum(["console", "orange", "twilio"]).default("console"),
    SMS_FALLBACK_PROVIDER: z.enum(["", "console", "orange", "twilio"]).default(""),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    ERROR_TRACKING_DSN: z.string().url().optional(),
  })
  .parse(process.env);

// Error reporting, scrubbed of personal details (D70); off without ERROR_TRACKING_DSN.
initErrorReporting({
  dsn: env.ERROR_TRACKING_DSN,
  service: "worker",
  environment: env.NODE_ENV,
  release: process.env.RELEASE,
});

/** Reports a job's unexpected failure (job name only), then lets pg-boss retry it. */
function reportFailures<A extends unknown[], R>(job: string, fn: (...a: A) => Promise<R>) {
  return async (...a: A): Promise<R> => {
    try {
      return await fn(...a);
    } catch (e) {
      reportError(e, { job });
      throw e;
    }
  };
}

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
  boss.on("error", (e) => {
    log.error({ err: e }, "pg-boss error");
    reportError(e, { source: "pg-boss" });
  });
  await boss.start();
  for (const q of QUEUES) await boss.createQueue(q).catch(() => undefined);

  await boss.work<{ schoolId: string; smsId: string }>(
    "sms.send",
    reportFailures("sms.send", async ([job]) => {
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
    }),
  );

  const noBrowser =
    "PDF skipped: install Playwright Chromium (or set PDF_BROWSER_CHANNEL=chrome) to make PDFs";
  await boss.work<{ schoolId: string; paymentId: string; remake?: boolean }>(
    "pdf.receipt",
    reportFailures("pdf.receipt", async ([job]) => {
      const outcome = await storeReceiptPdf(db, files, job!.data);
      if (outcome === "no_browser") log.warn({ paymentId: job!.data.paymentId }, noBrowser);
      else log.info({ paymentId: job!.data.paymentId, outcome }, "pdf.receipt");
    }),
  );

  await boss.work<{ schoolId: string; cardId: string }>(
    "pdf.report-cards",
    reportFailures("pdf.report-cards", async ([job]) => {
      const outcome = await storeReportCardPdf(db, files, job!.data);
      if (outcome === "no_browser") log.warn({ cardId: job!.data.cardId }, noBrowser);
      else log.info({ cardId: job!.data.cardId, outcome }, "pdf.report-cards");
    }),
  );

  await boss.work(
    "features.grace",
    reportFailures("features.grace", async () => {
      const n = await expireFeatures(db, new Date().toISOString().slice(0, 10));
      log.info({ changed: n }, "features.grace");
    }),
  );
  await boss.work(
    "purge.expired",
    reportFailures("purge.expired", async () => log.info(await purgeExpired(db), "purge.expired")),
  );

  // EXP-01: the school's full data export as a ZIP of CSVs, kept as a generated file.
  await boss.work<{ schoolId: string; exportId: string }>(
    "export.run",
    reportFailures("export.run", async ([job]) => {
      const outcome = await buildDataExport(db, files, job!.data);
      log.info({ exportId: job!.data.exportId, outcome }, "export.run");
    }),
  );

  // Bulk bills worker processor
  await boss.work<{ schoolId: string; feeStructureId: string; sectionId?: string; userId: string }>(
    "bills.bulk",
    reportFailures("bills.bulk", async ([job]) => {
      const outcome = await processBillsBulk(db, job!.data);
      log.info({ feeStructureId: job!.data.feeStructureId, outcome }, "bills.bulk");
    }),
  );

  // Import run worker processor
  await boss.work<{ schoolId: string; importId: string; userId: string }>(
    "import.run",
    reportFailures("import.run", async ([job]) => {
      const outcome = await processImportRun(db, job!.data);
      log.info({ importId: job!.data.importId, outcome }, "import.run");
    }),
  );

  await boss.schedule("features.grace", "15 2 * * *", null, { tz: "Africa/Monrovia" });
  await boss.schedule("purge.expired", "40 3 * * *", null, { tz: "Africa/Monrovia" });
  // Heartbeat for the monitoring check (D68): every minute, so a stopped worker shows within 3.
  const beat = () =>
    db.$executeRaw`INSERT INTO ops_status (key, at, ok, detail) VALUES ('worker.heartbeat', now(), true, '{}')
      ON CONFLICT (key) DO UPDATE SET at = now(), ok = true`.catch((e: unknown) =>
      log.warn({ error: (e as Error).message }, "heartbeat not written"),
    );
  await beat();
  const heartbeat = setInterval(() => void beat(), 60_000);
  log.info("EduCore worker started");

  const stop = async () => {
    log.info("Worker stopping");
    clearInterval(heartbeat);
    await boss.stop({ graceful: true, timeout: 10_000 });
    await db.$disconnect();
    await flushErrorReporting();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch(async (e) => {
  log.error({ err: e }, "Worker failed to start");
  reportError(e, { source: "start" });
  await flushErrorReporting();
  process.exit(1);
});
