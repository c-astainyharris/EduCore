// Parent page and student page (spec 13.6, PRT-01..12; D52). Read-only in release 1.
import { isUsable, hasPermission, totalsByCurrency } from "@educore/shared";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { planned, route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { viewableStudentIds } from "./access.js";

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
          })),
        },
      };
    },
  }),
  planned(
    "get",
    "/portal/students/:id/report-cards",
    "portal",
    "portal.report_cards.read",
    "Released report cards (13.6.2)",
  ),
  planned(
    "get",
    "/portal/report-cards/:id/pdf",
    "portal",
    "portal.report_cards.read",
    "Download a report card, logged (PRT-09)",
  ),
  planned(
    "get",
    "/portal/receipts/:id/pdf",
    "portal",
    "portal.fees.read",
    "Download a receipt, logged (PRT-09)",
  ),
  planned(
    "get",
    "/portal/students/:id/messages",
    "portal",
    "portal.messages.read",
    "School messages, last 90 days (13.6.2)",
  ),
  planned(
    "post",
    "/portal/sign-out-everywhere",
    "portal",
    "portal.account",
    "Sign out on all devices (PRT-08)",
  ),
  planned("get", "/portal-accounts", "core", "portal.manage", "Parent and student account status (13.6.3)"),
  planned(
    "post",
    "/guardian-links/:id/portal-invite",
    "parent_portal",
    "portal.manage",
    "Invite one parent by SMS (PRT-01)",
  ),
  planned(
    "post",
    "/sections/:id/parent-invites",
    "parent_portal",
    "portal.manage",
    "Invite all parents of a section (PRT-01)",
  ),
  planned(
    "post",
    "/students/:id/student-sign-in",
    "student_portal",
    "portal.manage",
    "Print a student's sign-in slip (PRT-03, PRT-04)",
  ),
  planned(
    "post",
    "/sections/:id/student-sign-in",
    "student_portal",
    "portal.manage",
    "Print slips for a whole section (PRT-03)",
  ),
  planned(
    "post",
    "/student-guardians/:id/portal-access",
    "parent_portal",
    "portal.manage",
    "Hide or show a child to one parent (PRT-06)",
  ),
  planned(
    "post",
    "/portal-accounts/:userId/disable",
    "core",
    "portal.manage",
    "Disable a parent or student account",
  ),
];
