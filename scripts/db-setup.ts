// Creates the three database roles (spec 4.4), the database(s), required extensions and
// the pg-boss schema. Needs a superuser connection: DATABASE_ADMIN_URL.
// Safe to run more than once. Usage: pnpm db:setup [--test]
import pg from "pg";
import { need, withDatabase, describeDbError } from "./lib/env.ts";

const admin = need("DATABASE_ADMIN_URL");
const appUrl = new URL(need("DATABASE_URL"));
const ownerUrl = new URL(need("MIGRATION_DATABASE_URL"));
const readonlyUrl = new URL(
  process.env.READONLY_DATABASE_URL ?? need("DATABASE_URL").replace("educore_app", "educore_readonly"),
);
const dbNames = [appUrl.pathname.slice(1)];
if (process.argv.includes("--test") || process.env.TEST_DATABASE_NAME)
  dbNames.push(process.env.TEST_DATABASE_NAME ?? "educore_test");

const roles = [
  { name: decodeURIComponent(ownerUrl.username), password: decodeURIComponent(ownerUrl.password), extra: "" },
  {
    name: decodeURIComponent(appUrl.username),
    password: decodeURIComponent(appUrl.password),
    extra: "NOBYPASSRLS",
  },
  {
    name: decodeURIComponent(readonlyUrl.username),
    password: decodeURIComponent(readonlyUrl.password),
    extra: "NOBYPASSRLS",
  },
];

// Optional backup role (D68): read-only (pg_read_all_data) and BYPASSRLS, so a backup holds every
// school's rows. Only `pnpm ops:backup` uses it. Created only when BACKUP_DATABASE_URL is set.
const backupUrl = process.env.BACKUP_DATABASE_URL ? new URL(process.env.BACKUP_DATABASE_URL) : null;

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  const root = new pg.Client({ connectionString: admin });
  await root.connect();
  for (const r of roles) {
    const exists = await root.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [r.name]);
    const verb = exists.rowCount ? "ALTER" : "CREATE";
    await root.query(
      `${verb} ROLE ${ident(r.name)} LOGIN PASSWORD ${lit(r.password)} NOSUPERUSER ${r.extra}`,
    );
    console.log(`${verb === "CREATE" ? "Created" : "Updated"} role ${r.name}`);
  }
  if (backupUrl) {
    const name = decodeURIComponent(backupUrl.username);
    const exists = await root.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [name]);
    await root.query(
      `${exists.rowCount ? "ALTER" : "CREATE"} ROLE ${ident(name)} LOGIN PASSWORD ${lit(decodeURIComponent(backupUrl.password))} NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS`,
    );
    await root.query(`GRANT pg_read_all_data TO ${ident(name)}`);
    console.log(`Backup role ${name} ready (read-only, sees every school)`);
  }
  const [owner, app, ro] = roles.map((r) => r.name) as [string, string, string];
  for (const db of dbNames) {
    const exists = await root.query("SELECT 1 FROM pg_database WHERE datname = $1", [db]);
    if (!exists.rowCount) {
      await root.query(
        `CREATE DATABASE ${ident(db)} OWNER ${ident(owner)} ENCODING 'UTF8' TEMPLATE template0`,
      );
      console.log(`Created database ${db}`);
    }
    const c = new pg.Client({ connectionString: withDatabase(admin, db) });
    await c.connect();
    for (const ext of ["pg_trgm", "unaccent", "btree_gist", "pgcrypto"]) {
      await c.query(`CREATE EXTENSION IF NOT EXISTS ${ext}`);
    }
    await c.query(`GRANT CONNECT ON DATABASE ${ident(db)} TO ${ident(app)}, ${ident(ro)}`);
    if (backupUrl)
      await c.query(
        `GRANT CONNECT ON DATABASE ${ident(db)} TO ${ident(decodeURIComponent(backupUrl.username))}`,
      );
    await c.query(`GRANT CREATE, USAGE ON SCHEMA public TO ${ident(owner)}`);
    await c.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await c.query(`CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION ${ident(app)}`);
    await c.end();
    console.log(`Prepared database ${db} (extensions, schemas, grants)`);
  }
  await root.end();
  console.log("Database setup finished. Next: pnpm db:migrate, then pnpm db:seed.");
}

main().catch((e) => {
  console.error(describeDbError(e));
  process.exit(1);
});
