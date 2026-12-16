// Applies prisma/migrations/*/migration.sql in order, recording each in Prisma's own
// _prisma_migrations table with Prisma's checksum (sha256 of the file). The result is
// identical to `prisma migrate deploy`, so either command can be used afterwards.
// Use this where Prisma's engine cannot be downloaded (offline CI, locked networks).
// Usage: pnpm db:migrate [--database <name>]
import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { need, ROOT, withDatabase, describeDbError } from "./lib/env.ts";

const dbArg = process.argv.indexOf("--database");
let url = need("MIGRATION_DATABASE_URL");
if (dbArg > 0 && process.argv[dbArg + 1]) url = withDatabase(url, process.argv[dbArg + 1]!);

export async function migrate(connectionString: string, log = console.log): Promise<number> {
  const dir = join(ROOT, "prisma", "migrations");
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const client = new pg.Client({ connectionString });
  await client.connect();
  await client.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id" VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum" VARCHAR(64) NOT NULL,
    "finished_at" TIMESTAMPTZ,
    "migration_name" VARCHAR(255) NOT NULL,
    "logs" TEXT,
    "rolled_back_at" TIMESTAMPTZ,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count" INTEGER NOT NULL DEFAULT 0)`);
  const done = await client.query<{ migration_name: string; checksum: string }>(
    `SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
  );
  const applied = new Map(done.rows.map((r) => [r.migration_name, r.checksum]));
  let count = 0;
  for (const name of names) {
    const sql = readFileSync(join(dir, name, "migration.sql"), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    if (applied.has(name)) {
      if (applied.get(name) !== checksum)
        throw new Error(`Migration ${name} was changed after it was applied.`);
      continue;
    }
    const id = randomUUID();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, applied_steps_count) VALUES ($1, $2, now(), $3, 1)`,
        [id, checksum, name],
      );
      await client.query("COMMIT");
      log(`Applied ${name}`);
      count++;
    } catch (e) {
      await client.query("ROLLBACK");
      throw new Error(`Migration ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  await client.end();
  if (count === 0) log("Database is up to date.");
  return count;
}

if (process.argv[1]?.endsWith("db-migrate.ts")) {
  migrate(url).catch((e) => {
    console.error(describeDbError(e));
    process.exit(1);
  });
}
