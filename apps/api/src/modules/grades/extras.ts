// The rest of the grades spec (11.5, 11.7): rating entry for Nursery and Kindergarten
// (RES-10), corrections to released grades (RES-06), marks from the old school (RES-11)
// and the transcript of recorded years (RES-07).
import { z } from "zod";
import {
  DEFAULT_SCHEME,
  display,
  gradeBand,
  overlaps,
  toDec,
  type Dec,
  type NumberScheme,
} from "@educore/calc";
import type { Prisma } from "@educore/db";
import {
  correctionRequestSchema,
  isUsable,
  reasonSchema,
  ratingsPutSchema,
  transferGradesCreateSchema,
  uuidv7,
  widestScope,
} from "@educore/shared";
import type { TranscriptData } from "@educore/pdf";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { selfApprovalAllowed } from "../approvals/eligibility.js";
import { event, loadSheet, roster, sheetLabel, storePeriodResults } from "./routes.js";
import { notifyUsers } from "../notifications/notify.js";
import { issueCard, requireWholeSchool, termsOfSheet } from "./reportCards.js";
import { refreshSemesterAndYear, schemeForSection } from "./results.js";
import { ratingItemsOf, ratingScaleOf, saveRatingCells } from "./ratingDef.js";

const approveBody = z.object({ reason: z.string().trim().min(10).max(500).optional() }).strict();

/** SOD-01 like payment reversals: the requester may approve only in single-approver mode, with a reason. */
async function selfApprovalGuard(
  ctx: RequestCtx,
  permission: "correction.approve",
  requestedBy: string,
  reason: string | null,
): Promise<boolean> {
  if (requestedBy !== ctx.user!.id) return false;
  const ok = await selfApprovalAllowed(
    ctx.tx,
    ctx.school!.settings,
    permission,
    ctx.user!.id,
    ctx.services.now(),
  );
  if (!ok) throw new AppError("SELF_APPROVAL");
  if (!reason)
    throw new AppError("VALIDATION_FAILED", {
      fields: { reason: "A reason is needed for a one-person approval" },
    });
  return true;
}

/** The teacher who owns the sheet edits it while draft or returned (same rule as scores). */
function assertEditable(ctx: RequestCtx, gs: { teacher_membership_id: string; status: string }) {
  if (gs.teacher_membership_id !== ctx.membership!.id) throw new AppError("FORBIDDEN");
  if (gs.status !== "draft" && gs.status !== "returned") throw new AppError("INVALID_STATE");
}

// ------------------------------------------------------------------ RES-10 ratings

async function correctionOr404(ctx: RequestCtx, id: string) {
  const c = await ctx.tx.corrections.findUnique({ where: { id } });
  if (!c) throw new AppError("NOT_FOUND");
  return c;
}

async function studentOr404(ctx: RequestCtx, id: string) {
  const s = await ctx.tx.students.findUnique({ where: { id } });
  if (!s) throw new AppError("NOT_FOUND");
  return s;
}

async function schemeForStudentThen(ctx: RequestCtx, studentId: string, from: string, to: string) {
  const enr = await ctx.tx.enrollments.findMany({
    where: { student_id: studentId },
    orderBy: { starts_on: "desc" },
  });
  const pick =
    enr.find((e) => overlaps(isoDay(e.starts_on), e.ends_on ? isoDay(e.ends_on) : null, from, to)) ?? enr[0];
  if (!pick) throw new AppError("INVALID_STATE");
  return schemeForSection(ctx, pick.section_id);
}

export const gradeExtrasRoutes: RouteDef[] = [
  route({
    method: "put",
    path: "/gradesheets/:id/ratings",
    feature: "grades",
    permission: "grades.enter",
    body: ratingsPutSchema,
    summary: "Save Nursery and Kindergarten ratings; version must match (RES-10)",
    handler: async (ctx, { params, body }) => {
      const gs = await loadSheet(ctx, idParam(params));
      assertEditable(ctx, gs);
      if (gs.type !== "rating") throw new AppError("VALIDATION_FAILED");
      if (gs.version !== body.version)
        throw new AppError("VERSION_CONFLICT", { details: { version: gs.version } });
      const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
      const subject = await ctx.tx.subjects.findUniqueOrThrow({ where: { id: gs.subject_id } });
      const items = ratingItemsOf(scheme.definition, subject.code);
      const codes = new Set(ratingScaleOf(scheme.definition).map((w) => w.code));
      const itemKeys = new Set(items.map((i) => i.key));
      const students = new Set((await roster(ctx, gs.section_id)).map((s) => s.id));
      for (const c of body.cells) {
        if (!students.has(c.studentId) || !itemKeys.has(c.itemKey)) throw new AppError("NOT_FOUND");
        if (c.notAssessed) {
          if (c.ratingCode) throw new AppError("VALIDATION_FAILED");
        } else if (!c.ratingCode || !codes.has(c.ratingCode)) {
          throw new AppError("VALIDATION_FAILED", {
            fields: { ratingCode: "Choose one of the rating words, or mark not assessed" },
          });
        }
      }
      await saveRatingCells(ctx.tx, ctx.school!.id, gs.id, body.cells, ctx.user!.id);
      const next = await ctx.tx.gradesheets.update({
        where: { id: gs.id },
        data: { version: { increment: 1 } },
      });
      return { body: { version: next.version } };
    },
  }),

  // ------------------------------------------------------------------ RES-06 corrections

  route({
    method: "post",
    path: "/gradesheets/:id/corrections",
    feature: "grades",
    permission: "correction.request",
    body: correctionRequestSchema,
    summary: "Ask to change released grades; nothing changes until approved (RES-06)",
    handler: async (ctx, { params, body }) => {
      const gs = await loadSheet(ctx, idParam(params));
      const ownSheet = gs.teacher_membership_id === ctx.membership!.id;
      if (!ownSheet && widestScope(ctx.perms, "correction.request") !== "all")
        throw new AppError("FORBIDDEN");
      if (gs.status !== "released") throw new AppError("INVALID_STATE");
      const open = await ctx.tx.corrections.findFirst({
        where: { gradesheet_id: gs.id, status: "requested" },
      });
      if (open) throw new AppError("INVALID_STATE");

      const changes: Record<string, unknown> = {};
      if (body.cells?.length) {
        const assessments = await ctx.tx.assessments.findMany({ where: { gradesheet_id: gs.id } });
        const byId = new Map(assessments.map((a) => [a.id, a]));
        const students = new Set((await roster(ctx, gs.section_id)).map((s) => s.id));
        for (const c of body.cells) {
          const a = byId.get(c.assessmentId);
          if (!a || !students.has(c.studentId)) throw new AppError("NOT_FOUND");
          if (c.score !== null && c.score !== undefined && c.score > Number(a.max_score))
            throw new AppError("SCORE_OUT_OF_RANGE", { details: { assessmentId: a.id } });
        }
        changes.cells = body.cells;
      }
      if (body.ratings?.length) {
        if (gs.type !== "rating") throw new AppError("VALIDATION_FAILED");
        const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
        const subject = await ctx.tx.subjects.findUniqueOrThrow({ where: { id: gs.subject_id } });
        const items = ratingItemsOf(scheme.definition, subject.code);
        const codes = new Set(ratingScaleOf(scheme.definition).map((w) => w.code));
        const itemKeys = new Set(items.map((i) => i.key));
        const students = new Set((await roster(ctx, gs.section_id)).map((s) => s.id));
        for (const c of body.ratings) {
          if (!students.has(c.studentId) || !itemKeys.has(c.itemKey)) throw new AppError("NOT_FOUND");
          if (!c.notAssessed && (!c.ratingCode || !codes.has(c.ratingCode)))
            throw new AppError("VALIDATION_FAILED", { fields: { ratingCode: "Unknown rating word" } });
        }
        changes.ratings = body.ratings;
      }
      if (!Object.keys(changes).length) throw new AppError("VALIDATION_FAILED");

      const id = uuidv7();
      await ctx.tx.corrections.create({
        data: {
          id,
          school_id: ctx.school!.id,
          gradesheet_id: gs.id,
          changes: changes as Prisma.InputJsonValue,
          reason: body.reason,
          requested_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "correction.request",
        targetType: "gradesheet",
        targetId: gs.id,
        reason: body.reason,
      });
      return { status: 201, body: { id, status: "requested" } };
    },
  }),

  route({
    method: "get",
    path: "/gradesheets/:id/corrections",
    feature: "grades",
    permission: "correction.approve",
    summary: "Corrections waiting for a decision on this released sheet (RES-06)",
    handler: async (ctx, { params }) => {
      const gs = await loadSheet(ctx, idParam(params));
      const rows = await ctx.tx.corrections.findMany({
        where: { gradesheet_id: gs.id, status: "requested" },
        orderBy: { created_at: "asc" },
      });
      return {
        body: {
          data: rows.map((c) => ({
            id: c.id,
            reason: c.reason,
            changes: c.changes,
            createdAt: c.created_at.toISOString(),
            mine: c.requested_by === ctx.user!.id,
          })),
        },
      };
    },
  }),

  route({
    method: "post",
    path: "/corrections/:id/approve",
    feature: "grades",
    permission: "correction.approve",
    body: approveBody,
    summary:
      "Approve a correction; the freeze trigger lets it through and results are rebuilt (RES-06, SOD-01)",
    handler: async (ctx, { params, body }) => {
      const c = await correctionOr404(ctx, idParam(params));
      if (c.status !== "requested") throw new AppError("INVALID_STATE");
      const selfApproved = await selfApprovalGuard(
        ctx,
        "correction.approve",
        c.requested_by,
        body.reason ?? null,
      );
      const gs = await ctx.tx.gradesheets.findUniqueOrThrow({ where: { id: c.gradesheet_id } });
      const changes = c.changes as {
        cells?: { assessmentId: string; studentId: string; score: number | null; flag?: string | null }[];
        ratings?: { studentId: string; itemKey: string; ratingCode?: string | null; notAssessed?: boolean }[];
      };
      await ctx.tx.corrections.update({
        where: { id: c.id },
        data: { status: "approved", approved_by: ctx.user!.id, self_approved: selfApproved },
      });
      // The freeze trigger only lets released grades move for an approved correction (14.3).
      await ctx.tx.$executeRaw`SELECT set_config('app.correction_id', ${c.id}, true)`;
      const touched = new Set<string>();
      for (const cell of changes.cells ?? []) {
        touched.add(cell.studentId);
        await ctx.tx.$executeRaw`
        INSERT INTO assessment_scores (id, school_id, assessment_id, student_id, score, flag)
        VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${cell.assessmentId}::uuid, ${cell.studentId}::uuid,
                ${cell.score}::numeric, ${cell.flag ?? null}::score_flag)
        ON CONFLICT (assessment_id, student_id) DO UPDATE SET score = EXCLUDED.score, flag = EXCLUDED.flag, updated_at = now()`;
      }
      for (const r of changes.ratings ?? []) {
        touched.add(r.studentId);
        await ctx.tx.$executeRaw`
        INSERT INTO gradesheet_ratings (id, school_id, gradesheet_id, student_id, item_key, rating_code, not_assessed)
        VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${gs.id}::uuid, ${r.studentId}::uuid, ${r.itemKey}, ${r.ratingCode ?? null}, ${r.notAssessed === true})
        ON CONFLICT (gradesheet_id, student_id, item_key) DO UPDATE SET
          rating_code = EXCLUDED.rating_code, not_assessed = EXCLUDED.not_assessed, updated_at = now()`;
      }
      // Rebuild what the change feeds: period results, semester and year results, cards (D59).
      if (gs.type === "period") await storePeriodResults(ctx, gs);
      if (gs.type === "period" || gs.type === "exam") {
        const semesterId =
          gs.semester_id ??
          (await ctx.tx.markingPeriods.findUniqueOrThrow({ where: { id: gs.period_id! } })).semester_id;
        const scheme = await ctx.tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } });
        const studentIds = [...touched];
        if (studentIds.length)
          await refreshSemesterAndYear(ctx, {
            subjectId: gs.subject_id,
            semesterId,
            studentIds,
            schemeId: scheme.id,
            def: {
              ...DEFAULT_SCHEME,
              ...(scheme.definition as unknown as Partial<NumberScheme>),
            } as NumberScheme,
          });
      }
      if (isUsable(ctx.features, "report_cards"))
        for (const term of await termsOfSheet(ctx, gs))
          for (const studentId of touched) await issueCard(ctx, studentId, term);
      await event(ctx, gs.id, "corrected", body.reason ?? c.reason);
      await audit(ctx, {
        action: "correction.approve",
        targetType: "gradesheet",
        targetId: gs.id,
        reason: body.reason ?? c.reason,
        selfApproved,
      });
      await notifyUsers(ctx, [c.requested_by], {
        kind: "correction.decided",
        title: `Correction approved: ${await sheetLabel(ctx, gs)}`,
        body: body.reason ?? c.reason,
        link: `/gradesheets/${gs.id}`,
      });
      return { body: { status: "approved", selfApproved } };
    },
  }),

  route({
    method: "post",
    path: "/corrections/:id/reject",
    feature: "grades",
    permission: "correction.approve",
    body: reasonSchema,
    summary: "Say no to a correction; the grades stay as released (RES-06)",
    handler: async (ctx, { params, body }) => {
      const c = await correctionOr404(ctx, idParam(params));
      if (c.status !== "requested") throw new AppError("INVALID_STATE");
      await ctx.tx.corrections.update({
        where: { id: c.id },
        data: { status: "rejected", approved_by: ctx.user!.id },
      });
      const gs = await ctx.tx.gradesheets.findUniqueOrThrow({ where: { id: c.gradesheet_id } });
      await audit(ctx, {
        action: "correction.reject",
        targetType: "gradesheet",
        targetId: c.gradesheet_id,
        reason: body.reason,
      });
      await notifyUsers(ctx, [c.requested_by], {
        kind: "correction.decided",
        title: `Correction refused: ${await sheetLabel(ctx, gs)}`,
        body: body.reason,
        link: `/gradesheets/${gs.id}`,
      });
      return { body: { status: "rejected" } };
    },
  }),

  // ------------------------------------------------------------------ RES-11 transfer grades

  route({
    method: "get",
    path: "/students/:id/transfer-grades",
    feature: "grades",
    permission: { anyOf: ["transfer_grades.enter", "correction.approve"] },
    summary: "Marks from the old school, waiting and decided (RES-11)",
    handler: async (ctx, { params }) => {
      const studentId = idParam(params);
      await studentOr404(ctx, studentId);
      const rows = await ctx.tx.transferGrades.findMany({
        where: { student_id: studentId },
        orderBy: { created_at: "desc" },
      });
      const subjects = await ctx.tx.subjects.findMany({
        where: { id: { in: rows.map((r) => r.subject_id) } },
      });
      const periods = await ctx.tx.markingPeriods.findMany({
        where: { id: { in: rows.filter((r) => r.scope === "period").map((r) => r.scope_id) } },
      });
      const semesters = await ctx.tx.semesters.findMany({
        where: { id: { in: rows.filter((r) => r.scope === "exam").map((r) => r.scope_id) } },
      });
      return {
        body: {
          data: rows.map((r) => ({
            id: r.id,
            subject: subjects.find((s) => s.id === r.subject_id)?.name ?? "",
            scope: r.scope,
            scopeName:
              r.scope === "period"
                ? (periods.find((p) => p.id === r.scope_id)?.name ?? "")
                : `${semesters.find((s) => s.id === r.scope_id)?.name ?? ""} exam`,
            value: Number(r.value),
            sourceSchool: r.source_school,
            status: r.status,
            selfApproved: r.self_approved,
            createdAt: r.created_at.toISOString(),
            mine: r.requested_by === ctx.user!.id,
          })),
        },
      };
    },
  }),

  route({
    method: "post",
    path: "/students/:id/transfer-grades",
    feature: "grades",
    permission: "transfer_grades.enter",
    body: transferGradesCreateSchema,
    summary: "Enter marks from the old school; they wait for approval (RES-11)",
    handler: async (ctx, { params, body }) => {
      const studentId = idParam(params);
      await studentOr404(ctx, studentId);
      const subjectIds = [...new Set(body.entries.map((e) => e.subjectId))];
      const subjects = await ctx.tx.subjects.findMany({
        where: { id: { in: subjectIds }, archived_at: null },
      });
      const byId = new Map(subjects.map((s) => [s.id, s]));
      const periodIds = body.entries.filter((e) => e.scope === "period").map((e) => e.scopeId);
      const semesterIds = body.entries.filter((e) => e.scope === "exam").map((e) => e.scopeId);
      const [periods, sems] = await Promise.all([
        ctx.tx.markingPeriods.findMany({ where: { id: { in: periodIds } } }),
        ctx.tx.semesters.findMany({ where: { id: { in: semesterIds } } }),
      ]);
      const periodOk = new Set(periods.map((p) => p.id));
      const semOk = new Set(sems.map((s) => s.id));
      for (const e of body.entries) {
        const s = byId.get(e.subjectId);
        if (!s || s.kind !== "subject")
          throw new AppError("VALIDATION_FAILED", { fields: { subjectId: "Choose a subject" } });
        if (e.scope === "period" ? !periodOk.has(e.scopeId) : !semOk.has(e.scopeId))
          throw new AppError("NOT_FOUND");
      }
      const dup = await ctx.tx.transferGrades.findFirst({
        where: {
          student_id: studentId,
          OR: body.entries.map((e) => ({
            subject_id: e.subjectId,
            scope: e.scope,
            scope_id: e.scopeId,
            status: { in: ["requested" as const, "approved" as const] },
          })),
        },
      });
      if (dup) throw new AppError("INVALID_STATE");
      const ids = body.entries.map(() => uuidv7());
      await ctx.tx.transferGrades.createMany({
        data: body.entries.map((e, i) => ({
          id: ids[i]!,
          school_id: ctx.school!.id,
          student_id: studentId,
          subject_id: e.subjectId,
          scope: e.scope,
          scope_id: e.scopeId,
          value: e.value,
          source_school: body.sourceSchool,
          requested_by: ctx.user!.id,
        })),
      });
      await audit(ctx, {
        action: "transfer_grades.request",
        targetType: "student",
        targetId: studentId,
        diff: { count: ids.length, sourceSchool: body.sourceSchool },
      });
      return { status: 201, body: { ids } };
    },
  }),

  /** The grading scheme of the class the student was in over these dates (RES-11). */
  route({
    method: "post",
    path: "/transfer-grades/:id/approve",
    feature: "grades",
    permission: "correction.approve",
    body: approveBody,
    summary: "Approve old-school marks; results, cards and the transcript pick them up (RES-11, SOD-01)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const tg = await ctx.tx.transferGrades.findUnique({ where: { id } });
      if (!tg) throw new AppError("NOT_FOUND");
      if (tg.status !== "requested") throw new AppError("INVALID_STATE");
      const selfApproved = await selfApprovalGuard(
        ctx,
        "correction.approve",
        tg.requested_by,
        body.reason ?? null,
      );
      // The dates the mark covers, to find the student's class and grading rules then.
      let from: string, to: string, semesterId: string, yearId: string;
      if (tg.scope === "period") {
        const p = await ctx.tx.markingPeriods.findUniqueOrThrow({ where: { id: tg.scope_id } });
        const sem = await ctx.tx.semesters.findUniqueOrThrow({ where: { id: p.semester_id } });
        [from, to, semesterId, yearId] = [isoDay(p.starts_on), isoDay(p.ends_on), sem.id, sem.year_id];
      } else {
        const sem = await ctx.tx.semesters.findUniqueOrThrow({ where: { id: tg.scope_id } });
        [from, to, semesterId, yearId] = [
          isoDay(sem.exam_starts_on ?? sem.ends_on),
          isoDay(sem.exam_ends_on ?? sem.ends_on),
          sem.id,
          sem.year_id,
        ];
      }
      const { schemeId, def } = await schemeForStudentThen(ctx, tg.student_id, from, to);
      const value = toDec(Number(tg.value).toFixed(2)) as Dec;
      if (tg.scope === "period") {
        await ctx.tx.$executeRaw`
        INSERT INTO student_results (id, school_id, student_id, subject_id, scope, scope_id, value, display, grade, scheme_id, source)
        VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${tg.student_id}::uuid, ${tg.subject_id}::uuid, 'period', ${tg.scope_id}::uuid,
                ${value.toFixed(2)}::numeric, ${display(value)}, ${gradeBand(value, def.bands)}, ${schemeId}::uuid, 'transfer')
        ON CONFLICT (student_id, subject_id, scope, scope_id) DO UPDATE SET value = EXCLUDED.value, display = EXCLUDED.display,
          grade = EXCLUDED.grade, scheme_id = EXCLUDED.scheme_id, source = 'transfer', updated_at = now()`;
      }
      await ctx.tx.transferGrades.update({
        where: { id },
        data: { status: "approved", approved_by: ctx.user!.id, self_approved: selfApproved },
      });
      if (schemeId)
        await refreshSemesterAndYear(ctx, {
          subjectId: tg.subject_id,
          semesterId,
          studentIds: [tg.student_id],
          schemeId,
          def,
        });
      if (isUsable(ctx.features, "report_cards")) {
        const terms = [
          ...(tg.scope === "period" ? [{ scope: "period" as const, scopeId: tg.scope_id }] : []),
          { scope: "semester" as const, scopeId: semesterId },
          { scope: "year" as const, scopeId: yearId },
        ];
        for (const term of terms) await issueCard(ctx, tg.student_id, term);
      }
      await audit(ctx, {
        action: "transfer_grades.approve",
        targetType: "student",
        targetId: tg.student_id,
        reason: body.reason ?? null,
        selfApproved,
        diff: { subjectId: tg.subject_id, scope: tg.scope, value: Number(tg.value) },
      });
      const [student, subject] = await Promise.all([
        ctx.tx.students.findUnique({
          where: { id: tg.student_id },
          select: { first_name: true, last_name: true },
        }),
        ctx.tx.subjects.findUnique({ where: { id: tg.subject_id }, select: { name: true } }),
      ]);
      await notifyUsers(ctx, [tg.requested_by], {
        kind: "transfer_grades.decided",
        title: `Old-school marks approved: ${subject?.name ?? ""} — ${student ? `${student.first_name} ${student.last_name}` : ""}`.trim(),
        link: `/students/${tg.student_id}`,
      });
      return { body: { status: "approved", selfApproved } };
    },
  }),

  // ------------------------------------------------------------------ RES-07 transcript

  route({
    method: "get",
    path: "/students/:id/transcript",
    feature: "transcripts",
    permission: "report.read",
    summary: "Transcript for the years recorded in EduCore (RES-07)",
    handler: async (ctx, { params }) => {
      requireWholeSchool(ctx);
      const studentId = idParam(params);
      const s = await studentOr404(ctx, studentId);
      const school = await ctx.tx.schools.findUniqueOrThrow({ where: { id: ctx.school!.id } });
      const enrollments = await ctx.tx.enrollments.findMany({
        where: { student_id: studentId },
        orderBy: { starts_on: "asc" },
      });
      const yearIds = [...new Set(enrollments.map((e) => e.year_id))];
      const years = await ctx.tx.academicYears.findMany({
        where: { id: { in: yearIds } },
        orderBy: { starts_on: "asc" },
      });
      const results = await ctx.tx.studentResults.findMany({
        where: { student_id: studentId },
      });
      const out: TranscriptData["years"] = [];
      for (const year of years) {
        const mine = enrollments.filter((e) => e.year_id === year.id);
        const last = [...mine].sort((a, b) => b.starts_on.getTime() - a.starts_on.getTime())[0];
        if (!last) continue;
        const section = await ctx.tx.sections.findUnique({ where: { id: last.section_id } });
        const cls = section ? await ctx.tx.classes.findUnique({ where: { id: section.class_id } }) : null;
        const level = cls ? await ctx.tx.levels.findUnique({ where: { id: cls.level_id } }) : null;
        const cs = cls
          ? await ctx.tx.classSubjects.findMany({
              where: { class_id: cls.id },
              orderBy: { sequence: "asc" },
            })
          : [];
        const subs = await ctx.tx.subjects.findMany({
          where: { id: { in: cs.map((c) => c.subject_id) }, archived_at: null, kind: "subject" },
        });
        const semesters = await ctx.tx.semesters.findMany({
          where: { year_id: year.id },
          orderBy: { sequence: "asc" },
        });
        out.push({
          gradeLabel: `${level?.name ?? cls?.name ?? ""} ${cls?.name ?? ""} · ${year.name}`.trim(),
          subjects: subs.map((sub) => {
            const sem = semesters.map(
              (sm) =>
                results.find(
                  (r) =>
                    r.subject_id === sub.id &&
                    r.scope === "semester" &&
                    r.scope_id === sm.id &&
                    r.display !== null,
                )?.display ?? null,
            );
            const yr =
              results.find(
                (r) =>
                  r.subject_id === sub.id &&
                  r.scope === "year" &&
                  r.scope_id === year.id &&
                  r.display !== null,
              )?.display ?? null;
            return { name: sub.name, sem1: sem[0] ?? null, sem2: sem[1] ?? null, year: yr };
          }),
        });
      }
      // The latest promotion decision becomes the transcript statement (D53, D62).
      const decisions = await ctx.tx.promotionDecisions.findMany({
        where: { student_id: studentId },
        orderBy: { created_at: "desc" },
      });
      const d = decisions[0];
      let statement: TranscriptData["statement"] = {};
      if (d) {
        const cls = d.decision === "repeat" ? await currentClass(ctx, studentId, d.year_id) : null;
        const next =
          d.decision === "promote" || d.decision === "conditional"
            ? await nextClassName(ctx, studentId, d.year_id)
            : null;
        const named = await ctx.tx.subjects.findMany({ where: { id: { in: d.condition_subjects } } });
        statement = {
          promotedTo: d.decision === "promote" ? next : null,
          conditionIn: d.decision === "conditional" ? named.map((x) => x.name).join(", ") || null : null,
          retainedIn: d.decision === "repeat" ? (cls ?? null) : null,
          notToReturn: d.decision === "not_to_return" ? "Not to return" : null,
        };
      }
      const transfer = await ctx.tx.studentTransfersOut.findFirst({
        where: { student_id: studentId },
        orderBy: { left_on: "desc" },
      });
      const firstYear = years[0];
      return {
        body: {
          school: {
            name: school.name,
            address: school.address ?? null,
            contact:
              [school.email ? `Email: ${school.email}` : "", school.phone ? `Tel: ${school.phone}` : ""]
                .filter(Boolean)
                .join(" · ") || null,
          },
          reference: `${school.code}-TR-${s.admission_number}`,
          issuedOn: isoDay(ctx.services.now()),
          student: {
            name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" "),
            sex: s.sex,
            nationality: s.nationality ?? null,
            yearEnrolled: firstYear?.name ?? "",
            reasonForTransfer: transfer?.reason ?? null,
          },
          years: out,
          statement,
        } satisfies TranscriptData,
      };
    },
  }),
];

async function currentClass(ctx: RequestCtx, studentId: string, yearId: string) {
  const e = await ctx.tx.enrollments.findFirst({
    where: { student_id: studentId, year_id: yearId },
    orderBy: { starts_on: "desc" },
  });
  if (!e) return null;
  const sec = await ctx.tx.sections.findUnique({ where: { id: e.section_id } });
  const cls = sec ? await ctx.tx.classes.findUnique({ where: { id: sec.class_id } }) : null;
  return cls?.name ?? null;
}

async function nextClassName(ctx: RequestCtx, studentId: string, yearId: string) {
  const e = await ctx.tx.enrollments.findFirst({
    where: { student_id: studentId, year_id: yearId },
    orderBy: { starts_on: "desc" },
  });
  if (!e) return null;
  const sec = await ctx.tx.sections.findUnique({ where: { id: e.section_id } });
  const cls = sec ? await ctx.tx.classes.findUnique({ where: { id: sec.class_id } }) : null;
  if (!cls?.next_class_id) return null;
  return (await ctx.tx.classes.findUnique({ where: { id: cls.next_class_id } }))?.name ?? null;
}
