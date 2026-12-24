// Report cards (spec 11.6, RES-05, RES-07; D59). The system makes a student's card for a period,
// semester or year as soon as every subject of their class has a released result for it. Teachers
// only send in their own subjects; they never make cards. The card is a stored snapshot, so
// reprints match exactly; a later "make again" that changes anything adds a new version and keeps
// the old one.
import { classPositions, display, examPercent, ordinal, overlaps, toDec, type Dec } from "@educore/calc";
import { DEFAULT_CONDUCT_SCALE, t, uuidv7, widestScope } from "@educore/shared";
import type { RatingReportCardData, ReportCardData } from "@educore/pdf";
import { AppError } from "../../http/errors.js";
import { isoDay } from "../../http/params.js";
import type { RequestCtx } from "../../http/registry.js";
import { QUEUES } from "../../jobs/queue.js";
import { nextCounter } from "../students/routes.js";
import { schemeForSection } from "./results.js";
import { ratingAreasOf, ratingScaleOf } from "./ratingDef.js";

export type Term = { scope: "period" | "semester" | "year"; scopeId: string };

/** Report cards for a whole class are for school-wide staff only (owner, principal, VP, registrar). */
export function requireWholeSchool(ctx: RequestCtx) {
  if (widestScope(ctx.perms, "report.read") !== "all") throw new AppError("FORBIDDEN");
}

/** The year's periods and semesters in card order (P1–P3, P4–P6), with the dates a term covers. */
async function yearShape(ctx: RequestCtx, term: Term) {
  let yearId: string;
  if (term.scope === "year") yearId = term.scopeId;
  else if (term.scope === "semester")
    yearId = (await ctx.tx.semesters.findUniqueOrThrow({ where: { id: term.scopeId } })).year_id;
  else {
    const p = await ctx.tx.markingPeriods.findUniqueOrThrow({ where: { id: term.scopeId } });
    yearId = (await ctx.tx.semesters.findUniqueOrThrow({ where: { id: p.semester_id } })).year_id;
  }
  const year = await ctx.tx.academicYears.findUniqueOrThrow({ where: { id: yearId } });
  const semesters = await ctx.tx.semesters.findMany({
    where: { year_id: yearId },
    orderBy: { sequence: "asc" },
  });
  const periods = (
    await ctx.tx.markingPeriods.findMany({ where: { semester_id: { in: semesters.map((s) => s.id) } } })
  ).sort((a, b) => {
    const sa = semesters.findIndex((s) => s.id === a.semester_id);
    const sb = semesters.findIndex((s) => s.id === b.semester_id);
    return sa - sb || a.sequence - b.sequence;
  });
  const range =
    term.scope === "year"
      ? { from: isoDay(year.starts_on), to: isoDay(year.ends_on), name: year.name }
      : term.scope === "semester"
        ? (() => {
            const s = semesters.find((x) => x.id === term.scopeId)!;
            return { from: isoDay(s.starts_on), to: isoDay(s.ends_on), name: s.name };
          })()
        : (() => {
            const p = periods.find((x) => x.id === term.scopeId)!;
            return { from: isoDay(p.starts_on), to: isoDay(p.ends_on), name: p.name };
          })();
  return { year, semesters, periods, range };
}

/** The class a student was in at the end of the term (their last enrollment that overlaps it). */
async function sectionForTerm(ctx: RequestCtx, studentId: string, yearId: string, from: string, to: string) {
  const enr = await ctx.tx.enrollments.findMany({
    where: { student_id: studentId, year_id: yearId },
    orderBy: { starts_on: "desc" },
  });
  return (
    enr.find((e) => overlaps(isoDay(e.starts_on), e.ends_on ? isoDay(e.ends_on) : null, from, to)) ?? null
  );
}

async function classSubjects(
  ctx: RequestCtx,
  classId: string,
  kinds: ("subject" | "skill_area")[] = ["subject"],
) {
  const cs = await ctx.tx.classSubjects.findMany({
    where: { class_id: classId },
    orderBy: { sequence: "asc" },
  });
  const subs = await ctx.tx.subjects.findMany({
    where: { id: { in: cs.map((c) => c.subject_id) }, archived_at: null, kind: { in: kinds } },
  });
  return cs
    .map((c) => subs.find((s) => s.id === c.subject_id))
    .filter((s): s is NonNullable<typeof s> => !!s);
}

export interface CardStatus {
  state: "ready" | "not_complete" | "not_enrolled";
  missing: string[]; // subject names still without a released result
  sectionId: string | null;
}

/** Is the term complete for this student: a released result in every subject of their class? */
export async function cardStatus(ctx: RequestCtx, studentId: string, term: Term): Promise<CardStatus> {
  const shape = await yearShape(ctx, term);
  const enr = await sectionForTerm(ctx, studentId, shape.year.id, shape.range.from, shape.range.to);
  if (!enr) return { state: "not_enrolled", missing: [], sectionId: null };
  const section = await ctx.tx.sections.findUniqueOrThrow({ where: { id: enr.section_id } });
  const { kind } = await schemeForSection(ctx, section.id);
  if (kind === "rating") return ratingCardStatus(ctx, studentId, term, shape, section.id);
  const subjects = await classSubjects(ctx, section.class_id);
  const have = await ctx.tx.studentResults.findMany({
    where: {
      student_id: studentId,
      scope: term.scope,
      scope_id: term.scopeId,
      subject_id: { in: subjects.map((s) => s.id) },
    },
    select: { subject_id: true },
  });
  const missing = subjects.filter((s) => !have.some((h) => h.subject_id === s.id)).map((s) => s.name);
  return {
    state: missing.length || !subjects.length ? "not_complete" : "ready",
    missing,
    sectionId: section.id,
  };
}

/** Rating levels (11.5): the term is complete when every skill area has a released
 * rating gradesheet for every marking period the term covers. */
async function ratingCardStatus(
  ctx: RequestCtx,
  studentId: string,
  term: Term,
  shape: Awaited<ReturnType<typeof yearShape>>,
  sectionId: string,
): Promise<CardStatus> {
  void studentId;
  void term;
  const section = await ctx.tx.sections.findUniqueOrThrow({ where: { id: sectionId } });
  const subjects = await classSubjects(ctx, section.class_id, ["subject", "skill_area"]);
  const periods = shape.periods.filter((p) =>
    overlaps(isoDay(p.starts_on), isoDay(p.ends_on), shape.range.from, shape.range.to),
  );
  const sheets = await ctx.tx.gradesheets.findMany({
    where: {
      section_id: sectionId,
      type: "rating",
      subject_id: { in: subjects.map((s) => s.id) },
      period_id: { in: periods.map((p) => p.id) },
    },
    select: { subject_id: true, period_id: true, status: true },
  });
  const missing = subjects.filter((s) =>
    periods.some(
      (p) => !sheets.some((g) => g.subject_id === s.id && g.period_id === p.id && g.status === "released"),
    ),
  );
  return {
    state: missing.length || !subjects.length || !periods.length ? "not_complete" : "ready",
    missing: missing.map((s) => s.name),
    sectionId: section.id,
  };
}

/** Build the card from released results, attendance and conduct marks, up to the end of the term. */
async function buildSnapshot(
  ctx: RequestCtx,
  studentId: string,
  term: Term,
  sectionId: string,
): Promise<ReportCardData> {
  const shape = await yearShape(ctx, term);
  const { section, cls, def } = await schemeForSection(ctx, sectionId);
  const subjects = await classSubjects(ctx, cls.id);
  const student = await ctx.tx.students.findUniqueOrThrow({ where: { id: studentId } });
  const school = await ctx.tx.schools.findUniqueOrThrow({ where: { id: ctx.school!.id } });
  const sectionCount = await ctx.tx.sections.count({ where: { class_id: cls.id, archived_at: null } });
  const upTo = shape.range.to;
  const periodShown = shape.periods.map((p) => isoDay(p.ends_on) <= upTo);
  const semShown = shape.semesters.map((s) => isoDay(s.ends_on) <= upTo);
  const yearShown = term.scope === "year";

  const results = await ctx.tx.studentResults.findMany({
    where: { student_id: studentId, subject_id: { in: subjects.map((s) => s.id) } },
  });
  const res = (subjectId: string, scope: Term["scope"], scopeId: string) =>
    results.find((r) => r.subject_id === subjectId && r.scope === scope && r.scope_id === scopeId);

  // Exams: the student's score on the released exam gradesheet of each semester.
  const examSheets = await ctx.tx.gradesheets.findMany({
    where: {
      type: "exam",
      status: "released",
      semester_id: { in: shape.semesters.map((s) => s.id) },
      subject_id: { in: subjects.map((s) => s.id) },
    },
  });
  const examAssess = await ctx.tx.assessments.findMany({
    where: { gradesheet_id: { in: examSheets.map((g) => g.id) } },
  });
  const examScores = await ctx.tx.assessmentScores.findMany({
    where: { student_id: studentId, assessment_id: { in: examAssess.map((a) => a.id) } },
  });
  // Approved old-school exam marks (RES-11) where the student has no own exam score.
  const transferExams = await ctx.tx.transferGrades.findMany({
    where: {
      student_id: studentId,
      subject_id: { in: subjects.map((s) => s.id) },
      scope: "exam",
      scope_id: { in: shape.semesters.map((s) => s.id) },
      status: "approved",
    },
  });
  const examFor = (subjectId: string, semesterId: string): number | null => {
    const sheets = examSheets
      .filter((g) => g.subject_id === subjectId && g.semester_id === semesterId)
      .map((g) => g.id);
    const a = examAssess.find(
      (x) => sheets.includes(x.gradesheet_id) && examScores.some((s) => s.assessment_id === x.id),
    );
    const sc = a && examScores.find((s) => s.assessment_id === a.id);
    if (!a || !sc) {
      const tr = transferExams.find((x) => x.subject_id === subjectId && x.scope_id === semesterId);
      return tr ? display(toDec(tr.value.toString())) : null;
    }
    const pct = examPercent(
      Number(a.max_score),
      sc.flag ? { flag: sc.flag } : { score: Number(sc.score) },
      def.absentScoring,
    );
    return pct ? display(pct) : null;
  };

  const cardSubjects = subjects.map((s) => {
    const periods = shape.periods.map((p, i) =>
      periodShown[i] ? (res(s.id, "period", p.id)?.display ?? null) : null,
    );
    const transferPeriods = shape.periods.flatMap((p, i) =>
      periodShown[i] && res(s.id, "period", p.id)?.source === "transfer" ? [i] : [],
    );
    return {
      name: s.name,
      periods,
      exams: shape.semesters.map((sem, i) => (semShown[i] ? examFor(s.id, sem.id) : null)),
      semesterAverages: shape.semesters.map((sem, i) =>
        semShown[i] ? (res(s.id, "semester", sem.id)?.display ?? null) : null,
      ),
      yearAverage: yearShown ? (res(s.id, "year", shape.year.id)?.display ?? null) : null,
      ...(transferPeriods.length ? { transferPeriods } : {}),
    };
  });

  // Attendance per column: P1 P2 P3 Ex Ave P4 P5 P6 Ex Ave Yr. Late counts as present;
  // absent and excused count as absent. Exam columns stay empty.
  const att = await ctx.tx.$queryRaw<{ date: Date; status: string }[]>`
    SELECT a.date, r.status::text FROM attendance_records r JOIN attendance_sessions a ON a.id = r.session_id
    WHERE r.student_id = ${studentId}::uuid AND a.date BETWEEN ${isoDay(shape.year.starts_on)}::date AND ${upTo}::date`;
  const count = (from: string, to: string) => {
    const inside = att.filter((r) => {
      const d = isoDay(r.date);
      return d >= from && d <= to;
    });
    return {
      present: inside.filter((r) => r.status === "present" || r.status === "late").length,
      absent: inside.filter((r) => r.status === "absent" || r.status === "excused").length,
    };
  };
  const columns: ({ from: string; to: string } | null)[] = [];
  for (const [si, sem] of shape.semesters.slice(0, 2).entries()) {
    for (const p of shape.periods.filter((x) => x.semester_id === sem.id).slice(0, 3))
      columns.push(
        periodShown[shape.periods.indexOf(p)] ? { from: isoDay(p.starts_on), to: isoDay(p.ends_on) } : null,
      );
    while (columns.length < si * 5 + 3) columns.push(null);
    columns.push(null); // exam
    columns.push(semShown[si] ? { from: isoDay(sem.starts_on), to: isoDay(sem.ends_on) } : null);
  }
  while (columns.length < 10) columns.push(null);
  columns.push(yearShown ? { from: isoDay(shape.year.starts_on), to: isoDay(shape.year.ends_on) } : null);
  const days = columns.map((c) => (c ? count(c.from, c.to) : null));

  // Conduct and progress per period (D53), entered by the class teacher.
  const marks = await ctx.tx.studentPeriodMarks.findMany({ where: { student_id: studentId } });
  const perPeriodColumn = (pick: (m: (typeof marks)[number]) => string | null) => {
    const out: (string | null)[] = Array(11).fill(null);
    shape.periods.forEach((p, i) => {
      if (!periodShown[i] || i > 5) return;
      const col = i < 3 ? i : i + 2;
      const m = marks.find((x) => x.period_id === p.id);
      out[col] = m ? pick(m) : null;
    });
    return out;
  };

  // The school can turn the Conduct and Progress rows off (D53).
  const conductRows = ctx.school!.settings.report_card_conduct_rows !== false;

  // Remarks (RES-09): the class teacher's for the latest period on the card, the principal's
  // for the semester the card belongs to.
  const lastPeriod =
    term.scope === "period"
      ? shape.periods.find((p) => p.id === term.scopeId)!
      : [...shape.periods].reverse().find((p, i) => periodShown[shape.periods.length - 1 - i]);
  const cardSemesterId =
    term.scope === "semester"
      ? term.scopeId
      : term.scope === "period"
        ? lastPeriod!.semester_id
        : [...shape.semesters].reverse().find((s, i) => semShown[shape.semesters.length - 1 - i])?.id;
  const remarks = await ctx.tx.comments.findMany({ where: { student_id: studentId } });
  const teacherComment =
    (lastPeriod &&
      remarks.find((c) => c.kind === "teacher" && c.scope === "period" && c.scope_id === lastPeriod.id)
        ?.text) ||
    null;
  const principalComment =
    (cardSemesterId &&
      remarks.find((c) => c.kind === "principal" && c.scope === "semester" && c.scope_id === cardSemesterId)
        ?.text) ||
    null;

  // Position in class per column, only when the school turned ranking on (D06, D58).
  let rank: (string | null)[] | null = null;
  if (def.rankingEnabled) {
    const peers = await ctx.tx.enrollments.findMany({
      where: { section_id: section.id, year_id: shape.year.id },
    });
    const peerIds = [...new Set(peers.map((p) => p.student_id))];
    const all = await ctx.tx.studentResults.findMany({
      where: { student_id: { in: peerIds }, subject_id: { in: subjects.map((s) => s.id) } },
    });
    const positionFor = (scope: Term["scope"], scopeId: string) => {
      const map: Record<string, (Dec | null)[]> = {};
      for (const pid of peerIds)
        map[pid] = subjects.map((s) => {
          const r = all.find(
            (x) =>
              x.student_id === pid && x.subject_id === s.id && x.scope === scope && x.scope_id === scopeId,
          );
          return r && r.value !== null ? toDec(r.value.toString()) : null;
        });
      const pos = classPositions(map)[studentId]?.position ?? null;
      return pos ? ordinal(pos) : null;
    };
    rank = Array(11).fill(null);
    shape.periods.slice(0, 6).forEach((p, i) => {
      if (periodShown[i]) rank![i < 3 ? i : i + 2] = positionFor("period", p.id);
    });
    shape.semesters.slice(0, 2).forEach((s, i) => {
      if (semShown[i]) rank![i === 0 ? 4 : 9] = positionFor("semester", s.id);
    });
    if (yearShown) rank[10] = positionFor("year", shape.year.id);
  }

  return {
    school: {
      name: school.name,
      address: school.address ?? null,
      contact:
        [school.email ? `Email: ${school.email}` : "", school.phone ? `Tel: ${school.phone}` : ""]
          .filter(Boolean)
          .join(" · ") || null,
    },
    reference: "",
    student: {
      name: [student.first_name, student.middle_name, student.last_name].filter(Boolean).join(" "),
      classLabel: sectionCount > 1 ? `${cls.name}${section.name}` : cls.name,
      yearName: shape.year.name,
      admissionNumber: student.admission_number,
    },
    passMark: def.passMark,
    subjects: cardSubjects,
    rank,
    ...(conductRows
      ? { conduct: perPeriodColumn((m) => m.conduct_code), progress: perPeriodColumn((m) => m.progress_code) }
      : {}),
    teacherComment,
    principalComment,
    daysAbsent: days.map((d) => d?.absent ?? null),
    daysPresent: days.map((d) => d?.present ?? null),
    conductKey: [...DEFAULT_CONDUCT_SCALE],
    ...(await promotionOnCard(ctx, studentId, term, shape.year.id, cls)),
    issuedOn: isoDay(ctx.services.now()),
  };
}

/** The year's card states the promotion decision (D62): Promoted to / Condition in / Retained in. */
async function promotionOnCard(
  ctx: RequestCtx,
  studentId: string,
  term: Term,
  yearId: string,
  cls: { id: string; name: string; next_class_id: string | null },
): Promise<Pick<ReportCardData, "promotion" | "statusBadge">> {
  if (term.scope !== "year") return { promotion: null };
  const d = await ctx.tx.promotionDecisions.findFirst({ where: { student_id: studentId, year_id: yearId } });
  if (!d) return { promotion: null };
  const next = cls.next_class_id
    ? await ctx.tx.classes.findUnique({ where: { id: cls.next_class_id } })
    : null;
  // Summer school subjects in the class's report card order.
  const order = await ctx.tx.classSubjects.findMany({
    where: { class_id: cls.id },
    orderBy: { sequence: "asc" },
  });
  const named = await ctx.tx.subjects.findMany({ where: { id: { in: d.condition_subjects } } });
  const at = (id: string) => order.findIndex((o) => o.subject_id === id);
  const subjectNames = d.condition_subjects.length
    ? [...named]
        .sort((a, b) => at(a.id) - at(b.id))
        .map((s) => s.name)
        .join(", ")
    : null;
  switch (d.decision) {
    case "promote":
      return {
        statusBadge: t("pdf.badgePromoted"),
        promotion: { promotedTo: next?.name ?? t("pdf.nextClass"), conditionIn: null, retainedIn: null },
      };
    case "graduate":
      return { statusBadge: t("pdf.badgeGraduated"), promotion: null };
    case "conditional":
      return { promotion: { promotedTo: null, conditionIn: subjectNames, retainedIn: null } };
    case "repeat":
      return { promotion: { promotedTo: null, conditionIn: null, retainedIn: cls.name } };
    default:
      return { promotion: null };
  }
}

/** The Nursery/KG card (11.5): skill areas and items with one rating word per period. */
async function buildRatingSnapshot(
  ctx: RequestCtx,
  studentId: string,
  term: Term,
  sectionId: string,
): Promise<RatingReportCardData> {
  const shape = await yearShape(ctx, term);
  const section = await ctx.tx.sections.findUniqueOrThrow({ where: { id: sectionId } });
  const cls = await ctx.tx.classes.findUniqueOrThrow({ where: { id: section.class_id } });
  const scheme = await ctx.tx.gradingSchemes.findFirst({
    where: { level_id: cls.level_id },
    orderBy: { version: "desc" },
  });
  const schemeDef = (scheme?.definition ?? {}) as Record<string, unknown>;
  const subjects = await classSubjects(ctx, cls.id, ["subject", "skill_area"]);
  const names = Object.fromEntries(subjects.map((s) => [s.code, s.name]));
  const areas = ratingAreasOf(schemeDef, names);
  const student = await ctx.tx.students.findUniqueOrThrow({ where: { id: studentId } });
  const school = await ctx.tx.schools.findUniqueOrThrow({ where: { id: ctx.school!.id } });
  const sectionCount = await ctx.tx.sections.count({ where: { class_id: cls.id, archived_at: null } });

  const periods = shape.periods.filter((p) =>
    overlaps(isoDay(p.starts_on), isoDay(p.ends_on), shape.range.from, shape.range.to),
  );
  const sheets = await ctx.tx.gradesheets.findMany({
    where: {
      section_id: sectionId,
      type: "rating",
      status: "released",
      subject_id: { in: subjects.map((s) => s.id) },
      period_id: { in: periods.map((p) => p.id) },
    },
  });
  const ratings = sheets.length
    ? await ctx.tx.gradesheetRatings.findMany({
        where: { gradesheet_id: { in: sheets.map((g) => g.id) }, student_id: studentId },
      })
    : [];
  const ratingFor = (sheetId: string, itemKey: string) =>
    ratings.find((r) => r.gradesheet_id === sheetId && r.item_key === itemKey);

  const cardAreas = subjects.map((s) => {
    const area = areas.find((a) => a.key === s.code);
    return {
      name: s.name,
      items: (area?.items ?? []).map((item) => ({
        label: item.label,
        ratings: periods.map((p) => {
          const sheet = sheets.find((g) => g.subject_id === s.id && g.period_id === p.id);
          const r = sheet && ratingFor(sheet.id, item.key);
          return r ? (r.not_assessed ? null : (r.rating_code ?? null)) : null;
        }),
      })),
    };
  });

  // Days present and absent are counted from attendance for the term, never typed (D53).
  const att = await ctx.tx.$queryRaw<{ status: string }[]>`
    SELECT r.status::text FROM attendance_records r JOIN attendance_sessions a ON a.id = r.session_id
    WHERE r.student_id = ${studentId}::uuid AND a.date BETWEEN ${shape.range.from}::date AND ${shape.range.to}::date`;
  const daysPresent = att.filter((r) => r.status === "present" || r.status === "late").length;
  const daysAbsent = att.filter((r) => r.status === "absent" || r.status === "excused").length;

  // Remarks, same rule as the number card (RES-09).
  const lastPeriod = [...periods].reverse()[0];
  const remarks = await ctx.tx.comments.findMany({ where: { student_id: studentId } });
  const teacherComment =
    (lastPeriod &&
      remarks.find((c) => c.kind === "teacher" && c.scope === "period" && c.scope_id === lastPeriod.id)
        ?.text) ||
    null;
  const cardSemesterId = lastPeriod?.semester_id;
  const principalComment =
    (cardSemesterId &&
      remarks.find((c) => c.kind === "principal" && c.scope === "semester" && c.scope_id === cardSemesterId)
        ?.text) ||
    null;

  const promotion =
    term.scope === "year"
      ? await promotionOnCard(ctx, studentId, term, shape.year.id, cls)
      : { promotion: null };

  return {
    school: {
      name: school.name,
      address: school.address ?? null,
      contact:
        [school.email ? `Email: ${school.email}` : "", school.phone ? `Tel: ${school.phone}` : ""]
          .filter(Boolean)
          .join(" · ") || null,
    },
    reference: "",
    student: {
      name: [student.first_name, student.middle_name, student.last_name].filter(Boolean).join(" "),
      classLabel: sectionCount > 1 ? `${cls.name}${section.name}` : cls.name,
      yearName: shape.year.name,
      admissionNumber: student.admission_number,
    },
    periodNames: periods.map((p) => p.name),
    scale: ratingScaleOf(schemeDef),
    areas: cardAreas,
    daysPresent,
    daysAbsent,
    teacherComment,
    principalComment,
    promotion: promotion.promotion
      ? {
          promotedTo: promotion.promotion.promotedTo ?? null,
          retainedIn: promotion.promotion.retainedIn ?? null,
        }
      : null,
    issuedOn: isoDay(ctx.services.now()),
  };
}

/** JSON with object keys sorted: the database stores JSON with its own key order. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** Compare two cards, ignoring the issue date and reference. */
const sameCard = (a: ReportCardData, b: ReportCardData) =>
  stable({ ...a, issuedOn: null, reference: "" }) === stable({ ...b, issuedOn: null, reference: "" });

export type IssueOutcome = "made" | "new_version" | "unchanged" | "not_complete" | "not_enrolled";

/** Make (or update) one student's card for a term. Only complete terms get a card. */
export async function issueCard(ctx: RequestCtx, studentId: string, term: Term): Promise<IssueOutcome> {
  const status = await cardStatus(ctx, studentId, term);
  if (status.state !== "ready") return status.state;
  const { kind } = await schemeForSection(ctx, status.sectionId!);
  const snapshot: ReportCardData | RatingReportCardData =
    kind === "rating"
      ? await buildRatingSnapshot(ctx, studentId, term, status.sectionId!)
      : await buildSnapshot(ctx, studentId, term, status.sectionId!);
  const last = await ctx.tx.reportCards.findFirst({
    where: { student_id: studentId, scope: term.scope, scope_id: term.scopeId },
    orderBy: { version: "desc" },
  });
  if (last && sameCard(last.snapshot as unknown as ReportCardData, snapshot as ReportCardData))
    return "unchanged";
  let reference = last?.reference;
  if (!reference) {
    const shape = await yearShape(ctx, term);
    const yyyy = isoDay(shape.year.starts_on).slice(0, 4);
    const n = await nextCounter(ctx.tx, ctx.school!.id, "report_card", yyyy);
    reference = `${ctx.school!.code}-RC-${yyyy}-${String(n).padStart(4, "0")}`;
  }
  snapshot.reference = reference;
  const now = ctx.services.now();
  const delayHours = Number(ctx.school!.settings.portal_release_delay_hours ?? 0);
  const id = uuidv7();
  await ctx.tx.reportCards.create({
    data: {
      id,
      school_id: ctx.school!.id,
      student_id: studentId,
      scope: term.scope,
      scope_id: term.scopeId,
      kind,
      version: (last?.version ?? 0) + 1,
      reference,
      snapshot: snapshot as unknown as object,
      released_at: now,
      visible_from: new Date(now.getTime() + delayHours * 3600_000),
      created_by: ctx.user!.id,
    },
  });
  // The worker keeps a PDF of this version (D67).
  await ctx.services.jobs.send(
    ctx.tx,
    QUEUES.pdfReportCards,
    { schoolId: ctx.school!.id, cardId: id },
    { singletonKey: `card:${id}` },
  );
  return last ? "new_version" : "made";
}

/** The terms a released gradesheet can complete: its period (if any), its semester and the year. */
export async function termsOfSheet(
  ctx: RequestCtx,
  gs: { type: string; period_id: string | null; semester_id: string | null },
): Promise<Term[]> {
  const semesterId =
    gs.semester_id ??
    (await ctx.tx.markingPeriods.findUniqueOrThrow({ where: { id: gs.period_id! } })).semester_id;
  const sem = await ctx.tx.semesters.findUniqueOrThrow({ where: { id: semesterId } });
  return [
    ...(gs.type === "period" && gs.period_id ? [{ scope: "period" as const, scopeId: gs.period_id }] : []),
    { scope: "semester" as const, scopeId: semesterId },
    { scope: "year" as const, scopeId: sem.year_id },
  ];
}

/** Card for printing: the stored snapshot, marked "replaced" when a newer version exists. */
export async function cardForPrint(ctx: RequestCtx, id: string) {
  const card = await ctx.tx.reportCards.findUnique({ where: { id } });
  if (!card) throw new AppError("NOT_FOUND");
  const versions = await ctx.tx.reportCards.findMany({
    where: { student_id: card.student_id, scope: card.scope, scope_id: card.scope_id },
    orderBy: { version: "desc" },
    select: { id: true, version: true, released_at: true, visible_from: true },
  });
  const replaced = versions[0]!.id !== card.id;
  return {
    card,
    kind: card.kind,
    versions,
    snapshot: { ...(card.snapshot as unknown as ReportCardData), replaced },
  };
}

/** A short name for the term, for lists: "Period 2", "1st Semester", "2026/2027". */
export async function termName(ctx: RequestCtx, term: Term): Promise<string> {
  return (await yearShape(ctx, term)).range.name;
}

/** Students who were in the class at any time during the term, by last name. */
export async function studentsInClassForTerm(
  ctx: RequestCtx,
  sectionId: string,
  term: { scope: string; scopeId: string },
) {
  let from: string, to: string;
  if (term.scope === "period") {
    const p = await ctx.tx.markingPeriods.findUnique({ where: { id: term.scopeId } });
    if (!p) throw new AppError("NOT_FOUND");
    [from, to] = [isoDay(p.starts_on), isoDay(p.ends_on)];
  } else if (term.scope === "semester") {
    const s = await ctx.tx.semesters.findUnique({ where: { id: term.scopeId } });
    if (!s) throw new AppError("NOT_FOUND");
    [from, to] = [isoDay(s.starts_on), isoDay(s.ends_on)];
  } else {
    const y = await ctx.tx.academicYears.findUnique({ where: { id: term.scopeId } });
    if (!y) throw new AppError("NOT_FOUND");
    [from, to] = [isoDay(y.starts_on), isoDay(y.ends_on)];
  }
  const enr = await ctx.tx.enrollments.findMany({ where: { section_id: sectionId } });
  const ids = [
    ...new Set(
      enr
        .filter((e) => overlaps(isoDay(e.starts_on), e.ends_on ? isoDay(e.ends_on) : null, from, to))
        .map((e) => e.student_id),
    ),
  ];
  return ctx.tx.students.findMany({
    where: { id: { in: ids } },
    orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
  });
}
