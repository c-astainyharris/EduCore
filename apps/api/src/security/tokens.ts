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

/** Numeric code for set-up and reset codes (8 digits by default), without modulo bias. */
export function numericCode(digits = 8): string {
  let out = "";
  while (out.length < digits) {
    for (const b of randomBytes(digits * 2)) {
      if (b < 250 && out.length < digits) out += String(b % 10); // 250 = 25 × 10: every digit equally likely
    }
  }
  return out;
}
