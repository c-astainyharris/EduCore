// Loads the repository's .env and lets it win over variables already set in the computer's
// environment (for example a DATABASE_URL left in Windows by another project). When .env is
// absent (normal on servers) nothing changes. Import this module before anything else.
// A parent process that has already prepared the environment (the API test set-up) sets
// EDUCORE_IGNORE_DOTENV=1 so its values are used as they are.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

const file = join(dirname(fileURLToPath(import.meta.url)), "../../..", ".env");
if (process.env.EDUCORE_IGNORE_DOTENV !== "1" && existsSync(file)) {
  const values = parse(readFileSync(file));
  const replaced: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (process.env[key] !== undefined && process.env[key] !== value) replaced.push(key);
    process.env[key] = value;
  }
  if (replaced.length) {
    console.warn(
      `Note: using ${replaced.join(", ")} from .env instead of the value set in this computer's environment.`,
    );
  }
}
