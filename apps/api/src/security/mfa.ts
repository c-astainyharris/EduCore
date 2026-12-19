// TOTP (RFC 6238) and AES-256-GCM encryption of MFA secrets (AUTH-04, 18.1).
// Implemented with node:crypto only: SHA-1, 30-second steps, 6 digits, ±1 step drift.
import { createHash, createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("Invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = (): string => base32Encode(randomBytes(20));

export function totp(secretB32: string, at = Date.now(), step = 30): string {
  const counter = Math.floor(at / 1000 / step);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", base32Decode(secretB32)).update(msg).digest();
  const offset = h[h.length - 1]! & 0xf;
  const code = ((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString();
  return code.padStart(6, "0");
}

export function verifyTotp(secretB32: string, code: string, at = Date.now()): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  return [-1, 0, 1].some((d) => totp(secretB32, at + d * 30_000) === code);
}

export function otpauthUri(secretB32: string, account: string): string {
  return `otpauth://totp/EduCore:${encodeURIComponent(account)}?secret=${secretB32}&issuer=EduCore&digits=6&period=30`;
}

/** A short label for a key (first 8 hex characters of its SHA-256), stored with each secret. */
export function keyId(keyHex: string): string {
  return createHash("sha256").update(Buffer.from(keyHex, "hex")).digest("hex").slice(0, 8);
}

/** Encrypts an authenticator secret with the current key: v2:<key label>:<iv>:<tag>:<data>. */
export function encryptSecret(plain: string, keyHex: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v2:${keyId(keyHex)}:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${enc.toString("base64")}`;
}

function open(keyHex: string, iv: string, tag: string, data: string): string {
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}

/** The key label a stored secret was made with, or null for the older v1 format (no label). */
export function storedKeyId(stored: string): string | null {
  return stored.startsWith("v2:") ? (stored.split(":")[1] ?? null) : null;
}

/**
 * Decrypts with whichever of the given keys made it (current first, then previous), so staff keep
 * signing in while keys are being rotated (D70). v1 secrets carry no label: each key is tried.
 */
export function decryptSecret(stored: string, keys: string | (string | undefined)[]): string {
  const list = (Array.isArray(keys) ? keys : [keys]).filter((k): k is string => !!k);
  const parts = stored.split(":");
  if (parts[0] === "v2" && parts.length === 5) {
    const [, kid, iv, tag, data] = parts as [string, string, string, string, string];
    const key = list.find((k) => keyId(k) === kid);
    if (!key) throw new Error("The key for this security code is not set (MFA_ENCRYPTION_KEY_PREVIOUS?)");
    return open(key, iv, tag, data);
  }
  if (parts[0] === "v1" && parts.length === 4) {
    const [, iv, tag, data] = parts as [string, string, string, string];
    for (const k of list) {
      try {
        return open(k, iv, tag, data);
      } catch {
        // try the next key
      }
    }
    throw new Error("No set key opens this security code");
  }
  throw new Error("Unknown MFA secret format");
}
