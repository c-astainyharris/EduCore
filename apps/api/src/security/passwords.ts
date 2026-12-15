// AUTH-02: at least 10 characters, not a common password, Argon2id (m=19 MiB, t=2, p=1).
import argon2 from "argon2";
import { ARGON2_PARAMS } from "@educore/shared";
import { COMMON_PASSWORDS } from "./common-passwords.js";

export const hashPassword = (plain: string): Promise<string> => argon2.hash(plain, ARGON2_PARAMS);

export async function verifyPassword(hash: string | null, plain: string): Promise<boolean> {
  if (!hash) {
    // Spend similar time when the user has no password, so timing does not reveal accounts.
    await argon2.hash(plain, ARGON2_PARAMS);
    return false;
  }
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export function isWeakPassword(plain: string, context: string[] = []): boolean {
  if (plain.length < 10) return true;
  const lower = plain.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return true;
  return context.some((c) => c.length >= 4 && lower.includes(c.toLowerCase()));
}
