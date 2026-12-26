// Parent page and student page (spec 13.6, PRT-01..12; D52). Read-only in release 1.
import { isUsable, hasPermission, totalsByCurrency } from "@educore/shared";
import { z } from "zod";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { viewableStudentIds } from "./access.js";
import { portalAccountRoutes } from "./accounts.js";
import { linkResult, receiptLink, reportCardLink } from "../files/links.js";
import { cardForPrint, termName } from "../grades/reportCards.js";
import { uuidv7 } from "@educore/shared";

async function visible(ctx: RequestCtx): Promise<string[]> {
  return viewableStudentIds(ctx.tx, ctx.user!.id, ctx.portalRole!, ctx.services.now());
}

async function oneStudent(ctx: RequestCtx, params: Record<string, string>) {
  const id = idParam(params);
  if (!(await visible(ctx)).includes(id)) throw new AppError("NOT_FOUND");
  return id;
}

async function classLabel(ctx: RequestCtx, studentId: string) {
  const enr = await ctx.tx.enrollments.findFirst({
    where: { student_id: studentId, status: "active" },
    orderBy: { starts_on: "desc" },
  });
  if (!enr) return null;
  const s = await ctx.tx.sections.findUnique({ where: { id: enr.section_id } });
  const c = s && (await ctx.tx.classes.findUnique({ where: { id: s.class_id } }));
  return c ? c.name : null;
}

export const portalRoutes: RouteDef[] = [
  ...portalAccountRoutes,
  route({
    method: "get",
    path: "/portal/students/:id/charts",
    feature: "portal",
    permission: "portal.student.read",
    query: z
      .object({
        days: z.coerce.number().int().min(7).max(365).optional().default(90),
      })
      .strict(),
    summary: "Linked student attendance and released subject-performance charts",
    handler: async (ctx, { params, query }) => {
      const id = await oneStudent(ctx, params);
      const now = ctx.services.now();
      const from = new Date(now);
      from.setUTCDate(from.getUTCDate() - query.days);
      let attendance: { date: string; present: number; absent: number; late: number; excused: number }[] | null = null;
      if (isUsable(ctx.features, "attendance") && hasPermission(ctx.perms, "portal.attendance.read")) {
        const rows = await ctx.tx.$queryRaw<{ date: Date; status: string }[]>`
          SELECT a.date, r.status::text FROM attendance_records r
          JOIN attendance_sessions a ON a.id = r.session_id
          WHERE r.student_id = ${id}::uuid
            AND a.date >= ${from.toISOString().slice(0, 10)}::date
            AND a.date <= ${now.toISOString().slice(0, 10)}::date
          ORDER BY a.date`;
        const byDate = new Map<string, { present: number; absent: number; late: number; excused: number }>();
        for (const row of rows) {
          const date = isoDay(row.date);
          const bucket = byDate.get(date) ?? { present: 0, absent: 0, late: 0, excused: 0 };
          if (row.status === "present") bucket.present++;
          else if (row.status === "absent") bucket.absent++;
          else if (row.status === "late") bucket.late++;
          else if (row.status === "excused") bucket.excused++;
          byDate.set(date, bucket);
        }
        attendance = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, counts]) => ({ date, ...counts }));
      }

      let performance: { label: string; average: number; count: number }[] | null = null;
      if (isUsable(ctx.features, "grades") && hasPermission(ctx.perms, "portal.results.read")) {
        const delayHours = Number(ctx.school!.settings.portal_release_delay_hours ?? 0);
        const visibleBefore = new Date(now.getTime() - delayHours * 3600_000);
        const rows = await ctx.tx.$queryRaw<{ subject: string; display: number | null; value: number | null }[]>`
          SELECT sub.name AS subject, r.display, r.value
          FROM student_results r
          JOIN subjects sub ON sub.id = r.subject_id
          WHERE r.student_id = ${id}::uuid
            AND r.scope = 'period'
            AND EXISTS (
              SELECT 1 FROM gradesheets g
              WHERE g.subject_id = r.subject_id
                AND g.period_id = r.scope_id
                AND g.status = 'released'
                AND g.released_at <= ${visibleBefore}
            )`;
        const map = new Map<string, { sum: number; count: number }>();
        for (const row of rows) {
          const score = row.display ?? (row.value === null ? null : Number(row.value));
          if (score === null) continue;
          const bucket = map.get(row.subject) ?? { sum: 0, count: 0 };
          bucket.sum += score;
          bucket.count++;
          map.set(row.subject, bucket);
        }
        performance = [...map.entries()]
          .map(([label, value]) => ({ label, average: Math.round((value.sum / value.count) * 10) / 10, count: value.count }))
          .sort((a, b) => b.average - a.average);
      }
      return { body: { attendance, performance } };
    },
  }),
  route({
    method: "get",
    path: "/portal/students",
    feature: "portal",
    permission: "portal.student.read",
    summary: "My children (parent) or myself (student), with today's summary (PRT-11)",
    handler: async (ctx) => {
      const ids = await visible(ctx);
      const students = await ctx.tx.students.findMany({
        where: { id: { in: ids } },
        orderBy: { first_name: "asc" },
      });
      const today = isoDay(ctx.services.now());
      const out = [];
      for (const s of students) {
        const rec = isUsable(ctx.features, "attendance")
          ? await ctx.tx.$queryRaw<
              { status: string }[]
            >`SELECT r.status::text FROM attendance_records r JOIN attendance_sessions a ON a.id = r.session_id WHERE r.student_id = ${s.id}::uuid AND a.date = ${today}::date LIMIT 1`
          : [];
        const showFees =
          isUsable(ctx.features, "fees") &&
          (ctx.portalRole === "parent" || ctx.school!.settings.students_see_fees === true);
        const owed = showFees
          ? totalsByCurrency(
              (
                await ctx.tx.invoices.findMany({
                  where: { student_id: s.id, status: { in: ["issued", "partly_paid"] } },
                })
              ).map((i) => ({ currency: i.currency, amountMinor: Number(i.balance_minor) })),
            )
          : null;
        out.push({
          id: s.id,
          firstName: s.first_name,
          lastName: s.last_name,
          classLabel: await classLabel(ctx, s.id),
          todayAttendance: rec[0]?.status ?? null,
          owed,
        });
      }
      return { body: { data: out } };
    },
  }),
  route({
    method: "get",
    path: "/portal/students/:id/attendance",
    feature: "portal",
    permission: "portal.attendance.read",
    summary: "Each school day's status this year (13.6.2)",
    handler: async (ctx, { params }) => {
      if (!isUsable(ctx.features, "attendance"))
        throw new AppError("FEATURE_OFF", { details: { feature: "attendance" } });
      const id = await oneStudent(ctx, params);
      const rows = await ctx.tx.$queryRaw<{ date: Date; status: string }[]>`
        SELECT a.date, r.status::text FROM attendance_records r JOIN attendance_sessions a ON a.id = r.session_id
        WHERE r.student_id = ${id}::uuid ORDER BY a.date DESC LIMIT 200`;
      return { body: { data: rows.map((r) => ({ date: isoDay(r.date), status: r.status })) } };
    },
  }),
  route({
    method: "get",
    path: "/portal/students/:id/results",
    feature: "portal",
    permission: "portal.results.read",
    summary: "Released grades only, after the release delay (13.6.2, PRT-12, T25)",
    handler: async (ctx, { params }) => {
      if (!isUsable(ctx.features, "grades"))
        throw new AppError("FEATURE_OFF", { details: { feature: "grades" } });
      const id = await oneStudent(ctx, params);
      const delayHours = Number(ctx.school!.settings.portal_release_delay_hours ?? 0);
      const visibleBefore = new Date(ctx.services.now().getTime() - delayHours * 3600_000);
      // Only results whose gradesheet is released (and past the delay) are shown.
      const rows = await ctx.tx.$queryRaw<
        { subject: string; period: string; display: number | null; grade: string | null }[]
      >`
        SELECT sub.name AS subject, mp.name AS period, r.display, r.grade
        FROM student_results r
        JOIN subjects sub ON sub.id = r.subject_id
        JOIN marking_periods mp ON mp.id = r.scope_id
        WHERE r.student_id = ${id}::uuid AND r.scope = 'period'
          AND EXISTS (SELECT 1 FROM gradesheets g WHERE g.subject_id = r.subject_id AND g.period_id = r.scope_id
                      AND g.status = 'released' AND g.released_at <= ${visibleBefore}
                      AND g.section_id IN (SELECT section_id FROM enrollments e WHERE e.student_id = r.student_id))
        ORDER BY mp.starts_on, sub.name`;
      return { body: { data: rows } };
    },
  }),
  route({
    method: "get",
    path: "/portal/students/:id/statement",
    feature: "portal",
    permission: "portal.fees.read",
    summary: "Bills, payments and balance per currency (13.6.2)",
    handler: async (ctx, { params }) => {
      if (!isUsable(ctx.features, "fees"))
        throw new AppError("FEATURE_OFF", { details: { feature: "fees" } });
      if (ctx.portalRole === "student" && ctx.school!.settings.students_see_fees !== true)
        throw new AppError("FORBIDDEN");
      if (!hasPermission(ctx.perms, "portal.fees.read")) throw new AppError("FORBIDDEN");
      const id = await oneStudent(ctx, params);
      const bills = await ctx.tx.invoices.findMany({
        where: { student_id: id, status: { not: "void" } },
        orderBy: { issued_on: "asc" },
      });
      const payments = await ctx.tx.payments.findMany({
        where: { student_id: id },
        orderBy: { received_on: "asc" },
      });
      const receipts = await ctx.tx.receipts.findMany({
        where: { payment_id: { in: payments.map((p) => p.id) } },
      });
      return {
        body: {
          owed: totalsByCurrency(
            bills.map((b) => ({ currency: b.currency, amountMinor: Number(b.balance_minor) })),
          ),
          bills: bills.map((b) => ({
            number: b.number,
            currency: b.currency,
            totalMinor: Number(b.total_minor),
            balanceMinor: Number(b.balance_minor),
            dueOn: isoDay(b.due_on),
            status: b.status,
          })),
          payments: payments.map((p) => ({
            currency: p.currency,
            amountMinor: Number(p.amount_minor),
            receivedOn: isoDay(p.received_on),
            status: p.status,
            receiptId: receipts.find((r) => r.payment_id === p.id)?.id ?? null,
            receiptNumber: receipts.find((r) => r.payment_id === p.id)?.number ?? null,
          })),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/portal/students/:id/report-cards",
    feature: "portal",
    permission: "portal.report_cards.read",
    summary:
      "The student's report cards: made by the system once all grades for a term are released (13.6.2, D59)",
    handler: async (ctx, { params }) => {
      if (!isUsable(ctx.features, "report_cards"))
        throw new AppError("FEATURE_OFF", { details: { feature: "report_cards" } });
      const id = await oneStudent(ctx, params);
      const cards = await ctx.tx.reportCards.findMany({
        where: { student_id: id, visible_from: { lte: ctx.services.now() } },
        orderBy: [{ released_at: "desc" }, { version: "desc" }],
      });
      // Latest version of each term only; older versions stay with the school.
      const latest = cards.filter(
        (c, i) => cards.findIndex((x) => x.scope === c.scope && x.scope_id === c.scope_id) === i,
      );
      const data = [];
      for (const c of latest)
        data.push({
          id: c.id,
          term: await termName(ctx, { scope: c.scope, scopeId: c.scope_id }),
          scope: c.scope,
          reference: c.reference,
          version: c.version,
          issuedOn: isoDay(c.released_at),
        });
      return { body: { data } };
    },
  }),
  route({
    method: "get",
    path: "/portal/report-cards/:id",
    feature: "portal",
    permission: "portal.report_cards.read",
    summary: "One report card for printing at home; every opening is logged (PRT-09)",
    handler: async (ctx, { params }) => {
      if (!isUsable(ctx.features, "report_cards"))
        throw new AppError("FEATURE_OFF", { details: { feature: "report_cards" } });
      const { card, snapshot } = await cardForPrint(ctx, idParam(params));
      const allowed = await visible(ctx);
      if (!allowed.includes(card.student_id) || card.visible_from > ctx.services.now())
        throw new AppError("NOT_FOUND");
      await ctx.tx.portalDownloadLogs.create({
        data: {
          id: uuidv7(),
          school_id: ctx.school!.id,
          user_id: ctx.user!.id,
          student_id: card.student_id,
          document_kind: "report_card",
          document_id: card.id,
          created_by: ctx.user!.id,
        },
      });
      return { body: { snapshot } };
    },
  }),
  route({
    method: "get",
    path: "/portal/receipts/:id/pdf",
    feature: "portal",
    permission: "portal.fees.read",
    summary: "A 5-minute download link for a receipt of the parent's own child; logged (PRT-09, D67)",
    handler: async (ctx, { params }) => {
      if (!isUsable(ctx.features, "fees"))
        throw new AppError("FEATURE_OFF", { details: { feature: "fees" } });
      const id = idParam(params);
      const link = await receiptLink(ctx, id, await visible(ctx));
      const r = await ctx.tx.receipts.findUniqueOrThrow({ where: { id } });
      const p = await ctx.tx.payments.findUniqueOrThrow({
        where: { id: r.payment_id },
        select: { student_id: true },
      });
      await ctx.tx.portalDownloadLogs.create({
        data: {
          id: uuidv7(),
          school_id: ctx.school!.id,
          user_id: ctx.user!.id,
          student_id: p.student_id,
          document_kind: "receipt",
          document_id: r.id,
          created_by: ctx.user!.id,
        },
      });
      return linkResult(link);
    },
  }),
  route({
    method: "get",
    path: "/portal/report-cards/:id/pdf",
    feature: "portal",
    permission: "portal.report_cards.read",
    summary: "A 5-minute download link for the child's report card PDF; logged (PRT-09, D59, D67)",
    handler: async (ctx, { params }) => {
      if (!isUsable(ctx.features, "report_cards"))
        throw new AppError("FEATURE_OFF", { details: { feature: "report_cards" } });
      const card = await ctx.tx.reportCards.findUnique({ where: { id: idParam(params) } });
      const allowed = await visible(ctx);
      if (!card || !allowed.includes(card.student_id) || card.visible_from > ctx.services.now())
        throw new AppError("NOT_FOUND");
      const link = await reportCardLink(ctx, card.id);
      await ctx.tx.portalDownloadLogs.create({
        data: {
          id: uuidv7(),
          school_id: ctx.school!.id,
          user_id: ctx.user!.id,
          student_id: card.student_id,
          document_kind: "report_card_pdf",
          document_id: card.id,
          created_by: ctx.user!.id,
        },
      });
      return linkResult(link);
    },
  }),
  route({
    method: "get",
    path: "/portal/students/:id/messages",
    feature: "portal",
    permission: "portal.messages.read",
    summary: "School messages for this student, last 90 days (13.6.2)",
    handler: async (ctx, { params }) => {
      const id = await oneStudent(ctx, params);
      const since = new Date(ctx.services.now().getTime() - 90 * 86_400_000);
      // Messages about the student itself (absence SMS and announcements sent to one child)
      // plus announcements that reached this guardian's phone for several of their children.
      const links = await ctx.tx.studentGuardians.findMany({
        where: { student_id: id, revoked_at: null, verified_at: { not: null } },
        select: { guardian_id: true },
      });
      const guardians = links.length
        ? await ctx.tx.guardians.findMany({
            where: { id: { in: links.map((l) => l.guardian_id) } },
            select: { phone: true },
          })
        : [];
      const phones = guardians.map((g) => g.phone);
      const rows = await ctx.tx.smsMessages.findMany({
        where: {
          created_at: { gte: since },
          OR: [
            { student_id: id },
            ...(phones.length
              ? [
                  {
                    announcement_id: { not: null },
                    student_id: null,
                    to_phone: { in: phones },
                  },
                ]
              : []),
          ],
        },
        orderBy: { created_at: "desc" },
        take: 100,
        select: {
          id: true,
          kind: true,
          body: true,
          status: true,
          created_at: true,
          sent_at: true,
        },
      });
      return {
        body: {
          data: rows.map((m) => ({
            id: m.id,
            kind: m.kind,
            body: m.body,
            status: m.status,
            at: m.sent_at ?? m.created_at,
          })),
        },
      };
    },
  }),
];
