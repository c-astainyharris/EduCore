// Monthly restore test, T11 (spec 21.4, NFR-08/09; D68). Usage:
//   pnpm ops:restore-drill [--backup <name>] [--keep]
// Takes the newest backup (or the one named), decrypts it with the private key, restores it into
// a new, empty database on RESTORE_ADMIN_URL's server, and checks every table's row count and the
// money totals against the manifest taken with the backup. Prints how long it took (for the 8-hour
// recovery target), records the result for monitoring, and drops the test database unless --keep.
import { readFileSync } from "node:fs";
import pg from "pg";
import { decryptBackup } from "@educore/storage";
import {
  backupStore,
  compareManifests,
  manifestOf,
  PREFIX,
  recordStatus,
  runPgTool,
  type Manifest,
} from "./lib/backup.ts";
import { need, withDatabase } from "./lib/env.ts";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const admin = need("RESTORE_ADMIN_URL");
  const privateKey = readFileSync(need("BACKUP_PRIVATE_KEY_FILE"), "utf8");
  const store = backupStore();
  const started = Date.now();

  const names = (await store.list(PREFIX)).filter((k) => k.endsWith(".dump.enc")).sort();
  const wanted = arg("--backup");
  const key = wanted
    ? `${PREFIX}${wanted.replace(PREFIX, "").replace(/\.dump\.enc$/, "")}.dump.enc`
    : names.at(-1);
  if (!key || !names.includes(key))
    throw new Error(wanted ? `No backup called ${wanted}` : "No backups found");
  const base = key.replace(/\.dump\.enc$/, "");

  const dump = decryptBackup(await store.get(key), privateKey);
  const expected = JSON.parse(
    decryptBackup(await store.get(`${base}.manifest.enc`), privateKey).toString(),
  ) as Manifest;

  const db = `educore_drill_${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
  const root = new pg.Client({ connectionString: admin });
  await root.connect();
  await root.query(`CREATE DATABASE "${db}" TEMPLATE template0 ENCODING 'UTF8'`);
  const target = withDatabase(admin, db);
  let problems: string[] = [];
  let restored: Manifest | undefined;
  try {
    // No owners or grants: the clean environment may not have EduCore's roles.
    await runPgTool(
      "pg_restore",
      ["--no-owner", "--no-acl", "--exit-on-error", "--single-transaction", `--dbname=${db}`],
      target,
      dump,
    );
    const c = new pg.Client({ connectionString: target });
    await c.connect();
    try {
      // The restoring role must see every school's rows to count them (a superuser does).
      const r = await c.query<{ b: boolean }>(
        "SELECT rolsuper OR rolbypassrls AS b FROM pg_roles WHERE rolname = current_user",
      );
      if (!r.rows[0]?.b)
        throw new Error("RESTORE_ADMIN_URL must be a superuser or BYPASSRLS role to check the rows.");
      restored = await manifestOf(c, expected.takenAt);
    } finally {
      await c.end();
    }
    problems = compareManifests(expected, restored);
  } finally {
    if (!process.argv.includes("--keep")) await root.query(`DROP DATABASE IF EXISTS "${db}"`);
    await root.end();
  }

  const minutes = Math.round((Date.now() - started) / 6000) / 10;
  const result = {
    ok: problems.length === 0,
    backup: base,
    backupTakenAt: expected.takenAt,
    tables: Object.keys(expected.tables).length,
    rows: Object.values(expected.tables).reduce((a, b) => a + b, 0),
    moneyTotals: Object.keys(expected.money).length,
    minutes,
    database: process.argv.includes("--keep") ? db : "dropped",
    problems: problems.slice(0, 20),
  };
  await recordStatus("backup.restore_drill", result.ok, result);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(1);
}

main().catch(async (e) => {
  console.error(`Restore test failed: ${(e as Error).message}`);
  await recordStatus("backup.restore_drill", false, { error: String((e as Error).message).slice(0, 300) });
  process.exit(1);
});
