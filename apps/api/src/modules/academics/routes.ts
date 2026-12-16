// School structure and academic setup (spec 8: SCH-01..09). Levels belong to one of five
// fixed stages; each school chooses, names and orders its own levels and classes (D43).
import { z } from "zod";
import { STAGE_DEFAULTS, STAGES, uuidv7 } from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { planned, route, type RouteDef } from "../../http/registry.js";
import { setupRoutes } from "./setup.js";
import { yearRoutes } from "./years.js";

const levelCreate = z
  .object({
    name: z.string().trim().min(2).max(60),
    stage: z.enum(STAGES),
    gradingKind: z.enum(["number", "rating"]).optional(),
  })
  .strict();

export const academicsRoutes: RouteDef[] = [
  ...setupRoutes,
  ...yearRoutes,
  route({
    method: "get",
    path: "/academic-years",
    feature: "core",
    permission: { anyOf: ["academic.setup", "dashboard.read"] },
    summary: "School years with semesters, periods and days off (SCH-02)",
    handler: async (ctx) => {
      const years = await ctx.tx.academicYears.findMany({ orderBy: { starts_on: "desc" } });
      const sems = await ctx.tx.semesters.findMany({ orderBy: { sequence: "asc" } });
      const periods = await ctx.tx.markingPeriods.findMany({ orderBy: [{ starts_on: "asc" }] });
      const daysOff = await ctx.tx.calendarDaysOff.findMany({ orderBy: { date: "asc" } });
      return {
        body: {
          data: years.map((y) => ({
            id: y.id,
            name: y.name,
            startsOn: y.starts_on,
            endsOn: y.ends_on,
            status: y.status,
            daysOff: daysOff
              .filter((d) => d.year_id === y.id)
              .map((d) => ({ date: d.date.toISOString().slice(0, 10), label: d.label })),
            semesters: sems
              .filter((s) => s.year_id === y.id)
              .map((s) => ({
                id: s.id,
                name: s.name,
                sequence: s.sequence,
                startsOn: s.starts_on,
                endsOn: s.ends_on,
                examStartsOn: s.exam_starts_on,
                examEndsOn: s.exam_ends_on,
                periods: periods
                  .filter((p) => p.semester_id === s.id)
                  .map((p) => ({
                    id: p.id,
                    name: p.name,
                    sequence: p.sequence,
                    startsOn: p.starts_on,
                    endsOn: p.ends_on,
                    locked: !!p.locked_at,
                  })),
              })),
          })),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/levels",
    feature: "core",
    permission: { anyOf: ["academic.setup", "student.read", "dashboard.read"] },
    summary: "Levels with their classes and sections (SCH-03)",
    handler: async (ctx) => {
      const levels = await ctx.tx.levels.findMany({
        where: { archived_at: null },
        orderBy: { sequence: "asc" },
      });
      const classes = await ctx.tx.classes.findMany({
        where: { archived_at: null },
        orderBy: { sequence: "asc" },
      });
      const sections = await ctx.tx.sections.findMany({
        where: { archived_at: null },
        orderBy: { name: "asc" },
      });
      return {
        body: {
          data: levels.map((l) => ({
            id: l.id,
            name: l.name,
            stage: l.stage,
            gradingKind: l.grading_kind,
            studentSignIn: l.student_sign_in,
            classes: classes
              .filter((c) => c.level_id === l.id)
              .map((c) => {
                const secs = sections.filter((s) => s.class_id === c.id);
                // A class with one section hides the section name (8.1).
                return {
                  id: c.id,
                  name: c.name,
                  isGraduating: c.is_graduating,
                  nextClassId: c.next_class_id,
                  sections: secs.map((s) => ({
                    id: s.id,
                    name: s.name,
                    label: secs.length === 1 ? c.name : `${c.name}${s.name}`,
                  })),
                };
              }),
          })),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/levels",
    feature: "core",
    permission: "academic.setup",
    body: levelCreate,
    summary: "Add a level in one of the five stages; grading kind defaults by stage (8.1)",
    handler: async (ctx, { body }) => {
      const max = await ctx.tx.levels.aggregate({ _max: { sequence: true } });
      const id = uuidv7();
      await ctx.tx.levels.create({
        data: {
          id,
          school_id: ctx.school!.id,
          name: body.name,
          stage: body.stage,
          sequence: (max._max.sequence ?? 0) + 1,
          grading_kind: body.gradingKind ?? STAGE_DEFAULTS[body.stage].grading,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, { action: "level.create", targetType: "level", targetId: id, diff: body });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "get",
    path: "/subjects",
    feature: "core",
    permission: { anyOf: ["academic.setup", "dashboard.read"] },
    summary: "Subjects and skill areas",
    handler: async (ctx) => {
      const rows = await ctx.tx.subjects.findMany({
        where: { archived_at: null },
        orderBy: [{ kind: "asc" }, { name: "asc" }],
      });
      return { body: { data: rows.map((s) => ({ id: s.id, code: s.code, name: s.name, kind: s.kind })) } };
    },
  }),
  ...["/semesters", "/marking-periods", "/days-off"].flatMap((p) => [
    planned("post", p, "core", "academic.setup", `Create (${p.slice(1)})`),
  ]),
  planned("post", "/marking-periods/:id/lock", "grades", "grading.setup", "Lock a marking period (SCH-07)"),
  planned("get", "/grading-schemes", "grades", "grading.setup", "Grading rules by level (SCH-05)"),
  planned(
    "post",
    "/grading-schemes",
    "grades",
    "grading.setup",
    "New grading rules version (SCH-05, SCH-06)",
  ),
  planned("get", "/setup-checklist", "core", "school.settings.manage", "What is still missing (SCH-09)"),
];
