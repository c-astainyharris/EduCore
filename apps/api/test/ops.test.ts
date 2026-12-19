// Monitoring check (spec 18.4; D68). The test database has no pg-boss tables, so a small stand-in
// job table with the columns the check reads is made here and removed afterwards.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { opsChecks } from "../src/modules/health/ops.js";
import { adminSql, testServices, TODAY } from "./helpers.js";

const TOKEN = "monitor-test-token-0123456789abcdef";
const app = () => {
  const s = testServices();
  return createApp({ ...s, env: { ...s.env, MONITOR_TOKEN: TOKEN } });
};
const ago = (s: number) => new Date(TODAY.getTime() - s * 1000).toISOString();
const setStatus = (key: string, at: string, ok = true) =>
  adminSql(
    `INSERT INTO ops_status (key, at, ok) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET at = $2, ok = $3`,
    [key, at, ok],
  );

beforeAll(async () => {
  await adminSql(`DELETE FROM ops_status`);
});
afterAll(async () => {
  await adminSql(`DELETE FROM ops_status`);
  await adminSql(`DROP TABLE IF EXISTS pgboss.job`);
});

describe("ops status", () => {
  it("does not exist without the monitor token, or with a wrong one", async () => {
    expect((await request(createApp(testServices())).get("/api/v1/ops/status")).status).toBe(404);
    expect((await request(app()).get("/api/v1/ops/status").set("Authorization", "Bearer wrong")).status).toBe(
      404,
    );
  });

  it("names every problem while nothing has run yet", async () => {
    const res = await request(app()).get("/api/v1/ops/status").set("Authorization", `Bearer ${TOKEN}`);
    expect(res.status).toBe(503);
    expect(res.headers["cache-control"]).toBe("no-store");
    const byName = Object.fromEntries(res.body.checks.map((c: { name: string }) => [c.name, c]));
    expect(byName.database).toMatchObject({ ok: true });
    expect(byName.worker).toMatchObject({ ok: false, detail: "no heartbeat yet" });
    expect(byName.job_queue).toMatchObject({ ok: false });
    expect(byName.backup).toMatchObject({ ok: false, detail: "never run (nightly)" });
    expect(byName.restore_drill).toMatchObject({ ok: false, detail: "never run (monthly)" });
  });

  it("is all right when the worker beats, the queues are fine and backups are recent", async () => {
    await adminSql(`CREATE SCHEMA IF NOT EXISTS pgboss`);
    await adminSql(
      `CREATE TABLE IF NOT EXISTS pgboss.job (name text, state text, start_after timestamptz, completed_on timestamptz)`,
    );
    await adminSql(`GRANT USAGE ON SCHEMA pgboss TO educore_app; GRANT SELECT ON pgboss.job TO educore_app`);
    await setStatus("worker.heartbeat", ago(40));
    await setStatus("backup.nightly", ago(5 * 3600));
    await setStatus("backup.restore_drill", ago(10 * 86400));
    // An SMS waiting for 07:00 (quiet hours) is not stuck.
    await adminSql(`INSERT INTO pgboss.job VALUES ('sms.send', 'created', $1, NULL)`, [
      new Date(TODAY.getTime() + 3600_000),
    ]);
    const res = await request(app()).get("/api/v1/ops/status").set("Authorization", `Bearer ${TOKEN}`);
    expect(res.body.checks.filter((c: { ok: boolean }) => !c.ok)).toEqual([]);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it("alerts on a stopped worker, a stuck SMS queue, failed jobs and an old or failed backup", async () => {
    await setStatus("worker.heartbeat", ago(10 * 60));
    await setStatus("backup.nightly", ago(30 * 3600));
    await setStatus("backup.restore_drill", ago(3600), false);
    await adminSql(`INSERT INTO pgboss.job VALUES ('sms.send', 'retry', $1, NULL)`, [ago(20 * 60)]);
    await adminSql(`INSERT INTO pgboss.job VALUES ('pdf.receipt', 'failed', $1, $1)`, [ago(3600)]);
    const checks = await opsChecks(testServices().db, TODAY);
    const bad = Object.fromEntries(checks.filter((c) => !c.ok).map((c) => [c.name, c.detail]));
    expect(bad).toEqual({
      worker: "last heartbeat 10 min ago",
      sms_queue: "1 waiting, oldest 20 min",
      failed_jobs: "1 in the last 24 h (pdf.receipt)",
      backup: "last good run 30 h ago",
      restore_drill: "last run failed, 1 h ago",
    });
    // Nothing about any school or person is in the answer.
    expect(JSON.stringify(checks)).not.toMatch(/SHA|RMS|\+231/);
  });
});
