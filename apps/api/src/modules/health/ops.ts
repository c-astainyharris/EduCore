// Operations check for the uptime monitor (spec 18.4; D68).
//   GET /api/v1/ops/status   Authorization: Bearer <MONITOR_TOKEN>
// 200 when everything is fine, 503 when something needs a person; the monitor (checking every
// minute from two regions) sends the alert by email and SMS. The answer names each check and
// gives counts and ages only: no school, no person, no message text.
import { timingSafeEqual } from "node:crypto";
import express, { type Request, type Response, type Router } from "express";
import type { PrismaClient } from "@educore/db";
import type { Services } from "../../services.js";

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

/** How old each signal may be before it is a problem. */
export const LIMITS = {
  workerSeconds: 180, // the worker writes its heartbeat every minute
  smsWaitMinutes: 15, // spec 18.4: SMS queue older than 15 minutes
  backupHours: 26, // nightly, with room for a slow night
  restoreDrillDays: 35, // monthly (spec 21.4)
};

const age = (from: Date, now: Date) => Math.round((now.getTime() - from.getTime()) / 1000);
const minutes = (s: number) => `${Math.round(s / 60)} min`;

export async function opsChecks(db: PrismaClient, now: Date): Promise<Check[]> {
  const checks: Check[] = [];
  try {
    await db.$queryRaw`SELECT 1`;
    checks.push({ name: "database", ok: true, detail: "reachable" });
  } catch {
    // Nothing else can be checked without the database.
    return [{ name: "database", ok: false, detail: "not reachable" }];
  }

  const rows = await db.opsStatus.findMany();
  const get = (k: string) => rows.find((r) => r.key === k);

  const beat = get("worker.heartbeat");
  checks.push(
    !beat
      ? { name: "worker", ok: false, detail: "no heartbeat yet" }
      : age(beat.at, now) > LIMITS.workerSeconds
        ? { name: "worker", ok: false, detail: `last heartbeat ${minutes(age(beat.at, now))} ago` }
        : { name: "worker", ok: true, detail: `heartbeat ${age(beat.at, now)} s ago` },
  );

  const [queue] = await db.$queryRaw<{ t: string | null }[]>`SELECT to_regclass('pgboss.job')::text AS t`;
  if (queue?.t) await jobChecks(db, now, checks);
  else checks.push({ name: "job_queue", ok: false, detail: "job queue not set up (start the worker once)" });

  const signal = (key: string, name: string, limitSeconds: number, every: string) => {
    const s = get(key);
    if (!s) return checks.push({ name, ok: false, detail: `never run (${every})` });
    const a = age(s.at, now);
    const when = a < 3600 * 48 ? `${Math.round(a / 3600)} h ago` : `${Math.round(a / 86400)} days ago`;
    if (!s.ok) return checks.push({ name, ok: false, detail: `last run failed, ${when}` });
    return checks.push({ name, ok: a <= limitSeconds, detail: `last good run ${when}` });
  };
  signal("backup.nightly", "backup", LIMITS.backupHours * 3600, "nightly");
  signal("backup.restore_drill", "restore_drill", LIMITS.restoreDrillDays * 86400, "monthly");
  return checks;
}

/** The SMS queue and dead-lettered jobs, from pg-boss (no school data, so no row-level security). */
async function jobChecks(db: PrismaClient, now: Date, checks: Check[]) {
  // SMS jobs that could have been sent (past their start time, so quiet-hours waits do not count).
  const [sms] = await db.$queryRaw<{ waiting: bigint; oldest: Date | null }[]>`
    SELECT count(*) AS waiting, min(start_after) AS oldest FROM pgboss.job
    WHERE name = 'sms.send' AND state IN ('created', 'retry') AND start_after <= ${now}`;
  const smsAge = sms?.oldest ? age(sms.oldest, now) : 0;
  checks.push({
    name: "sms_queue",
    ok: smsAge <= LIMITS.smsWaitMinutes * 60,
    detail: sms?.oldest ? `${sms.waiting} waiting, oldest ${minutes(smsAge)}` : "empty",
  });

  // Jobs that used up their tries in the last day (dead-lettered).
  const [failed] = await db.$queryRaw<{ n: bigint; names: string[] | null }[]>`
    SELECT count(*) AS n, array_agg(DISTINCT name) AS names FROM pgboss.job
    WHERE state = 'failed' AND completed_on > ${new Date(now.getTime() - 86_400_000)}`;
  const nFailed = Number(failed?.n ?? 0);
  checks.push({
    name: "failed_jobs",
    ok: nFailed === 0,
    detail: nFailed
      ? `${nFailed} in the last 24 h (${(failed?.names ?? []).join(", ")})`
      : "none in the last 24 h",
  });
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function opsStatus(services: Services): Router {
  const r = express.Router();
  r.get("/status", async (req: Request, res: Response) => {
    const token = services.env.MONITOR_TOKEN;
    const given = (req.header("authorization") ?? "").replace(/^Bearer /, "");
    if (!token || !sameSecret(given, token)) return void res.status(404).json({ ok: false });
    const checks = await opsChecks(services.db, services.now());
    const ok = checks.every((c) => c.ok);
    res
      .status(ok ? 200 : 503)
      .set("Cache-Control", "no-store")
      .json({ ok, at: services.now().toISOString(), checks });
  });
  return r;
}
