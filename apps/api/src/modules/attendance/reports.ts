// Attendance reports (spec 13.3, ATT-09; D63): daily by class, one student's history, and the
// monthly register of a class. Principal and vice principal see every class; a teacher sees only
// their own. Each report is on screen, or downloaded as Excel or CSV (downloads are logged).
import { countStatuses, overlaps, presentRate, repeatedAbsences, schoolDaysBetween } from "@educore/calc";
import { attendanceDailyQuery, attendanceMonthlyQuery, attendanceStudentQuery } from "@educore/shared";
import { AppError } from "../../http/errors.js";
import { isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { tableDownload, type Table } from "../../http/tableExport.js";
import { sectionLabels } from "../students/routes.js";
import { allowedSections } from "./routes.js";

type Status = "present" | "absent" | "late" | "excused";
const CODE: Record<Status, string> = { present: "P", absent: "A", late: "L", excused: "E" };
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const fullName = (s: { first_name: string; middle_name: string | null; last_name: string }) =>
  [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" ");

async function yearFor(ctx: RequestCtx, date: string) {
  const year =
    (await ctx.tx.academicYears.findFirst({
      where: { starts_on: { lte: day(date) }, ends_on: { gte: day(date) } },
    })) ?? (await ctx.tx.academicYears.findFirst({ where: { status: "current" } }));
  if (!year) throw new AppError("INVALID_STATE", { details: { reason: "no_current_year" } });
  const off = await ctx.tx.calendarDaysOff.findMany({ where: { year_id: year.id }, select: { date: true } });
  return {
    year,
    range: { startsOn: isoDay(year.starts_on), endsOn: isoDay(year.ends_on) },
    off: new Set(off.map((o) => isoDay(o.date))),
  };
}

async function sectionsInView(ctx: RequestCtx): Promise<string[]> {
  const allowed = await allowedSections(ctx);
  if (allowed !== "all") return allowed;
  return (await ctx.tx.sections.findMany({ where: { archived_at: null }, select: { id: true } })).map(
    (s) => s.id,
  );
}

export const attendanceReportRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/attendance/reports/daily",
    feature: "attendance",
    permission: "attendance.mark",
    query: attendanceDailyQuery,
    summary:
      "One day by class: rolls taken, present rate, classes with no roll, students often absent (13.3, ATT-09)",
    handler: async (ctx, { query }) => {
      const today = isoDay(ctx.services.now());
      if (query.date > today)
        throw new AppError("VALIDATION_FAILED", { fields: { date: "The date cannot be after today" } });
      const { range, off } = await yearFor(ctx, query.date);
      const schoolDay = schoolDaysBetween(query.date, query.date, range, off).length === 1;
      const sectionIds = await sectionsInView(ctx);
      const labels = await sectionLabels(ctx.tx, sectionIds);
      const sessions = await ctx.tx.attendanceSessions.findMany({
        where: { section_id: { in: sectionIds }, date: day(query.date) },
      });
      const records = await ctx.tx.attendanceRecords.findMany({
        where: { session_id: { in: sessions.map((s) => s.id) } },
      });
      const enr = await ctx.tx.enrollments.findMany({
        where: {
          section_id: { in: sectionIds },
          starts_on: { lte: day(query.date) },
          OR: [{ ends_on: null }, { ends_on: { gte: day(query.date) } }],
        },
        select: { section_id: true },
      });
      const rows = sectionIds
        .map((id) => {
          const s = sessions.find((x) => x.section_id === id);
          const c = countStatuses(s ? records.filter((r) => r.session_id === s.id).map((r) => r.status) : []);
          return {
            sectionId: id,
            label: labels.get(id) ?? "",
            enrolled: enr.filter((e) => e.section_id === id).length,
            rollTaken: !!s,
            ...c,
            rate: s ? presentRate(c) : null,
          };
        })
        .filter((r) => r.enrolled > 0 || r.rollTaken)
        .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));

      // ATT-09: classes with no roll (today only after the school's time), and repeated absences.
      const dueBy = String(ctx.school!.settings.roll_due_by ?? "10:00");
      const nowHm = ctx.services.now().toISOString().slice(11, 16);
      const late = query.date < today || nowHm >= dueBy;
      const noRoll =
        schoolDay && late ? rows.filter((r) => !r.rollTaken && r.enrolled > 0).map((r) => r.label) : [];
      const fromWindow = schoolDaysBetween(range.startsOn, query.date, range, off).slice(-10);
      const absentRows = fromWindow.length
        ? await ctx.tx.$queryRaw<{ student_id: string; date: Date; section_id: string }[]>`
            SELECT r.student_id, a.date, a.section_id FROM attendance_records r JOIN attendance_sessions a ON a.id = r.session_id
            WHERE r.status = 'absent' AND a.section_id = ANY(${sectionIds}::uuid[])
              AND a.date BETWEEN ${fromWindow[0]}::date AND ${fromWindow.at(-1)}::date`
        : [];
      const byStudent = new Map<string, string[]>();
      for (const r of absentRows)
        byStudent.set(r.student_id, [...(byStudent.get(r.student_id) ?? []), isoDay(r.date)]);
      const often = repeatedAbsences(fromWindow, byStudent);
      const people = await ctx.tx.students.findMany({ where: { id: { in: often.map((o) => o.studentId) } } });
      const repeated = often.map((o) => {
        const st = people.find((p) => p.id === o.studentId)!;
        const sec = absentRows.find((r) => r.student_id === o.studentId)!.section_id;
        return {
          studentId: o.studentId,
          name: fullName(st),
          classLabel: labels.get(sec) ?? "",
          days: o.days,
        };
      });
      const totals = countStatuses(records.map((r) => r.status));

      if (query.format !== "json") {
        const table: Table = {
          title: `Attendance ${query.date}`,
          subtitle: `Present rate ${presentRate(totals) ?? "—"}%`,
          header: ["Class", "Students", "Roll taken", "Present", "Late", "Absent", "Excused", "Present %"],
          rows: rows.map((r) => [
            r.label,
            r.enrolled,
            r.rollTaken ? "Yes" : "No",
            r.present,
            r.late,
            r.absent,
            r.excused,
            r.rate,
          ]),
          footnote: repeated.length
            ? `Absent 3 or more of the last 10 school days: ${repeated.map((r) => `${r.name} (${r.classLabel}, ${r.days})`).join("; ")}`
            : undefined,
        };
        return tableDownload(ctx, table, query.format, "attendance.daily", `Attendance ${query.date}`);
      }
      return {
        body: {
          date: query.date,
          schoolDay,
          dueBy,
          rows,
          totals,
          rate: presentRate(totals),
          noRoll,
          repeated,
          window: fromWindow.length,
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/attendance/reports/monthly",
    feature: "attendance",
    permission: "attendance.mark",
    query: attendanceMonthlyQuery,
    summary: "A class's attendance register for one month: each school day per student, with totals (13.3)",
    handler: async (ctx, { query }) => {
      const sectionIds = await sectionsInView(ctx);
      if (!sectionIds.includes(query.sectionId)) throw new AppError("NOT_FOUND");
      const first = `${query.month}-01`;
      const lastDay = new Date(Date.UTC(Number(query.month.slice(0, 4)), Number(query.month.slice(5, 7)), 0))
        .toISOString()
        .slice(0, 10);
      const today = isoDay(ctx.services.now());
      const { range, off } = await yearFor(ctx, first);
      const to = lastDay < today ? lastDay : today;
      const days = first <= to ? schoolDaysBetween(first, to, range, off) : [];
      const label = (await sectionLabels(ctx.tx, [query.sectionId])).get(query.sectionId) ?? "";
      const enr = await ctx.tx.enrollments.findMany({ where: { section_id: query.sectionId } });
      const inMonth = enr.filter((e) =>
        overlaps(isoDay(e.starts_on), e.ends_on ? isoDay(e.ends_on) : null, first, lastDay),
      );
      const students = await ctx.tx.students.findMany({
        where: { id: { in: [...new Set(inMonth.map((e) => e.student_id))] } },
        orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
      });
      const sessions = days.length
        ? await ctx.tx.attendanceSessions.findMany({
            where: { section_id: query.sectionId, date: { gte: day(days[0]!), lte: day(days.at(-1)!) } },
          })
        : [];
      const records = await ctx.tx.attendanceRecords.findMany({
        where: { session_id: { in: sessions.map((s) => s.id) } },
      });
      const sessionDate = new Map(sessions.map((s) => [s.id, isoDay(s.date)]));
      const rows = students.map((st) => {
        const mine = inMonth.filter((e) => e.student_id === st.id);
        const marks = days.map((d) => {
          if (!mine.some((e) => overlaps(isoDay(e.starts_on), e.ends_on ? isoDay(e.ends_on) : null, d, d)))
            return "·"; // not in the class that day
          const sess = sessions.find((s) => isoDay(s.date) === d);
          if (!sess) return ""; // no roll taken
          const r = records.find((x) => x.session_id === sess.id && x.student_id === st.id);
          return r ? CODE[r.status as Status] : "";
        });
        const c = countStatuses(
          records.filter((r) => r.student_id === st.id && sessionDate.has(r.session_id)).map((r) => r.status),
        );
        return {
          studentId: st.id,
          name: fullName(st),
          admissionNumber: st.admission_number,
          marks,
          ...c,
          rate: presentRate(c),
        };
      });
      const missing = days.filter((d) => !sessions.some((s) => isoDay(s.date) === d));
      if (query.format !== "json") {
        const table: Table = {
          title: `${label} attendance ${query.month}`,
          subtitle: `${days.length} school days; no roll on ${missing.length}`,
          header: ["Student", ...days.map((d) => d.slice(8, 10)), "P", "L", "A", "E", "Present %"],
          rows: rows.map((r) => [r.name, ...r.marks, r.present, r.late, r.absent, r.excused, r.rate]),
          footnote:
            "P present · L late · A absent · E excused · blank no roll · dot not in the class that day",
        };
        return tableDownload(
          ctx,
          table,
          query.format,
          "attendance.monthly",
          `Attendance ${label} ${query.month}`,
        );
      }
      return { body: { classLabel: label, month: query.month, days, missing, rows } };
    },
  }),
  route({
    method: "get",
    path: "/attendance/reports/student",
    feature: "attendance",
    permission: "attendance.mark",
    query: attendanceStudentQuery,
    summary: "One student's attendance history with totals and days with no roll (13.3)",
    handler: async (ctx, { query }) => {
      const st = await ctx.tx.students.findUnique({ where: { id: query.studentId } });
      if (!st) throw new AppError("NOT_FOUND");
      const sectionIds = await sectionsInView(ctx);
      const enr = await ctx.tx.enrollments.findMany({
        where: { student_id: st.id },
        orderBy: { starts_on: "asc" },
      });
      const visible = enr.filter((e) => sectionIds.includes(e.section_id));
      if (!visible.length) throw new AppError("NOT_FOUND"); // a teacher sees only their own students
      const today = isoDay(ctx.services.now());
      const { year, range, off } = await yearFor(ctx, query.to ?? today);
      const from = query.from ?? isoDay(year.starts_on);
      const to = [query.to ?? today, today].sort()[0]!;
      if (from > to)
        throw new AppError("VALIDATION_FAILED", { fields: { from: "The start must be before the end" } });
      const rows = await ctx.tx.$queryRaw<
        { date: Date; status: Status; reason: string | null; section_id: string }[]
      >`
        SELECT a.date, r.status::text AS status, r.reason, a.section_id FROM attendance_records r
        JOIN attendance_sessions a ON a.id = r.session_id
        WHERE r.student_id = ${st.id}::uuid AND a.section_id = ANY(${visible.map((e) => e.section_id)}::uuid[])
          AND a.date BETWEEN ${from}::date AND ${to}::date
        ORDER BY a.date DESC`;
      const labels = await sectionLabels(ctx.tx, [...new Set(visible.map((e) => e.section_id))]);
      // School days the student was in a class we can see, but no roll was taken for that class.
      const days = schoolDaysBetween(from, to, range, off);
      const sessions = await ctx.tx.attendanceSessions.findMany({
        where: {
          section_id: { in: visible.map((e) => e.section_id) },
          date: { gte: day(from), lte: day(to) },
        },
        select: { section_id: true, date: true },
      });
      const noRoll = days.filter((d) => {
        const e = visible.find((x) =>
          overlaps(isoDay(x.starts_on), x.ends_on ? isoDay(x.ends_on) : null, d, d),
        );
        return e && !sessions.some((s) => s.section_id === e.section_id && isoDay(s.date) === d);
      }).length;
      const totals = countStatuses(rows.map((r) => r.status));
      const data = rows.map((r) => ({
        date: isoDay(r.date),
        status: r.status,
        reason: r.reason,
        classLabel: labels.get(r.section_id) ?? "",
      }));
      if (query.format !== "json") {
        const table: Table = {
          title: `${fullName(st)} attendance`,
          subtitle: `${st.admission_number} · ${from} to ${to} · present rate ${presentRate(totals) ?? "—"}%`,
          header: ["Date", "Class", "Status", "Reason"],
          rows: data.map((r) => [r.date, r.classLabel, r.status, r.reason]),
          footnote: `Present ${totals.present}, late ${totals.late}, absent ${totals.absent}, excused ${totals.excused}; no roll on ${noRoll} school days`,
        };
        return tableDownload(
          ctx,
          table,
          query.format,
          "attendance.student",
          `Attendance ${st.admission_number}`,
        );
      }
      return {
        body: {
          student: { id: st.id, name: fullName(st), admissionNumber: st.admission_number },
          from,
          to,
          totals,
          rate: presentRate(totals),
          noRoll,
          records: data,
        },
      };
    },
  }),
];
