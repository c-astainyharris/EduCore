// Background jobs on PostgreSQL with pg-boss (D20). Jobs are enqueued INSIDE the request
// transaction (4.4 step 9), so a job exists only if the data it refers to was committed.
import { PgBoss } from "pg-boss";
import type { Tx } from "@educore/db";

export const QUEUES = {
  smsSend: "sms.send",
  pdfReceipt: "pdf.receipt",
  pdfReportCards: "pdf.report-cards",
  exportRun: "export.run",
  featureGrace: "features.grace",
  purgeExpired: "purge.expired",
  billsBulk: "bills.bulk",
  importRun: "import.run",
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/** Every job carries schoolId and runs pipeline steps 2–5 in the worker before touching data. */
export interface JobPayload {
  schoolId: string;
  [key: string]: unknown;
}

export interface JobQueue {
  send(
    tx: Tx,
    name: QueueName,
    data: JobPayload,
    opts?: { singletonKey?: string; startAfterSeconds?: number },
  ): Promise<string | null>;
  stop(): Promise<void>;
}

function txDb(tx: Tx) {
  return {
    executeSql: async (text: string, values: unknown[] = []) => {
      const rows = await tx.$queryRawUnsafe<unknown[]>(text, ...values);
      return { rows };
    },
  };
}

export async function createPgBossQueue(connectionString: string): Promise<JobQueue> {
  const boss = new PgBoss({
    connectionString,
    schema: "pgboss",
    max: 2,
    supervise: false,
    schedule: false,
    createSchema: false,
  });
  boss.on("error", (e) => console.error("pg-boss:", e));
  await boss.start();
  for (const name of Object.values(QUEUES)) await boss.createQueue(name).catch(() => undefined);
  return {
    async send(tx, name, data, opts = {}) {
      return boss.send(name, data, {
        db: txDb(tx),
        singletonKey: opts.singletonKey,
        startAfter: opts.startAfterSeconds,
        retryLimit: 3,
        retryBackoff: true,
      });
    },
    stop: () => boss.stop({ graceful: true, timeout: 5000 }),
  };
}

/** Records jobs in memory; used by tests and when JOBS_ENABLED=false. */
export class MemoryQueue implements JobQueue {
  readonly sent: { name: QueueName; data: JobPayload; singletonKey?: string }[] = [];
  async send(_tx: Tx, name: QueueName, data: JobPayload, opts: { singletonKey?: string } = {}) {
    this.sent.push({ name, data, singletonKey: opts.singletonKey });
    return `memory-${this.sent.length}`;
  }
  async stop() {}
}
