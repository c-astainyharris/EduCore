// Overview cards (spec 13.2) and reports. Cards are filtered by permission and features.
import { hasPermission, isUsable, totalsByCurrency } from "@educore/shared";
import { countStatuses } from "@educore/calc";
import { AppError } from "../../http/errors.js";
import { isoDay } from "../../http/params.js";
import { planned, route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { teacherSectionIds } from "../students/routes.js";

type Card = (ctx: RequestCtx) => Promise<unknown>;

const CARDS: Record<string, { allowed: (ctx: RequestCtx) => boolean; load: Card }> = {
  students: {
    allowed: (ctx) => hasPermission(ctx.perms, "student.read", "all"),
    load: async (ctx) => {
      const rows = await ctx.tx.$queryRaw<{ level: string; n: bigint }[]>`
        SELECT l.name AS level, count(*)::bigint AS n FROM enrollments e
        JOIN sections s ON s.id = e.section_id JOIN classes c ON c.id = s.class_id JOIN levels l ON l.id = c.level_id
        WHERE e.status = 'active' GROUP BY l.name, l.sequence ORDER BY l.sequence`;
      return {
        total: rows.reduce((s, r) => s + Number(r.n), 0),
        byLevel: rows.map((r) => ({ level: r.level, count: Number(r.n) })),
      };
    },
  },
  todayAttendance: {
    allowed: (ctx) =>
      isUsable(ctx.features, "attendance") && hasPermission(ctx.perms, "attendance.mark", "all"),
    load: async (ctx) => {
      const today = isoDay(ctx.services.now());
      const rec = await ctx.tx.$queryRaw<
        { status: string }[]
      >`SELECT r.status::text FROM attendance_records r JOIN attendance_sessions a ON a.id = r.session_id WHERE a.date = ${today}::date`;
      const sections = await ctx.tx.sections.count({ where: { archived_at: null } });
      const taken = await ctx.tx.attendanceSessions.count({
        where: { date: new Date(`${today}T00:00:00Z`) },
      });
      return {
        date: today,
        counts: countStatuses(rec.map((r) => r.status)),
        sectionsWithoutRoll: Math.max(0, sections - taken),
      };
    },
  },
  gradesProgress: {
    allowed: (ctx) => isUsable(ctx.features, "grades") && hasPermission(ctx.perms, "grades.release"),
    load: async (ctx) => {
      const rows = await ctx.tx.gradesheets.groupBy({ by: ["status"], _count: { _all: true } });
      return Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
    },
  },
  moneyCollected: {
    allowed: (ctx) => isUsable(ctx.features, "fees") && hasPermission(ctx.perms, "finance.read"),
    load: async (ctx) => {
      const today = new Date(`${isoDay(ctx.services.now())}T00:00:00Z`);
      const paid = await ctx.tx.payments.findMany({
        where: { received_on: today, status: { not: "reversed" } },
        select: { currency: true, amount_minor: true },
      });
      const unchecked = await ctx.tx.payments.findMany({
        where: { status: "unverified" },
        select: { currency: true, amount_minor: true },
      });
      const owed = await ctx.tx.invoices.findMany({
        where: { status: { in: ["issued", "partly_paid"] } },
        select: { currency: true, balance_minor: true },
      });
      return {
        collectedToday: totalsByCurrency(
          paid.map((p) => ({ currency: p.currency, amountMinor: Number(p.amount_minor) })),
        ),
        waitingToCheck: totalsByCurrency(
          unchecked.map((p) => ({ currency: p.currency, amountMinor: Number(p.amount_minor) })),
        ),
        owed: totalsByCurrency(
          owed.map((i) => ({ currency: i.currency, amountMinor: Number(i.balance_minor) })),
        ),
      };
    },
  },
  waitingApproval: {
    allowed: (ctx) =>
      ["reversal.approve", "grades.release", "correction.approve"].some((p) =>
        hasPermission(ctx.perms, p as never),
      ),
    load: async (ctx) => ({
      paymentCancellations: isUsable(ctx.features, "fees")
        ? await ctx.tx.paymentReversals.count({ where: { status: "requested" } })
        : 0,
      gradesheets: isUsable(ctx.features, "grades")
        ? await ctx.tx.gradesheets.count({ where: { status: "submitted" } })
        : 0,
    }),
  },
  myClasses: {
    allowed: (ctx) =>
      hasPermission(ctx.perms, "attendance.mark", "own") || hasPermission(ctx.perms, "grades.enter", "own"),
    load: async (ctx) => {
      const sectionIds = await teacherSectionIds(ctx.tx, ctx.membership!.id);
      const today = new Date(`${isoDay(ctx.services.now())}T00:00:00Z`);
      const taken = await ctx.tx.attendanceSessions.findMany({
        where: { section_id: { in: sectionIds }, date: today },
        select: { section_id: true },
      });
      const sentBack = isUsable(ctx.features, "grades")
        ? await ctx.tx.gradesheets.count({
            where: { teacher_membership_id: ctx.membership!.id, status: "returned" },
          })
        : 0;
      const drafts = isUsable(ctx.features, "grades")
        ? await ctx.tx.gradesheets.count({
            where: { teacher_membership_id: ctx.membership!.id, status: "draft" },
          })
        : 0;
      return {
        rollsToTake: sectionIds.filter((s) => !taken.some((t) => t.section_id === s)).length,
        gradesheetsSentBack: sentBack,
        gradesheetsDraft: drafts,
      };
    },
  },
};

export const reportingRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/dashboard",
    feature: "core",
    permission: "dashboard.read",
    summary: "Which overview cards this user may see (13.2)",
    handler: async (ctx) => ({ body: { cards: Object.keys(CARDS).filter((k) => CARDS[k]!.allowed(ctx)) } }),
  }),
  route({
    method: "get",
    path: "/dashboard/:card",
    feature: "core",
    permission: "dashboard.read",
    summary: "One overview card; cards load independently (13.2)",
    handler: async (ctx, { params }) => {
      const card = CARDS[params.card ?? ""];
      if (!card || !card.allowed(ctx)) throw new AppError("NOT_FOUND");
      return { body: await card.load(ctx) };
    },
  }),
  planned(
    "post",
    "/exports",
    "core",
    "data.export",
    "Full data export as a ZIP, built by the worker (EXP-01)",
  ),
  planned(
    "get",
    "/exports/:id",
    "core",
    "data.export",
    "Download an export: 24 hours, single use, MFA (EXP-02)",
  ),
];
