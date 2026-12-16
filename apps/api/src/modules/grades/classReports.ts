// Conduct, progress and remarks (D53, RES-09; D60). The class teacher of a class (or the principal)
// fills Conduct, Progress and a remark for each student per period; the principal adds a remark
// per student per semester. Saving updates report cards already made for those terms (a new
// version only when something changed); the system does that, not the teacher.
import { classReportQuery, classReportSaveSchema, hasPermission, uuidv7 } from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { sectionLabels } from "../students/routes.js";
import { issueCard, studentsInClassForTerm, type Term } from "./reportCards.js";

const isPrincipal = (ctx: RequestCtx) => hasPermission(ctx.perms, "grades.release");

/** Sections this person may fill: every class for the principal; their own classes for a class teacher. */
async function fillableSections(ctx: RequestCtx): Promise<string[]> {
  if (isPrincipal(ctx)) {
    const all = await ctx.tx.sections.findMany({ where: { archived_at: null }, select: { id: true } });
    return all.map((s) => s.id);
  }
  const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!year) return [];
  const mine = await ctx.tx.teacherAssignments.findMany({
    where: { membership_id: ctx.membership!.id, year_id: year.id, is_class_teacher: true },
    select: { section_id: true },
  });
  return [...new Set(mine.map((m) => m.section_id))];
}

async function checkAccess(ctx: RequestCtx, sectionId: string, scope: "period" | "semester") {
  if (scope === "semester" && !isPrincipal(ctx)) throw new AppError("FORBIDDEN"); // principal's remark
  if (!(await fillableSections(ctx)).includes(sectionId)) throw new AppError("FORBIDDEN");
}

export const classReportRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/class-reports/sections",
    feature: "grades",
    permission: { anyOf: ["grades.enter", "grades.release"] },
    summary: "Classes this person may give conduct, progress and remarks for (D53)",
    handler: async (ctx) => {
      const ids = await fillableSections(ctx);
      const labels = await sectionLabels(ctx.tx, ids);
      return {
        body: {
          sections: ids
            .map((id) => ({ id, label: labels.get(id) ?? "" }))
            .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })),
          principal: isPrincipal(ctx),
          conductRows: ctx.school!.settings.report_card_conduct_rows !== false,
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/class-reports",
    feature: "grades",
    permission: { anyOf: ["grades.enter", "grades.release"] },
    query: classReportQuery,
    summary:
      "Conduct, progress and remarks of a class for a period, or principal remarks for a semester (RES-09)",
    handler: async (ctx, { query }) => {
      await checkAccess(ctx, query.sectionId, query.scope);
      const students = await studentsInClassForTerm(ctx, query.sectionId, query);
      const ids = students.map((s) => s.id);
      const marks =
        query.scope === "period"
          ? await ctx.tx.studentPeriodMarks.findMany({
              where: { student_id: { in: ids }, period_id: query.scopeId },
            })
          : [];
      const remarks = await ctx.tx.comments.findMany({
        where: {
          student_id: { in: ids },
          scope: query.scope,
          scope_id: query.scopeId,
          kind: query.scope === "period" ? "teacher" : "principal",
        },
      });
      return {
        body: {
          rows: students.map((s) => {
            const m = marks.find((x) => x.student_id === s.id);
            return {
              studentId: s.id,
              name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" "),
              admissionNumber: s.admission_number,
              conduct: m?.conduct_code ?? null,
              progress: m?.progress_code ?? null,
              remark: remarks.find((r) => r.student_id === s.id)?.text ?? null,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "put",
    path: "/class-reports",
    feature: "grades",
    permission: { anyOf: ["grades.enter", "grades.release"] },
    body: classReportSaveSchema,
    summary:
      "Save conduct, progress and remarks; report cards already made are updated by the system (D53, RES-09, D60)",
    handler: async (ctx, { body }) => {
      await checkAccess(ctx, body.sectionId, body.scope);
      const allowed = new Set((await studentsInClassForTerm(ctx, body.sectionId, body)).map((s) => s.id));
      const outside = body.rows.filter((r) => !allowed.has(r.studentId));
      if (outside.length)
        throw new AppError("VALIDATION_FAILED", {
          fields: { rows: "A student is not in this class for this term" },
        });
      const conductRows = ctx.school!.settings.report_card_conduct_rows !== false;
      const kind = body.scope === "period" ? "teacher" : "principal";
      let saved = 0;
      for (const r of body.rows) {
        if (body.scope === "period" && conductRows && (r.conduct !== undefined || r.progress !== undefined)) {
          await ctx.tx.$executeRaw`
            INSERT INTO student_period_marks (id, school_id, student_id, period_id, conduct_code, progress_code, entered_by, created_by)
            VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${r.studentId}::uuid, ${body.scopeId}::uuid,
                    ${r.conduct ?? null}, ${r.progress ?? null}, ${ctx.user!.id}::uuid, ${ctx.user!.id}::uuid)
            ON CONFLICT (student_id, period_id) DO UPDATE SET
              conduct_code = CASE WHEN ${r.conduct === undefined} THEN student_period_marks.conduct_code ELSE EXCLUDED.conduct_code END,
              progress_code = CASE WHEN ${r.progress === undefined} THEN student_period_marks.progress_code ELSE EXCLUDED.progress_code END,
              entered_by = EXCLUDED.entered_by, updated_at = now()`;
        }
        if (r.remark !== undefined) {
          const text = r.remark?.trim() ?? "";
          if (text)
            await ctx.tx.$executeRaw`
              INSERT INTO comments (id, school_id, student_id, scope, scope_id, author_membership_id, kind, text, created_by)
              VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${r.studentId}::uuid, ${body.scope}::result_scope, ${body.scopeId}::uuid,
                      ${ctx.membership!.id}::uuid, ${kind}, ${text}, ${ctx.user!.id}::uuid)
              ON CONFLICT (student_id, scope, scope_id, kind) DO UPDATE SET text = EXCLUDED.text,
                author_membership_id = EXCLUDED.author_membership_id, updated_at = now()`;
          else
            await ctx.tx.comments.deleteMany({
              where: { student_id: r.studentId, scope: body.scope, scope_id: body.scopeId, kind },
            });
        }
        saved++;
      }

      // Cards already made for these terms take the new marks and remarks (D60).
      const terms: Term[] = [];
      if (body.scope === "period") {
        const p = await ctx.tx.markingPeriods.findUniqueOrThrow({ where: { id: body.scopeId } });
        const sem = await ctx.tx.semesters.findUniqueOrThrow({ where: { id: p.semester_id } });
        terms.push(
          { scope: "period", scopeId: p.id },
          { scope: "semester", scopeId: sem.id },
          { scope: "year", scopeId: sem.year_id },
        );
      } else {
        // Period cards of the semester show the principal's remark too.
        const sem = await ctx.tx.semesters.findUniqueOrThrow({ where: { id: body.scopeId } });
        const periods = await ctx.tx.markingPeriods.findMany({
          where: { semester_id: sem.id },
          select: { id: true },
        });
        terms.push(
          ...periods.map((p) => ({ scope: "period" as const, scopeId: p.id })),
          { scope: "semester", scopeId: sem.id },
          { scope: "year", scopeId: sem.year_id },
        );
      }
      let cardsUpdated = 0;
      const ids = body.rows.map((r) => r.studentId);
      const existing = await ctx.tx.reportCards.findMany({
        where: { student_id: { in: ids }, OR: terms.map((t) => ({ scope: t.scope, scope_id: t.scopeId })) },
        select: { student_id: true, scope: true, scope_id: true },
        distinct: ["student_id", "scope", "scope_id"],
      });
      for (const c of existing)
        if ((await issueCard(ctx, c.student_id, { scope: c.scope, scopeId: c.scope_id })) === "new_version")
          cardsUpdated++;

      await audit(ctx, {
        action: body.scope === "period" ? "class_report.save" : "principal_remark.save",
        targetType: "section",
        targetId: body.sectionId,
        diff: {
          scope: body.scope,
          scopeId: body.scopeId,
          students: saved,
          cardsUpdated,
          on: isoDay(ctx.services.now()),
        },
      });
      return { body: { saved, cardsUpdated } };
    },
  }),
];
