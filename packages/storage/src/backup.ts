// Encrypted backups (spec 21.4; D68).
// The server holds only the public key: it can make backups but not read them. The private key is
// kept offline by the people who run restores.
//
// Format: "EDUCOREBK1\n", a 4-byte header length, a JSON header, then chunks. A random 256-bit key
// is sealed with RSA-OAEP (SHA-256). Each chunk of up to 64 KiB is AES-256-GCM with a nonce of
// 8 random bytes + a 4-byte counter, and the "last chunk" flag in the authenticated data, so a
// cut-off or reordered file fails to open instead of restoring part of a database.
import {
  constants,
  createCipheriv,
  createDecipheriv,
  generateKeyPairSync,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";

const MAGIC = Buffer.from("EDUCOREBK1\n");
const CHUNK = 64 * 1024;
const TAG = 16;

interface Header {
  alg: "RSA-OAEP-256+A256GCM-STREAM";
  key: string; // sealed content key, base64
  nonce: string; // 8-byte nonce prefix, base64
  chunk: number;
}

/** A new key pair for backups, as PEM text. */
export function backupKeyPair(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 4096,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKey, privateKey };
}

const nonceFor = (prefix: Buffer, i: number) => {
  const n = Buffer.alloc(12);
  prefix.copy(n, 0);
  n.writeUInt32BE(i, 8);
  return n;
};

export function encryptBackup(data: Buffer, publicKeyPem: string): Buffer {
  const key = randomBytes(32);
  const prefix = randomBytes(8);
  const sealed = publicEncrypt(
    { key: publicKeyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
    key,
  );
  const header: Header = {
    alg: "RSA-OAEP-256+A256GCM-STREAM",
    key: sealed.toString("base64"),
    nonce: prefix.toString("base64"),
    chunk: CHUNK,
  };
  const h = Buffer.from(JSON.stringify(header));
  const len = Buffer.alloc(4);
  len.writeUInt32BE(h.length);
  const parts: Buffer[] = [MAGIC, len, h];
  const count = Math.max(1, Math.ceil(data.length / CHUNK));
  for (let i = 0; i < count; i++) {
    const c = createCipheriv("aes-256-gcm", key, nonceFor(prefix, i));
    c.setAAD(Buffer.from([i === count - 1 ? 1 : 0]));
    parts.push(c.update(data.subarray(i * CHUNK, (i + 1) * CHUNK)), c.final(), c.getAuthTag());
  }
  return Buffer.concat(parts);
}

export function decryptBackup(file: Buffer, privateKeyPem: string): Buffer {
  if (!file.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not an EduCore backup file");
  const hl = file.readUInt32BE(MAGIC.length);
  const start = MAGIC.length + 4;
  const header = JSON.parse(file.subarray(start, start + hl).toString("utf8")) as Header;
  if (header.alg !== "RSA-OAEP-256+A256GCM-STREAM") throw new Error("Unknown backup format");
  const key = privateDecrypt(
    { key: privateKeyPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
    Buffer.from(header.key, "base64"),
  );
  const prefix = Buffer.from(header.nonce, "base64");
  const body = file.subarray(start + hl);
  const step = header.chunk + TAG;
  const count = Math.max(1, Math.ceil(body.length / step));
  const out: Buffer[] = [];
  for (let i = 0; i < count; i++) {
    const piece = body.subarray(i * step, (i + 1) * step);
    if (piece.length < TAG) throw new Error("Backup file is cut off");
    const d = createDecipheriv("aes-256-gcm", key, nonceFor(prefix, i));
    d.setAAD(Buffer.from([i === count - 1 ? 1 : 0]));
    d.setAuthTag(piece.subarray(piece.length - TAG));
    try {
      out.push(d.update(piece.subarray(0, piece.length - TAG)), d.final());
    } catch {
      throw new Error("Backup file is damaged, cut off or was changed");
    }
  }
  return Buffer.concat(out);
}

/**
 * Which backups to keep: the newest `daily` days, plus the first backup of each of the newest
 * `monthly` months (spec 21.4: 30 daily, 12 monthly). Names start with an ISO time.
 */
export function backupsToDelete(names: string[], daily = 30, monthly = 12): string[] {
  const sorted = [...names].sort().reverse(); // newest first
  const keep = new Set<string>();
  const days: string[] = [];
  for (const n of sorted) {
    const day = n.slice(0, 10);
    if (!days.includes(day)) days.push(day);
    if (days.indexOf(day) < daily) keep.add(n);
  }
  const firstOfMonth = new Map<string, string>();
  for (const n of [...sorted].reverse())
    if (!firstOfMonth.has(n.slice(0, 7))) firstOfMonth.set(n.slice(0, 7), n);
  [...firstOfMonth.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, monthly)
    .forEach(([, n]) => keep.add(n));
  return sorted.filter((n) => !keep.has(n));
}
