// SMS to parents (spec 13.1: COM-01..08). Absence SMS are queued by attendance (ATT-07);
// announcements are written and sent here after a preview of recipients, parts and cost.
import { smsParts } from "@educore/sms";
import {
  announcementCreateSchema,
  announcementPreviewSchema,
  uuidv7,
  type AnnouncementAudience,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { withIdempotency } from "../../http/idempotency.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { QUEUES } from "../../jobs/queue.js";

/** COM-01: the school's price per SMS part, in US cents, set under Settings (0 = not set). */
const PRICE_KEY = "sms_price_per_part_minor";

function pricePerPart(ctx: RequestCtx): number {
  const v = Number(ctx.school!.settings[PRICE_KEY] ?? 0);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}

/**
 * The phones an announcement would reach: verified guardians of the audience's students who
 * have not opted out, one SMS per phone number even when two parent records share it. Each
 * phone keeps the students it stands for so the portal can show the message only under the
 * children it was about.
 */
async function audiencePhones(
  ctx: RequestCtx,
  audience: AnnouncementAudience,
): Promise<{ recipients: { phone: string; studentIds: string[] }[]; students: number }> {
  const tx = ctx.tx;
  let studentIds: string[];
  if (audience.kind === "students") {
    const rows = await tx.students.findMany({
      where: { id: { in: audience.studentIds } },
      select: { id: true },
    });
    studentIds = rows.map((r) => r.id);
  } else {
    let sectionIds: string[] | null = null;
    if (audience.kind === "section") {
      const s = await tx.sections.findFirst({
        where: { id: audience.sectionId, archived_at: null },
      });
      if (!s) throw new AppError("VALIDATION_FAILED", { fields: { audience: "Choose a section" } });
      sectionIds = [s.id];
    } else if (audience.kind === "class") {
      const c = await tx.classes.findFirst({
        where: { id: audience.classId, archived_at: null },
      });
      if (!c) throw new AppError("VALIDATION_FAILED", { fields: { audience: "Choose a class" } });
      const secs = await tx.sections.findMany({
        where: { class_id: c.id, archived_at: null },
        select: { id: true },
      });
      sectionIds = secs.map((s) => s.id);
    }
    const year = await tx.academicYears.findFirst({ where: { status: "current" } });
    const enr = await tx.enrollments.findMany({
      where: {
        status: "active",
        ...(year ? { year_id: year.id } : {}),
        ...(sectionIds ? { section_id: { in: sectionIds } } : {}),
      },
      select: { student_id: true },
    });
    studentIds = [...new Set(enr.map((e) => e.student_id))];
  }
  if (!studentIds.length) return { recipients: [], students: 0 };
  const links = await tx.studentGuardians.findMany({
    where: {
      student_id: { in: studentIds },
      revoked_at: null,
      verified_at: { not: null },
    },
    select: { student_id: true, guardian_id: true },
  });
  const guardians = await tx.guardians.findMany({
    where: {
      id: { in: [...new Set(links.map((l) => l.guardian_id))] },
      sms_opt_out: false,
    },
    select: { id: true, phone: true },
  });
  const phoneOf = new Map(guardians.map((g) => [g.id, g.phone]));
  const byPhone = new Map<string, Set<string>>();
  for (const l of links) {
    const phone = phoneOf.get(l.guardian_id);
    if (!phone) continue;
    const set = byPhone.get(phone) ?? new Set<string>();
    set.add(l.student_id);
    byPhone.set(phone, set);
  }
  return {
    recipients: [...byPhone.entries()].map(([phone, s]) => ({ phone, studentIds: [...s] })),
    students: studentIds.length,
  };
}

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
  route({
    method: "post",
    path: "/announcements/preview",
    feature: "sms_announcements",
    permission: "announcement.send",
    body: announcementPreviewSchema,
    summary: "Recipients, parts and cost before sending (COM-01)",
    handler: async (ctx, { body }) => {
      const { recipients, students } = await audiencePhones(ctx, body.audience);
      const parts = smsParts(body.body);
      const price = pricePerPart(ctx);
      return {
        body: {
          data: {
            recipients: recipients.length,
            students,
            parts,
            costMinor: recipients.length * parts * price,
            currency: "USD",
            pricePerPartMinor: price,
          },
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/announcements",
    feature: "sms_announcements",
    permission: "announcement.send",
    body: announcementCreateSchema,
    idempotent: true,
    summary: "Send an announcement after confirm (COM-01, COM-03)",
    handler: (ctx, { body }) =>
      withIdempotency(ctx, "announcements.create", body, async () => {
        const { recipients } = await audiencePhones(ctx, body.audience);
        if (!recipients.length)
          throw new AppError("VALIDATION_FAILED", { details: { reason: "no_recipients" } });
        const parts = smsParts(body.body);
        const costMinor = recipients.length * parts * pricePerPart(ctx);
        const id = uuidv7();
        const now = ctx.services.now();
        await ctx.tx.announcements.create({
          data: {
            id,
            school_id: ctx.school!.id,
            audience: body.audience,
            body: body.body,
            segments: parts,
            recipient_count: recipients.length,
            estimated_cost_minor: BigInt(costMinor),
            sent_by: ctx.user!.id,
            confirmed_at: now,
            created_by: ctx.user!.id,
          },
        });
        let queued = 0;
        for (const r of recipients) {
          const smsId = uuidv7();
          const dedupe = `announcement:${id}:${r.phone}`;
          // One student on this phone: the portal shows the message under that child only.
          // Several: it stays unassigned and the portal matches it by the guardian's phone.
          const studentId = r.studentIds.length === 1 ? r.studentIds[0]! : null;
          const inserted = await ctx.tx.$executeRaw`
            INSERT INTO sms_messages (id, school_id, to_phone, body, kind, dedupe_key, status, announcement_id, student_id)
            VALUES (${smsId}::uuid, ${ctx.school!.id}::uuid, ${r.phone}, ${body.body}, 'announcement', ${dedupe}, 'queued', ${id}::uuid, ${studentId}::uuid)
            ON CONFLICT (school_id, dedupe_key) DO NOTHING`;
          if (inserted > 0) {
            queued++;
            await ctx.services.jobs.send(
              ctx.tx,
              QUEUES.smsSend,
              { schoolId: ctx.school!.id, smsId },
              { singletonKey: dedupe },
            );
          }
        }
        await audit(ctx, {
          action: "announcement.send",
          targetType: "announcement",
          targetId: id,
          diff: {
            audience: body.audience,
            recipients: recipients.length,
            parts,
            costMinor,
          },
        });
        return {
          status: 201,
          body: {
            data: {
              id,
              recipients: recipients.length,
              queued,
              parts,
              costMinor,
              currency: "USD",
            },
          },
        };
      }),
  }),
  route({
    method: "get",
    path: "/announcements",
    feature: "sms_announcements",
    permission: "announcement.send",
    summary: "Announcements sent, with how their SMS are doing (COM-01, COM-02)",
    handler: async (ctx) => {
      const rows = await ctx.tx.announcements.findMany({
        orderBy: { created_at: "desc" },
        take: 50,
      });
      const ids = rows.map((r) => r.id);
      const counts = ids.length
        ? await ctx.tx.smsMessages.groupBy({
            by: ["announcement_id", "status"],
            where: { announcement_id: { in: ids } },
            _count: { _all: true },
          })
        : [];
      const delivery = (id: string) => {
        const d: Record<string, number> = {};
        for (const c of counts) if (c.announcement_id === id) d[c.status] = c._count._all;
        return d;
      };
      const names = await ctx.tx.users.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.sent_by))] } },
        select: { id: true, full_name: true },
      });
      const nameOf = new Map(names.map((u) => [u.id, u.full_name]));
      return {
        body: {
          data: rows.map((a) => ({
            id: a.id,
            audience: a.audience,
            body: a.body,
            segments: a.segments,
            recipientCount: a.recipient_count,
            costMinor: Number(a.estimated_cost_minor),
            sentBy: a.sent_by,
            sentByName: nameOf.get(a.sent_by) ?? null,
            confirmedAt: a.confirmed_at,
            createdAt: a.created_at,
            delivery: delivery(a.id),
          })),
        },
      };
    },
  }),
];
