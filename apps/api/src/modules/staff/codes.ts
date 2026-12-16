// One-time account codes (STF-01, STF-02, AUTH-07, AUTH-10, PRT-02, PRT-03).
// A code is shown once to the person who issued it (to read out, write down or print on a slip)
// and, when the person has a phone, sent by SMS. Only a peppered SHA-256 is stored; a code works
// once, for a limited time, and dies after 5 wrong tries. One open code per person.
import { t, uuidv7, type WordKey } from "@educore/shared";
import type { Tx } from "@educore/db";
import { numericCode, safeEqual, sha256 } from "../../security/tokens.js";
import { QUEUES } from "../../jobs/queue.js";
import type { RequestCtx } from "../../http/registry.js";
import type { Services } from "../../services.js";

export type CodePurpose = "setup" | "reset";
/** Hours a code works: new accounts 72 h, a new code from the school 24 h, a self-service SMS code 15 min. */
export const CODE_HOURS = { setup: 72, reset: 24, sms: 0.25 } as const;
export const CODE_MAX_ATTEMPTS = 5;

export const hashCode = (userId: string, code: string, pepper: string): string =>
  sha256(`account-code:${userId}:${code}`, pepper);

export const codeMatches = (userId: string, code: string, hash: string, pepper: string): boolean =>
  safeEqual(hashCode(userId, code.replace(/\s/g, ""), pepper), hash);

export const spacedCode = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;

export interface IssuedCode {
  code: string;
  codeHash: string;
  expiresAt: Date;
  smsQueued: boolean;
}

/**
 * Closes any open code for this person, makes a new one and (when a phone and SMS text are given)
 * queues the SMS. `tx` must already carry the school's tenant context (sms_messages is under RLS).
 */
export async function createAccountCode(
  tx: Tx,
  services: Services,
  opts: {
    userId: string;
    schoolId: string;
    schoolName: string;
    issuedBy: string;
    purpose: CodePurpose;
    hours: number;
    sms?: { phone: string | null; word: WordKey };
  },
): Promise<IssuedCode> {
  const now = services.now();
  const code = numericCode(8);
  const codeHash = hashCode(opts.userId, code, services.env.SESSION_PEPPER);
  const expiresAt = new Date(now.getTime() + opts.hours * 3600_000);
  await tx.accountCodes.updateMany({
    where: { user_id: opts.userId, used_at: null, revoked_at: null },
    data: { revoked_at: now },
  });
  await tx.accountCodes.create({
    data: {
      id: uuidv7(),
      user_id: opts.userId,
      issued_school_id: opts.schoolId,
      purpose: opts.purpose,
      code_hash: codeHash,
      expires_at: expiresAt,
      issued_by: opts.issuedBy,
    },
  });
  if (!opts.sms?.phone) return { code, codeHash, expiresAt, smsQueued: false };
  const smsId = uuidv7();
  await tx.smsMessages.create({
    data: {
      id: smsId,
      school_id: opts.schoolId,
      to_phone: opts.sms.phone,
      body: t(opts.sms.word, {
        schoolName: opts.schoolName,
        appUrl: services.env.APP_URL.replace(/^https?:\/\//, ""),
        code: spacedCode(code),
        date: expiresAt.toISOString().slice(0, 10),
      }),
      kind: "account_code",
      dedupe_key: `account_code:${smsId}`,
      status: "queued",
    },
  });
  await services.jobs.send(tx, QUEUES.smsSend, { schoolId: opts.schoolId, smsId });
  return { code, codeHash, expiresAt, smsQueued: true };
}

/** Staff-issued code inside a signed-in request (Staff and roles page). */
export function issueAccountCode(
  ctx: RequestCtx,
  target: { userId: string; phone: string | null },
  purpose: CodePurpose,
  smsWord: WordKey = purpose === "setup" ? "sms.staffSetup" : "sms.staffReset",
): Promise<IssuedCode> {
  return createAccountCode(ctx.tx, ctx.services, {
    userId: target.userId,
    schoolId: ctx.school!.id,
    schoolName: ctx.school!.name,
    issuedBy: ctx.user!.id,
    purpose,
    hours: CODE_HOURS[purpose],
    sms: { phone: target.phone, word: smsWord },
  });
}
