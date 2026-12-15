import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Opaque 256-bit random token, base64url (18.1 Sessions). */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");

/** SHA-256 hex; with a pepper for session IDs so a database leak cannot be replayed. */
export const sha256 = (value: string, pepper = ""): string =>
  createHash("sha256")
    .update(pepper + value)
    .digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Six-digit numeric code for set-up and reset codes. */
export function numericCode(digits = 8): string {
  const buf = randomBytes(digits);
  return Array.from(buf, (b) => (b % 10).toString()).join("");
}
