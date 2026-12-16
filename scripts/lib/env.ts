// Loads .env from the repository root for scripts (works the same on Windows and Linux).
import "./load-dotenv.ts";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function need(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return v;
}

export function withDatabase(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

export function assertNotProduction(what: string): void {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DANGEROUS_IN_PRODUCTION !== "yes") {
    console.error(`Refusing to ${what} with NODE_ENV=production.`);
    process.exit(1);
  }
}

/** Plain message for database connection errors (Node's ECONNREFUSED on "localhost" has an empty message). */
export function describeDbError(e: unknown): string {
  const err = e as { code?: string; message?: string; errors?: { code?: string }[] };
  const code = err?.code ?? err?.errors?.[0]?.code;
  if (code === "ECONNREFUSED") {
    return "Cannot reach PostgreSQL. Is it running? Start it with `pnpm db:up` (Docker) and check the port in .env (5433 for Docker).";
  }
  if (code === "28P01")
    return `${err.message}. Check the passwords in .env, then run \`pnpm db:setup\` again.`;
  return err?.message || String(e);
}
