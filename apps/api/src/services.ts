// Process-wide services passed to every route through the request context.
import type { PrismaClient } from "@educore/db";
import { createFileStore, type FileStore } from "@educore/storage";
import type { Logger } from "pino";
import type { Env } from "./config/env.js";
import { SessionStore } from "./security/sessions.js";
import type { JobQueue } from "./jobs/queue.js";
import { SiteResolver } from "./http/site.js";

export interface Services {
  env: Env;
  db: PrismaClient;
  sessions: SessionStore;
  jobs: JobQueue;
  log: Logger;
  /** Where file bytes are kept (D67). */
  files: FileStore;
  /** Finds the school from the Host header (D72). */
  sites: SiteResolver;
  /** Overridable clock for tests. */
  now: () => Date;
}

export function createServices(
  env: Env,
  db: PrismaClient,
  jobs: JobQueue,
  log: Logger,
  files: FileStore = createFileStore(env),
): Services {
  return {
    env,
    db,
    sessions: new SessionStore(db, env.SESSION_PEPPER),
    jobs,
    log,
    files,
    sites: new SiteResolver(db, env),
    now: () => new Date(),
  };
}
