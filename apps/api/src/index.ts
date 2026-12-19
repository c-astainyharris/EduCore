// API entry point. Usage: pnpm dev:api (development) or pnpm start:api (after build).
import { initErrorReporting } from "@educore/observability";
import "./load-dotenv.js";
import { pino } from "pino";
import { createPrisma, setRootPrisma } from "@educore/db";
import { loadEnv } from "./config/env.js";
import { createApp } from "./app.js";
import { createServices } from "./services.js";
import { createPgBossQueue, MemoryQueue, type JobQueue } from "./jobs/queue.js";

async function main() {
  const env = loadEnv();
  const log = pino({
    level: env.LOG_LEVEL,
    redact: ["req.headers.cookie", "req.headers.authorization", "*.password", "*.code"],
  });
  const db = createPrisma(env.DATABASE_URL, { max: env.DATABASE_POOL_MAX });
  setRootPrisma(db);
  let jobs: JobQueue;
  if (env.JOBS_ENABLED === "true") jobs = await createPgBossQueue(env.DATABASE_URL);
  else {
    log.warn("JOBS_ENABLED=false: background jobs are recorded in memory only");
    jobs = new MemoryQueue();
  }
  // Error reporting, scrubbed of personal details (D70); off without ERROR_TRACKING_DSN.
  initErrorReporting({
    dsn: env.ERROR_TRACKING_DSN,
    service: "api",
    environment: env.NODE_ENV,
    release: process.env.RELEASE,
  });
  const app = createApp(createServices(env, db, jobs, log));
  const server = app.listen(env.API_PORT, () =>
    log.info(`EduCore API listening on http://localhost:${env.API_PORT}/api/v1`),
  );
  const stop = async () => {
    log.info("Shutting down");
    server.close();
    await jobs.stop();
    await db.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
