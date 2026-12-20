// sms.send: hand one queued SMS to the provider (COM-02, COM-06, COM-08, ENT-03; D66).
// - Waits for 07:00 when it is quiet hours (account codes go at any hour).
// - A provider that cannot take the message now is tried again after 1, 5 and 30 minutes;
//   a refused message (bad number, refused text) fails at once.
// - Every change of state is written to the message's history.
// - The provider's message id is recorded so its delivery report can find the message.
import { uuidv7 } from "@educore/shared";
import type { PrismaClient, Tx } from "@educore/db";
import { nextSendTime, retryAt, SmsSendError, type SmsProvider } from "@educore/sms";
import { FeatureOffError, inSchool } from "../tenant.js";

export type SmsOutcome = "sent" | "failed" | "cancelled" | "already_done" | { retryAt: Date };

async function event(
  tx: Tx,
  m: { school_id: string; id: string },
  status: "sent" | "failed" | "cancelled",
  at: Date,
  provider: string | null,
  detail: string | null,
) {
  await tx.smsMessageEvents.create({
    data: { id: uuidv7(), school_id: m.school_id, sms_id: m.id, status, provider, detail, at },
  });
}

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
        const r = await provider.send(msg.to_phone, msg.body, msg.id);
        const used = r.provider ?? provider.name;
        await tx.smsMessages.update({
          where: { id: msg.id },
          data: {
            status: "sent",
            // Do not keep a working sign-in code in the message log once it has gone out.
            ...(isAccountCode ? { body: msg.body.replace(/\d{4} \d{4}/g, "•••• ••••") } : {}),
            provider: used,
            provider_id: r.providerId,
            attempts: { increment: 1 },
            last_error: null,
            sent_at: now,
          },
        });
        await tx.smsProviderRefs.create({
          data: { provider: used, provider_id: r.providerId, school_id: msg.school_id, sms_id: msg.id },
        });
        await event(tx, msg, "sent", now, used, null);
        return "sent" as const;
      } catch (e) {
        const attempts = msg.attempts + 1;
        const error = String((e as Error).message).slice(0, 200);
        const permanent = e instanceof SmsSendError && e.permanent;
        const again = permanent ? null : retryAt(attempts, now);
        await tx.smsMessages.update({
          where: { id: msg.id },
          data: { attempts, last_error: error, status: again ? "queued" : "failed" },
        });
        if (again) return { retryAt: again };
        await event(tx, msg, "failed", now, provider.name, error.slice(0, 120));
        return "failed" as const;
      }
    });
  } catch (e) {
    if (e instanceof FeatureOffError) {
      await inSchool(db, data.schoolId, null, async (tx) => {
        const n = await tx.smsMessages.updateMany({
          where: { id: data.smsId, status: "queued" },
          data: { status: "cancelled", cancel_reason: "feature_off" },
        });
        if (n.count)
          await event(
            tx,
            { school_id: data.schoolId, id: data.smsId },
            "cancelled",
            now,
            null,
            "feature_off",
          );
      });
      return "cancelled";
    }
    throw e;
  }
}
