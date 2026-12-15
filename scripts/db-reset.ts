// Development only: drops and recreates the database, applies migrations and loads seed data.
import { execSync } from "node:child_process";
import pg from "pg";
import { assertNotProduction, need, ROOT } from "./lib/env.ts";

assertNotProduction("reset the database");
const admin = need("DATABASE_ADMIN_URL");
const db = new URL(need("DATABASE_URL")).pathname.slice(1);

const c = new pg.Client({ connectionString: admin });
await c.connect();
await c.query(
  `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
  [db],
);
await c.query(`DROP DATABASE IF EXISTS "${db.replace(/"/g, '""')}"`);
await c.end();
console.log(`Dropped ${db}`);
const run = (cmd: string) =>
  execSync(cmd, { stdio: "inherit", cwd: ROOT, shell: process.platform === "win32" ? "cmd.exe" : "/bin/sh" });
run("pnpm db:setup");
run("pnpm db:migrate");
run("pnpm db:seed");
