// Overview cards (spec 13.2) and reports. Cards are filtered by permission and features.
import { hasPermission, isUsable, t, totalsByCurrency, uuid, uuidv7 } from "@educore/shared";
import { z } from "zod";
import { countStatuses } from "@educore/calc";
import { AppError } from "../../http/errors.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { idParam, isoDay } from "../../http/params.js";
import { tableDownload, type Table } from "../../http/tableExport.js";
import { audit } from "../../audit/audit.js";
import { QUEUES } from "../../jobs/queue.js";
import { fileLink } from "../files/links.js";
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
  staffOverview: {
    allowed: (ctx) => hasPermission(ctx.perms, "user.manage"),
    load: async (ctx) => {
      const active = await ctx.tx.schoolMemberships.count({ where: { status: "active" } });
      const teacherRole = await ctx.tx.roles.findFirst({ where: { code: "teacher" } });
      const teacherLinks = teacherRole
        ? await ctx.tx.membershipRoles.findMany({ where: { role_id: teacherRole.id }, select: { membership_id: true } })
        : [];
      const assignments = await ctx.tx.teacherAssignments.findMany({ select: { membership_id: true } });
      const assigned = new Set(assignments.map((a) => a.membership_id));
      const teacherIds = new Set(teacherLinks.map((r) => r.membership_id));
      return {
        active,
        teachers: teacherIds.size,
        unassignedTeachers: [...teacherIds].filter((id) => !assigned.has(id)).length,
      };
    },
  },
  registrarActivity: {
    allowed: (ctx) =>
      hasPermission(ctx.perms, "admission.manage") ||
      hasPermission(ctx.perms, "enrollment.manage") ||
      hasPermission(ctx.perms, "student.write"),
    load: async (ctx) => {
      const [active, newAdmissions, pending, transferred, incomplete] = await Promise.all([
        ctx.tx.students.count({ where: { status: "active" } }),
        ctx.tx.admissions.count({
          where: { status: "approved", created_at: { gte: new Date(ctx.services.now().getTime() - 30 * 86400000) } },
        }),
        ctx.tx.admissions.count({ where: { status: { in: ["submitted", "incomplete"] } } }),
        ctx.tx.students.count({ where: { status: "transferred" } }),
        ctx.tx.students.count({ where: { status: "active", OR: [{ first_name: "" }, { last_name: "" }] } }),
      ]);
      return { active, newAdmissions, pending, transferred, incomplete };
    },
  },
};

export const reportingRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/dashboard/charts",
    feature: "core",
    permission: "dashboard.read",
    query: z
      .object({
        days: z.coerce.number().int().min(7).max(365).optional().default(90),
        yearId: uuid.optional(),
        termId: uuid.optional(),
        levelId: uuid.optional(),
        classId: uuid.optional(),
        sectionId: uuid.optional(),
        subjectId: uuid.optional(),
      })
      .strict(),
    summary: "Actual role-filtered chart datasets for the school dashboard",
    handler: async (ctx, { query }) => {
      const now = ctx.services.now();
      const from = new Date(now);
      from.setUTCDate(from.getUTCDate() - query.days);
      const year = query.yearId
        ? await ctx.tx.academicYears.findFirst({ where: { id: query.yearId } })
        : await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      const yearId = year?.id;

      const sectionScopeIds = query.sectionId
        ? [query.sectionId]
        : query.classId
          ? (await ctx.tx.sections.findMany({ where: { class_id: query.classId, archived_at: null }, select: { id: true } })).map((s) => s.id)
          : null;

      let ownSectionIds: string[] | null = null;
      let ownSubjectIds: string[] | null = null;
      if (hasPermission(ctx.perms, "attendance.mark", "own") || hasPermission(ctx.perms, "grades.enter", "own")) {
        ownSectionIds = await teacherSectionIds(ctx.tx, ctx.membership!.id);
        const assignments = await ctx.tx.teacherAssignments.findMany({
          where: { membership_id: ctx.membership!.id, ...(yearId ? { year_id: yearId } : {}) },
          select: { section_id: true, subject_id: true },
        });
        ownSectionIds = [...new Set([...ownSectionIds, ...assignments.map((a) => a.section_id)])];
        ownSubjectIds = [...new Set(assignments.map((a) => a.subject_id).filter((id): id is string => !!id))];
      }

      const effectiveSectionIds =
        ownSectionIds && ownSectionIds.length
          ? sectionScopeIds
            ? sectionScopeIds.filter((id) => ownSectionIds!.includes(id))
            : ownSectionIds
          : sectionScopeIds;

      let enrollmentByLevel: { label: string; stage: string; count: number }[] | null = null;
      let enrollmentTrend: { date: string; count: number }[] | null = null;
      let admissionsTrend: { month: string; count: number }[] | null = null;
      let transfers: { month: string; count: number }[] | null = null;
      let registrationStatus: { status: string; count: number }[] | null = null;

      if (hasPermission(ctx.perms, "student.read", "all") || hasPermission(ctx.perms, "student.read", "own")) {
        const enrollmentWhere: Record<string, unknown> = {
          ...(yearId ? { year_id: yearId } : {}),
          status: "active",
          ...(effectiveSectionIds ? { section_id: { in: effectiveSectionIds } } : {}),
        };
        const enrollments = await ctx.tx.enrollments.findMany({
          where: enrollmentWhere,
          select: { student_id: true, section_id: true, starts_on: true, ends_on: true },
        });
        const sections = await ctx.tx.sections.findMany({
          where: { id: { in: [...new Set(enrollments.map((e) => e.section_id))] } },
          select: { id: true, class_id: true },
        });
        const classes = await ctx.tx.classes.findMany({
          where: { id: { in: [...new Set(sections.map((s) => s.class_id))] } },
          select: { id: true, name: true, level_id: true },
        });
        const levels = await ctx.tx.levels.findMany({
          where: { id: { in: [...new Set(classes.map((c) => c.level_id))] } },
          select: { id: true, name: true, stage: true, sequence: true },
          orderBy: { sequence: "asc" },
        });
        const levelCounts = new Map<string, number>();
        for (const enrollment of enrollments) {
          const section = sections.find((s) => s.id === enrollment.section_id);
          const klass = section ? classes.find((c) => c.id === section.class_id) : undefined;
          const level = klass ? levels.find((l) => l.id === klass.level_id) : undefined;
          if (!level || (query.levelId && level.id !== query.levelId)) continue;
          levelCounts.set(level.id, (levelCounts.get(level.id) ?? 0) + 1);
        }
        enrollmentByLevel = levels
          .filter((l) => levelCounts.has(l.id))
          .map((l) => ({ label: l.name, stage: l.stage, count: levelCounts.get(l.id) ?? 0 }));

        const start = year?.starts_on ?? from;
        const end = year?.ends_on && year.ends_on < now ? year.ends_on : now;
        const points: { date: string; count: number }[] = [];
        const cursor = new Date(start);
        cursor.setUTCDate(1);
        while (cursor <= end) {
          const point = isoDay(cursor);
          const count = enrollments.filter((e) => {
            if (e.starts_on > cursor) return false;
            if (e.ends_on && e.ends_on < cursor) return false;
            return true;
          }).length;
          points.push({ date: point, count });
          cursor.setUTCMonth(cursor.getUTCMonth() + 1);
        }
        enrollmentTrend = points;

        if (hasPermission(ctx.perms, "admission.manage") || hasPermission(ctx.perms, "student.write")) {
          const admissions = await ctx.tx.admissions.findMany({
            where: { created_at: { gte: from, lte: now } },
            select: { status: true, created_at: true },
          });
          const monthMap = new Map<string, number>();
          const statusMap = new Map<string, number>();
          for (const a of admissions) {
            const month = isoDay(a.created_at).slice(0, 7);
            monthMap.set(month, (monthMap.get(month) ?? 0) + 1);
            statusMap.set(a.status, (statusMap.get(a.status) ?? 0) + 1);
          }
          admissionsTrend = [...monthMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count }));
          registrationStatus = [...statusMap.entries()].map(([status, count]) => ({ status, count }));
          const transferRows = await ctx.tx.studentTransfersOut.findMany({
            where: { left_on: { gte: new Date(`${from.toISOString().slice(0, 10)}T00:00:00Z`), lte: now } },
            select: { left_on: true },
          });
          const transferMap = new Map<string, number>();
          for (const r of transferRows) {
            const month = isoDay(r.left_on).slice(0, 7);
            transferMap.set(month, (transferMap.get(month) ?? 0) + 1);
          }
          transfers = [...transferMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count }));
        }
      }

      let attendanceTrend: { date: string; present: number; absent: number; late: number; excused: number }[] | null = null;
      if (hasPermission(ctx.perms, "attendance.mark", "all") || hasPermission(ctx.perms, "attendance.mark", "own")) {
        const sessions = await ctx.tx.attendanceSessions.findMany({
          where: {
            date: { gte: new Date(`${from.toISOString().slice(0, 10)}T00:00:00Z`), lte: now },
            ...(effectiveSectionIds ? { section_id: { in: effectiveSectionIds } } : {}),
          },
          select: { id: true, date: true },
        });
        const records = await ctx.tx.attendanceRecords.findMany({
          where: { session_id: { in: sessions.map((s) => s.id) } },
          select: { session_id: true, status: true },
        });
        const byDate = new Map<string, { present: number; absent: number; late: number; excused: number }>();
        for (const session of sessions) {
          const date = isoDay(session.date);
          if (!byDate.has(date)) byDate.set(date, { present: 0, absent: 0, late: 0, excused: 0 });
          for (const record of records.filter((r) => r.session_id === session.id)) {
            const bucket = byDate.get(date)!;
            if (record.status === "present") bucket.present++;
            else if (record.status === "absent") bucket.absent++;
            else if (record.status === "late") bucket.late++;
            else if (record.status === "excused") bucket.excused++;
          }
        }
        attendanceTrend = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, counts]) => ({ date, ...counts }));
      }

      let academicPerformance: { label: string; average: number; count: number }[] | null = null;
      if (hasPermission(ctx.perms, "grades.release") || hasPermission(ctx.perms, "grades.enter", "own") || hasPermission(ctx.perms, "report.read")) {
        let periodIds: string[] | undefined;
        if (query.termId) {
          const periods = await ctx.tx.markingPeriods.findMany({
            where: { semester_id: query.termId },
            select: { id: true },
          });
          periodIds = periods.map((p) => p.id);
        }
        const resultWhere: Record<string, unknown> = {
          scope: "period",
          ...(periodIds ? { scope_id: { in: periodIds } } : {}),
          ...(query.subjectId ? { subject_id: query.subjectId } : {}),
          ...(ownSubjectIds ? { subject_id: { in: ownSubjectIds } } : {}),
        };
        let studentFilter: string[] | undefined;
        if (effectiveSectionIds) {
          const enrollments = await ctx.tx.enrollments.findMany({
            where: { ...(yearId ? { year_id: yearId } : {}), section_id: { in: effectiveSectionIds }, status: "active" },
            select: { student_id: true },
          });
          studentFilter = [...new Set(enrollments.map((e) => e.student_id))];
        }
        if (studentFilter) resultWhere.student_id = { in: studentFilter };
        const results = await ctx.tx.studentResults.findMany({
          where: resultWhere,
          select: { subject_id: true, display: true, value: true },
        });
        const subjects = await ctx.tx.subjects.findMany({
          where: { id: { in: [...new Set(results.map((r) => r.subject_id))] } },
          select: { id: true, name: true },
        });
        const performance = new Map<string, { sum: number; count: number }>();
        for (const result of results) {
          const score = result.display ?? (result.value ? Number(result.value) : null);
          if (score === null) continue;
          const subject = subjects.find((s) => s.id === result.subject_id);
          const label = subject?.name ?? "Other";
          const bucket = performance.get(label) ?? { sum: 0, count: 0 };
          bucket.sum += score;
          bucket.count++;
          performance.set(label, bucket);
        }
        academicPerformance = [...performance.entries()]
          .map(([label, value]) => ({ label, average: Math.round((value.sum / value.count) * 10) / 10, count: value.count }))
          .sort((a, b) => b.average - a.average)
          .slice(0, 12);
      }

      let finance: { currencies: { currency: string; billedMinor: number; collectedMinor: number; owedMinor: number }[]; monthly: { month: string; LRD: number; USD: number }[]; paymentStatus: { status: string; count: number }[] } | null = null;
      if (hasPermission(ctx.perms, "finance.read")) {
        const invoiceWhere: Record<string, unknown> = {
          issued_on: { gte: new Date(`${from.toISOString().slice(0, 10)}T00:00:00Z`), lte: now },
          ...(yearId ? { year_id: yearId } : {}),
        };
        const [invoices, payments] = await Promise.all([
          ctx.tx.invoices.findMany({
            where: invoiceWhere,
            select: { currency: true, total_minor: true, balance_minor: true, issued_on: true, status: true },
          }),
          ctx.tx.payments.findMany({
            where: {
              received_on: { gte: new Date(`${from.toISOString().slice(0, 10)}T00:00:00Z`), lte: now },
              status: { not: "reversed" },
            },
            select: { currency: true, amount_minor: true, received_on: true, status: true },
          }),
        ]);
        const currencies = ["LRD", "USD"].map((currency) => {
          const moneyInvoices = invoices.filter((i) => i.currency === currency);
          const moneyPayments = payments.filter((p) => p.currency === currency);
          return {
            currency,
            billedMinor: moneyInvoices.reduce((n, i) => n + Number(i.total_minor), 0),
            collectedMinor: moneyPayments.reduce((n, p) => n + Number(p.amount_minor), 0),
            owedMinor: moneyInvoices.reduce((n, i) => n + Number(i.balance_minor), 0),
          };
        }).filter((c) => c.billedMinor || c.collectedMinor || c.owedMinor);
        const monthlyMap = new Map<string, { month: string; LRD: number; USD: number }>();
        for (const payment of payments) {
          const month = isoDay(payment.received_on).slice(0, 7);
          const bucket = monthlyMap.get(month) ?? { month, LRD: 0, USD: 0 };
          bucket[payment.currency] += Number(payment.amount_minor);
          monthlyMap.set(month, bucket);
        }
        const statusMap = new Map<string, number>();
        for (const payment of payments) statusMap.set(payment.status, (statusMap.get(payment.status) ?? 0) + 1);
        finance = {
          currencies,
          monthly: [...monthlyMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value),
          paymentStatus: [...statusMap.entries()].map(([status, count]) => ({ status, count })),
        };
      }

      let staffDistribution: { label: string; count: number }[] | null = null;
      if (hasPermission(ctx.perms, "user.manage")) {
        const memberships = await ctx.tx.schoolMemberships.findMany({ where: { status: "active" }, select: { id: true } });
        const links = await ctx.tx.membershipRoles.findMany({
          where: { membership_id: { in: memberships.map((m) => m.id) } },
          select: { membership_id: true, role_id: true },
        });
        const roles = await ctx.tx.roles.findMany({
          where: { id: { in: [...new Set(links.map((l) => l.role_id))] } },
          select: { id: true, name: true, code: true },
        });
        const counts = new Map<string, number>();
        for (const link of links) {
          const role = roles.find((r) => r.id === link.role_id);
          if (!role) continue;
          const label = role.name ?? role.code ?? "Other";
          counts.set(label, (counts.get(label) ?? 0) + 1);
        }
        staffDistribution = [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
      }

      let gradesheetProgress: { status: string; count: number }[] | null = null;
      if (hasPermission(ctx.perms, "grades.release") || hasPermission(ctx.perms, "grades.enter", "own")) {
        const gradeWhere: Record<string, unknown> = hasPermission(ctx.perms, "grades.release")
          ? {}
          : { teacher_membership_id: ctx.membership!.id };
        if (effectiveSectionIds) gradeWhere.section_id = { in: effectiveSectionIds };
        if (query.subjectId) gradeWhere.subject_id = query.subjectId;
        const rows = await ctx.tx.gradesheets.groupBy({ by: ["status"], where: gradeWhere, _count: { _all: true } });
        gradesheetProgress = rows.map((r) => ({ status: r.status, count: r._count._all }));
      }

      return {
        body: {
          academicYear: year ? { id: year.id, name: year.name } : null,
          enrollmentTrend,
          enrollmentByLevel,
          attendanceTrend,
          academicPerformance,
          finance,
          feeCollectionTrend: finance?.monthly ?? null,
          staffDistribution,
          gradesheetProgress,
          admissionsTrend,
          registrationStatus,
          transfers,
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/dashboard/analytics",
    feature: "core",
    permission: "dashboard.read",
    query: z
      .object({
        days: z.coerce.number().int().min(7).max(365).optional().default(30),
      })
      .strict(),
    summary: "Role-filtered dashboard analytics calculated from live records",
    handler: async (ctx, { query }) => {
      const now = ctx.services.now();
      const from = new Date(now);
      from.setUTCDate(from.getUTCDate() - query.days);
      const currentYear = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });

      let enrollment: number | null = null;
      let admissions: number | null = null;
      let staff: number | null = null;
      if (hasPermission(ctx.perms, "student.read", "all")) {
        enrollment = await ctx.tx.students.count({ where: { status: "active" } });
        admissions = await ctx.tx.admissions.count({
          where: { created_at: { gte: from }, status: { in: ["approved", "submitted", "incomplete"] } },
        });
      }
      if (hasPermission(ctx.perms, "user.manage")) {
        staff = await ctx.tx.schoolMemberships.count({ where: { status: "active" } });
      }

      let attendance: { present: number; absent: number; late: number; excused: number; rate: number | null } | null = null;
      if (hasPermission(ctx.perms, "attendance.mark", "all")) {
        const rows = await ctx.tx.$queryRaw<{ status: string }[]>`
          SELECT r.status::text FROM attendance_records r
          JOIN attendance_sessions a ON a.id = r.session_id
          WHERE a.date >= ${from.toISOString().slice(0, 10)}::date
            AND a.date <= ${now.toISOString().slice(0, 10)}::date`;
        const counts = countStatuses(rows.map((r) => r.status));
        const total = Object.values(counts).reduce((s, n) => s + n, 0);
        attendance = {
          present: counts.present ?? 0,
          absent: counts.absent ?? 0,
          late: counts.late ?? 0,
          excused: counts.excused ?? 0,
          rate: total ? Math.round((((counts.present ?? 0) + (counts.late ?? 0)) / total) * 100) : null,
        };
      }

      let finance: { collectedMinor: number; owedMinor: number; unverifiedMinor: number } | null = null;
      if (hasPermission(ctx.perms, "finance.read")) {
        const [payments, owed, unverified] = await Promise.all([
          ctx.tx.payments.findMany({
            where: { received_on: { gte: from }, status: { not: "reversed" } },
            select: { amount_minor: true },
          }),
          ctx.tx.invoices.findMany({
            where: { status: { in: ["issued", "partly_paid"] } },
            select: { balance_minor: true },
          }),
          ctx.tx.payments.findMany({
            where: { status: "unverified" },
            select: { amount_minor: true },
          }),
        ]);
        finance = {
          collectedMinor: payments.reduce((n, p) => n + Number(p.amount_minor), 0),
          owedMinor: owed.reduce((n, i) => n + Number(i.balance_minor), 0),
          unverifiedMinor: unverified.reduce((n, p) => n + Number(p.amount_minor), 0),
        };
      }

      let grades: Record<string, number> | null = null;
      if (hasPermission(ctx.perms, "grades.release") || hasPermission(ctx.perms, "grades.enter", "own")) {
        const where = hasPermission(ctx.perms, "grades.release")
          ? {}
          : { teacher_membership_id: ctx.membership!.id };
        const rows = await ctx.tx.gradesheets.groupBy({ by: ["status"], where, _count: { _all: true } });
        grades = Object.fromEntries(rows.map((r) => [r.status, r._count._all]));
      }

      return {
        body: {
          days: query.days,
          academicYear: currentYear
            ? { id: currentYear.id, name: currentYear.name, startsOn: isoDay(currentYear.starts_on), endsOn: isoDay(currentYear.ends_on) }
            : null,
          enrollment,
          admissions,
          staff,
          attendance,
          finance,
          grades,
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/dashboard/pending-actions",
    feature: "core",
    permission: "dashboard.read",
    summary: "Setup and operational responsibilities calculated from live school records",
    handler: async (ctx) => {
      const setup: { id: string; title: string; count: number; priority: "high" | "medium" | "low"; to: string }[] = [];
      const operational: { id: string; title: string; count: number; priority: "high" | "medium" | "low"; to: string }[] = [];

      const school = ctx.tx.schools ? await ctx.tx.schools.findUnique({ where: { id: ctx.school!.id } }) : null;
      if (hasPermission(ctx.perms, "school.settings.manage") && school) {
        const missingProfile = [school.name, school.county, school.district, school.address, school.phone].filter((v) => !v).length;
        if (missingProfile) setup.push({ id: "school-profile", title: "Complete school information", count: missingProfile, priority: "high", to: "/settings" });
        if (!school.logo_file_id) setup.push({ id: "school-branding", title: "Add school logo or branding", count: 1, priority: "medium", to: "/setup/branding" });
      }

      if (hasPermission(ctx.perms, "academic.setup")) {
        const years = await ctx.tx.academicYears.count({ where: { school_id: ctx.school!.id } });
        const currentYear = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
        if (!years) setup.push({ id: "academic-year", title: "Create an academic year", count: 1, priority: "high", to: "/setup/years" });
        if (currentYear) {
          const sems = await ctx.tx.semesters.count({ where: { year_id: currentYear.id } });
          if (!sems) setup.push({ id: "semesters", title: "Configure academic semesters", count: 1, priority: "high", to: "/setup/years" });
        }

        const [levels, classes, sections, subjects] = await Promise.all([
          ctx.tx.levels.count({ where: { archived_at: null } }),
          ctx.tx.classes.count({ where: { archived_at: null } }),
          ctx.tx.sections.count({ where: { archived_at: null } }),
          ctx.tx.subjects.count({ where: { archived_at: null } }),
        ]);
        if (!levels) setup.push({ id: "levels", title: "Configure Nursery to Grade 12 levels", count: 1, priority: "high", to: "/setup/levels" });
        if (!classes) setup.push({ id: "classes", title: "Create classes", count: 1, priority: "high", to: "/setup/levels" });
        if (!sections) setup.push({ id: "sections", title: "Create class sections", count: 1, priority: "high", to: "/setup/levels" });
        if (!subjects) setup.push({ id: "subjects", title: "Configure subjects", count: 1, priority: "high", to: "/setup/subjects" });

        if (currentYear) {
          const unassignedTeachers = await ctx.tx.teacherAssignments
            .findMany({ where: { year_id: currentYear.id }, select: { membership_id: true } })
            .then((rows) => new Set(rows.map((r) => r.membership_id)).size);
          const teacherRole = await ctx.tx.roles.findFirst({ where: { code: "teacher" } });
          const teacherMembershipIds = teacherRole
            ? await ctx.tx.membershipRoles.findMany({
                where: { role_id: teacherRole.id },
                select: { membership_id: true },
              })
            : [];
          const activeTeachers = await ctx.tx.schoolMemberships.count({
            where: {
              status: "active",
              id: { in: [...new Set(teacherMembershipIds.map((r) => r.membership_id))] },
            },
          });
          const missingAssignments = Math.max(0, activeTeachers - unassignedTeachers);
          if (missingAssignments) setup.push({ id: "teacher-assignments", title: "Assign teachers to classes and subjects", count: missingAssignments, priority: "medium", to: "/staff" });
        }
      }

      if (hasPermission(ctx.perms, "enrollment.manage") || hasPermission(ctx.perms, "student.write")) {
        const incompleteStudents = await ctx.tx.students.count({
          where: { status: "active", OR: [{ first_name: "" }, { last_name: "" }] },
        });
        if (incompleteStudents) setup.push({ id: "student-records", title: "Complete student records", count: incompleteStudents, priority: "medium", to: "/students" });
        const admissions = await ctx.tx.admissions.count({ where: { status: { in: ["submitted", "incomplete"] } } });
        if (admissions) operational.push({ id: "registrations", title: "Pending student registrations", count: admissions, priority: "high", to: "/admissions" });
      }

      if (hasPermission(ctx.perms, "fee.setup")) {
        const feeStructures = await ctx.tx.feeStructures.count();
        if (!feeStructures) setup.push({ id: "fee-structures", title: "Configure fee structures", count: 1, priority: "high", to: "/fees/setup" });
      }

      if (hasPermission(ctx.perms, "grades.release")) {
        const submitted = await ctx.tx.gradesheets.count({ where: { status: "submitted" } });
        if (submitted) operational.push({ id: "grades-submitted", title: "Gradesheets awaiting review", count: submitted, priority: "high", to: "/approvals" });
        const returned = await ctx.tx.gradesheets.count({ where: { status: "returned" } });
        if (returned) operational.push({ id: "grades-returned", title: "Gradesheets returned for correction", count: returned, priority: "medium", to: "/gradesheets" });
      }

      if (hasPermission(ctx.perms, "grades.enter", "own")) {
        const drafts = await ctx.tx.gradesheets.count({ where: { teacher_membership_id: ctx.membership!.id, status: "draft" } });
        if (drafts) operational.push({ id: "grades-drafts", title: "Gradesheets awaiting completion", count: drafts, priority: "medium", to: "/gradesheets" });
        const returned = await ctx.tx.gradesheets.count({ where: { teacher_membership_id: ctx.membership!.id, status: "returned" } });
        if (returned) operational.push({ id: "grades-correction", title: "Returned gradesheets need correction", count: returned, priority: "high", to: "/gradesheets" });
      }

      if (hasPermission(ctx.perms, "attendance.mark", "all")) {
        const today = isoDay(ctx.services.now());
        const sections = await ctx.tx.sections.count({ where: { archived_at: null } });
        const taken = await ctx.tx.attendanceSessions.count({ where: { date: new Date(`${today}T00:00:00Z`) } });
        const missing = Math.max(0, sections - taken);
        if (missing) operational.push({ id: "attendance", title: "Class attendance rolls not completed", count: missing, priority: "high", to: "/attendance" });
      }

      if (hasPermission(ctx.perms, "reversal.approve") || hasPermission(ctx.perms, "discount.approve") || hasPermission(ctx.perms, "invoice.void.approve")) {
        const [reversals, discounts, voids] = await Promise.all([
          ctx.tx.paymentReversals.count({ where: { status: "requested" } }),
          ctx.tx.discounts.count({ where: { status: "requested" } }),
          ctx.tx.invoiceVoidRequests.count({ where: { status: "requested" } }),
        ]);
        const approvals = reversals + discounts + voids;
        if (approvals) operational.push({ id: "approvals", title: "Outstanding administrative approvals", count: approvals, priority: "high", to: "/approvals" });
      }

      const all = [...setup, ...operational];
      return { body: { setup, operational, total: all.reduce((n, a) => n + a.count, 0), count: all.length } };
    },
  }),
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
  route({
    method: "get",
    path: "/exports",
    feature: "core",
    permission: "data.export",
    summary: "Recent full data exports and their status (EXP-01)",
    handler: async (ctx) => {
      const rows = await ctx.tx.dataExports.findMany({
        orderBy: { created_at: "desc" },
        take: 20,
      });
      const names = new Map(
        (
          await ctx.tx.users.findMany({
            where: { id: { in: [...new Set(rows.map((e) => e.requested_by))] } },
            select: { id: true, full_name: true },
          })
        ).map((u) => [u.id, u.full_name]),
      );
      return {
        body: {
          data: rows.map((e) => ({
            id: e.id,
            status: e.status,
            requestedBy: names.get(e.requested_by) ?? "",
            createdAt: e.created_at.toISOString(),
            expiresAt: e.expires_at?.toISOString() ?? null,
            downloadedAt: e.downloaded_at?.toISOString() ?? null,
            error: e.error,
          })),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/exports",
    feature: "core",
    permission: "data.export",
    summary: "Ask the worker for a full data export ZIP (EXP-01)",
    handler: async (ctx) => {
      // One fresh export at a time: a queued request under 15 minutes old is reused.
      const recent = await ctx.tx.dataExports.findFirst({
        where: {
          status: "queued",
          created_at: { gt: new Date(ctx.services.now().getTime() - 15 * 60_000) },
        },
        orderBy: { created_at: "desc" },
      });
      if (recent) return { body: { data: { id: recent.id, status: recent.status, reused: true } } };
      const exp = await ctx.tx.dataExports.create({
        data: {
          id: uuidv7(),
          school_id: ctx.school!.id,
          requested_by: ctx.user!.id,
          created_by: ctx.user!.id,
        },
      });
      await ctx.services.jobs.send(
        ctx.tx,
        QUEUES.exportRun,
        { schoolId: ctx.school!.id, exportId: exp.id },
        { singletonKey: `export:${exp.id}` },
      );
      await audit(ctx, { action: "data.export.request", targetType: "data_export", targetId: exp.id });
      return { body: { data: { id: exp.id, status: exp.status, reused: false } } };
    },
  }),
  route({
    method: "get",
    path: "/exports/:id",
    feature: "core",
    permission: "data.export",
    summary: "One export's status, for polling while the worker builds it (EXP-01)",
    handler: async (ctx, { params }) => {
      const e = await ctx.tx.dataExports.findUnique({ where: { id: idParam(params) } });
      if (!e) throw new AppError("NOT_FOUND");
      return {
        body: {
          data: {
            id: e.id,
            status: e.status,
            error: e.error,
            expiresAt: e.expires_at?.toISOString() ?? null,
            downloadedAt: e.downloaded_at?.toISOString() ?? null,
            createdAt: e.created_at.toISOString(),
          },
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/exports/:id/download",
    feature: "core",
    permission: "data.export",
    summary: "A 5-minute link for the export ZIP: 24 hours, single use, MFA (EXP-02)",
    handler: async (ctx, { params }) => {
      const e = await ctx.tx.dataExports.findUnique({ where: { id: idParam(params) } });
      if (!e) throw new AppError("NOT_FOUND");
      const now = ctx.services.now();
      if (e.status !== "ready" || !e.file_id) throw new AppError("INVALID_STATE");
      if (e.downloaded_at) throw new AppError("INVALID_STATE");
      if (e.expires_at && e.expires_at.getTime() <= now.getTime()) throw new AppError("INVALID_STATE");
      // Claim the single download before handing out the link.
      const claimed = await ctx.tx.dataExports.updateMany({
        where: { id: e.id, downloaded_at: null },
        data: { downloaded_at: now },
      });
      if (claimed.count !== 1) throw new AppError("INVALID_STATE");
      await audit(ctx, { action: "data.export.download", targetType: "data_export", targetId: e.id });
      const name = `educore-export-${ctx.school!.code}-${isoDay(now)}.zip`;
      return { status: 200, body: await fileLink(ctx, e.file_id, name) };
    },
  }),
];
