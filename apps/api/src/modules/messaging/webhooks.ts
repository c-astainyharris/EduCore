// SMS delivery reports from providers (spec 13.1, COM-02; D66).
//   POST /api/v1/webhooks/sms/orange/:token   JSON, secret token in the path (Orange does not sign)
//   POST /api/v1/webhooks/sms/twilio          form fields, checked with X-Twilio-Signature
// A provider gives only its own message id. The id is looked up in sms_provider_refs (ids only,
// outside row-level security) to find the school; the update itself runs inside that school.
// Answers carry nothing about the message, and logs carry ids only.
import { timingSafeEqual } from "node:crypto";
import express, { type Request, type Response, type Router } from "express";
import { withTenant, type PrismaClient } from "@educore/db";
import { uuidv7 } from "@educore/shared";
import {
  parseOrangeReport,
  parseTwilioReport,
  verifyTwilioSignature,
  type DeliveryReport,
} from "@educore/sms";
import type { Services } from "../../services.js";

export type ApplyResult = "delivered" | "failed" | "noted" | "unchanged" | "unknown";

/** Applies one report: delivered and failed change the message; anything else is added to its history. */
export async function applyDeliveryReport(
  db: PrismaClient,
  r: DeliveryReport,
  now: Date,
): Promise<ApplyResult> {
  const ref = await db.smsProviderRefs.findUnique({
    where: { provider_provider_id: { provider: r.provider, provider_id: r.providerId } },
  });
  if (!ref) return "unknown";
  return withTenant(db, { userId: null, schoolId: ref.school_id }, async (tx) => {
    const rows = await tx.$queryRaw<{ status: string }[]>`
      SELECT status::text AS status FROM sms_messages WHERE id = ${ref.sms_id}::uuid FOR UPDATE`;
    const status = rows[0]?.status;
    if (!status) return "unknown" as const;
    // Providers repeat reports; the same word twice is kept once.
    const seen = await tx.smsMessageEvents.findFirst({
      where: { sms_id: ref.sms_id, provider: r.provider, detail: r.detail },
    });
    if (seen) return "unchanged" as const;
    let next: "delivered" | "failed" | null = null;
    // delivered wins over everything: Orange says a message reported impossible can still arrive.
    if (r.outcome === "delivered" && status !== "delivered" && status !== "cancelled") next = "delivered";
    if (r.outcome === "failed" && status === "sent") next = "failed";
    if (status === "delivered" && r.outcome !== "delivered") return "unchanged" as const;
    if (next)
      await tx.smsMessages.update({
        where: { id: ref.sms_id },
        data:
          next === "delivered"
            ? { status: "delivered", delivered_at: now }
            : { status: "failed", last_error: `${r.provider}: ${r.detail}` },
      });
    await tx.smsMessageEvents.create({
      data: {
        id: uuidv7(),
        school_id: ref.school_id,
        sms_id: ref.sms_id,
        status: next ?? (status === "queued" ? "sent" : (status as "sent" | "failed")),
        provider: r.provider,
        detail: r.detail,
        at: now,
      },
    });
    return next ?? ("noted" as const);
  });
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function smsWebhooks(services: Services): Router {
  const { env, db, log } = services;
  const r = express.Router();

  const finish = async (res: Response, report: DeliveryReport | null) => {
    if (!report) return void res.status(400).json({ ok: false });
    try {
      const result = await applyDeliveryReport(db, report, services.now());
      log.info({ provider: report.provider, providerId: report.providerId, result }, "sms delivery report");
      // 200 even for an id we do not know, so the provider does not keep sending it.
      res.status(200).json({ ok: true });
    } catch (e) {
      log.error({ err: e, provider: report.provider }, "sms delivery report failed");
      res.status(500).json({ ok: false }); // the provider will send it again
    }
  };

  r.post("/orange/:token", express.json({ limit: "64kb" }), async (req: Request, res: Response) => {
    const want = env.SMS_WEBHOOK_TOKEN;
    if (!want || !sameSecret(String(req.params.token), want)) return void res.status(404).json({ ok: false });
    await finish(res, parseOrangeReport(req.body));
  });

  r.post(
    "/twilio",
    express.urlencoded({ extended: false, limit: "64kb" }),
    async (req: Request, res: Response) => {
      const token = env.TWILIO_AUTH_TOKEN;
      if (!token || !env.PUBLIC_API_URL) return void res.status(404).json({ ok: false });
      // Twilio signs the URL it called: the public address plus the path and query.
      const url = `${env.PUBLIC_API_URL.replace(/\/$/, "")}${req.originalUrl}`;
      const params = Object.fromEntries(
        Object.entries((req.body ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
      );
      if (!verifyTwilioSignature(token, url, params, req.header("x-twilio-signature")))
        return void res.status(403).json({ ok: false });
      await finish(res, parseTwilioReport(params));
    },
  );

  return r;
}
