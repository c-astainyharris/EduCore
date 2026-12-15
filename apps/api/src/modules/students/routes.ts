// Students, parents and admissions (spec 9: STU-01..17).
import {
  admissionApproveSchema,
  admissionCreateSchema,
  studentSearchSchema,
  uuidv7,
  widestScope,
} from "@educore/shared";
import type { Tx } from "@educore/db";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { planned, route, type RequestCtx, type RouteDef } from "../../http/registry.js";

/** Students a teacher may see: active enrollments in sections assigned to them this year (STU-05, T3). */
export async function teacherSectionIds(tx: Tx, membershipId: string): Promise<string[]> {
  const year = await tx.academicYears.findFirst({ where: { status: "current" } });
  if (!year) return [];
  const rows = await tx.teacherAssignments.findMany({
    where: { membership_id: membershipId, year_id: year.id },
    select: { section_id: true },
  });
  return [...new Set(rows.map((r) => r.section_id))];
}

/** Record-level check behind student.read: all, own (teacher) or billing (Finance Officer). */
export async function studentScope(
  ctx: RequestCtx,
): Promise<{ scope: "all" | "own" | "billing"; sectionIds?: string[] }> {
  const scope = widestScope(ctx.perms, "student.read");
  if (scope === "all") return { scope: "all" };
  if (scope === "billing") return { scope: "billing" };
  if (scope === "own")
    return { scope: "own", sectionIds: await teacherSectionIds(ctx.tx, ctx.membership!.id) };
  throw new AppError("FORBIDDEN");
}

async function currentEnrollments(tx: Tx, studentIds: string[]) {
  const year = await tx.academicYears.findFirst({ where: { status: "current" } });
  if (!year) return [];
  return tx.enrollments.findMany({
    where: { student_id: { in: studentIds }, year_id: year.id, status: "active" },
  });
}

async function sectionLabels(tx: Tx, sectionIds: string[]) {
  const sections = await tx.sections.findMany({ where: { id: { in: sectionIds } } });
  const classes = await tx.classes.findMany({ where: { id: { in: sections.map((s) => s.class_id) } } });
  const counts = await tx.sections.groupBy({
    by: ["class_id"],
    _count: { _all: true },
    where: { class_id: { in: classes.map((c) => c.id) }, archived_at: null },
  });
  return new Map(
    sections.map((s) => {
      const c = classes.find((x) => x.id === s.class_id)!;
      const single = (counts.find((x) => x.class_id === c.id)?._count._all ?? 1) === 1;
      return [s.id, single ? c.name : `${c.name}${s.name}`];
    }),
  );
}

export const studentsRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/students",
    feature: "core",
    permission: "student.read",
    query: studentSearchSchema,
    summary: "Search students by name, student number or parent phone (STU-06)",
    handler: async (ctx, { query }) => {
      const access = await studentScope(ctx);
      const q = query.q?.trim();
      let ids: string[] | undefined;
      if (q) {
        const digits = q.replace(/\D/g, "");
        const rows = await ctx.tx.$queryRaw<{ id: string }[]>`
          SELECT s.id FROM students s
          WHERE s.search_name % lower(immutable_unaccent(${q})) OR s.search_name LIKE '%' || lower(immutable_unaccent(${q})) || '%'
             OR s.admission_number ILIKE ${"%" + q + "%"}
             OR (${digits.length >= 6} AND EXISTS (SELECT 1 FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
                   WHERE sg.student_id = s.id AND sg.revoked_at IS NULL AND g.phone LIKE '%' || ${digits.slice(-8)}))
          ORDER BY similarity(s.search_name, lower(immutable_unaccent(${q}))) DESC LIMIT 200`;
        ids = rows.map((r) => r.id);
      }
      let enrollFilter: string[] | undefined;
      if (access.scope === "own" || query.sectionId) {
        const sectionIds = access.scope === "own" ? access.sectionIds! : [query.sectionId!];
        const allowed =
          query.sectionId && access.scope === "own"
            ? sectionIds.filter((s) => s === query.sectionId)
            : sectionIds;
        const enr = await ctx.tx.enrollments.findMany({
          where: { section_id: { in: allowed }, status: "active" },
          select: { student_id: true },
        });
        enrollFilter = enr.map((e) => e.student_id);
      }
      const where = {
        status: "active" as const,
        ...(ids || enrollFilter
          ? { id: { in: (ids ?? enrollFilter!).filter((x) => !enrollFilter || enrollFilter.includes(x)) } }
          : {}),
      };
      const students = await ctx.tx.students.findMany({
        where,
        orderBy: [{ last_name: "asc" }, { first_name: "asc" }, { id: "asc" }],
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      });
      const page = students.slice(0, query.limit);
      const enr = await currentEnrollments(
        ctx.tx,
        page.map((s) => s.id),
      );
      const labels = await sectionLabels(
        ctx.tx,
        enr.map((e) => e.section_id),
      );
      return {
        body: {
          data: page.map((s) => {
            const e = enr.find((x) => x.student_id === s.id);
            return {
              id: s.id,
              admissionNumber: s.admission_number,
              firstName: s.first_name,
              middleName: s.middle_name,
              lastName: s.last_name,
              sex: access.scope === "billing" ? undefined : s.sex,
              classLabel: e ? (labels.get(e.section_id) ?? null) : null,
            };
          }),
          nextCursor: students.length > query.limit ? page.at(-1)!.id : null,
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/students/:id",
    feature: "core",
    permission: "student.read",
    summary: "One student; teachers see own sections only, Finance Officer billing fields only (STU-05)",
    handler: async (ctx, { params }) => {
      const id = idParam(params);
      const access = await studentScope(ctx);
      const s = await ctx.tx.students.findUnique({ where: { id } });
      if (!s) throw new AppError("NOT_FOUND");
      const [enr] = await currentEnrollments(ctx.tx, [id]);
      if (access.scope === "own" && (!enr || !access.sectionIds!.includes(enr.section_id)))
        throw new AppError("NOT_FOUND");
      const labels = enr ? await sectionLabels(ctx.tx, [enr.section_id]) : new Map();
      const links = await ctx.tx.studentGuardians.findMany({ where: { student_id: id, revoked_at: null } });
      const guardians = await ctx.tx.guardians.findMany({
        where: { id: { in: links.map((l) => l.guardian_id) } },
      });
      const parents = links.map((l) => {
        const g = guardians.find((x) => x.id === l.guardian_id)!;
        return {
          name: g.full_name,
          phone: g.phone,
          relationship: l.relationship,
          isPrimary: l.is_primary,
          verified: !!l.verified_at,
        };
      });
      const base = {
        id: s.id,
        admissionNumber: s.admission_number,
        firstName: s.first_name,
        middleName: s.middle_name,
        lastName: s.last_name,
        classLabel: enr ? (labels.get(enr.section_id) ?? null) : null,
      };
      if (access.scope === "billing")
        return { body: { ...base, parents: parents.map((p) => ({ name: p.name, phone: p.phone })) } };
      return {
        body: {
          ...base,
          dateOfBirth: isoDay(s.date_of_birth),
          sex: s.sex,
          nationality: s.nationality,
          status: s.status,
          parents,
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/admissions",
    feature: "core",
    permission: "admission.manage",
    body: admissionCreateSchema,
    summary: "Start an application for a new student (STU-01)",
    handler: async (ctx, { body }) => {
      const cls = await ctx.tx.classes.findUnique({ where: { id: body.appliedClassId } });
      if (!cls) throw new AppError("VALIDATION_FAILED", { fields: { appliedClassId: "Choose a class" } });
      const id = uuidv7();
      await ctx.tx.admissions.create({
        data: {
          id,
          school_id: ctx.school!.id,
          applicant: body,
          applied_class_id: body.appliedClassId,
          status: "submitted",
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, { action: "admission.create", targetType: "admission", targetId: id });
      const duplicates = await likelyDuplicates(
        ctx.tx,
        body.firstName,
        body.lastName,
        body.dateOfBirth,
        body.guardians.map((g) => g.phone),
      );
      return { status: 201, body: { id, status: "submitted", possibleDuplicates: duplicates } };
    },
  }),
  route({
    method: "post",
    path: "/admissions/:id/approve",
    feature: "core",
    permission: "admission.manage",
    body: admissionApproveSchema,
    summary:
      "Approve: creates student, admission number, parents and enrollment in one transaction (STU-03, STU-04)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const adm = await ctx.tx.admissions.findUnique({ where: { id } });
      if (!adm) throw new AppError("NOT_FOUND");
      if (adm.status !== "submitted") throw new AppError("INVALID_STATE");
      const a = adm.applicant as {
        firstName: string;
        middleName?: string;
        lastName: string;
        dateOfBirth: string;
        sex: "female" | "male";
        nationality?: string;
        guardians: { fullName: string; relationship: string; phone: string }[];
      };
      const dups = await likelyDuplicates(
        ctx.tx,
        a.firstName,
        a.lastName,
        a.dateOfBirth,
        a.guardians.map((g) => g.phone),
      );
      if (dups.length && !body.notDuplicateConfirmed)
        throw new AppError("INVALID_STATE", { details: { possibleDuplicates: dups } });
      const section = await ctx.tx.sections.findUnique({ where: { id: body.sectionId } });
      const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      if (!section || !year || section.class_id !== adm.applied_class_id)
        throw new AppError("VALIDATION_FAILED", {
          fields: { sectionId: "Choose a section of the applied class" },
        });

      const yyyy = isoDay(year.starts_on).slice(0, 4);
      const n = await nextCounter(ctx.tx, ctx.school!.id, "admission", yyyy);
      const admissionNumber = `${ctx.school!.code}-${yyyy}-${String(n).padStart(4, "0")}`; // D13
      const studentId = uuidv7();
      await ctx.tx.students.create({
        data: {
          id: studentId,
          school_id: ctx.school!.id,
          admission_number: admissionNumber,
          first_name: a.firstName,
          middle_name: a.middleName ?? null,
          last_name: a.lastName,
          date_of_birth: new Date(`${a.dateOfBirth}T00:00:00Z`),
          sex: a.sex,
          nationality: a.nationality ?? null,
          created_by: ctx.user!.id,
        },
      });
      for (const [i, g] of a.guardians.entries()) {
        // STU-08: one guardian record per phone, shared by siblings.
        const existing = await ctx.tx.guardians.findFirst({ where: { phone: g.phone } });
        const guardianId = existing?.id ?? uuidv7();
        if (!existing)
          await ctx.tx.guardians.create({
            data: { id: guardianId, school_id: ctx.school!.id, full_name: g.fullName, phone: g.phone },
          });
        await ctx.tx.studentGuardians.create({
          data: {
            id: uuidv7(),
            school_id: ctx.school!.id,
            student_id: studentId,
            guardian_id: guardianId,
            relationship: g.relationship,
            is_primary: i === 0,
          },
        });
      }
      const today = isoDay(ctx.services.now());
      await ctx.tx.enrollments.create({
        data: {
          id: uuidv7(),
          school_id: ctx.school!.id,
          student_id: studentId,
          year_id: year.id,
          section_id: section.id,
          starts_on: new Date(`${today}T00:00:00Z`),
        },
      });
      await ctx.tx.admissions.update({
        where: { id },
        data: {
          status: "approved",
          student_id: studentId,
          not_duplicate_confirmed: body.notDuplicateConfirmed,
        },
      });
      await audit(ctx, {
        action: "admission.approve",
        targetType: "student",
        targetId: studentId,
        diff: { admissionNumber, notDuplicateConfirmed: body.notDuplicateConfirmed },
      });
      return { body: { studentId, admissionNumber } };
    },
  }),
  planned("get", "/admissions", "core", "admission.manage", "List applications by status (STU-02)"),
  planned("patch", "/admissions/:id", "core", "admission.manage", "Edit a draft application"),
  planned("post", "/admissions/:id/submit", "core", "admission.manage", "Submit an application (STU-02)"),
  planned(
    "post",
    "/admissions/:id/mark-incomplete",
    "core",
    "admission.manage",
    "Mark incomplete with a reason (STU-02)",
  ),
  planned("post", "/admissions/:id/reject", "core", "admission.manage", "Reject with a reason (STU-02)"),
  planned(
    "patch",
    "/students/:id",
    "core",
    "student.write",
    "Change student details; legal name and birth date need a reason (STU-09)",
  ),
  planned("get", "/students/:id/duplicates", "core", "student.write", "Likely duplicates (STU-03)"),
  planned(
    "post",
    "/students/:id/documents",
    "core",
    "student.write",
    "Upload a document, PDF or JPEG up to 5 MB (STU-05)",
  ),
  planned("post", "/students/:id/guardians", "core", "student.write", "Add a parent (STU-07)"),
  planned("patch", "/guardians/:id", "core", "student.write", "Change a parent's details (STU-08)"),
  planned("post", "/guardian-links/:id/verify", "core", "guardian.verify", "Confirm a parent link (STU-07)"),
  planned(
    "post",
    "/guardian-links/:id/revoke",
    "core",
    "guardian.verify",
    "Remove a parent link, keeping history (STU-07)",
  ),
  planned("post", "/students/:id/enrollments", "core", "enrollment.manage", "Enroll a student (STU-10)"),
  planned("post", "/enrollments/:id/move", "core", "enrollment.manage", "Move to another section (STU-10)"),
  planned(
    "post",
    "/enrollments/:id/end",
    "core",
    "enrollment.manage",
    "Transfer out, withdraw or graduate (STU-11)",
  ),
  planned("get", "/promotions", "grades", "promotion.decide", "Promotion suggestions (D08, 9.4)"),
  planned("post", "/promotions/decide", "grades", "promotion.decide", "Record promotion decisions (STU-13)"),
  planned("post", "/rollovers", "core", "enrollment.manage", "Start the new school year (STU-14)"),
  planned("get", "/rollovers/:id", "core", "enrollment.manage", "Year start progress"),
  planned("get", "/imports/template", "core", "import.run", "Download the XLSX import template (9.5)"),
  planned("post", "/imports", "core", "import.run", "Upload a student list (STU-15)"),
  planned("get", "/imports/:id", "core", "import.run", "Import preview with row errors (STU-15)"),
  planned("post", "/imports/:id/confirm", "core", "import.run", "Write valid rows (STU-16, STU-17)"),
];

async function likelyDuplicates(tx: Tx, first: string, last: string, dob: string, phones: string[]) {
  const name = `${first} ${last}`;
  const rows = await tx.$queryRaw<{ id: string; admission_number: string }[]>`
    SELECT s.id, s.admission_number FROM students s
    WHERE (s.date_of_birth = ${dob}::date AND similarity(s.search_name, lower(immutable_unaccent(${name}))) >= 0.6)
       OR EXISTS (SELECT 1 FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
                  WHERE sg.student_id = s.id AND g.phone = ANY(${phones}::text[])
                    AND similarity(s.search_name, lower(immutable_unaccent(${name}))) >= 0.6)
    LIMIT 5`;
  return rows.map((r) => ({ studentId: r.id, admissionNumber: r.admission_number }));
}

/** Gap-free per-school counter: the row lock is held until the transaction commits (A4). */
export async function nextCounter(
  tx: Tx,
  schoolId: string,
  kind: "admission" | "invoice" | "receipt" | "report_card",
  scopeKey: string,
): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO document_counters (school_id, kind, scope_key, next_value) VALUES (${schoolId}::uuid, ${kind}::counter_kind, ${scopeKey}, 2)
    ON CONFLICT (school_id, kind, scope_key) DO UPDATE SET next_value = document_counters.next_value + 1
    RETURNING next_value - 1 AS value`;
  return Number(rows[0]!.value);
}
