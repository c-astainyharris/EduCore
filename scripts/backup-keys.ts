// Makes a key pair for encrypted backups (D68). Usage: pnpm ops:backup-keys <folder>
// Put the public key on the server (BACKUP_PUBLIC_KEY_FILE). Keep the private key OFF the server,
// in two safe places (for example the owner's password manager and a sealed USB stick):
// without it no backup can be restored.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { backupKeyPair } from "@educore/storage";

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: pnpm ops:backup-keys <folder>");
  process.exit(1);
}
const pub = join(dir, "educore-backup-public.pem");
const priv = join(dir, "educore-backup-private.pem");
if (existsSync(pub) || existsSync(priv)) {
  console.error(`Keys already exist in ${dir}; not overwriting them.`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const k = backupKeyPair();
writeFileSync(pub, k.publicKey);
writeFileSync(priv, k.privateKey, { mode: 0o600 });
console.log(
  `Public key: ${pub}  (goes on the server)\nPrivate key: ${priv}  (keep off the server, in two safe places)`,
);
