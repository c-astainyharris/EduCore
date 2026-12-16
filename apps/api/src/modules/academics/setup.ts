// School setup (spec 8: SCH-03, SCH-04, SCH-06; D61). Each school makes its own classes for each
// level, their sections, its subjects, which subjects each class takes, and who teaches what.
// Nothing here is fixed by EduCore. Removing is "archive": records already linked stay intact.
import {
  classCreateSchema,
  classSubjectsSchema,
  classUpdateSchema,
  sectionCreateSchema,
  sectionTeachersSchema,
  sectionUpdateSchema,
  subjectCreateSchema,
  subjectUpdateSchema,
  uuidv7,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";

const taken = (what: string) => new AppError("INVALID_STATE", { details: { reason: "name_taken", what } });

async function currentYear(ctx: RequestCtx) {
  const y = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!y) throw new AppError("INVALID_STATE", { details: { reason: "no_current_year" } });
  return y;
}

async function liveClass(ctx: RequestCtx, id: string) {
  const c = await ctx.tx.classes.findFirst({ where: { id, archived_at: null } });
  if (!c) throw new AppError("NOT_FOUND");
  return c;
}

/** Staff who may teach: an active membership with a role that can enter grades. */
async function teacherCandidates(ctx: RequestCtx) {
  const roleIds = (
    await ctx.tx.rolePermissions.findMany({
      where: { permission: "grades.enter" },
      select: { role_id: true },
    })
  ).map((r) => r.role_id);
  const holders = await ctx.tx.membershipRoles.findMany({
    where: { role_id: { in: roleIds } },
    select: { membership_id: true },
  });
  return ctx.tx.schoolMemberships.findMany({
    where: { id: { in: [...new Set(holders.map((h) => h.membership_id))] }, status: "active" },
    orderBy: { display_name: "asc" },
  });
}

export const setupRoutes: RouteDef[] = [
  // ------------------------------------------------------------ classes and sections
  route({
    method: "post",
    path: "/classes",
    feature: "core",
    permission: "academic.setup",
    body: classCreateSchema,
    summary: "Add a class to a level, with its sections (SCH-03)",
    handler: async (ctx, { body }) => {
      const level = await ctx.tx.levels.findFirst({ where: { id: body.levelId, archived_at: null } });
      if (!level) throw new AppError("VALIDATION_FAILED", { fields: { levelId: "Choose a level" } });
      const same = await ctx.tx.classes.findFirst({
        where: { level_id: level.id, name: { equals: body.name, mode: "insensitive" } },
      });
      if (same) throw taken("class");
      const names = [...new Set(body.sections.map((n) => n.toUpperCase()))];
      const max = await ctx.tx.classes.aggregate({ where: { level_id: level.id }, _max: { sequence: true } });
      const id = uuidv7();
      await ctx.tx.classes.create({
        data: {
          id,
          school_id: ctx.school!.id,
          level_id: level.id,
          name: body.name,
          sequence: (max._max.sequence ?? 0) + 1,
          is_graduating: body.isGraduating,
          created_by: ctx.user!.id,
        },
      });
      for (const n of names)
        await ctx.tx.sections.create({
          data: { id: uuidv7(), school_id: ctx.school!.id, class_id: id, name: n, created_by: ctx.user!.id },
        });
      await audit(ctx, {
        action: "class.create",
        targetType: "class",
        targetId: id,
        diff: { ...body, sections: names },
      });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "patch",
    path: "/classes/:id",
    feature: "core",
    permission: "academic.setup",
    body: classUpdateSchema,
    summary: "Rename a class, mark it as the last class, or set the class students move up to (SCH-03, 9.4)",
    handler: async (ctx, { params, body }) => {
      const c = await liveClass(ctx, idParam(params));
      if (body.name && body.name.toLowerCase() !== c.name.toLowerCase()) {
        const same = await ctx.tx.classes.findFirst({
          where: {
            level_id: c.level_id,
            id: { not: c.id },
            name: { equals: body.name, mode: "insensitive" },
          },
        });
        if (same) throw taken("class");
      }
      if (body.nextClassId) {
        if (body.nextClassId === c.id)
          throw new AppError("VALIDATION_FAILED", { fields: { nextClassId: "Choose another class" } });
        await liveClass(ctx, body.nextClassId);
      }
      await ctx.tx.classes.update({
        where: { id: c.id },
        data: {
          name: body.name,
          is_graduating: body.isGraduating,
          next_class_id: body.nextClassId === undefined ? undefined : body.nextClassId,
        },
      });
      await audit(ctx, {
        action: "class.update",
        targetType: "class",
        targetId: c.id,
        diff: {
          before: { name: c.name, isGraduating: c.is_graduating, nextClassId: c.next_class_id },
          after: body,
        },
      });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/classes/:id/archive",
    feature: "core",
    permission: "academic.setup",
    summary: "Stop using a class; only when no student is in it now. Its history stays (SCH-03)",
    handler: async (ctx, { params }) => {
      const c = await liveClass(ctx, idParam(params));
      const sections = await ctx.tx.sections.findMany({ where: { class_id: c.id }, select: { id: true } });
      const inUse = await ctx.tx.enrollments.count({
        where: { section_id: { in: sections.map((s) => s.id) }, status: "active" },
      });
      if (inUse)
        throw new AppError("INVALID_STATE", { details: { reason: "class_has_students", count: inUse } });
      const now = ctx.services.now();
      await ctx.tx.sections.updateMany({
        where: { class_id: c.id, archived_at: null },
        data: { archived_at: now },
      });
      await ctx.tx.classes.update({ where: { id: c.id }, data: { archived_at: now } });
      // Nobody keeps teaching a class that is no longer used.
      await ctx.tx.teacherAssignments.deleteMany({
        where: { section_id: { in: sections.map((x) => x.id) } },
      });
      await audit(ctx, { action: "class.archive", targetType: "class", targetId: c.id });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/sections",
    feature: "core",
    permission: "academic.setup",
    body: sectionCreateSchema,
    summary: "Add a section to a class, like 7B (SCH-03)",
    handler: async (ctx, { body }) => {
      const c = await liveClass(ctx, body.classId);
      const name = body.name.toUpperCase();
      const same = await ctx.tx.sections.findFirst({
        where: { class_id: c.id, name: { equals: name, mode: "insensitive" } },
      });
      if (same && !same.archived_at) throw taken("section");
      const id = same?.id ?? uuidv7();
      if (same) await ctx.tx.sections.update({ where: { id }, data: { archived_at: null } });
      else
        await ctx.tx.sections.create({
          data: { id, school_id: ctx.school!.id, class_id: c.id, name, created_by: ctx.user!.id },
        });
      await audit(ctx, {
        action: "section.create",
        targetType: "section",
        targetId: id,
        diff: { classId: c.id, name },
      });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "patch",
    path: "/sections/:id",
    feature: "core",
    permission: "academic.setup",
    body: sectionUpdateSchema,
    summary: "Rename a section",
    handler: async (ctx, { params, body }) => {
      const s = await ctx.tx.sections.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!s) throw new AppError("NOT_FOUND");
      const name = body.name.toUpperCase();
      const same = await ctx.tx.sections.findFirst({
        where: { class_id: s.class_id, id: { not: s.id }, name: { equals: name, mode: "insensitive" } },
      });
      if (same) throw taken("section");
      await ctx.tx.sections.update({ where: { id: s.id }, data: { name } });
      await audit(ctx, {
        action: "section.update",
        targetType: "section",
        targetId: s.id,
        diff: { before: s.name, after: name },
      });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/sections/:id/archive",
    feature: "core",
    permission: "academic.setup",
    summary: "Stop using a section; only when no student is in it now and it is not the class's last one",
    handler: async (ctx, { params }) => {
      const s = await ctx.tx.sections.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!s) throw new AppError("NOT_FOUND");
      const inUse = await ctx.tx.enrollments.count({ where: { section_id: s.id, status: "active" } });
      if (inUse)
        throw new AppError("INVALID_STATE", { details: { reason: "section_has_students", count: inUse } });
      const left = await ctx.tx.sections.count({ where: { class_id: s.class_id, archived_at: null } });
      if (left <= 1) throw new AppError("INVALID_STATE", { details: { reason: "last_section" } });
      await ctx.tx.sections.update({ where: { id: s.id }, data: { archived_at: ctx.services.now() } });
      await ctx.tx.teacherAssignments.deleteMany({ where: { section_id: s.id } });
      await audit(ctx, { action: "section.archive", targetType: "section", targetId: s.id });
      return { body: { ok: true } };
    },
  }),

  // ------------------------------------------------------------ subjects
  route({
    method: "post",
    path: "/subjects",
    feature: "core",
    permission: "academic.setup",
    body: subjectCreateSchema,
    summary: "Add a subject, or a skill area for Nursery and Kindergarten (SCH-04)",
    handler: async (ctx, { body }) => {
      const sameCode = await ctx.tx.subjects.findFirst({ where: { code: body.code } });
      if (sameCode)
        throw new AppError("CODE_TAKEN", { fields: { code: "Another subject uses this short code" } });
      const sameName = await ctx.tx.subjects.findFirst({
        where: { archived_at: null, name: { equals: body.name, mode: "insensitive" } },
      });
      if (sameName) throw taken("subject");
      const id = uuidv7();
      await ctx.tx.subjects.create({
        data: {
          id,
          school_id: ctx.school!.id,
          code: body.code,
          name: body.name,
          kind: body.kind,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, { action: "subject.create", targetType: "subject", targetId: id, diff: body });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "patch",
    path: "/subjects/:id",
    feature: "core",
    permission: "academic.setup",
    body: subjectUpdateSchema,
    summary: "Rename a subject (its short code stays, so past records still match)",
    handler: async (ctx, { params, body }) => {
      const s = await ctx.tx.subjects.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!s) throw new AppError("NOT_FOUND");
      const same = await ctx.tx.subjects.findFirst({
        where: { archived_at: null, id: { not: s.id }, name: { equals: body.name, mode: "insensitive" } },
      });
      if (same) throw taken("subject");
      await ctx.tx.subjects.update({ where: { id: s.id }, data: { name: body.name } });
      await audit(ctx, {
        action: "subject.update",
        targetType: "subject",
        targetId: s.id,
        diff: { before: s.name, after: body.name },
      });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/subjects/:id/archive",
    feature: "core",
    permission: "academic.setup",
    summary: "Stop using a subject; refused while a class still takes it",
    handler: async (ctx, { params }) => {
      const s = await ctx.tx.subjects.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!s) throw new AppError("NOT_FOUND");
      const used = await ctx.tx.classSubjects.findMany({
        where: { subject_id: s.id },
        select: { class_id: true },
      });
      const live = await ctx.tx.classes.findMany({
        where: { id: { in: used.map((u) => u.class_id) }, archived_at: null },
        select: { name: true },
      });
      if (live.length)
        throw new AppError("INVALID_STATE", {
          details: { reason: "subject_in_classes", classes: live.map((c) => c.name) },
        });
      await ctx.tx.subjects.update({ where: { id: s.id }, data: { archived_at: ctx.services.now() } });
      await audit(ctx, { action: "subject.archive", targetType: "subject", targetId: s.id });
      return { body: { ok: true } };
    },
  }),

  // ------------------------------------------------------------ subjects of a class
  route({
    method: "get",
    path: "/classes/:id/subjects",
    feature: "core",
    permission: { anyOf: ["academic.setup", "dashboard.read"] },
    summary: "The subjects a class takes, in report card order",
    handler: async (ctx, { params }) => {
      const c = await liveClass(ctx, idParam(params));
      const rows = await ctx.tx.classSubjects.findMany({
        where: { class_id: c.id },
        orderBy: { sequence: "asc" },
      });
      const subjects = await ctx.tx.subjects.findMany({
        where: { id: { in: rows.map((r) => r.subject_id) } },
      });
      const level = await ctx.tx.levels.findUniqueOrThrow({ where: { id: c.level_id } });
      return {
        body: {
          gradingKind: level.grading_kind,
          data: rows.map((r) => {
            const s = subjects.find((x) => x.id === r.subject_id)!;
            return { subjectId: s.id, code: s.code, name: s.name, isCore: r.is_core };
          }),
        },
      };
    },
  }),
  route({
    method: "put",
    path: "/classes/:id/subjects",
    feature: "core",
    permission: "academic.setup",
    body: classSubjectsSchema,
    summary:
      "Set the subjects a class takes and their order; a subject with gradesheets this year cannot be removed (SCH-04)",
    handler: async (ctx, { params, body }) => {
      const c = await liveClass(ctx, idParam(params));
      const level = await ctx.tx.levels.findUniqueOrThrow({ where: { id: c.level_id } });
      const ids = body.subjects.map((s) => s.subjectId);
      if (new Set(ids).size !== ids.length)
        throw new AppError("VALIDATION_FAILED", { fields: { subjects: "A subject is listed twice" } });
      const subjects = await ctx.tx.subjects.findMany({ where: { id: { in: ids }, archived_at: null } });
      if (subjects.length !== ids.length)
        throw new AppError("VALIDATION_FAILED", { fields: { subjects: "Choose subjects in use" } });
      const wantKind = level.grading_kind === "rating" ? "skill_area" : "subject";
      const wrong = subjects.filter((s) => s.kind !== wantKind);
      if (wrong.length)
        throw new AppError("VALIDATION_FAILED", {
          fields: {
            subjects:
              level.grading_kind === "rating"
                ? "This level uses skill areas"
                : "This level uses subjects, not skill areas",
          },
        });

      const before = await ctx.tx.classSubjects.findMany({ where: { class_id: c.id } });
      const removed = before.filter((b) => !ids.includes(b.subject_id)).map((b) => b.subject_id);
      if (removed.length) {
        const sectionIds = (
          await ctx.tx.sections.findMany({ where: { class_id: c.id }, select: { id: true } })
        ).map((s) => s.id);
        const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
        const sems = year
          ? await ctx.tx.semesters.findMany({ where: { year_id: year.id }, select: { id: true } })
          : [];
        const periodIds = (
          await ctx.tx.markingPeriods.findMany({
            where: { semester_id: { in: sems.map((x) => x.id) } },
            select: { id: true },
          })
        ).map((p) => p.id);
        const sheets = await ctx.tx.gradesheets.findMany({
          where: {
            section_id: { in: sectionIds },
            subject_id: { in: removed },
            OR: [{ period_id: { in: periodIds } }, { semester_id: { in: sems.map((x) => x.id) } }],
          },
          select: { subject_id: true },
        });
        if (sheets.length) {
          const names = (
            await ctx.tx.subjects.findMany({
              where: { id: { in: [...new Set(sheets.map((s) => s.subject_id))] } },
            })
          ).map((s) => s.name);
          throw new AppError("INVALID_STATE", { details: { reason: "subject_has_grades", subjects: names } });
        }
        // Nobody teaches a subject the class no longer takes.
        await ctx.tx.teacherAssignments.deleteMany({
          where: { section_id: { in: sectionIds }, subject_id: { in: removed } },
        });
      }
      await ctx.tx.classSubjects.deleteMany({ where: { class_id: c.id, subject_id: { in: removed } } });
      for (const [i, s] of body.subjects.entries())
        await ctx.tx.$executeRaw`
          INSERT INTO class_subjects (id, school_id, class_id, subject_id, is_core, sequence, created_by)
          VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${c.id}::uuid, ${s.subjectId}::uuid, ${s.isCore}, ${i + 1}, ${ctx.user!.id}::uuid)
          ON CONFLICT (class_id, subject_id) DO UPDATE SET is_core = EXCLUDED.is_core, sequence = EXCLUDED.sequence, updated_at = now()`;
      await audit(ctx, {
        action: "class.subjects",
        targetType: "class",
        targetId: c.id,
        diff: { before: before.map((b) => b.subject_id), after: ids },
      });
      return { body: { ok: true, removed: removed.length } };
    },
  }),

  // ------------------------------------------------------------ teachers of a section
  route({
    method: "get",
    path: "/sections/:id/teachers",
    feature: "core",
    permission: { anyOf: ["academic.setup", "user.manage"] },
    summary:
      "Who teaches each subject of a section this year, its class teacher, and who can be chosen (SCH-06)",
    handler: async (ctx, { params }) => {
      const s = await ctx.tx.sections.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!s) throw new AppError("NOT_FOUND");
      const year = await currentYear(ctx);
      const rows = await ctx.tx.classSubjects.findMany({
        where: { class_id: s.class_id },
        orderBy: { sequence: "asc" },
      });
      const subjects = await ctx.tx.subjects.findMany({
        where: { id: { in: rows.map((r) => r.subject_id) } },
      });
      const assigned = await ctx.tx.teacherAssignments.findMany({
        where: { year_id: year.id, section_id: s.id },
      });
      const candidates = await teacherCandidates(ctx);
      return {
        body: {
          yearName: year.name,
          classTeacherMembershipId: assigned.find((a) => a.is_class_teacher)?.membership_id ?? null,
          subjects: rows.map((r) => {
            const sub = subjects.find((x) => x.id === r.subject_id)!;
            return {
              subjectId: sub.id,
              code: sub.code,
              name: sub.name,
              membershipId: assigned.find((a) => a.subject_id === sub.id)?.membership_id ?? null,
            };
          }),
          candidates: candidates.map((m) => ({ membershipId: m.id, name: m.display_name })),
        },
      };
    },
  }),
  route({
    method: "put",
    path: "/sections/:id/teachers",
    feature: "core",
    permission: "academic.setup",
    body: sectionTeachersSchema,
    summary:
      "Set the class teacher and the teacher of each subject of a section this year; only subjects the class takes (SCH-06, D61)",
    handler: async (ctx, { params, body }) => {
      const s = await ctx.tx.sections.findFirst({ where: { id: idParam(params), archived_at: null } });
      if (!s) throw new AppError("NOT_FOUND");
      const year = await currentYear(ctx);
      const classSubjectIds = (
        await ctx.tx.classSubjects.findMany({ where: { class_id: s.class_id }, select: { subject_id: true } })
      ).map((r) => r.subject_id);
      const notTaught = body.subjects.filter((x) => !classSubjectIds.includes(x.subjectId));
      if (notTaught.length)
        throw new AppError("VALIDATION_FAILED", {
          fields: { subjects: "A subject is not taken by this class" },
        });
      const allowed = new Set((await teacherCandidates(ctx)).map((m) => m.id));
      const people = [body.classTeacherMembershipId, ...body.subjects.map((x) => x.membershipId)].filter(
        (x): x is string => !!x,
      );
      if (people.some((m) => !allowed.has(m)))
        throw new AppError("VALIDATION_FAILED", {
          fields: { subjects: "Choose a staff member who can enter grades" },
        });

      const before = await ctx.tx.teacherAssignments.findMany({
        where: { year_id: year.id, section_id: s.id },
      });
      const moved: { subjectId: string; to: string }[] = [];
      for (const x of body.subjects) {
        const old = before.find((b) => b.subject_id === x.subjectId);
        if (old && old.membership_id === x.membershipId) continue;
        if (old) await ctx.tx.teacherAssignments.delete({ where: { id: old.id } });
        if (x.membershipId) {
          await ctx.tx.teacherAssignments.create({
            data: {
              id: uuidv7(),
              school_id: ctx.school!.id,
              year_id: year.id,
              membership_id: x.membershipId,
              section_id: s.id,
              subject_id: x.subjectId,
              created_by: ctx.user!.id,
            },
          });
          moved.push({ subjectId: x.subjectId, to: x.membershipId });
        }
      }
      // Gradesheets not yet sent go to the new teacher; sent and released ones stay with whoever entered them.
      for (const m of moved) {
        const member = await ctx.tx.schoolMemberships.findUniqueOrThrow({ where: { id: m.to } });
        await ctx.tx.gradesheets.updateMany({
          where: { section_id: s.id, subject_id: m.subjectId, status: { in: ["draft", "returned"] } },
          data: { teacher_membership_id: m.to, teacher_user_id: member.user_id },
        });
      }
      const oldClassTeacher = before.find((b) => b.is_class_teacher);
      if ((oldClassTeacher?.membership_id ?? null) !== body.classTeacherMembershipId) {
        if (oldClassTeacher) await ctx.tx.teacherAssignments.delete({ where: { id: oldClassTeacher.id } });
        if (body.classTeacherMembershipId)
          await ctx.tx.teacherAssignments.create({
            data: {
              id: uuidv7(),
              school_id: ctx.school!.id,
              year_id: year.id,
              membership_id: body.classTeacherMembershipId,
              section_id: s.id,
              subject_id: null,
              is_class_teacher: true,
              created_by: ctx.user!.id,
            },
          });
      }
      await audit(ctx, {
        action: "section.teachers",
        targetType: "section",
        targetId: s.id,
        diff: {
          before: before.map((b) => ({
            subjectId: b.subject_id,
            membershipId: b.membership_id,
            classTeacher: b.is_class_teacher,
          })),
          after: body,
        },
      });
      return { body: { ok: true } };
    },
  }),
];
