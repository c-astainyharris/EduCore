// Shared by the backup and restore-test commands (spec 21.4, T11; D68).
import { spawn } from "node:child_process";
import pg from "pg";
import { createFileStore, LocalFileStore, type FileStore } from "@educore/storage";

export const PREFIX = "backups/";

/** Where backups go: a second bucket (BACKUP_STORAGE_*), or a folder (BACKUP_DIR) for trying it out. */
export function backupStore(): FileStore {
  const e = process.env;
  if (e.BACKUP_STORAGE_BUCKET)
    return createFileStore({
      STORAGE_DRIVER: "s3",
      STORAGE_BUCKET: e.BACKUP_STORAGE_BUCKET,
      STORAGE_ENDPOINT: e.BACKUP_STORAGE_ENDPOINT,
      STORAGE_ACCESS_KEY: e.BACKUP_STORAGE_ACCESS_KEY,
      STORAGE_SECRET_KEY: e.BACKUP_STORAGE_SECRET_KEY,
      STORAGE_REGION: e.BACKUP_STORAGE_REGION,
      STORAGE_PATH_STYLE: e.BACKUP_STORAGE_PATH_STYLE,
    });
  if (e.BACKUP_DIR) {
    if (e.NODE_ENV === "production")
      throw new Error("BACKUP_DIR is for trying backups out; use BACKUP_STORAGE_* in production.");
    // The folder store needs a signing secret for links; backups never make links.
    return new LocalFileStore(e.BACKUP_DIR, "backups-make-no-links-".padEnd(32, "x"));
  }
  throw new Error(
    "Set BACKUP_STORAGE_BUCKET (and the other BACKUP_STORAGE_* settings), or BACKUP_DIR to try it out.",
  );
}

/** What a backup must contain: every table's row count, and money totals (T11). */
export interface Manifest {
  takenAt: string;
  postgres: string;
  tables: Record<string, number>;
  money: Record<string, string>;
}

/** Counts every table of the public and pgboss schemas, and money totals, on one connection. */
export async function manifestOf(c: pg.Client, takenAt: string): Promise<Manifest> {
  const { rows: tables } = await c.query<{ schema: string; name: string }>(
    `SELECT table_schema AS schema, table_name AS name FROM information_schema.tables
     WHERE table_schema IN ('public', 'pgboss') AND table_type = 'BASE TABLE' ORDER BY 1, 2`,
  );
  const counts: Record<string, number> = {};
  for (const t of tables) {
    const q = `SELECT count(*)::bigint AS n FROM "${t.schema}"."${t.name}"`;
    counts[`${t.schema}.${t.name}`] = Number((await c.query<{ n: string }>(q)).rows[0]!.n);
  }
  const money: Record<string, string> = {};
  const add = async (label: string, sql: string) => {
    for (const r of (await c.query<{ k: string; v: string }>(sql)).rows)
      money[`${label}:${r.k}`] = String(r.v);
  };
  await add(
    "payments",
    `SELECT currency || ':' || status AS k, sum(amount_minor)::text AS v FROM payments GROUP BY 1`,
  );
  await add(
    "invoices.total",
    `SELECT currency || ':' || status AS k, sum(total_minor)::text AS v FROM invoices GROUP BY 1`,
  );
  await add(
    "invoices.balance",
    `SELECT currency || ':' || status AS k, sum(balance_minor)::text AS v FROM invoices GROUP BY 1`,
  );
  const ver = (await c.query<{ v: string }>("SHOW server_version")).rows[0]!.v;
  return { takenAt, postgres: ver, tables: counts, money };
}

/** Differences between what was backed up and what was restored; empty when they match. */
export function compareManifests(a: Manifest, b: Manifest): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(a.tables), ...Object.keys(b.tables)]))
    if (a.tables[k] !== b.tables[k])
      out.push(`table ${k}: ${a.tables[k] ?? "missing"} backed up, ${b.tables[k] ?? "missing"} restored`);
  for (const k of new Set([...Object.keys(a.money), ...Object.keys(b.money)]))
    if (a.money[k] !== b.money[k])
      out.push(`money ${k}: ${a.money[k] ?? "missing"} backed up, ${b.money[k] ?? "missing"} restored`);
  return out;
}

/** Runs a PostgreSQL tool; returns its standard output. The password goes by PGPASSWORD, not the command line. */
export function runPgTool(tool: string, args: string[], url: string, input?: Buffer): Promise<Buffer> {
  const u = new URL(url);
  const bin = process.env.PG_BIN_DIR ? `${process.env.PG_BIN_DIR.replace(/[\\/]$/, "")}/${tool}` : tool;
  const env = {
    ...process.env,
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: u.pathname.slice(1),
    PGSSLMODE: u.searchParams.get("sslmode") ?? process.env.PGSSLMODE ?? "prefer",
  };
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    p.stdout.on("data", (d: Buffer) => out.push(d));
    p.stderr.on("data", (d: Buffer) => err.push(d));
    p.on("error", (e) =>
      reject(
        new Error(
          `${tool} could not start (${e.message}). Install the PostgreSQL 16 client tools or set PG_BIN_DIR.`,
        ),
      ),
    );
    p.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(out))
        : reject(new Error(`${tool} failed: ${Buffer.concat(err).toString().trim().slice(0, 800)}`)),
    );
    if (input) p.stdin.end(input);
    else p.stdin.end();
  });
}

/** Records a result for the monitoring check (ops_status), when the app database is reachable. */
export async function recordStatus(key: string, ok: boolean, detail: object): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const c = new pg.Client({ connectionString: url });
  try {
    await c.connect();
    await c.query(
      `INSERT INTO ops_status (key, at, ok, detail) VALUES ($1, now(), $2, $3)
       ON CONFLICT (key) DO UPDATE SET at = now(), ok = $2, detail = $3`,
      [key, ok, JSON.stringify(detail)],
    );
  } catch (e) {
    console.error(`Could not record ${key} for monitoring: ${(e as Error).message}`);
  } finally {
    await c.end().catch(() => undefined);
  }
}
