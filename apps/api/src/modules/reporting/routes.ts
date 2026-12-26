// Overview cards (spec 13.2) and reports. Cards are filtered by permission and features.
import { hasPermission, isUsable, t, totalsByCurrency, uuid } from "@educore/shared";
import { z } from "zod";
import { countStatuses } from "@educore/calc";
import { AppError } from "../../http/errors.js";
import { isoDay } from "../../http/params.js";
import { planned, route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { tableDownload, type Table } from "../../http/tableExport.js";
import { sectionLabels, studentScope, teacherSectionIds } from "../students/routes.js";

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
  route({
    method: "get",
    path: "/reports/class-list",
    feature: "core",
    permission: "student.read",
    query: z
      .object({
        sectionId: uuid.optional(),
        classId: uuid.optional(),
        format: z.enum(["json", "csv", "xlsx"]).default("json"),
      })
      .strict(),
    summary:
      "Class list of one section or a whole class: names, admission numbers, sex, primary guardian; Excel or CSV (REP)",
    handler: async (ctx, { query }) => {
      const access = await studentScope(ctx);
      // The Finance Officer's billing view does not include a class list.
      if (access.scope === "billing") throw new AppError("FORBIDDEN");
      if (!!query.sectionId === !!query.classId)
        throw new AppError("VALIDATION_FAILED", {
          fields: { sectionId: "Choose a section or a class" },
        });
      const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      let sectionIds: string[];
      let title: string;
      if (query.sectionId) {
        const s = await ctx.tx.sections.findFirst({
          where: { id: query.sectionId, archived_at: null },
        });
        if (!s) throw new AppError("NOT_FOUND");
        sectionIds = [s.id];
        title = `Class list · ${(await sectionLabels(ctx.tx, [s.id])).get(s.id) ?? s.name}`;
      } else {
        const c = await ctx.tx.classes.findFirst({
          where: { id: query.classId, archived_at: null },
        });
        if (!c) throw new AppError("NOT_FOUND");
        const secs = await ctx.tx.sections.findMany({
          where: { class_id: c.id, archived_at: null },
          orderBy: { name: "asc" },
        });
        sectionIds = secs.map((s) => s.id);
        title = `Class list · ${c.name}`;
      }
      // Teachers get only the sections assigned to them (T3).
      if (access.scope === "own")
        sectionIds = sectionIds.filter((id) => access.sectionIds!.includes(id));
      const labels = await sectionLabels(ctx.tx, sectionIds);

      const enr = year
        ? await ctx.tx.enrollments.findMany({
            where: { year_id: year.id, section_id: { in: sectionIds }, status: "active" },
          })
        : [];
      const students = await ctx.tx.students.findMany({
        where: { id: { in: [...new Set(enr.map((e) => e.student_id))] } },
      });
      const byId = new Map(students.map((s) => [s.id, s]));
      const links = await ctx.tx.studentGuardians.findMany({
        where: { student_id: { in: students.map((s) => s.id) }, revoked_at: null },
      });
      const guardians = await ctx.tx.guardians.findMany({
        where: { id: { in: [...new Set(links.map((l) => l.guardian_id))] } },
      });
      const guardianById = new Map(guardians.map((g) => [g.id, g]));
      // Primary and confirmed guardians first, so the contact shown is the right one.
      const rank = (l: (typeof links)[number]) => (l.is_primary ? 2 : 0) + (l.verified_at ? 1 : 0);
      const contact = new Map<string, { name: string; phone: string }>();
      for (const l of [...links].sort((a, b) => rank(b) - rank(a))) {
        if (contact.has(l.student_id)) continue;
        const g = guardianById.get(l.guardian_id);
        if (g) contact.set(l.student_id, { name: g.full_name, phone: g.phone });
      }

      const rows = [...enr]
        .sort((a, b) => {
          const sa = labels.get(a.section_id) ?? "";
          const sb = labels.get(b.section_id) ?? "";
          if (sa !== sb) return sa.localeCompare(sb);
          const x = byId.get(a.student_id)!;
          const y = byId.get(b.student_id)!;
          return `${x.last_name} ${x.first_name}`.localeCompare(`${y.last_name} ${y.first_name}`);
        })
        .map((e, i) => {
          const s = byId.get(e.student_id)!;
          const c = contact.get(s.id);
          return {
            no: i + 1,
            section: labels.get(e.section_id) ?? "",
            admissionNumber: s.admission_number,
            name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" "),
            sex: s.sex === "female" ? t("form.sexFemale") : t("form.sexMale"),
            guardian: c?.name ?? "",
            phone: c?.phone ?? "",
          };
        });

      if (query.format === "json")
        return {
          body: { data: { title, year: year?.name ?? null, count: rows.length, rows } },
        };
      const table: Table = {
        title,
        subtitle: [year?.name, t("reports.students", { n: rows.length })].filter(Boolean).join(" · "),
        header: [
          t("reports.colNo"),
          t("reports.colAdmission"),
          t("reports.colName"),
          t("reports.colSex"),
          t("reports.colGuardian"),
          t("reports.colPhone"),
        ],
        rows: rows.map((r) => [r.no, r.admissionNumber, r.name, r.sex, r.guardian, r.phone]),
      };
      const slug = title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
      return tableDownload(ctx, table, query.format, "reports.class_list", slug || "class-list");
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
