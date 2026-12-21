// Calendar management: semesters, marking periods, days off, grading schemes (SCH-05, SCH-07, SCH-09).
import {
  DEFAULT_RATING_SCALE,
  dayOffCreateSchema,
  gradingSchemeCreateSchema,
  markingPeriodCreateSchema,
  semesterCreateSchema,
  uuidv7,
} from "@educore/shared";
import { DEFAULT_SCHEME, validateWeights } from "@educore/calc";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RouteDef } from "../../http/registry.js";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const day = (v: Date) => v.toISOString().slice(0, 10);

/** True when the two date ranges share at least one day (ISO dates compare as strings). */
const overlaps = (aFrom: string, aTo: string, bFrom: string, bTo: string) => aFrom < bTo && aTo > bFrom;

export const calendarRoutes: RouteDef[] = [
  // POST /semesters - Create a semester within a planned school year (SCH-07).
  route({
    method: "post",
    path: "/semesters",
    feature: "core",
    permission: "academic.setup",
    body: semesterCreateSchema,
    summary: "Create a semester in a planned school year",
    handler: async (ctx, { body }) => {
      const year = await ctx.tx.academicYears.findUnique({ where: { id: body.yearId } });
      if (!year) throw new AppError("NOT_FOUND", { details: { what: "year" } });
      if (year.status !== "planned")
        throw new AppError("INVALID_STATE", {
          details: { reason: "year_not_planned", what: "semester" },
        });
      if (body.startsOn < day(year.starts_on) || body.endsOn > day(year.ends_on))
        throw new AppError("VALIDATION_FAILED", {
          fields: { dates: "Semester dates must be within the school year" },
        });
      const existing = await ctx.tx.semesters.findMany({ where: { year_id: body.yearId } });
      if (existing.some((s) => overlaps(body.startsOn, body.endsOn, day(s.starts_on), day(s.ends_on))))
        throw new AppError("DATE_OVERLAP", { details: { what: "semester" } });
      const max = await ctx.tx.semesters.aggregate({
        where: { year_id: body.yearId },
        _max: { sequence: true },
      });
      const id = uuidv7();
      await ctx.tx.semesters.create({
        data: {
          id,
          school_id: ctx.school!.id,
          year_id: body.yearId,
          sequence: (max._max.sequence ?? 0) + 1,
          name: body.name,
          starts_on: d(body.startsOn),
          ends_on: d(body.endsOn),
          exam_starts_on: body.examStartsOn ? d(body.examStartsOn) : null,
          exam_ends_on: body.examEndsOn ? d(body.examEndsOn) : null,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, { action: "semester.create", targetType: "semester", targetId: id, diff: body });
      return { status: 201, body: { id } };
    },
  }),

  // POST /marking-periods - Create a marking period within a semester (SCH-07).
  route({
    method: "post",
    path: "/marking-periods",
    feature: "core",
    permission: "academic.setup",
    body: markingPeriodCreateSchema,
    summary: "Create a marking period in a semester",
    handler: async (ctx, { body }) => {
      const semester = await ctx.tx.semesters.findUnique({ where: { id: body.semesterId } });
      if (!semester) throw new AppError("NOT_FOUND", { details: { what: "semester" } });
      if (semester.locked_at)
        throw new AppError("INVALID_STATE", {
          details: { reason: "semester_locked", what: "period" },
        });
      if (body.startsOn < day(semester.starts_on) || body.endsOn > day(semester.ends_on))
        throw new AppError("VALIDATION_FAILED", {
          fields: { dates: "Period dates must be within the semester" },
        });
      const existing = await ctx.tx.markingPeriods.findMany({
        where: { semester_id: body.semesterId },
      });
      if (existing.some((p) => overlaps(body.startsOn, body.endsOn, day(p.starts_on), day(p.ends_on))))
        throw new AppError("DATE_OVERLAP", { details: { what: "period" } });
      const max = await ctx.tx.markingPeriods.aggregate({
        where: { semester_id: body.semesterId },
        _max: { sequence: true },
      });
      const id = uuidv7();
      await ctx.tx.markingPeriods.create({
        data: {
          id,
          school_id: ctx.school!.id,
          semester_id: body.semesterId,
          sequence: (max._max.sequence ?? 0) + 1,
          name: body.name,
          starts_on: d(body.startsOn),
          ends_on: d(body.endsOn),
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, { action: "period.create", targetType: "marking_period", targetId: id, diff: body });
      return { status: 201, body: { id } };
    },
  }),

  // POST /days-off - Add a day off to a school year (SCH-07).
  route({
    method: "post",
    path: "/days-off",
    feature: "core",
    permission: "academic.setup",
    body: dayOffCreateSchema,
    summary: "Add a day off to a school year",
    handler: async (ctx, { body }) => {
      const year = await ctx.tx.academicYears.findUnique({ where: { id: body.yearId } });
      if (!year) throw new AppError("NOT_FOUND", { details: { what: "year" } });
      if (body.date < day(year.starts_on) || body.date > day(year.ends_on))
        throw new AppError("VALIDATION_FAILED", {
          fields: { date: "Day off must be within the school year" },
        });
      const existing = await ctx.tx.calendarDaysOff.findFirst({
        where: { year_id: body.yearId, date: d(body.date) },
      });
      if (existing)
        throw new AppError("INVALID_STATE", { details: { reason: "duplicate", what: "day_off" } });
      const id = uuidv7();
      await ctx.tx.calendarDaysOff.create({
        data: {
          id,
          school_id: ctx.school!.id,
          year_id: body.yearId,
          date: d(body.date),
          label: body.label,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, { action: "day_off.create", targetType: "day_off", targetId: id, diff: body });
      return { status: 201, body: { id } };
    },
  }),

  // POST /marking-periods/:id/lock - Lock a marking period so its gradesheets close (SCH-07).
  route({
    method: "post",
    path: "/marking-periods/:id/lock",
    feature: "grades",
    permission: "grading.setup",
    summary: "Lock a marking period (SCH-07)",
    handler: async (ctx, { params }) => {
      const id = idParam(params);
      const period = await ctx.tx.markingPeriods.findUnique({ where: { id } });
      if (!period) throw new AppError("NOT_FOUND", { details: { what: "period" } });
      if (period.locked_at)
        throw new AppError("INVALID_STATE", { details: { reason: "already_locked", what: "period" } });
      await ctx.tx.markingPeriods.update({ where: { id }, data: { locked_at: new Date() } });
      await audit(ctx, { action: "period.lock", targetType: "marking_period", targetId: id });
      return { status: 204, body: null };
    },
  }),

  // GET /grading-schemes - Every level's grading rules versions (SCH-05).
  route({
    method: "get",
    path: "/grading-schemes",
    feature: "grades",
    permission: "grading.setup",
    summary: "Grading rules versions by level (SCH-05)",
    handler: async (ctx) => {
      const schemes = await ctx.tx.gradingSchemes.findMany({
        orderBy: [{ level_id: "asc" }, { version: "desc" }],
      });
      const levels = await ctx.tx.levels.findMany({
        where: { archived_at: null },
        orderBy: { sequence: "asc" },
      });
      return {
        body: {
          data: levels.map((l) => ({
            levelId: l.id,
            levelName: l.name,
            gradingKind: l.grading_kind,
            schemes: schemes
              .filter((s) => s.level_id === l.id)
              .map((s) => ({
                id: s.id,
                version: s.version,
                kind: s.kind,
                definition: s.definition,
              })),
          })),
        },
      };
    },
  }),

  // POST /grading-schemes - Save a new grading rules version for a level (SCH-05, SCH-06).
  // The given fields are laid over the level's current rules (or the defaults for its kind),
  // so old results keep the version they were calculated with (D62).
  route({
    method: "post",
    path: "/grading-schemes",
    feature: "grades",
    permission: "grading.setup",
    body: gradingSchemeCreateSchema,
    summary: "New grading rules version for a level (SCH-05, SCH-06)",
    handler: async (ctx, { body }) => {
      const level = await ctx.tx.levels.findFirst({
        where: { id: body.levelId, archived_at: null },
      });
      if (!level) throw new AppError("NOT_FOUND", { details: { what: "level" } });
      if (body.kind !== level.grading_kind)
        throw new AppError("VALIDATION_FAILED", {
          fields: { kind: `This level uses ${level.grading_kind} grading` },
        });
      const latest = await ctx.tx.gradingSchemes.findFirst({
        where: { level_id: body.levelId },
        orderBy: { version: "desc" },
      });
      const previous = (latest?.definition ?? {}) as Record<string, unknown>;
      const definition = {
        ...(body.kind === "number" ? DEFAULT_SCHEME : { scale: DEFAULT_RATING_SCALE }),
        ...previous,
        ...body.definition,
      } as Record<string, unknown>;
      const problem = schemeProblem(body.kind, definition);
      if (problem) throw new AppError("VALIDATION_FAILED", { fields: { definition: problem } });
      const id = uuidv7();
      const version = (latest?.version ?? 0) + 1;
      await ctx.tx.gradingSchemes.create({
        data: {
          id,
          school_id: ctx.school!.id,
          level_id: body.levelId,
          version,
          kind: body.kind,
          definition: definition as object,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "grading_scheme.create",
        targetType: "grading_scheme",
        targetId: id,
        diff: { levelId: body.levelId, version, kind: body.kind },
      });
      return { status: 201, body: { id, version } };
    },
  }),

  // GET /setup-checklist - What is still missing before the school can run (SCH-09).
  route({
    method: "get",
    path: "/setup-checklist",
    feature: "core",
    permission: "school.settings.manage",
    summary: "What is still missing for school setup (SCH-09)",
    handler: async (ctx) => {
      const [levels, classes, sections, subjects, classSubjects, classTeachers, currentYear] =
        await Promise.all([
          ctx.tx.levels.count({ where: { archived_at: null } }),
          ctx.tx.classes.count({ where: { archived_at: null } }),
          ctx.tx.sections.count({ where: { archived_at: null } }),
          ctx.tx.subjects.count({ where: { archived_at: null } }),
          ctx.tx.classSubjects.count(),
          ctx.tx.teacherAssignments.count({ where: { is_class_teacher: true } }),
          ctx.tx.academicYears.findFirst({ where: { status: "current" } }),
        ]);
      const allLevels = await ctx.tx.levels.findMany({ where: { archived_at: null } });
      const schemes = await ctx.tx.gradingSchemes.findMany();
      const levelsWithSchemes = new Set(schemes.map((s) => s.level_id));
      const checks = {
        hasLevels: levels > 0,
        hasClass: classes > 0,
        hasSections: sections > 0,
        hasSubjects: subjects > 0,
        hasCurrentYear: !!currentYear,
        hasGradingSchemes: allLevels.length > 0 && allLevels.every((l) => levelsWithSchemes.has(l.id)),
        hasClassSubjects: classSubjects > 0,
        hasTeachers: classTeachers > 0,
      };
      return { body: { data: { checks, complete: Object.values(checks).every(Boolean) } } };
    },
  }),
];

/** Plain-English reason a grading rules definition cannot be saved, or null when it is fine. */
function schemeProblem(kind: "number" | "rating", def: Record<string, unknown>): string | null {
  if (kind === "number") {
    const categories = def.categories;
    if (!Array.isArray(categories) || !validateWeights(categories as { name: string; weight: number }[]))
      return "Category weights must be numbers that add up to 100";
    const bands = def.bands;
    if (
      !Array.isArray(bands) ||
      bands.length === 0 ||
      bands.some(
        (b) =>
          typeof b !== "object" ||
          b === null ||
          typeof (b as { grade?: unknown }).grade !== "string" ||
          typeof (b as { min?: unknown }).min !== "number",
      )
    )
      return "Grade bands must be a list of grade letters with their lowest mark";
    if (typeof def.passMark !== "number" || def.passMark < 0 || def.passMark > 100)
      return "The pass mark must be a number from 0 to 100";
    return null;
  }
  // The scale is stored as the list of rating words itself (see the seed's rating definition).
  const scale = def.scale;
  const words = Array.isArray(scale) ? scale : (scale as { words?: unknown[] } | undefined)?.words;
  if (
    !Array.isArray(words) ||
    words.length < 2 ||
    words.length > 6 ||
    new Set(words.map((w) => (w as { code?: string }).code)).size !== words.length ||
    words.some(
      (w) =>
        typeof w !== "object" ||
        w === null ||
        typeof (w as { code?: unknown }).code !== "string" ||
        !(w as { code: string }).code ||
        typeof (w as { label?: unknown }).label !== "string",
    )
  )
    return "The rating scale needs 2 to 6 words with different codes";
  if (def.skillAreas !== undefined && (typeof def.skillAreas !== "object" || def.skillAreas === null))
    return "Skill areas must be a list grouped by area";
  return null;
}
