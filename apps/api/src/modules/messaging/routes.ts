// SMS to parents (spec 13.1: COM-01..08). Absence SMS are queued by attendance (ATT-07).
import { smsParts } from "@educore/sms";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, planned, type RouteDef } from "../../http/registry.js";

export const messagingRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/sms-messages",
    feature: "sms_announcements",
    permission: "announcement.send",
    summary: "Delivery list of recent SMS (COM-02)",
    handler: async (ctx) => {
      const rows = await ctx.tx.smsMessages.findMany({ orderBy: { created_at: "desc" }, take: 100 });
      return {
        body: {
          data: rows.map((m) => ({
            id: m.id,
            kind: m.kind,
            status: m.status,
            toPhone: m.to_phone.replace(/\d(?=\d{3})/g, "•"),
            createdAt: m.created_at,
            sentAt: m.sent_at,
            deliveredAt: m.delivered_at,
          })),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/sms-messages/:id",
    feature: "sms_announcements",
    permission: "announcement.send",
    summary: "One SMS and every state it went through, with the provider's words (COM-02, D66)",
    handler: async (ctx, { params }) => {
      const m = await ctx.tx.smsMessages.findUnique({ where: { id: idParam(params) } });
      if (!m) throw new AppError("NOT_FOUND");
      const events = await ctx.tx.smsMessageEvents.findMany({
        where: { sms_id: m.id },
        orderBy: [{ at: "asc" }, { id: "asc" }],
      });
      return {
        body: {
          id: m.id,
          kind: m.kind,
          status: m.status,
          toPhone: m.to_phone.replace(/\d(?=\d{3})/g, "•"),
          parts: smsParts(m.body),
          attempts: m.attempts,
          provider: m.provider,
          lastError: m.last_error,
          // The queued moment is when the message was made; every later state is in the history.
          history: [
            { status: "queued", at: m.created_at, provider: null, detail: null },
            ...events.map((e) => ({ status: e.status, at: e.at, provider: e.provider, detail: e.detail })),
          ],
        },
      };
    },
  }),
  planned(
    "post",
    "/announcements/preview",
    "sms_announcements",
    "announcement.send",
    "Recipients, parts and cost before sending (COM-01)",
  ),
  planned(
    "post",
    "/announcements",
    "sms_announcements",
    "announcement.send",
    "Send an announcement after confirm (COM-01, COM-03)",
  ),
];
