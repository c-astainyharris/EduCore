// Builds a fresh test database from the real migrations and the development seed.
// Tests then run as educore_app, so row-level security is always active (T2, T22).
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import pg from "pg";
import { config } from "dotenv";

const ROOT = join(import.meta.dirname, "..", "..", "..");
config({ path: join(ROOT, ".env"), quiet: true, override: true });

export function testUrls() {
  const db = process.env.TEST_DATABASE_NAME ?? "educore_test";
  const swap = (u: string) => {
    const url = new URL(u);
    url.pathname = `/${db}`;
    return url.toString();
  };
  return {
    db,
    admin: process.env.DATABASE_ADMIN_URL!,
    app: swap(process.env.DATABASE_URL!),
    owner: swap(process.env.MIGRATION_DATABASE_URL!),
  };
}

export default async function setup() {
  const { db, admin, app, owner } = testUrls();
  if (!admin) throw new Error("DATABASE_ADMIN_URL is needed to build the test database");
  const c = new pg.Client({ connectionString: admin });
  await c.connect();
  await c.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [db],
  );
  await c.query(`DROP DATABASE IF EXISTS "${db}"`);
  await c.end();
  // The child scripts must use the test database URLs below, not the ones in .env.
  const env = { ...process.env, TEST_DATABASE_NAME: db, NODE_ENV: "test", EDUCORE_IGNORE_DOTENV: "1" };
  const win = process.platform === "win32";
  // On Windows a .cmd file must run through the shell, and the path may contain spaces
  // (for example C:\Users\First M. Last\...), so it is quoted.
  const tsxPath = join(ROOT, "node_modules", ".bin", win ? "tsx.cmd" : "tsx");
  const tsx = win ? `"${tsxPath}"` : tsxPath;
  execFileSync(tsx, ["scripts/db-setup.ts", "--test"], { cwd: ROOT, env, stdio: "pipe", shell: win });
  execFileSync(tsx, ["scripts/db-migrate.ts"], {
    cwd: ROOT,
    env: { ...env, MIGRATION_DATABASE_URL: owner },
    stdio: "pipe",
    shell: win,
  });
  execFileSync(tsx, ["--conditions=development", "prisma/seed/index.ts"], {
    cwd: ROOT,
    env: { ...env, DATABASE_URL: app },
    stdio: "pipe",
    shell: win,
  });
}
