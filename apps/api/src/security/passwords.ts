// AUTH-02: at least 10 characters, not a common or easily guessed password, Argon2id
// (m=19 MiB, t=2, p=1). D70: the 49,233 most common passwords (zxcvbn-ts, MIT) are refused
// outright, and every password is scored for how guessable it is: common words and names,
// keyboard runs, repeats, dates, "Password123!"-style changes, and the person's own name and
// phone number all count against it. A score under 2 (about a million guesses) is refused.
import argon2 from "argon2";
import { zxcvbn, zxcvbnOptions } from "@zxcvbn-ts/core";
import * as common from "@zxcvbn-ts/language-common";
import * as english from "@zxcvbn-ts/language-en";
import { ARGON2_PARAMS } from "@educore/shared";

/** Words people here are likely to build passwords from. */
const LOCAL_WORDS = [
  "liberia",
  "monrovia",
  "educore",
  "school",
  "teacher",
  "student",
  "principal",
  "parent",
  "sinkor",
  "paynesville",
  "gbarnga",
  "buchanan",
  "kakata",
  "harper",
  "zwedru",
  "voinjama",
  "jesus",
  "godisgood",
  "blessed",
  "lonestar",
  "orange",
];

zxcvbnOptions.setOptions({
  dictionary: { ...common.dictionary, ...english.dictionary, local: LOCAL_WORDS },
  graphs: common.adjacencyGraphs,
});

const COMMON = new Set(common.dictionary.passwords.map((p) => String(p).toLowerCase()));

/** Number of entries in the common-password list, for the docs and tests. */
export const COMMON_PASSWORD_COUNT = COMMON.size;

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

/** `context`: the person's own details (name parts, phone digits), which make a password guessable. */
export function isWeakPassword(plain: string, context: string[] = []): boolean {
  if (plain.length < 10) return true;
  const lower = plain.toLowerCase();
  if (COMMON.has(lower)) return true;
  const own = context.filter((c) => c.length >= 4);
  if (own.some((c) => lower.includes(c.toLowerCase()))) return true;
  // Scoring a very long password is slow and pointless: its first 64 characters decide.
  return zxcvbn(plain.slice(0, 64), own).score < 2;
}
