// sms.send: deliver one queued SMS (COM-02, COM-06, COM-08, ENT-03).
import type { PrismaClient } from "@educore/db";
import { FeatureOffError, inSchool } from "../tenant.js";
import { nextSendTime, type SmsProvider } from "../providers/sms.js";

export type SmsOutcome = "sent" | "cancelled" | "already_done" | { retryAt: Date };

export async function processSms(
  db: PrismaClient,
  provider: SmsProvider,
  data: { schoolId: string; smsId: string },
  now = new Date(),
): Promise<SmsOutcome> {
  const peek = await inSchool(db, data.schoolId, null, (tx) =>
    tx.smsMessages.findUnique({ where: { id: data.smsId } }),
  );
  if (!peek || peek.status !== "queued") return "already_done";
  // Account codes are part of signing in, so they are sent whatever the plan and at any hour.
  const isAccountCode = peek.kind === "account_code";
  const feature = isAccountCode ? null : peek.kind === "absence" ? "sms_absence" : "sms_announcements";
  try {
    return await inSchool(db, data.schoolId, feature, async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM sms_messages WHERE id = ${data.smsId}::uuid AND status = 'queued' FOR UPDATE SKIP LOCKED`;
      if (!rows.length) return "already_done" as const;
      const wait = isAccountCode ? null : nextSendTime(now);
      if (wait) return { retryAt: wait };
      const msg = await tx.smsMessages.findUniqueOrThrow({ where: { id: data.smsId } });
      try {
        const { providerId } = await provider.send(msg.to_phone, msg.body, msg.id);
        await tx.smsMessages.update({
          where: { id: msg.id },
          data: {
            status: "sent",
            // Do not keep a working sign-in code in the message log once it has gone out.
            ...(isAccountCode ? { body: msg.body.replace(/\d{4} \d{4}/g, "•••• ••••") } : {}),
            provider: provider.name,
            provider_id: providerId,
            attempts: { increment: 1 },
            sent_at: now,
          },
        });
        return "sent" as const;
      } catch (e) {
        const attempts = msg.attempts + 1;
        await tx.smsMessages.update({
          where: { id: msg.id },
          data: {
            attempts,
            last_error: String((e as Error).message).slice(0, 200),
            status: attempts >= 3 ? "failed" : "queued",
          },
        });
        if (attempts < 3) throw e; // pg-boss retries with backoff
        return "cancelled" as const;
      }
    });
  } catch (e) {
    if (e instanceof FeatureOffError) {
      await inSchool(db, data.schoolId, null, (tx) =>
        tx.smsMessages.updateMany({
          where: { id: data.smsId, status: "queued" },
          data: { status: "cancelled", cancel_reason: "feature_off" },
        }),
      );
      return "cancelled";
    }
    throw e;
  }
}
