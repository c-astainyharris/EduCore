// Promotion and summer school (spec 9.4, STU-13; D62). Each level has its own rules: repeat
// below a yearly general average, red marks allowed, and how many red marks summer school can
// make up. EduCore suggests; the principal decides (a different decision needs a reason). Summer
// school marks then settle the student: all passed → promoted, any failed → repeats.
import {
  columnSummary,
  DEFAULT_PROMOTION_RULES,
  DEFAULT_SCHEME,
  suggestPromotion,
  summerSchoolOutcome,
  type NumberScheme,
  type PromotionRules,
} from "@educore/calc";
import {
  promotionDecideSchema,
  promotionRulesSchema,
  summerSchoolSchema,
  uuid,
  uuidv7,
} from "@educore/shared";
import { z } from "zod";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { issueCard } from "./reportCards.js";

export const rulesOf = (def: Partial<NumberScheme>): PromotionRules => ({
  ...DEFAULT_PROMOTION_RULES,
  ...(def.promotion ?? {}),
});

async function latestScheme(ctx: RequestCtx, levelId: string) {
  const row = await ctx.tx.gradingSchemes.findFirst({
    where: { level_id: levelId },
    orderBy: { version: "desc" },
  });
  const def = { ...DEFAULT_SCHEME, ...((row?.definition ?? {}) as Partial<NumberScheme>) } as NumberScheme;
  return { row, def, rules: rulesOf(def) };
}

async function currentYear(ctx: RequestCtx) {
  const y = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!y) throw new AppError("INVALID_STATE", { details: { reason: "no_current_year" } });
  return y;
}

interface StudentStanding {
  studentId: string;
  name: string;
  admissionNumber: string;
  subjects: { subjectId: string; name: string; isCore: boolean; yearly: number | null }[];
  generalAverage: string | null;
  suggestion: ReturnType<typeof suggestPromotion>;
}

/** Yearly results of every student who was in a section this year, with EduCore's suggestion. */
async function standings(ctx: RequestCtx, sectionId: string, yearId: string) {
  const section = await ctx.tx.sections.findFirst({ where: { id: sectionId } });
  if (!section) throw new AppError("NOT_FOUND");
  const cls = await ctx.tx.classes.findUniqueOrThrow({ where: { id: section.class_id } });
  const { def, rules } = await latestScheme(ctx, cls.level_id);
  const cs = await ctx.tx.classSubjects.findMany({
    where: { class_id: cls.id },
    orderBy: { sequence: "asc" },
  });
  const subjects = await ctx.tx.subjects.findMany({ where: { id: { in: cs.map((c) => c.subject_id) } } });
  const enr = await ctx.tx.enrollments.findMany({ where: { section_id: section.id, year_id: yearId } });
  const ids = [...new Set(enr.map((e) => e.student_id))];
  const students = await ctx.tx.students.findMany({
    where: { id: { in: ids } },
    orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
  });
  const yearly = await ctx.tx.studentResults.findMany({
    where: {
      student_id: { in: ids },
      scope: "year",
      scope_id: yearId,
      subject_id: { in: cs.map((c) => c.subject_id) },
    },
  });
  const rows: StudentStanding[] = students.map((st) => {
    const subs = cs.map((c) => ({
      subjectId: c.subject_id,
      name: subjects.find((s) => s.id === c.subject_id)?.name ?? "",
      isCore: c.is_core,
      yearly: yearly.find((r) => r.student_id === st.id && r.subject_id === c.subject_id)?.display ?? null,
    }));
    const complete = subs.every((s) => s.yearly !== null);
    const generalAverage = complete ? (columnSummary(subs.map((s) => s.yearly))?.average ?? null) : null;
    return {
      studentId: st.id,
      name: [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" "),
      admissionNumber: st.admission_number,
      subjects: subs,
      generalAverage,
      suggestion: suggestPromotion({
        coreYearly: subs.filter((s) => s.isCore).map((s) => ({ subjectId: s.subjectId, display: s.yearly })),
        generalAverage,
        passMark: def.passMark,
        rules,
        isGraduatingClass: cls.is_graduating,
      }),
    };
  });
  return { cls, def, rules, rows };
}

/** The year's report card carries the decision; update it if it exists (new version only if changed). */
async function refreshYearCard(ctx: RequestCtx, studentId: string, yearId: string) {
  const has = await ctx.tx.reportCards.findFirst({
    where: { student_id: studentId, scope: "year", scope_id: yearId },
  });
  if (has) await issueCard(ctx, studentId, { scope: "year", scopeId: yearId });
}

export const promotionRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/levels/:id/grading-rules",
    feature: "grades",
    permission: { anyOf: ["grading.setup", "promotion.decide", "academic.setup"] },
    summary: "A level's pass mark and promotion rules (SCH-05, D62)",
    handler: async (ctx, { params }) => {
      const level = await ctx.tx.levels.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!level) throw new AppError("NOT_FOUND");
      const { row, def, rules } = await latestScheme(ctx, level.id);
      return {
        body: {
          gradingKind: level.grading_kind,
          version: row?.version ?? 0,
          passMark: def.passMark,
          ...rules,
        },
      };
    },
  }),
  route({
    method: "put",
    path: "/levels/:id/promotion-rules",
    feature: "grades",
    permission: "grading.setup",
    body: promotionRulesSchema,
    summary:
      "Set a level's pass mark, repeat line and summer school rules; saved as a new rules version, old results keep theirs (D62)",
    handler: async (ctx, { params, body }) => {
      const level = await ctx.tx.levels.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!level) throw new AppError("NOT_FOUND");
      if (level.grading_kind !== "number")
        throw new AppError("INVALID_STATE", { details: { reason: "rating_level" } });
      const { row, def } = await latestScheme(ctx, level.id);
      const next: NumberScheme = {
        ...def,
        passMark: body.passMark,
        promotion: {
          repeatBelowAverage: body.repeatBelowAverage,
          redAllowed: body.redAllowed,
          summerMaxRed: body.summerMaxRed,
        },
      };
      const id = uuidv7();
      await ctx.tx.gradingSchemes.create({
        data: {
          id,
          school_id: ctx.school!.id,
          level_id: level.id,
          version: (row?.version ?? 0) + 1,
          kind: "number",
          definition: next as unknown as object,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "grading_rules.update",
        targetType: "level",
        targetId: level.id,
        reason: body.reason,
        diff: {
          before: { passMark: def.passMark, ...rulesOf(def) },
          after: { ...next.promotion, passMark: next.passMark },
        },
      });
      return { body: { version: (row?.version ?? 0) + 1 } };
    },
  }),
  route({
    method: "get",
    path: "/promotions",
    feature: "grades",
    permission: "promotion.decide",
    query: z.object({ sectionId: uuid }).strict(),
    summary:
      "Yearly results of a class with EduCore's suggestion, the decision and summer school marks (STU-13, D62)",
    handler: async (ctx, { query }) => {
      const year = await currentYear(ctx);
      const { cls, def, rules, rows } = await standings(ctx, query.sectionId, year.id);
      const decisions = await ctx.tx.promotionDecisions.findMany({
        where: { year_id: year.id, student_id: { in: rows.map((r) => r.studentId) } },
      });
      const summer = await ctx.tx.summerSchoolResults.findMany({
        where: { year_id: year.id, student_id: { in: rows.map((r) => r.studentId) } },
      });
      return {
        body: {
          yearName: year.name,
          className: cls.name,
          isGraduatingClass: cls.is_graduating,
          passMark: def.passMark,
          rules,
          rows: rows.map((r) => {
            const d = decisions.find((x) => x.student_id === r.studentId);
            return {
              ...r,
              suggestion: r.suggestion.suggestion,
              why: r.suggestion.why,
              redSubjectIds: r.suggestion.redSubjectIds,
              decision: d
                ? {
                    decision: d.decision,
                    reason: d.reason,
                    summerSubjectIds: d.condition_subjects,
                    suggestion: d.suggestion,
                  }
                : null,
              summer: summer
                .filter((x) => x.student_id === r.studentId)
                .map((x) => ({ subjectId: x.subject_id, score: Number(x.score) })),
            };
          }),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/promotions/decide",
    feature: "grades",
    permission: "promotion.decide",
    body: promotionDecideSchema,
    summary:
      "Record promotion decisions; one that differs from EduCore's suggestion needs a reason (STU-13, D08, D62)",
    handler: async (ctx, { body }) => {
      const year = await currentYear(ctx);
      const { cls, rows } = await standings(ctx, body.sectionId, year.id);
      let overrides = 0;
      for (const d of body.decisions) {
        const r = rows.find((x) => x.studentId === d.studentId);
        if (!r)
          throw new AppError("VALIDATION_FAILED", {
            fields: { decisions: "A student is not in this class this year" },
          });
        const suggestion = r.suggestion.suggestion;
        if (suggestion === null && d.decision !== "not_to_return")
          throw new AppError("INVALID_STATE", {
            details: { reason: "results_not_complete", student: r.name },
          });
        if (d.decision !== suggestion && !d.reason)
          throw new AppError("VALIDATION_FAILED", {
            fields: { reason: `Say why ${r.name} gets a different decision from EduCore's suggestion` },
          });
        if (d.decision === "graduate" && !cls.is_graduating)
          throw new AppError("VALIDATION_FAILED", { fields: { decisions: "Only the last class graduates" } });
        if (d.decision === "promote" && cls.is_graduating)
          throw new AppError("VALIDATION_FAILED", {
            fields: { decisions: "Students in the last class graduate" },
          });
        let summer: string[] = [];
        if (d.decision === "conditional") {
          summer = d.summerSubjectIds?.length ? d.summerSubjectIds : r.suggestion.redSubjectIds;
          const inClass = new Set(r.subjects.map((s) => s.subjectId));
          if (!summer.length || summer.some((s) => !inClass.has(s)))
            throw new AppError("VALIDATION_FAILED", {
              fields: { summerSubjectIds: "Choose this class's subjects for summer school" },
            });
        }
        if (d.decision !== suggestion) overrides++;
        await ctx.tx.$executeRaw`
          INSERT INTO promotion_decisions (id, school_id, student_id, year_id, suggestion, decision, condition_subjects, reason, decided_by, created_by)
          VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${d.studentId}::uuid, ${year.id}::uuid, ${suggestion}::promotion_decision,
                  ${d.decision}::promotion_decision, ${summer}::text[], ${d.reason ?? null}, ${ctx.user!.id}::uuid, ${ctx.user!.id}::uuid)
          ON CONFLICT (student_id, year_id) DO UPDATE SET suggestion = EXCLUDED.suggestion, decision = EXCLUDED.decision,
            condition_subjects = EXCLUDED.condition_subjects, reason = EXCLUDED.reason, decided_by = EXCLUDED.decided_by, updated_at = now()`;
        await refreshYearCard(ctx, d.studentId, year.id);
      }
      await audit(ctx, {
        action: "promotion.decide",
        targetType: "section",
        targetId: body.sectionId,
        diff: {
          decisions: body.decisions.map((d) => ({ studentId: d.studentId, decision: d.decision })),
          overrides,
        },
      });
      return { body: { saved: body.decisions.length, overrides } };
    },
  }),
  route({
    method: "put",
    path: "/promotions/:studentId/summer-school",
    feature: "grades",
    permission: "promotion.decide",
    body: summerSchoolSchema,
    summary:
      "Enter summer school marks; when all are in, passed every subject → promoted, any failed → repeats (D62)",
    handler: async (ctx, { params, body }) => {
      const studentId = idParam({ id: params.studentId! });
      const year = await currentYear(ctx);
      const d = await ctx.tx.promotionDecisions.findFirst({
        where: { student_id: studentId, year_id: year.id },
      });
      if (!d || d.condition_subjects.length === 0)
        throw new AppError("INVALID_STATE", { details: { reason: "not_in_summer_school" } });
      if (body.scores.some((s) => !d.condition_subjects.includes(s.subjectId)))
        throw new AppError("VALIDATION_FAILED", {
          fields: { scores: "Only the student's summer school subjects" },
        });
      for (const s of body.scores)
        await ctx.tx.$executeRaw`
          INSERT INTO summer_school_results (id, school_id, student_id, year_id, subject_id, score, entered_by, created_by)
          VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${studentId}::uuid, ${year.id}::uuid, ${s.subjectId}::uuid,
                  ${s.score}::numeric, ${ctx.user!.id}::uuid, ${ctx.user!.id}::uuid)
          ON CONFLICT (student_id, year_id, subject_id) DO UPDATE SET score = EXCLUDED.score, entered_by = EXCLUDED.entered_by, updated_at = now()`;
      const all = await ctx.tx.summerSchoolResults.findMany({
        where: { student_id: studentId, year_id: year.id },
      });
      const enr = await ctx.tx.enrollments.findFirst({
        where: { student_id: studentId, year_id: year.id },
        orderBy: { starts_on: "desc" },
      });
      const section = enr && (await ctx.tx.sections.findUnique({ where: { id: enr.section_id } }));
      const cls = section && (await ctx.tx.classes.findUnique({ where: { id: section.class_id } }));
      const { def } = await latestScheme(ctx, cls!.level_id);
      const outcome = summerSchoolOutcome(
        d.condition_subjects.map((sid) => {
          const r = all.find((x) => x.subject_id === sid);
          return r ? Number(r.score) : null;
        }),
        def.passMark,
        cls!.is_graduating,
      );
      if (outcome) {
        await ctx.tx.promotionDecisions.update({
          where: { id: d.id },
          data: {
            decision: outcome,
            reason: outcome === "repeat" ? "Did not pass summer school" : "Passed summer school",
            decided_by: ctx.user!.id,
          },
        });
        await refreshYearCard(ctx, studentId, year.id);
      }
      await audit(ctx, {
        action: "summer_school.marks",
        targetType: "student",
        targetId: studentId,
        diff: { scores: body.scores, outcome },
      });
      return { body: { outcome } };
    },
  }),
];
