// Plain-English checks (spec 17.1, 17.3; NFR-18). Used by `pnpm check:words` and unit tests.

/** "Do not show" words from 17.2 and the client's word list. Matched as whole words, any case. */
export const BANNED_WORDS: readonly string[] = [
  "bursar",
  "cashier",
  "marksheet",
  "mark sheet",
  "examination officer",
  "exam officer",
  "moderate",
  "moderation",
  "submit",
  "submitted",
  "allocate",
  "allocation",
  "reconcile",
  "reconciliation",
  "authorise",
  "authorize",
  "authorization",
  "authorisation",
  "authentication",
  "terminate",
  "invalid",
  "amendment",
  "reversal",
  "void",
  "discount",
  "waiver",
  "arrears",
  "ageing",
  "unverified",
  "verification",
  "delegation",
  "membership",
  "tenant",
  "entitlement",
  "module",
  "subscription",
  "rollover",
  "mfa",
  "totp",
  "two-factor",
  "receivables",
  "enrolment",
  "analytics",
  "portal",
  "login id",
  "username",
  "invite token",
  "activation code",
  "publish",
  "proceed",
  "broadsheet",
  "invoice",
  "credit",
  "session expired",
  "pending transactions",
  "dashboard analytics",
];

/** Allowed phrases that contain a banned word (17.2: "Parent or guardian" on forms). */
const ALLOWED_PHRASES = [/parent or guardian/gi];

export const MAX_WORDS_SCREEN = 15;
export const MAX_WORDS_HELP = 25;

export interface WordProblem {
  key: string;
  problem: "banned_word" | "too_long";
  detail: string;
}

function sentences(text: string): string[] {
  return text
    .replace(/\{\w+\}/g, "X")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function wordCount(sentence: string): number {
  return sentence.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function findBannedWords(text: string): string[] {
  let scrubbed = text;
  for (const re of ALLOWED_PHRASES) scrubbed = scrubbed.replace(re, " ");
  const found: string[] = [];
  for (const word of BANNED_WORDS) {
    const re = new RegExp(`(^|[^\\p{L}])${word.replace(/[/\\^$*+?.()|[\]{}]/g, "\\$&")}([^\\p{L}]|$)`, "iu");
    if (re.test(scrubbed)) found.push(word);
  }
  return found;
}

/** Check one resource entry. PDF labels and SMS follow the screen limit unless the key starts with help. */
export function checkWord(key: string, text: string): WordProblem[] {
  const problems: WordProblem[] = [];
  for (const word of findBannedWords(text)) problems.push({ key, problem: "banned_word", detail: word });
  const limit = key.startsWith("help.") || key.startsWith("pdf.") ? MAX_WORDS_HELP : MAX_WORDS_SCREEN;
  for (const s of sentences(text)) {
    const n = wordCount(s);
    if (n > limit) problems.push({ key, problem: "too_long", detail: `${n} words: "${s}"` });
  }
  return problems;
}

export function checkWords(resources: Readonly<Record<string, string>>): WordProblem[] {
  return Object.entries(resources).flatMap(([k, v]) => checkWord(k, v));
}
