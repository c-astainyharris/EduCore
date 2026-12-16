// Year start (spec 9.4 steps 3–5, STU-14; D64). Moves every student who finished the current
// year into the new one, following the promotion decisions (D62):
//   promote → the class set as "next class"; repeat → the same class again;
//   graduate → status graduated; not to return → status withdrawn.
// Work happens in batches of 200, each saved on its own. A student who already has a class in
// the new year is never given a second one, so running again never duplicates, and an
// interrupted run continues where it stopped. Students without a usable decision are listed
// as skipped and picked up by a later run. Making the new year current is a separate step.
import { uuid, uuidv7, yearStartSchema } from "@educore/shared";
import { z } from "zod";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";

export const BATCH = 200;
type Skip = {
  studentId: string;
  reason: "no_decision" | "summer_school_not_finished" | "no_next_class" | "no_section";
};

async function years(ctx: RequestCtx, toYearId: string) {
  const from = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!from) throw new AppError("INVALID_STATE", { details: { reason: "no_current_year" } });
  const to = await ctx.tx.academicYears.findUnique({ where: { id: toYearId } });
  if (!to) throw new AppError("NOT_FOUND");
  if (to.status !== "planned" || to.starts_on <= from.starts_on)
    throw new AppError("INVALID_STATE", { details: { reason: "not_next_year" } });
  return { from, to };
}

/** The class structure the move follows: next class and the section students go to. */
async function classMap(ctx: RequestCtx, chosen: Record<string, string>) {
  const classes = await ctx.tx.classes.findMany({ where: { archived_at: null } });
  const sections = await ctx.tx.sections.findMany({ where: { archived_at: null }, orderBy: { name: "asc" } });
  const levels = await ctx.tx.levels.findMany();
  const sectionFor = (classId: string, sameName?: string) => {
    const pick = chosen[classId];
    const live = sections.filter((s) => s.class_id === classId);
    return (
      (pick && live.find((s) => s.id === pick)) ||
      (sameName && live.find((s) => s.name === sameName)) ||
      live[0] ||
      null
    );
  };
  return { classes, sections, levels, sectionFor };
}

/** Students still to move: an active enrollment in the old year and not skipped in this run. */
async function waiting(ctx: RequestCtx, fromYearId: string, skippedIds: string[], take?: number) {
  return ctx.tx.enrollments.findMany({
    where: { year_id: fromYearId, status: "active", student_id: { notIn: skippedIds } },
    orderBy: { student_id: "asc" },
    ...(take ? { take } : {}),
  });
}

/** One batch. Returns true when nothing is left to do. */
async function runBatch(ctx: RequestCtx, runId: string): Promise<boolean> {
  const run = await ctx.tx.yearStarts.findUniqueOrThrow({ where: { id: runId } });
  if (run.status === "done") return true;
  const skipped = run.skipped as unknown as Skip[];
  const from = await ctx.tx.academicYears.findUniqueOrThrow({ where: { id: run.from_year_id } });
  const to = await ctx.tx.academicYears.findUniqueOrThrow({ where: { id: run.to_year_id } });
  const map = await classMap(ctx, run.sections as Record<string, string>);
  const batch = await waiting(
    ctx,
    from.id,
    skipped.map((s) => s.studentId),
    BATCH,
  );
  const decisions = await ctx.tx.promotionDecisions.findMany({
    where: { year_id: from.id, student_id: { in: batch.map((e) => e.student_id) } },
  });
  const already = await ctx.tx.enrollments.findMany({
    where: { year_id: to.id, student_id: { in: batch.map((e) => e.student_id) } },
    select: { student_id: true },
  });
  const sections = await ctx.tx.sections.findMany({ where: { id: { in: batch.map((e) => e.section_id) } } });
  let moved = 0;
  let graduated = 0;
  let leftSchool = 0;
  const yearEnd = from.ends_on;
  const close = (enrollmentId: string) =>
    ctx.tx.enrollments.update({
      where: { id: enrollmentId },
      data: { status: "completed", ends_on: yearEnd, end_reason: "year_end" },
    });

  for (const e of batch) {
    const section = sections.find((s) => s.id === e.section_id)!;
    const cls = map.classes.find((c) => c.id === section.class_id);
    const level = cls && map.levels.find((l) => l.id === cls.level_id);
    if (already.some((a) => a.student_id === e.student_id)) {
      await close(e.id); // moved by an earlier, interrupted batch: never a second class
      continue;
    }
    // Nursery and Kindergarten (rating grading) move up unless the principal decided otherwise (D08).
    const d =
      decisions.find((x) => x.student_id === e.student_id)?.decision ??
      (level?.grading_kind === "rating" ? "promote" : null);
    const skip = (reason: Skip["reason"]) => skipped.push({ studentId: e.student_id, reason });
    if (!d) {
      skip("no_decision");
      continue;
    }
    if (d === "conditional") {
      skip("summer_school_not_finished");
      continue;
    }
    if (d === "graduate" || d === "not_to_return") {
      await close(e.id);
      await ctx.tx.students.update({
        where: { id: e.student_id },
        data: { status: d === "graduate" ? "graduated" : "withdrawn", left_on: yearEnd },
      });
      if (d === "graduate") graduated++;
      else leftSchool++;
      continue;
    }
    const targetClassId = d === "promote" ? cls?.next_class_id : cls?.id;
    if (!targetClassId || !map.classes.some((c) => c.id === targetClassId)) {
      skip("no_next_class");
      continue;
    }
    const target = map.sectionFor(targetClassId, d === "repeat" ? section.name : undefined);
    if (!target) {
      skip("no_section");
      continue;
    }
    await close(e.id);
    await ctx.tx.enrollments.create({
      data: {
        id: uuidv7(),
        school_id: ctx.school!.id,
        student_id: e.student_id,
        year_id: to.id,
        section_id: target.id,
        starts_on: to.starts_on,
        created_by: ctx.user!.id,
      },
    });
    moved++;
  }
  const left = await waiting(
    ctx,
    from.id,
    skipped.map((s) => s.studentId),
    1,
  );
  const done = left.length === 0;
  await ctx.tx.yearStarts.update({
    where: { id: run.id },
    data: {
      moved: { increment: moved },
      graduated: { increment: graduated },
      left_school: { increment: leftSchool },
      skipped: skipped as unknown as object,
      ...(done ? { status: "done", finished_at: ctx.services.now() } : {}),
    },
  });
  return done;
}

async function view(ctx: RequestCtx, runId: string) {
  const r = await ctx.tx.yearStarts.findUniqueOrThrow({ where: { id: runId } });
  const skipped = r.skipped as unknown as Skip[];
  const students = await ctx.tx.students.findMany({ where: { id: { in: skipped.map((s) => s.studentId) } } });
  return {
    id: r.id,
    status: r.status,
    total: r.total,
    moved: r.moved,
    graduated: r.graduated,
    leftSchool: r.left_school,
    skipped: skipped.map((s) => {
      const st = students.find((x) => x.id === s.studentId);
      return {
        ...s,
        name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ") : "",
      };
    }),
  };
}

export const yearStartRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/year-starts/preview",
    feature: "core",
    permission: "enrollment.manage",
    query: z.object({ toYearId: uuid }).strict(),
    summary:
      "Before the year start: each class, where its students go, and who is still waiting for a decision (STU-14)",
    handler: async (ctx, { query }) => {
      const { from, to } = await years(ctx, query.toYearId);
      const map = await classMap(ctx, {});
      const enr = await ctx.tx.enrollments.findMany({ where: { year_id: from.id, status: "active" } });
      const decisions = await ctx.tx.promotionDecisions.findMany({ where: { year_id: from.id } });
      const sections = await ctx.tx.sections.findMany({
        where: { id: { in: enr.map((e) => e.section_id) } },
      });
      const rows = map.classes
        .map((c) => {
          const level = map.levels.find((l) => l.id === c.level_id)!;
          const mine = enr.filter((e) => sections.find((s) => s.id === e.section_id)?.class_id === c.id);
          const count = {
            promote: 0,
            repeat: 0,
            graduate: 0,
            not_to_return: 0,
            conditional: 0,
            undecided: 0,
          };
          for (const e of mine) {
            const d =
              decisions.find((x) => x.student_id === e.student_id)?.decision ??
              (level.grading_kind === "rating" ? "promote" : null);
            count[(d ?? "undecided") as keyof typeof count]++;
          }
          const next = c.next_class_id ? map.classes.find((x) => x.id === c.next_class_id) : null;
          return {
            classId: c.id,
            className: c.name,
            levelName: level.name,
            levelSequence: level.sequence,
            sequence: c.sequence,
            isGraduating: c.is_graduating,
            students: mine.length,
            ...count,
            nextClass: next
              ? {
                  id: next.id,
                  name: next.name,
                  sections: map.sections
                    .filter((s) => s.class_id === next.id)
                    .map((s) => ({ id: s.id, name: s.name })),
                }
              : null,
            problem: count.promote > 0 && !next ? "no_next_class" : null,
          };
        })
        .filter((r) => r.students > 0)
        .sort((a, b) => a.levelSequence - b.levelSequence || a.sequence - b.sequence);
      const running = await ctx.tx.yearStarts.findFirst({
        where: { from_year_id: from.id, to_year_id: to.id, status: "running" },
      });
      return {
        body: {
          fromYear: from.name,
          toYear: to.name,
          toStartsOn: isoDay(to.starts_on),
          rows,
          runningId: running?.id ?? null,
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/year-starts",
    feature: "core",
    permission: "enrollment.manage",
    body: yearStartSchema,
    summary: "Start moving students into the new school year; does the first batch of 200 (STU-14, D64)",
    handler: async (ctx, { body }) => {
      const { from, to } = await years(ctx, body.toYearId);
      let run = await ctx.tx.yearStarts.findFirst({
        where: { from_year_id: from.id, to_year_id: to.id, status: "running" },
      });
      if (!run) {
        const total = (await waiting(ctx, from.id, [])).length;
        run = await ctx.tx.yearStarts.create({
          data: {
            id: uuidv7(),
            school_id: ctx.school!.id,
            from_year_id: from.id,
            to_year_id: to.id,
            sections: body.sections,
            total,
            started_by: ctx.user!.id,
            created_by: ctx.user!.id,
          },
        });
        await audit(ctx, {
          action: "year_start.begin",
          targetType: "year_start",
          targetId: run.id,
          diff: { from: from.name, to: to.name, total },
        });
      }
      await runBatch(ctx, run.id);
      return { status: 201, body: await view(ctx, run.id) };
    },
  }),
  route({
    method: "post",
    path: "/year-starts/:id/continue",
    feature: "core",
    permission: "enrollment.manage",
    summary: "Do the next batch of 200; safe to repeat after an interruption (STU-14)",
    handler: async (ctx, { params }) => {
      const run = await ctx.tx.yearStarts.findUnique({ where: { id: idParam(params) } });
      if (!run) throw new AppError("NOT_FOUND");
      const done = await runBatch(ctx, run.id);
      if (done) await audit(ctx, { action: "year_start.done", targetType: "year_start", targetId: run.id });
      return { body: await view(ctx, run.id) };
    },
  }),
  route({
    method: "get",
    path: "/year-starts/:id",
    feature: "core",
    permission: "enrollment.manage",
    summary: "Progress of a year start (STU-14)",
    handler: async (ctx, { params }) => {
      const run = await ctx.tx.yearStarts.findUnique({ where: { id: idParam(params) } });
      if (!run) throw new AppError("NOT_FOUND");
      return { body: await view(ctx, run.id) };
    },
  }),
  route({
    method: "post",
    path: "/academic-years/:id/make-current",
    feature: "core",
    permission: "enrollment.manage",
    body: z.object({ confirm: z.literal(true) }).strict(),
    summary: "Make the new year current and close the old one; only after a finished year start (9.4)",
    handler: async (ctx, { params }) => {
      const to = await ctx.tx.academicYears.findUnique({ where: { id: idParam(params) } });
      if (!to || to.status !== "planned")
        throw new AppError("INVALID_STATE", { details: { reason: "not_next_year" } });
      const from = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      if (from) {
        const done = await ctx.tx.yearStarts.findFirst({
          where: { from_year_id: from.id, to_year_id: to.id, status: "done" },
        });
        if (!done) throw new AppError("INVALID_STATE", { details: { reason: "year_start_not_done" } });
        // Students still waiting (no decision, summer school) leave the old year without a class;
        // staff put them in a class from the student's page.
        const stillActive = await ctx.tx.enrollments.updateMany({
          where: { year_id: from.id, status: "active" },
          data: { status: "completed", ends_on: from.ends_on, end_reason: "year_end" },
        });
        await ctx.tx.academicYears.update({ where: { id: from.id }, data: { status: "closed" } });
        await audit(ctx, {
          action: "year.close",
          targetType: "academic_year",
          targetId: from.id,
          diff: { withoutClass: stillActive.count },
        });
      }
      await ctx.tx.academicYears.update({ where: { id: to.id }, data: { status: "current" } });
      await audit(ctx, { action: "year.make_current", targetType: "academic_year", targetId: to.id });
      return { body: { ok: true } };
    },
  }),
];
