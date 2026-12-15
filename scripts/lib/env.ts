// Loads .env from the repository root for scripts (works the same on Windows and Linux).
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
config({ path: join(ROOT, ".env"), quiet: true });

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
