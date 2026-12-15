// SMS to parents (spec 13.1: COM-01..08). Absence SMS are queued by attendance (ATT-07).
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
          })),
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
