// Results (spec 11.4, RES-05..08; D58): semester and year results computed after each
// release, the class results grid (broadsheet) and its Excel download.
import { z } from "zod";
import ExcelJS from "exceljs";
import {
  classPositions,
  columnSummary,
  DEFAULT_SCHEME,
  denseRank,
  display,
  examPercent,
  gradeBand,
  overlaps,
  semesterResult,
  toDec,
  yearResult,
  type Dec,
  type NumberScheme,
  type PeriodValue,
} from "@educore/calc";
import { hasPermission, uuid, uuidv7, widestScope } from "@educore/shared";
import { AppError } from "../../http/errors.js";
import { isoDay } from "../../http/params.js";
import type { RequestCtx } from "../../http/registry.js";
import { teacherSectionIds } from "../students/routes.js";

type Scope = "period" | "semester" | "year";

/** The level's current number grading rules, with defaults for anything not set. */
export async function schemeForSection(ctx: RequestCtx, sectionId: string) {
  const section = await ctx.tx.sections.findUniqueOrThrow({ where: { id: sectionId } });
  const cls = await ctx.tx.classes.findUniqueOrThrow({ where: { id: section.class_id } });
  const row = await ctx.tx.gradingSchemes.findFirst({
    where: { level_id: cls.level_id },
    orderBy: { version: "desc" },
  });
  const def = { ...DEFAULT_SCHEME, ...((row?.definition ?? {}) as Partial<NumberScheme>) } as NumberScheme;
  return { section, cls, schemeId: row?.id ?? null, kind: row?.kind ?? "number", def };
}

async function upsertResult(
  ctx: RequestCtx,
  r: {
    studentId: string;
    subjectId: string;
    scope: Scope;
    scopeId: string;
    value: Dec | null;
    schemeId: string;
    def: NumberScheme;
  },
) {
  await ctx.tx.$executeRaw`
    INSERT INTO student_results (id, school_id, student_id, subject_id, scope, scope_id, value, display, grade, scheme_id, source)
    VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${r.studentId}::uuid, ${r.subjectId}::uuid, ${r.scope}::result_scope, ${r.scopeId}::uuid,
            ${r.value ? r.value.toFixed(2) : null}::numeric, ${r.value ? display(r.value) : null}, ${r.value ? gradeBand(r.value, r.def.bands) : null},
            ${r.schemeId}::uuid, 'own')
    ON CONFLICT (student_id, subject_id, scope, scope_id) DO UPDATE SET value = EXCLUDED.value, display = EXCLUDED.display,
      grade = EXCLUDED.grade, scheme_id = EXCLUDED.scheme_id, updated_at = now()`;
}

/** A student's enrollments in a year, as date ranges. */
async function enrolledRanges(ctx: RequestCtx, studentIds: string[], yearId: string) {
  const rows = await ctx.tx.enrollments.findMany({
    where: { student_id: { in: studentIds }, year_id: yearId },
    select: { student_id: true, section_id: true, starts_on: true, ends_on: true },
  });
  return rows.map((r) => ({
    studentId: r.student_id,
    sectionId: r.section_id,
    from: isoDay(r.starts_on),
    to: r.ends_on ? isoDay(r.ends_on) : null,
  }));
}

/**
 * After a period or exam gradesheet is released: work out each student's semester result
 * for that subject, and the year result, but only when every piece is released (RES-08).
 * Missing pieces leave the result unstored, so screens show "Not complete".
 */
export async function refreshSemesterAndYear(
  ctx: RequestCtx,
  p: { subjectId: string; semesterId: string; studentIds: string[]; schemeId: string; def: NumberScheme },
) {
  if (!p.studentIds.length) return;
  const semester = await ctx.tx.semesters.findUniqueOrThrow({ where: { id: p.semesterId } });
  const periods = await ctx.tx.markingPeriods.findMany({
    where: { semester_id: semester.id },
    orderBy: { sequence: "asc" },
  });
  const semesters = await ctx.tx.semesters.findMany({
    where: { year_id: semester.year_id },
    orderBy: { sequence: "asc" },
  });
  const ranges = await enrolledRanges(ctx, p.studentIds, semester.year_id);
  const periodRows = await ctx.tx.studentResults.findMany({
    where: {
      student_id: { in: p.studentIds },
      subject_id: p.subjectId,
      scope: "period",
      scope_id: { in: periods.map((x) => x.id) },
    },
  });
  // Exam: the released exam gradesheets of this subject and semester, in any class.
  const examSheets = await ctx.tx.gradesheets.findMany({
    where: { type: "exam", subject_id: p.subjectId, semester_id: semester.id, status: "released" },
    select: { id: true },
  });
  const examAssessments = await ctx.tx.assessments.findMany({
    where: { gradesheet_id: { in: examSheets.map((g) => g.id) } },
  });
  const examScores = await ctx.tx.assessmentScores.findMany({
    where: { assessment_id: { in: examAssessments.map((a) => a.id) }, student_id: { in: p.studentIds } },
  });
  // Approved old-school exam marks (RES-11) count where the student has no own exam score.
  const transferExams = await ctx.tx.transferGrades.findMany({
    where: {
      student_id: { in: p.studentIds },
      subject_id: p.subjectId,
      scope: "exam",
      scope_id: semester.id,
      status: "approved",
    },
  });
  const examFrom = isoDay(semester.exam_starts_on ?? semester.ends_on);
  const examTo = isoDay(semester.exam_ends_on ?? semester.ends_on);

  for (const studentId of p.studentIds) {
    const mine = ranges.filter((r) => r.studentId === studentId);
    const inRange = (from: string, to: string) => mine.some((r) => overlaps(r.from, r.to, from, to));
    let complete = true;
    const values: PeriodValue[] = periods.map((per) => {
      if (!inRange(isoDay(per.starts_on), isoDay(per.ends_on))) return "not_enrolled";
      const row = periodRows.find((r) => r.student_id === studentId && r.scope_id === per.id);
      if (!row) {
        complete = false;
        return null;
      }
      return row.value === null ? null : toDec(row.value.toString());
    });
    let exam: Dec | null | "not_enrolled" = "not_enrolled";
    if (inRange(examFrom, examTo)) {
      const score = examScores.find((s) => s.student_id === studentId);
      const a = score && examAssessments.find((x) => x.id === score.assessment_id);
      const tr = transferExams.find((x) => x.student_id === studentId);
      if (score && a)
        exam = examPercent(
          Number(a.max_score),
          score.flag ? { flag: score.flag } : { score: Number(score.score) },
          p.def.absentScoring,
        );
      else if (tr) exam = toDec(tr.value.toString());
      else complete = false;
    }
    if (!complete) continue;
    await upsertResult(ctx, {
      studentId,
      subjectId: p.subjectId,
      scope: "semester",
      scopeId: semester.id,
      value: semesterResult({ periods: values, exam, examWeight: p.def.examWeight }),
      schemeId: p.schemeId,
      def: p.def,
    });

    // Year: every semester the student was in must have a result.
    const semRows = await ctx.tx.studentResults.findMany({
      where: {
        student_id: studentId,
        subject_id: p.subjectId,
        scope: "semester",
        scope_id: { in: semesters.map((s) => s.id) },
      },
    });
    const yearValues: (Dec | null)[] = [];
    let yearComplete = true;
    for (const s of semesters) {
      if (!inRange(isoDay(s.starts_on), isoDay(s.ends_on))) continue;
      const row = semRows.find((r) => r.scope_id === s.id);
      if (!row) {
        yearComplete = false;
        break;
      }
      yearValues.push(row.value === null ? null : toDec(row.value.toString()));
    }
    if (yearComplete && yearValues.length)
      await upsertResult(ctx, {
        studentId,
        subjectId: p.subjectId,
        scope: "year",
        scopeId: semester.year_id,
        value: yearResult(yearValues),
        schemeId: p.schemeId,
        def: p.def,
      });
  }
}

// ------------------------------------------------------------------ results grid

export const resultsQuery = z
  .object({ sectionId: uuid, scope: z.enum(["period", "semester", "year"]), scopeId: uuid })
  .strict();
export type ResultsQuery = z.infer<typeof resultsQuery>;

export type CellState = "not_enrolled" | "none" | "not_complete";
export interface ResultCell {
  display?: number;
  grade?: string;
  passed?: boolean;
  value?: string;
  rank?: number | null;
  state?: CellState;
}

/** Everything the results page, the printed broadsheet and the Excel file show (RES-07). */
export async function buildResults(ctx: RequestCtx, q: ResultsQuery) {
  const { section, cls, def } = await schemeForSection(ctx, q.sectionId);
  // Teachers see only classes and subjects they teach (report.read "own").
  let subjectFilter: string[] | null = null;
  if (!hasPermission(ctx.perms, "grades.release") && widestScope(ctx.perms, "report.read") !== "all") {
    const mineSections = await teacherSectionIds(ctx.tx, ctx.membership!.id);
    if (!mineSections.includes(section.id)) throw new AppError("NOT_FOUND");
    const assigned = await ctx.tx.teacherAssignments.findMany({
      where: { membership_id: ctx.membership!.id, section_id: section.id },
    });
    subjectFilter = assigned.some((a) => a.is_class_teacher || !a.subject_id)
      ? null
      : assigned.flatMap((a) => (a.subject_id ? [a.subject_id] : []));
  }

  // The dates the chosen period, semester or year covers.
  let from: string, to: string, name: string, yearId: string;
  const periodIds: string[] = [];
  if (q.scope === "period") {
    const per = await ctx.tx.markingPeriods.findUnique({ where: { id: q.scopeId } });
    if (!per) throw new AppError("NOT_FOUND");
    const sem = await ctx.tx.semesters.findUniqueOrThrow({ where: { id: per.semester_id } });
    [from, to, name, yearId] = [isoDay(per.starts_on), isoDay(per.ends_on), per.name, sem.year_id];
    periodIds.push(per.id);
  } else if (q.scope === "semester") {
    const sem = await ctx.tx.semesters.findUnique({ where: { id: q.scopeId } });
    if (!sem) throw new AppError("NOT_FOUND");
    [from, to, name, yearId] = [isoDay(sem.starts_on), isoDay(sem.ends_on), sem.name, sem.year_id];
  } else {
    const year = await ctx.tx.academicYears.findUnique({ where: { id: q.scopeId } });
    if (!year) throw new AppError("NOT_FOUND");
    [from, to, name, yearId] = [isoDay(year.starts_on), isoDay(year.ends_on), year.name, year.id];
  }
  const year = await ctx.tx.academicYears.findUniqueOrThrow({ where: { id: yearId } });

  const classSubjects = await ctx.tx.classSubjects.findMany({
    where: { class_id: cls.id, ...(subjectFilter ? { subject_id: { in: subjectFilter } } : {}) },
    orderBy: { sequence: "asc" },
  });
  const subjectRows = await ctx.tx.subjects.findMany({
    where: { id: { in: classSubjects.map((c) => c.subject_id) }, archived_at: null, kind: "subject" },
  });
  const subjects = classSubjects
    .map((c) => subjectRows.find((s) => s.id === c.subject_id))
    .filter((s): s is NonNullable<typeof s> => !!s)
    .map((s) => ({ id: s.id, code: s.code, name: s.name }));

  // Students who were in this class at any time during the chosen dates.
  const enr = await ctx.tx.enrollments.findMany({ where: { section_id: section.id, year_id: yearId } });
  const inClass = enr.filter((e) =>
    overlaps(isoDay(e.starts_on), e.ends_on ? isoDay(e.ends_on) : null, from, to),
  );
  const studentIds = [...new Set(inClass.map((e) => e.student_id))];
  const students = await ctx.tx.students.findMany({
    where: { id: { in: studentIds } },
    orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
  });
  const ranges = await enrolledRanges(ctx, studentIds, yearId);
  const results = await ctx.tx.studentResults.findMany({
    where: {
      student_id: { in: studentIds },
      subject_id: { in: subjects.map((s) => s.id) },
      scope: q.scope,
      scope_id: q.scopeId,
    },
  });

  // How far each subject has got, so the page can say what is still waiting.
  const semesterIds =
    q.scope === "semester"
      ? [q.scopeId]
      : q.scope === "year"
        ? (await ctx.tx.semesters.findMany({ where: { year_id: yearId }, select: { id: true } })).map(
            (x) => x.id,
          )
        : [];
  const scopePeriods =
    q.scope === "period"
      ? periodIds
      : (
          await ctx.tx.markingPeriods.findMany({
            where: { semester_id: { in: semesterIds } },
            select: { id: true },
          })
        ).map((x) => x.id);
  const sheets = await ctx.tx.gradesheets.findMany({
    where: {
      section_id: section.id,
      subject_id: { in: subjects.map((s) => s.id) },
      OR: [{ period_id: { in: scopePeriods } }, { semester_id: { in: semesterIds } }],
    },
    select: { id: true, subject_id: true, status: true },
  });
  const subjectStatus = subjects.map((s) => {
    const mine = sheets.filter((g) => g.subject_id === s.id);
    return {
      subjectId: s.id,
      released: mine.filter((g) => g.status === "released").length,
      waiting: mine.filter((g) => g.status === "submitted").length,
      inProgress: mine.filter((g) => g.status === "draft" || g.status === "returned").length,
      total: mine.length,
    };
  });

  const ranked = def.rankingEnabled;
  const rows = students.map((st) => {
    const mine = ranges.filter((r) => r.studentId === st.id);
    const wasIn = mine.some((r) => overlaps(r.from, r.to, from, to));
    const cells: Record<string, ResultCell> = {};
    for (const s of subjects) {
      const r = results.find((x) => x.student_id === st.id && x.subject_id === s.id);
      if (r && r.value !== null) {
        const v = toDec(r.value.toString());
        cells[s.id] = {
          display: r.display!,
          grade: r.grade ?? undefined,
          passed: r.display! >= def.passMark,
          value: v.toFixed(2),
        };
      } else if (r) cells[s.id] = { state: "none" };
      else cells[s.id] = { state: wasIn ? "not_complete" : "not_enrolled" };
    }
    const left = st.status !== "active" || mine.every((r) => r.to !== null && r.to < to);
    return { student: st, cells, left };
  });

  // Rank per subject and class position, only when the school turned ranking on (D06).
  if (ranked)
    for (const s of subjects) {
      const ranks = denseRank(
        Object.fromEntries(
          rows.map((r) => [r.student.id, r.cells[s.id]!.value ? toDec(r.cells[s.id]!.value!) : null]),
        ),
      );
      for (const r of rows) if (r.cells[s.id]!.value) r.cells[s.id]!.rank = ranks[r.student.id] ?? null;
    }
  const positions = classPositions(
    Object.fromEntries(
      rows.map((r) => [
        r.student.id,
        subjects.map((s) => (r.cells[s.id]!.value ? toDec(r.cells[s.id]!.value!) : null)),
      ]),
    ),
  );

  const sectionLabelCount = await ctx.tx.sections.count({ where: { class_id: cls.id, archived_at: null } });
  return {
    classLabel: sectionLabelCount > 1 ? `${cls.name}${section.name}` : cls.name,
    scope: q.scope,
    scopeName: name,
    yearName: year.name,
    passMark: def.passMark,
    ranked,
    subjects,
    subjectStatus,
    rows: rows.map((r) => {
      const displays = subjects.map((s) => r.cells[s.id]!.display ?? null);
      const summary = columnSummary(displays);
      return {
        studentId: r.student.id,
        name: [r.student.first_name, r.student.middle_name, r.student.last_name].filter(Boolean).join(" "),
        lastName: r.student.last_name,
        admissionNumber: r.student.admission_number,
        left: r.left,
        cells: r.cells,
        aggregate: summary?.aggregate ?? null,
        average: summary?.average ?? null,
        failed: displays.filter((d) => d !== null && d < def.passMark).length,
        complete: subjects.every(
          (s) => r.cells[s.id]!.state === undefined || r.cells[s.id]!.state === "not_enrolled",
        ),
        position: ranked ? (positions[r.student.id]?.position ?? null) : null,
      };
    }),
    periodIds,
  };
}

export type ResultsData = Awaited<ReturnType<typeof buildResults>>;

/** The broadsheet as an Excel workbook (RES-07). Values only; no formulas, so numbers match the screen. */
export async function broadsheetXlsx(schoolName: string, d: ResultsData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "EduCore";
  const ws = wb.addWorksheet(d.classLabel.slice(0, 31), {
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const title = `${schoolName} · ${d.classLabel} · ${d.scopeName} · ${d.yearName}`;
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([]);
  const head = ["No.", "Student", "Student number", ...d.subjects.map((s) => s.name), "Aggregate", "Average"];
  if (d.ranked) head.push("Position");
  const headRow = ws.addRow(head);
  headRow.font = { bold: true };
  headRow.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  const word = (s?: CellState) =>
    s === "not_enrolled" ? "Not enrolled" : s === "none" ? "—" : s ? "Not complete" : "";
  d.rows.forEach((r, i) => {
    const row = ws.addRow([
      i + 1,
      r.left ? `${r.name} (left)` : r.name,
      r.admissionNumber,
      ...d.subjects.map((s) => r.cells[s.id]!.display ?? word(r.cells[s.id]!.state)),
      r.aggregate ?? "",
      r.average ? Number(r.average) : "",
      ...(d.ranked ? [r.position ?? ""] : []),
    ]);
    d.subjects.forEach((s, j) => {
      const c = r.cells[s.id]!;
      if (c.display !== undefined && !c.passed)
        row.getCell(4 + j).font = { color: { argb: "FFB91C1C" }, bold: true };
    });
    row.getCell(4 + d.subjects.length + 1).numFmt = "0.0";
  });
  ws.getColumn(1).width = 5;
  ws.getColumn(2).width = 28;
  ws.getColumn(3).width = 16;
  for (let j = 0; j < d.subjects.length + 3; j++) ws.getColumn(4 + j).width = 11;
  ws.views = [{ state: "frozen", xSplit: 2, ySplit: 3 }];
  ws.addRow([]);
  ws.addRow([`Pass mark ${d.passMark}. Red marks are below the pass mark.`]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
