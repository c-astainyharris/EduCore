// Process-wide services passed to every route through the request context.
import type { PrismaClient } from "@educore/db";
import type { Logger } from "pino";
import type { Env } from "./config/env.js";
import { SessionStore } from "./security/sessions.js";
import type { JobQueue } from "./jobs/queue.js";

export interface Services {
  env: Env;
  db: PrismaClient;
  sessions: SessionStore;
  jobs: JobQueue;
  log: Logger;
  /** Overridable clock for tests. */
  now: () => Date;
}

export function createServices(env: Env, db: PrismaClient, jobs: JobQueue, log: Logger): Services {
  return { env, db, sessions: new SessionStore(db, env.SESSION_PEPPER), jobs, log, now: () => new Date() };
}
