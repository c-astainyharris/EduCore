import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalFileStore } from "@educore/storage";
import request from "supertest";
import pg from "pg";
import { pino } from "pino";
import { createPrisma, type PrismaClient } from "@educore/db";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { createServices, type Services } from "../src/services.js";
import { MemoryQueue } from "../src/jobs/queue.js";
import { totp } from "../src/security/mfa.js";
import { DEV_PASSWORD, DEV_TOTP_SECRET } from "../../../prisma/seed/constants.js";
import { testUrls } from "./global-setup.js";

export const PHONES = {
  superAdmin: "+231770000001",
  owner: "+231770000010",
  principal: "+231770000011",
  vp: "+231770000012",
  registrarFinance: "+231770000013",
  finance: "+231770000014",
  teacherMath: "+231770000020",
  teacherScience: "+231770000021",
  teacherNursery: "+231770000022",
  parent: "+231770000050",
  rmsOwner: "+231770000060",
} as const;

/** A school day inside the seeded year: Monday 14 December 2026, 08:00 Liberia time (UTC+0). */
export const TODAY = new Date("2026-12-14T08:00:00Z");

let db: PrismaClient | undefined;
let services: Services | undefined;
export const jobs = new MemoryQueue();

export function testServices() {
  if (!services) {
    const urls = testUrls();
    const env = loadEnv({
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: urls.app,
      COOKIE_SECURE: "false",
      LOG_LEVEL: "silent",
    });
    db = createPrisma(urls.app, { max: 20 });
    // Files go to a throw-away folder; links are signed with a test secret (D67).
    const files = new LocalFileStore(
      mkdtempSync(path.join(tmpdir(), "educore-test-files-")),
      TEST_LINK_SECRET,
    );
    services = createServices(env, db, jobs, pino({ level: "silent" }), files);
    services.now = () => new Date(TODAY);
  }
  return services;
}

export const TEST_LINK_SECRET = "test-file-link-secret-0123456789abcdef";

export const app = () => createApp(testServices());

/** Superuser connection for test arrangement only (never used by the code under test). */
export async function adminSql<T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
) {
  const c = new pg.Client({ connectionString: testUrls().admin.replace(/\/[^/]*$/, `/${testUrls().db}`) });
  await c.connect();
  try {
    return (await c.query<T>(sql, params)).rows;
  } finally {
    await c.end();
  }
}

export interface Session {
  agent: request.Agent;
  csrf: string;
  get: (path: string) => request.Test;
  post: (path: string, body?: object, headers?: Record<string, string>) => request.Test;
  put: (path: string, body?: object, headers?: Record<string, string>) => request.Test;
  patch: (path: string, body?: object, headers?: Record<string, string>) => request.Test;
}

/** Signs in (and passes the security-code step when required). */
export async function signIn(identifier: string, opts: { schoolCode?: string } = {}): Promise<Session> {
  const agent = request.agent(app());
  const res = await agent.post("/api/v1/auth/login").send({ identifier, password: DEV_PASSWORD });
  if (res.status !== 200) throw new Error(`login ${identifier}: ${res.status} ${JSON.stringify(res.body)}`);
  let csrf: string = res.body.csrfToken;
  if (res.body.mfaRequired) {
    const m = await agent
      .post("/api/v1/auth/mfa")
      .set("X-CSRF-Token", csrf)
      .send({ code: totp(DEV_TOTP_SECRET) });
    if (m.status !== 200) throw new Error(`mfa ${identifier}: ${m.status} ${JSON.stringify(m.body)}`);
    csrf = m.body.csrfToken;
  }
  if (res.body.needsSchoolChoice || opts.schoolCode) {
    const me = await agent.get("/api/v1/auth/me");
    const school = me.body.schools.find(
      (s: { code: string }) => s.code === (opts.schoolCode ?? me.body.schools[0].code),
    );
    const a = await agent
      .post("/api/v1/auth/active-school")
      .set("X-CSRF-Token", csrf)
      .send({ schoolId: school.id });
    csrf = a.body.csrfToken;
  }
  const withCsrf = (t: request.Test, headers: Record<string, string> = {}) => {
    t.set("X-CSRF-Token", csrf);
    for (const [k, v] of Object.entries(headers)) t.set(k, v);
    return t;
  };
  return {
    agent,
    csrf,
    get: (p) => agent.get(`/api/v1${p}`),
    post: (p, body = {}, h) => withCsrf(agent.post(`/api/v1${p}`), h).send(body),
    put: (p, body = {}, h) => withCsrf(agent.put(`/api/v1${p}`), h).send(body),
    patch: (p, body = {}, h) => withCsrf(agent.patch(`/api/v1${p}`), h).send(body),
  };
}

export async function schoolId(code: string): Promise<string> {
  const rows = await adminSql<{ id: string }>("SELECT id FROM schools WHERE code = $1", [code]);
  return rows[0]!.id;
}

export async function studentByName(
  first: string,
  last: string,
): Promise<{ id: string; school_id: string; admission_number: string }> {
  const rows = await adminSql<{ id: string; school_id: string; admission_number: string }>(
    "SELECT id, school_id, admission_number FROM students WHERE first_name = $1 AND last_name = $2",
    [first, last],
  );
  return rows[0]!;
}
