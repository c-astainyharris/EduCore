// UUIDv7 generated in the application (D22): PostgreSQL 16 has no native uuidv7().
// Layout: 48-bit Unix ms timestamp, version 7, 12 random bits, variant, 62 random bits.

let lastMs = 0;
let seq = 0;

export function uuidv7(now: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  // Keep IDs created in the same millisecond in order by using a 12-bit counter.
  if (now === lastMs) {
    seq = (seq + 1) & 0xfff;
  } else {
    lastMs = now;
    seq = ((bytes[6]! << 8) | bytes[7]!) & 0x7ff;
  }
  const ms = BigInt(now);
  for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = 0x70 | ((seq >> 8) & 0x0f);
  bytes[7] = seq & 0xff;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(x: unknown): x is string {
  return typeof x === "string" && UUID_RE.test(x);
}

/** AUTH-02 password hashing parameters: Argon2id, m=19 MiB, t=2, p=1. */
export const ARGON2_PARAMS = { type: 2 as const, memoryCost: 19_456, timeCost: 2, parallelism: 1 };
