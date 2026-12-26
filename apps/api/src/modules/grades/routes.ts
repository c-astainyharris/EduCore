// Gradesheets (spec 11: RES-01..12; D40). Teachers create their own tests and exams, enter
// grades and send the gradesheet to the principal. The principal (or a delegate) sends it
// back with a reason or releases it. Released grades are frozen (database trigger).
import { z } from "zod";
import {
  DEFAULT_SCHEME,
  display,
  gradeBand,
  periodResult,
  type AssessmentDef,
  type Cell,
  type NumberScheme,
} from "@educore/calc";
import {
  assessmentCreateSchema,
  gradesheetCreateSchema,
  hasPermission,
  reasonSchema,
  scoresPutSchema,
  uuid,
  uuidv7,
  widestScope,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { selfApprovalAllowed } from "../approvals/eligibility.js";
import { notifyUsers } from "../notifications/notify.js";
import { classReportRoutes } from "./classReports.js";
import { promotionRoutes } from "./promotions.js";
import { broadsheetXlsx, buildResults, refreshSemesterAndYear, resultsQuery } from "./results.js";
import {
  cardForPrint,
  cardStatus,
  issueCard,
  requireWholeSchool,
  studentsInClassForTerm,
  termName,
  termsOfSheet,
  type IssueOutcome,
} from "./reportCards.js";
import { isUsable } from "@educore/shared";
import { missingRatingCells, ratingItemsOf, ratingScaleOf } from "./ratingDef.js";

type Gradesheet = NonNullable<Awaited<ReturnType<RequestCtx["tx"]["gradesheets"]["findUnique"]>>>;

export async function loadSheet(ctx: RequestCtx, id: string): Promise<Gradesheet> {
  const gs = await ctx.tx.gradesheets.findUnique({ where: { id } });
  if (!gs) throw new AppError("NOT_FOUND");
  // Record check: a teacher sees only gradesheets they own; release-holders see all.
  if (!hasPermission(ctx.perms, "grades.release") && gs.teacher_membership_id !== ctx.membership!.id)
    throw new AppError("NOT_FOUND");
  return gs;
}

function assertOwnerTeacher(ctx: RequestCtx, gs: Gradesheet) {
  if (gs.teacher_membership_id !== ctx.membership!.id) throw new AppError("FORBIDDEN");
  if (gs.status !== "draft" && gs.status !== "returned") throw new AppError("INVALID_STATE");
}

export async function roster(ctx: RequestCtx, sectionId: string) {
  const enr = await ctx.tx.enrollments.findMany({
    where: { section_id: sectionId, status: "active" },
    select: { student_id: true },
  });
  return ctx.tx.students.findMany({
    where: { id: { in: enr.map((e) => e.student_id) } },
    orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
    select: { id: true, first_name: true, last_name: true, admission_number: true },
  });
}

/** "MATH · Grade 7 A" for notices and messages. */
export async function sheetLabel(ctx: RequestCtx, gs: Gradesheet): Promise<string> {
  const [subject, section] = await Promise.all([
    ctx.tx.subjects.findUnique({ where: { id: gs.subject_id }, select: { name: true } }),
    ctx.tx.sections.findUnique({ where: { id: gs.section_id }, select: { name: true, class_id: true } }),
  ]);
  const cls = section
    ? await ctx.tx.classes.findUnique({ where: { id: section.class_id }, select: { name: true } })
    : null;
  return [subject?.name, cls?.name, section?.name].filter(Boolean).join(" · ");
}

export async function event(
  ctx: RequestCtx,
  gradesheetId: string,
  action: string,
  reason: string | null = null,
) {
  await ctx.tx.gradesheetEvents.create({
    data: {
      id: uuidv7(),
      school_id: ctx.school!.id,
      gradesheet_id: gradesheetId,
      action,
      actor: ctx.user!.id,
      reason,
    },
  });
}

const listQuery = z
  .object({
    sectionId: uuid.optional(),
    subjectId: uuid.optional(),
    periodId: uuid.optional(),
    status: z.enum(["draft", "submitted", "returned", "released"]).optional(),
  })
  .strict();

export const gradesRoutes: RouteDef[] = [
  ...classReportRoutes,
  ...promotionRoutes,
  route({
    method: "get",
    path: "/gradesheets",
    feature: "grades",
    permission: { anyOf: ["grades.enter", "grades.release"] },
    query: listQuery,
    summary: "Gradesheets: a teacher's own, or all for the principal",
    handler: async (ctx, { query }) => {
      const own = !hasPermission(ctx.perms, "grades.release");
      const rows = await ctx.tx.gradesheets.findMany({
        where: {
          ...(own ? { teacher_membership_id: ctx.membership!.id } : {}),
          ...(query.sectionId ? { section_id: query.sectionId } : {}),
          ...(query.subjectId ? { subject_id: query.subjectId } : {}),
          ...(query.periodId ? { period_id: query.periodId } : {}),
          ...(query.status ? { status: query.status } : {}),
        },
        orderBy: { updated_at: "desc" },
        take: 200,
      });
      const subjects = await ctx.tx.subjects.findMany({
        where: { id: { in: rows.map((r) => r.subject_id) } },
      });
      const periods = await ctx.tx.markingPeriods.findMany({
        where: { id: { in: rows.flatMap((r) => (r.period_id ? [r.period_id] : [])) } },
      });
      const sections = await ctx.tx.sections.findMany({
        where: { id: { in: rows.map((r) => r.section_id) } },
      });
      const classes = await ctx.tx.classes.findMany({
        where: { id: { in: sections.map((s) => s.class_id) } },
      });
      const teachers = await ctx.tx.schoolMemberships.findMany({
        where: { id: { in: rows.map((r) => r.teacher_membership_id) } },
      });
      return {
        body: {
          data: rows.map((r) => {
            const sec = sections.find((s) => s.id === r.section_id)!;
            return {
              id: r.id,
              type: r.type,
              status: r.status,
              version: r.version,
              subject: subjects.find((s) => s.id === r.subject_id)?.name,
              period: periods.find((p) => p.id === r.period_id)?.name ?? null,
              classLabel: `${classes.find((c) => c.id === sec.class_id)?.name ?? ""}${sec.name}`,
              teacher: teachers.find((t) => t.id === r.teacher_membership_id)?.display_name,
              returnReason: r.return_reason,
              updatedAt: r.updated_at,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/gradesheets",
    feature: "grades",
    permission: "grades.enter",
    body: gradesheetCreateSchema,
    summary: "Open a gradesheet for an assigned section and subject (RES-01)",
    handler: async (ctx, { body }) => {
      const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      const assigned =
        year &&
        (await ctx.tx.teacherAssignments.findFirst({
          where: {
            year_id: year.id,
            membership_id: ctx.membership!.id,
            section_id: body.sectionId,
            subject_id: body.subjectId,
          },
        }));
      if (!assigned) throw new AppError("FORBIDDEN");
      if (
        (body.type === "period" || body.type === "rating") !== !!body.periodId ||
        (body.type === "exam") !== !!body.semesterId
      )
        throw new AppError("VALIDATION_FAILED");
      const section = await ctx.tx.sections.findUniqueOrThrow({ where: { id: body.sectionId } });
      const cls = await ctx.tx.classes.findUniqueOrThrow({ where: { id: section.class_id } });
      const scheme = await ctx.tx.gradingSchemes.findFirst({
        where: { level_id: cls.level_id },
        orderBy: { version: "desc" },
      });
      if (!scheme) throw new AppError("INVALID_STATE", { details: { reason: "no_grading_rules" } });
      if ((scheme.kind === "rating") !== (body.type === "rating"))
        throw new AppError("VALIDATION_FAILED", {
          fields: { type: "This level uses " + scheme.kind + " grading" },
        });
      const id = uuidv7();
      await ctx.tx.gradesheets.create({
        data: {
          id,
          school_id: ctx.school!.id,
          section_id: body.sectionId,
          subject_id: body.subjectId,
          type: body.type,
          period_id: body.periodId ?? null,
          semester_id: body.semesterId ?? null,
          scheme_id: scheme.id,
          teacher_membership_id: ctx.membership!.id,
          teacher_user_id: ctx.user!.id,
          created_by: ctx.user!.id,
        },
      });
      await event(ctx, id, "create");
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "get",
    path: "/gradesheets/:id",
    feature: "grades",
    permission: { anyOf: ["grades.enter", "grades.release"] },
    summary: "A gradesheet with its tests, students and grades (RES-03)",
    handler: async (ctx, { params }) => {
      const gs = await loadSheet(ctx, idParam(params));
      const assessments = await ctx.tx.assessments.findMany({
        where: { gradesheet_id: gs.id },
        orderBy: { created_at: "asc" },
      });
      const scores = await ctx.tx.assessmentScores.findMany({
        where: { assessment_id: { in: assessments.map((a) => a.id) } },
      });
      const students = await roster(ctx, gs.section_id);
      const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
      const events = await ctx.tx.gradesheetEvents.findMany({
        where: { gradesheet_id: gs.id },
        orderBy: { created_at: "asc" },
      });
      const subject = await ctx.tx.subjects.findUnique({ where: { id: gs.subject_id } });
      const ratingCells =
        scheme.kind === "rating"
          ? await ctx.tx.gradesheetRatings.findMany({ where: { gradesheet_id: gs.id } })
          : [];
      const section = await ctx.tx.sections.findUnique({ where: { id: gs.section_id } });
      const klass = section ? await ctx.tx.classes.findUnique({ where: { id: section.class_id } }) : null;
      const period = gs.period_id
        ? await ctx.tx.markingPeriods.findUnique({ where: { id: gs.period_id } })
        : null;
      return {
        body: {
          title: {
            subject: subject?.name ?? "",
            classLabel: `${klass?.name ?? ""}${section?.name ?? ""}`,
            period: period?.name ?? null,
          },
          id: gs.id,
          type: gs.type,
          status: gs.status,
          version: gs.version,
          returnReason: gs.return_reason,
          schemeKind: scheme.kind,
          ratingScale: ratingScaleOf(scheme.definition),
          ratingItems: ratingItemsOf(scheme.definition, subject?.code ?? ""),
          ratings: ratingCells.map((r) => ({
            studentId: r.student_id,
            itemKey: r.item_key,
            ratingCode: r.rating_code,
            notAssessed: r.not_assessed,
          })),
          categories: (scheme.definition as unknown as NumberScheme).categories ?? [],
          assessments: assessments.map((a) => ({
            id: a.id,
            category: a.category,
            title: a.title,
            maxScore: Number(a.max_score),
            givenOn: a.given_on,
          })),
          students: students.map((s) => ({
            id: s.id,
            name: `${s.first_name} ${s.last_name}`,
            admissionNumber: s.admission_number,
          })),
          cells: scores.map((c) => ({
            assessmentId: c.assessment_id,
            studentId: c.student_id,
            score: c.score === null ? null : Number(c.score),
            flag: c.flag,
          })),
          history: events.map((e) => ({ action: e.action, at: e.created_at, reason: e.reason })),
          canEdit:
            gs.teacher_membership_id === ctx.membership!.id &&
            (gs.status === "draft" || gs.status === "returned"),
          canRelease:
            hasPermission(ctx.perms, "grades.release") &&
            gs.status === "submitted" &&
            gs.teacher_user_id !== ctx.user!.id,
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/gradesheets/:id/assessments",
    feature: "grades",
    permission: "grades.enter",
    body: assessmentCreateSchema,
    summary: "Add a test, quiz, homework or exam with its highest score (RES-02)",
    handler: async (ctx, { params, body }) => {
      const gs = await loadSheet(ctx, idParam(params));
      assertOwnerTeacher(ctx, gs);
      const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
      const cats = ((scheme.definition as unknown as NumberScheme).categories ?? []).map((c) => c.name);
      if (gs.type === "period" && !cats.includes(body.category))
        throw new AppError("VALIDATION_FAILED", { fields: { category: `Use one of: ${cats.join(", ")}` } });
      const id = uuidv7();
      await ctx.tx.assessments.create({
        data: {
          id,
          school_id: ctx.school!.id,
          gradesheet_id: gs.id,
          category: body.category,
          title: body.title,
          given_on: body.givenOn ? new Date(`${body.givenOn}T00:00:00Z`) : null,
          max_score: body.maxScore,
        },
      });
      await ctx.tx.gradesheets.update({ where: { id: gs.id }, data: { version: { increment: 1 } } });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "put",
    path: "/gradesheets/:id/scores",
    feature: "grades",
    permission: "grades.enter",
    body: scoresPutSchema,
    summary: "Save grades; version must match (RES-03, 15.1 concurrency)",
    handler: async (ctx, { params, body }) => {
      const gs = await loadSheet(ctx, idParam(params));
      assertOwnerTeacher(ctx, gs);
      if (gs.version !== body.version)
        throw new AppError("VERSION_CONFLICT", { details: { version: gs.version } });
      const assessments = await ctx.tx.assessments.findMany({ where: { gradesheet_id: gs.id } });
      const studentIds = new Set((await roster(ctx, gs.section_id)).map((s) => s.id));
      for (const cell of body.cells) {
        const a = assessments.find((x) => x.id === cell.assessmentId);
        if (!a || !studentIds.has(cell.studentId)) throw new AppError("NOT_FOUND");
        if (cell.score !== null && cell.score > Number(a.max_score))
          throw new AppError("SCORE_OUT_OF_RANGE", { details: { assessmentId: a.id } });
        await ctx.tx.$executeRaw`
          INSERT INTO assessment_scores (id, school_id, assessment_id, student_id, score, flag)
          VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${a.id}::uuid, ${cell.studentId}::uuid, ${cell.score}::numeric, ${cell.flag}::score_flag)
          ON CONFLICT (assessment_id, student_id) DO UPDATE SET score = EXCLUDED.score, flag = EXCLUDED.flag, updated_at = now()`;
      }
      const next = await ctx.tx.gradesheets.update({
        where: { id: gs.id },
        data: { version: { increment: 1 } },
      });
      return { body: { version: next.version } };
    },
  }),
  route({
    method: "post",
    path: "/gradesheets/:id/submit",
    feature: "grades",
    permission: "grades.enter",
    summary: "Send the finished gradesheet to the principal; every box must be filled (RES-03, RES-04)",
    handler: async (ctx, { params }) => {
      const gs = await loadSheet(ctx, idParam(params));
      assertOwnerTeacher(ctx, gs);
      if (gs.type === "rating") {
        const missing = await missingRatingCells(ctx.tx, gs);
        if (missing) throw new AppError("GRADESHEET_INCOMPLETE", { details: { missing } });
      } else {
        const assessments = await ctx.tx.assessments.findMany({ where: { gradesheet_id: gs.id } });
        if (gs.type === "period") {
          const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
          const cats = (scheme.definition as unknown as NumberScheme).categories ?? [];
          const empty = cats
            .filter((c) => !assessments.some((a) => a.category === c.name))
            .map((c) => c.name);
          if (empty.length) throw new AppError("CATEGORY_EMPTY", { details: { categories: empty } });
        }
        if (assessments.length === 0) throw new AppError("GRADESHEET_INCOMPLETE");
        const students = await roster(ctx, gs.section_id);
        const filled = await ctx.tx.assessmentScores.count({
          where: {
            assessment_id: { in: assessments.map((a) => a.id) },
            student_id: { in: students.map((s) => s.id) },
          },
        });
        if (filled < assessments.length * students.length)
          throw new AppError("GRADESHEET_INCOMPLETE", {
            details: { missing: assessments.length * students.length - filled },
          });
      }
      await ctx.tx.gradesheets.update({
        where: { id: gs.id },
        data: { status: "submitted", return_reason: null, version: { increment: 1 } },
      });
      await event(ctx, gs.id, "submit");
      await audit(ctx, { action: "gradesheet.submit", targetType: "gradesheet", targetId: gs.id });
      return { body: { status: "submitted" } };
    },
  }),
  route({
    method: "post",
    path: "/gradesheets/:id/return",
    feature: "grades",
    permission: "grades.release",
    body: reasonSchema,
    summary: "Send back to the teacher with a reason (RES-04)",
    handler: async (ctx, { params, body }) => {
      const gs = await loadSheet(ctx, idParam(params));
      if (gs.status !== "submitted") throw new AppError("INVALID_STATE");
      await ctx.tx.gradesheets.update({
        where: { id: gs.id },
        data: { status: "returned", return_reason: body.reason, version: { increment: 1 } },
      });
      await event(ctx, gs.id, "return", body.reason);
      await audit(ctx, {
        action: "gradesheet.return",
        targetType: "gradesheet",
        targetId: gs.id,
        reason: body.reason,
      });
      await notifyUsers(ctx, [gs.teacher_user_id], {
        kind: "gradesheet.returned",
        title: `Gradesheet sent back: ${await sheetLabel(ctx, gs)}`,
        body: body.reason,
        link: `/gradesheets/${gs.id}`,
      });
      return { body: { status: "returned" } };
    },
  }),
  route({
    method: "post",
    path: "/gradesheets/:id/release",
    feature: "grades",
    permission: "grades.release",
    body: z.object({ reason: z.string().trim().min(10).max(500).optional() }).strict(),
    summary:
      "Release: compute and store results, freeze grades; never by the teacher who entered them (RES-05, SOD-02)",
    handler: async (ctx, { params, body }) => {
      const gs = await loadSheet(ctx, idParam(params));
      const selfApproved = await releaseSheet(ctx, gs, body.reason ?? null);
      return { body: { status: "released", selfApproved } };
    },
  }),
  route({
    method: "post",
    path: "/gradesheets/release-section",
    feature: "grades",
    permission: "grades.release",
    body: z.object({ sectionId: uuid, periodId: uuid.optional(), semesterId: uuid.optional() }).strict(),
    summary:
      "Release every gradesheet of a class that is waiting; ones the releaser entered are left for someone else (RES-05)",
    handler: async (ctx, { body }) => {
      const waiting = await ctx.tx.gradesheets.findMany({
        where: {
          section_id: body.sectionId,
          status: "submitted",
          ...(body.periodId ? { period_id: body.periodId } : {}),
          ...(body.semesterId ? { semester_id: body.semesterId } : {}),
        },
        orderBy: { created_at: "asc" },
      });
      let released = 0;
      const skipped: { id: string; reason: "self_release" }[] = [];
      for (const gs of waiting) {
        if (gs.teacher_user_id === ctx.user!.id) {
          skipped.push({ id: gs.id, reason: "self_release" }); // one at a time, with a reason (D39)
          continue;
        }
        await releaseSheet(ctx, gs, null);
        released++;
      }
      return { body: { released, skipped } };
    },
  }),
  route({
    method: "get",
    path: "/results",
    feature: "grades",
    permission: { anyOf: ["grades.release", "report.read"] },
    query: resultsQuery,
    summary:
      "Results of a class for a period, semester or year: marks, averages, position (RES-05, RES-08, 11.4)",
    handler: async (ctx, { query }) => ({ body: await buildResults(ctx, query) }),
  }),
  route({
    method: "get",
    path: "/report-cards",
    feature: "report_cards",
    permission: "report.read",
    query: resultsQuery,
    summary:
      "Report cards of a class for a period, semester or year; school-wide staff only, never teachers (RES-07, D59)",
    handler: async (ctx, { query }) => {
      requireWholeSchool(ctx);
      const term = { scope: query.scope, scopeId: query.scopeId };
      const students = await studentsInClassForTerm(ctx, query.sectionId, term);
      const rows = [];
      for (const st of students) {
        const status = await cardStatus(ctx, st.id, term);
        const card = await ctx.tx.reportCards.findFirst({
          where: { student_id: st.id, scope: term.scope, scope_id: term.scopeId },
          orderBy: { version: "desc" },
        });
        rows.push({
          studentId: st.id,
          name: [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" "),
          admissionNumber: st.admission_number,
          state: status.state,
          missing: status.missing,
          card: card
            ? {
                id: card.id,
                reference: card.reference,
                version: card.version,
                issuedOn: isoDay(card.released_at),
              }
            : null,
        });
      }
      return { body: { termName: await termName(ctx, term), rows } };
    },
  }),
  route({
    method: "post",
    path: "/report-cards/batch",
    feature: "report_cards",
    permission: "report.read",
    body: resultsQuery,
    summary:
      "Make or update the report cards of a class; complete students only; old versions kept (RES-07, 11.6)",
    handler: async (ctx, { body }) => {
      requireWholeSchool(ctx);
      const term = { scope: body.scope, scopeId: body.scopeId };
      const counts: Record<IssueOutcome, number> = {
        made: 0,
        new_version: 0,
        unchanged: 0,
        not_complete: 0,
        not_enrolled: 0,
      };
      for (const st of await studentsInClassForTerm(ctx, body.sectionId, term))
        counts[await issueCard(ctx, st.id, term)]++;
      await audit(ctx, {
        action: "report_card.batch",
        targetType: "section",
        targetId: body.sectionId,
        diff: { ...term, ...counts },
      });
      return { body: counts };
    },
  }),
  route({
    method: "get",
    path: "/report-cards/:id",
    feature: "report_cards",
    permission: "report.read",
    summary: "One report card for printing, from its stored snapshot, with its versions (11.6)",
    handler: async (ctx, { params }) => {
      requireWholeSchool(ctx);
      const { snapshot, versions, kind } = await cardForPrint(ctx, idParam(params));
      return {
        body: {
          kind,
          snapshot,
          versions: versions.map((v) => ({ id: v.id, version: v.version, issuedOn: isoDay(v.released_at) })),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/broadsheets",
    feature: "report_cards",
    permission: "report.read",
    query: resultsQuery,
    summary: "Grade list (broadsheet) of a class as an Excel file; the screen prints the PDF (RES-07)",
    handler: async (ctx, { query }) => {
      const d = await buildResults(ctx, query);
      return {
        body: null,
        file: {
          data: await broadsheetXlsx(ctx.school!.name, d),
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          filename: `Broadsheet ${d.classLabel} ${d.scopeName} ${d.yearName.replace("/", "-")}.xlsx`,
        },
      };
    },
  }),
];

/**
 * Release one submitted gradesheet: SOD-02 check, period results, then semester and year
 * results for the students on it once every piece is released (RES-05, RES-08).
 */
async function releaseSheet(ctx: RequestCtx, gs: Gradesheet, reason: string | null): Promise<boolean> {
  if (gs.status !== "submitted") throw new AppError("INVALID_STATE");
  let selfApproved = false;
  if (gs.teacher_user_id === ctx.user!.id) {
    selfApproved = await selfApprovalAllowed(
      ctx.tx,
      ctx.school!.settings,
      "grades.release",
      ctx.user!.id,
      ctx.services.now(),
    );
    if (!selfApproved) throw new AppError("SELF_RELEASE");
    if (!reason)
      throw new AppError("VALIDATION_FAILED", {
        fields: { reason: "A reason is needed for a one-person release" },
      });
  }
  if (gs.type === "period") await storePeriodResults(ctx, gs);
  await ctx.tx.gradesheets.update({
    where: { id: gs.id },
    data: {
      status: "released",
      released_by: ctx.user!.id,
      released_at: ctx.services.now(),
      self_approved: selfApproved,
      version: { increment: 1 },
    },
  });
  if (gs.type === "period" || gs.type === "exam") {
    const semesterId =
      gs.semester_id ??
      (await ctx.tx.markingPeriods.findUniqueOrThrow({ where: { id: gs.period_id! } })).semester_id;
    const assessments = await ctx.tx.assessments.findMany({
      where: { gradesheet_id: gs.id },
      select: { id: true },
    });
    const scored = await ctx.tx.assessmentScores.findMany({
      where: { assessment_id: { in: assessments.map((a) => a.id) } },
      select: { student_id: true },
      distinct: ["student_id"],
    });
    const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
    await refreshSemesterAndYear(ctx, {
      subjectId: gs.subject_id,
      semesterId,
      studentIds: scored.map((x) => x.student_id),
      schemeId: scheme.id,
      def: { ...DEFAULT_SCHEME, ...(scheme.definition as unknown as Partial<NumberScheme>) } as NumberScheme,
    });
    // The system makes report cards for students whose term is now complete (RES-05, D59).
    if (isUsable(ctx.features, "report_cards"))
      for (const term of await termsOfSheet(ctx, gs))
        for (const x of scored) await issueCard(ctx, x.student_id, term);
  } else if (gs.type === "rating" && isUsable(ctx.features, "report_cards")) {
    // Rating sheets feed the Nursery/KG cards the same way (11.5, D59).
    const rated = await ctx.tx.gradesheetRatings.findMany({
      where: { gradesheet_id: gs.id },
      select: { student_id: true },
      distinct: ["student_id"],
    });
    for (const term of await termsOfSheet(ctx, gs))
      for (const x of rated) await issueCard(ctx, x.student_id, term);
  }
  await event(ctx, gs.id, "release", reason);
  await audit(ctx, {
    action: "gradesheet.release",
    targetType: "gradesheet",
    targetId: gs.id,
    reason,
    selfApproved,
  });
  await notifyUsers(ctx, [gs.teacher_user_id], {
    kind: "gradesheet.released",
    title: `Grades released: ${await sheetLabel(ctx, gs)}`,
    link: `/gradesheets/${gs.id}`,
  });
  return selfApproved;
}

/** Number grading for one period gradesheet (11.4), stored per student at release. */
export async function storePeriodResults(ctx: RequestCtx, gs: Gradesheet) {
  const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
  const def = {
    ...DEFAULT_SCHEME,
    ...(scheme.definition as unknown as Partial<NumberScheme>),
  } as NumberScheme;
  const assessments = await ctx.tx.assessments.findMany({ where: { gradesheet_id: gs.id } });
  const defs: AssessmentDef[] = assessments.map((a) => ({
    id: a.id,
    category: a.category,
    maxScore: Number(a.max_score),
  }));
  const scores = await ctx.tx.assessmentScores.findMany({
    where: { assessment_id: { in: defs.map((d) => d.id) } },
  });
  const students = [...new Set(scores.map((s) => s.student_id))];
  for (const studentId of students) {
    const cells: Record<string, Cell> = {};
    for (const s of scores.filter((x) => x.student_id === studentId)) {
      cells[s.assessment_id] = s.flag ? { flag: s.flag } : { score: Number(s.score) };
    }
    const value = periodResult(def, defs, cells);
    await ctx.tx.$executeRaw`
      INSERT INTO student_results (id, school_id, student_id, subject_id, scope, scope_id, value, display, grade, scheme_id, source)
      VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${studentId}::uuid, ${gs.subject_id}::uuid, 'period', ${gs.period_id}::uuid,
              ${value ? value.toFixed(2) : null}::numeric, ${value ? display(value) : null}, ${value ? gradeBand(value, def.bands) : null}, ${scheme.id}::uuid, 'own')
      ON CONFLICT (student_id, subject_id, scope, scope_id) DO UPDATE SET value = EXCLUDED.value, display = EXCLUDED.display, grade = EXCLUDED.grade, scheme_id = EXCLUDED.scheme_id, updated_at = now()`;
  }
}

export const _scope = widestScope;
