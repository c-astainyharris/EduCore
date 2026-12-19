// Nightly encrypted backup (spec 21.4; D68). Usage: pnpm ops:backup
// 1. Opens one read-only snapshot of the database as the backup role (sees every school).
// 2. Counts every table and money totals in that snapshot (the manifest), and dumps the same
//    snapshot with pg_dump, so the two always agree.
// 3. Encrypts both with the public key and stores them in the backup bucket (a second provider).
// 4. Deletes old backups: keeps 30 daily and 12 monthly.
// 5. Records the result for the monitoring check.
// The managed database's own point-in-time recovery (14 days) is separate and comes first.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { backupsToDelete, encryptBackup } from "@educore/storage";
import { backupStore, manifestOf, PREFIX, recordStatus, runPgTool } from "./lib/backup.ts";
import { need } from "./lib/env.ts";

async function main() {
  const url = need("BACKUP_DATABASE_URL");
  const publicKey = process.env.BACKUP_PUBLIC_KEY_FILE
    ? readFileSync(process.env.BACKUP_PUBLIC_KEY_FILE, "utf8")
    : need("BACKUP_PUBLIC_KEY").replace(/\\n/g, "\n");
  const store = backupStore();
  const started = Date.now();
  const takenAt = new Date().toISOString();

  const c = new pg.Client({ connectionString: url });
  await c.connect();
  let dump: Buffer;
  let manifest;
  try {
    await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    // Without BYPASSRLS, every school table would look empty here and the backup would be useless.
    const role = await c.query<{ b: boolean }>(
      "SELECT rolbypassrls AS b FROM pg_roles WHERE rolname = current_user",
    );
    if (!role.rows[0]?.b)
      throw new Error("The backup role needs BYPASSRLS (see pnpm db:setup and docs/runbooks/backups.md).");
    const snap = (await c.query<{ s: string }>("SELECT pg_export_snapshot() AS s")).rows[0]!.s;
    manifest = await manifestOf(c, takenAt);
    dump = await runPgTool(
      "pg_dump",
      ["--format=custom", "--compress=6", `--snapshot=${snap}`, "--no-password"],
      url,
    );
    await c.query("COMMIT");
  } finally {
    await c.end();
  }

  // Storage keys are lowercase without colons: 2026-12-20t02-00-00.000z
  const name = `${PREFIX}${takenAt.toLowerCase().replace(/:/g, "-")}`;
  const enc = encryptBackup(dump, publicKey);
  await store.put(`${name}.dump.enc`, enc, "application/octet-stream");
  await store.put(
    `${name}.manifest.enc`,
    encryptBackup(Buffer.from(JSON.stringify(manifest)), publicKey),
    "application/octet-stream",
  );

  // Retention: whole backups (dump and manifest together).
  const stamps = [
    ...new Set(
      (await store.list(PREFIX)).map((k) => k.slice(PREFIX.length).replace(/\.(dump|manifest)\.enc$/, "")),
    ),
  ];
  const old = backupsToDelete(stamps);
  for (const s of old) {
    await store.remove(`${PREFIX}${s}.dump.enc`);
    await store.remove(`${PREFIX}${s}.manifest.enc`);
  }

  const detail = {
    name,
    bytes: enc.length,
    sha256: createHash("sha256").update(enc).digest("hex"),
    tables: Object.keys(manifest.tables).length,
    rows: Object.values(manifest.tables).reduce((a, b) => a + b, 0),
    seconds: Math.round((Date.now() - started) / 1000),
    deleted: old.length,
  };
  await recordStatus("backup.nightly", true, detail);
  console.log(JSON.stringify({ ok: true, ...detail }));
}

main().catch(async (e) => {
  console.error(`Backup failed: ${(e as Error).message}`);
  await recordStatus("backup.nightly", false, { error: String((e as Error).message).slice(0, 300) });
  process.exit(1);
});
