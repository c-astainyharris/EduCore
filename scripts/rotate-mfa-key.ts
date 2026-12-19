// Re-encrypts every staff security-code secret with the current key (AUTH-04, 18.1; D70).
// Usage (see docs/runbooks/rotate-secrets.md):
//   1. Set MFA_ENCRYPTION_KEY_PREVIOUS to the old key and MFA_ENCRYPTION_KEY to a new one,
//      on the API and here. Restart the API: staff keep signing in, with either key.
//   2. pnpm ops:rotate-mfa-key            (add --dry-run to only count)
//   3. When it reports 0 left on the old key, remove MFA_ENCRYPTION_KEY_PREVIOUS and restart.
// Safe to run again: secrets already on the current key are skipped. Each user is updated only
// if their secret has not changed since it was read.
import pg from "pg";
import { decryptSecret, encryptSecret, keyId, storedKeyId } from "../apps/api/src/security/mfa.ts";
import { need } from "./lib/env.ts";

const HEX = /^[0-9a-f]{64}$/i;

async function main() {
  const current = need("MFA_ENCRYPTION_KEY");
  const previous = process.env.MFA_ENCRYPTION_KEY_PREVIOUS;
  if (!HEX.test(current) || (previous && !HEX.test(previous)))
    throw new Error("Both keys must be 64 hex characters.");
  if (previous && previous.toLowerCase() === current.toLowerCase())
    throw new Error("MFA_ENCRYPTION_KEY_PREVIOUS is the same as MFA_ENCRYPTION_KEY.");
  const dry = process.argv.includes("--dry-run");
  const now = keyId(current);

  // Users are not school data (no row-level security); the owner role may update them.
  const c = new pg.Client({ connectionString: need("MIGRATION_DATABASE_URL") });
  await c.connect();
  let moved = 0;
  let already = 0;
  const failed: string[] = [];
  try {
    const { rows } = await c.query<{ id: string; mfa_secret_enc: string }>(
      "SELECT id, mfa_secret_enc FROM users WHERE mfa_secret_enc IS NOT NULL ORDER BY id",
    );
    for (const u of rows) {
      if (storedKeyId(u.mfa_secret_enc) === now) {
        already++;
        continue;
      }
      let plain: string;
      try {
        plain = decryptSecret(u.mfa_secret_enc, [current, previous]);
      } catch {
        failed.push(u.id); // neither key opens it: that person needs a security-code reset
        continue;
      }
      if (dry) {
        moved++;
        continue;
      }
      const r = await c.query("UPDATE users SET mfa_secret_enc = $1 WHERE id = $2 AND mfa_secret_enc = $3", [
        encryptSecret(plain, current),
        u.id,
        u.mfa_secret_enc,
      ]);
      if (r.rowCount === 1) moved++;
    }
  } finally {
    await c.end();
  }
  const left = failed.length;
  console.log(
    JSON.stringify(
      {
        dryRun: dry,
        currentKey: now,
        reEncrypted: moved,
        alreadyCurrent: already,
        cannotOpen: left,
        users: failed.slice(0, 20),
      },
      null,
      2,
    ),
  );
  if (left)
    console.error(
      `${left} security code(s) open with neither key. Those staff need their security code reset (AUTH-08).`,
    );
  process.exit(left ? 1 : 0);
}

main().catch((e) => {
  console.error(`Key rotation failed: ${(e as Error).message}`);
  process.exit(1);
});
