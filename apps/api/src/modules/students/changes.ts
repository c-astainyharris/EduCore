// Changing a student's details, their parents, and their place in the school
// (spec 9.2–9.3: STU-07..12). Every change is audited with before and after values.
import {
  enrollSchema,
  enrollmentEndSchema,
  enrollmentMoveSchema,
  guardianAddSchema,
  guardianUpdateSchema,
  reasonSchema,
  studentUpdateSchema,
  uuidv7,
  type LeaveKind,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";

const MAX_PARENTS = 4;
const STUDENT_ROLE_ID = "00000000-0000-7000-8000-000000000108";
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const dayBefore = (iso: string) => isoDay(new Date(day(iso).getTime() - 86_400_000));

async function currentYear(ctx: RequestCtx) {
  const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!year) throw new AppError("INVALID_STATE", { details: { reason: "no_current_year" } });
  return year;
}

/** A section that is in use, with its class. */
async function openSection(ctx: RequestCtx, sectionId: string) {
  const section = await ctx.tx.sections.findFirst({ where: { id: sectionId, archived_at: null } });
  if (!section) throw new AppError("VALIDATION_FAILED", { fields: { sectionId: "Choose a class" } });
  const cls = await ctx.tx.classes.findUnique({ where: { id: section.class_id } });
  return { section, cls: cls! };
}

/** The date must fall inside the school year and not be after today. */
function checkDay(ctx: RequestCtx, iso: string, year: { starts_on: Date; ends_on: Date }, field: string) {
  const today = isoDay(ctx.services.now());
  if (iso > today)
    throw new AppError("VALIDATION_FAILED", { fields: { [field]: "The date cannot be after today" } });
  if (iso < isoDay(year.starts_on) || iso > isoDay(year.ends_on))
    throw new AppError("VALIDATION_FAILED", { fields: { [field]: "The date must be in this school year" } });
}

/** Turn off the student's own sign-in at this school and end their sessions (used when a student dies). */
async function turnOffStudentSignIn(ctx: RequestCtx, userId: string | null) {
  if (!userId) return;
  const m = await ctx.tx.schoolMemberships.findFirst({
    where: { school_id: ctx.school!.id, user_id: userId },
  });
  if (!m) return;
  const roles = await ctx.tx.membershipRoles.findMany({ where: { membership_id: m.id } });
  if (roles.some((r) => r.role_id !== STUDENT_ROLE_ID)) return; // never touch a staff account here
  await ctx.tx.schoolMemberships.update({ where: { id: m.id }, data: { status: "disabled" } });
  await ctx.services.db.sessions.updateMany({
    where: { user_id: userId, revoked_at: null },
    data: { revoked_at: ctx.services.now() },
  });
}

const ENROLLMENT_STATUS: Record<LeaveKind, "transferred" | "withdrawn" | "completed"> = {
  transferred: "transferred",
  withdrawn: "withdrawn",
  graduated: "completed",
  deceased: "withdrawn",
};

export const studentChangeRoutes: RouteDef[] = [
  route({
    method: "patch",
    path: "/students/:id",
    feature: "core",
    permission: "student.write",
    body: studentUpdateSchema,
    summary: "Change student details; legal name and birth date need a reason (STU-09)",
    handler: async (ctx, { params, body }) => {
      const s = await ctx.tx.students.findUnique({ where: { id: idParam(params) } });
      if (!s) throw new AppError("NOT_FOUND");
      const before: Record<string, unknown> = {
        firstName: s.first_name,
        middleName: s.middle_name,
        lastName: s.last_name,
        dateOfBirth: isoDay(s.date_of_birth),
        sex: s.sex,
        nationality: s.nationality,
      };
      const wanted: Record<string, unknown> = { ...body };
      delete wanted.reason;
      if ("middleName" in wanted && wanted.middleName === "") wanted.middleName = null;
      if ("nationality" in wanted && wanted.nationality === "") wanted.nationality = null;
      const changed = Object.keys(wanted).filter((k) => wanted[k] !== undefined && wanted[k] !== before[k]);
      if (!changed.length) return { body: { ok: true, changed: [] } };
      const legal = changed.some((k) => ["firstName", "middleName", "lastName", "dateOfBirth"].includes(k));
      if (legal && !body.reason)
        throw new AppError("VALIDATION_FAILED", {
          fields: { reason: "Say why the name or date of birth is changing (at least 10 characters)" },
        });
      if (wanted.dateOfBirth && (wanted.dateOfBirth as string) > isoDay(ctx.services.now()))
        throw new AppError("VALIDATION_FAILED", {
          fields: { dateOfBirth: "The date cannot be after today" },
        });
      const pick = (k: string) => (changed.includes(k) ? wanted[k] : undefined);
      await ctx.tx.students.update({
        where: { id: s.id },
        data: {
          first_name: pick("firstName") as string | undefined,
          middle_name: pick("middleName") as string | null | undefined,
          last_name: pick("lastName") as string | undefined,
          date_of_birth: pick("dateOfBirth") ? day(pick("dateOfBirth") as string) : undefined,
          sex: pick("sex") as "female" | "male" | undefined,
          nationality: pick("nationality") as string | null | undefined,
        },
      });
      if (s.user_id && changed.some((k) => k.endsWith("Name"))) {
        const after = { ...before, ...Object.fromEntries(changed.map((k) => [k, wanted[k]])) };
        const fullName = [after.firstName, after.middleName, after.lastName].filter(Boolean).join(" ");
        await ctx.tx.users.update({ where: { id: s.user_id }, data: { full_name: fullName } });
      }
      await audit(ctx, {
        action: "student.update",
        targetType: "student",
        targetId: s.id,
        reason: body.reason,
        diff: {
          before: Object.fromEntries(changed.map((k) => [k, before[k]])),
          after: Object.fromEntries(changed.map((k) => [k, wanted[k]])),
        },
      });
      return { body: { ok: true, changed } };
    },
  }),

  // ------------------------------------------------------------ parents

  route({
    method: "post",
    path: "/students/:id/guardians",
    feature: "core",
    permission: "student.write",
    body: guardianAddSchema,
    summary: "Add a parent; the same phone reuses the same parent record (STU-07, STU-08)",
    handler: async (ctx, { params, body }) => {
      const s = await ctx.tx.students.findUnique({ where: { id: idParam(params) } });
      if (!s) throw new AppError("NOT_FOUND");
      const live = await ctx.tx.studentGuardians.findMany({ where: { student_id: s.id, revoked_at: null } });
      if (live.length >= MAX_PARENTS)
        throw new AppError("INVALID_STATE", { details: { reason: "too_many_parents", max: MAX_PARENTS } });
      const existing = await ctx.tx.guardians.findFirst({ where: { phone: body.phone } });
      if (existing && live.some((l) => l.guardian_id === existing.id))
        throw new AppError("INVALID_STATE", { details: { reason: "already_linked" } });
      const guardianId = existing?.id ?? uuidv7();
      if (!existing)
        await ctx.tx.guardians.create({
          data: {
            id: guardianId,
            school_id: ctx.school!.id,
            full_name: body.fullName,
            phone: body.phone,
            created_by: ctx.user!.id,
          },
        });
      const linkId = uuidv7();
      await ctx.tx.studentGuardians.create({
        data: {
          id: linkId,
          school_id: ctx.school!.id,
          student_id: s.id,
          guardian_id: guardianId,
          relationship: body.relationship,
          is_primary: live.length === 0,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "guardian.link",
        targetType: "student_guardian",
        targetId: linkId,
        reason: body.reason,
        diff: { studentId: s.id, guardianId, relationship: body.relationship, reusedParent: !!existing },
      });
      // The link starts unconfirmed: a person with guardian.verify confirms it before the parent can see the child.
      return {
        status: 201,
        body: { linkId, guardianId, reusedParent: !!existing, name: existing?.full_name ?? body.fullName },
      };
    },
  }),
  route({
    method: "patch",
    path: "/guardians/:id",
    feature: "core",
    permission: "student.write",
    body: guardianUpdateSchema,
    summary: "Change a parent's details for all their children; a new phone needs a reason (STU-08)",
    handler: async (ctx, { params, body }) => {
      const g = await ctx.tx.guardians.findUnique({ where: { id: idParam(params) } });
      if (!g) throw new AppError("NOT_FOUND");
      const before = {
        fullName: g.full_name,
        phone: g.phone,
        altPhone: g.alt_phone,
        smsOptOut: g.sms_opt_out,
      };
      const wanted: Record<string, unknown> = {
        fullName: body.fullName,
        phone: body.phone,
        altPhone: body.altPhone,
        smsOptOut: body.smsOptOut,
      };
      const changed = (Object.keys(wanted) as (keyof typeof before)[]).filter(
        (k) => wanted[k] !== undefined && wanted[k] !== before[k],
      );
      if (!changed.length) return { body: { ok: true, changed: [] } };
      if (changed.includes("phone")) {
        if (!body.reason)
          throw new AppError("VALIDATION_FAILED", {
            fields: { reason: "Say why the phone number is changing (at least 10 characters)" },
          });
        const other = await ctx.tx.guardians.findFirst({ where: { phone: body.phone!, id: { not: g.id } } });
        if (other)
          throw new AppError("INVALID_STATE", { details: { reason: "phone_taken", name: other.full_name } });
      }
      await ctx.tx.guardians.update({
        where: { id: g.id },
        data: {
          full_name: changed.includes("fullName") ? body.fullName : undefined,
          phone: changed.includes("phone") ? body.phone : undefined,
          alt_phone: changed.includes("altPhone") ? (body.altPhone ?? null) : undefined,
          sms_opt_out: changed.includes("smsOptOut") ? body.smsOptOut : undefined,
          updated_at: ctx.services.now(),
        },
      });
      // D57: the parent's sign-in number is theirs and may be used at other schools, so the school
      // changes only where messages go. The account keeps signing in with the number it has.
      const signInUnchanged = changed.includes("phone") && !!g.user_id;
      await audit(ctx, {
        action: "guardian.update",
        targetType: "guardian",
        targetId: g.id,
        reason: body.reason,
        diff: {
          before: Object.fromEntries(changed.map((k) => [k, before[k]])),
          after: Object.fromEntries(changed.map((k) => [k, wanted[k]])),
        },
      });
      return { body: { ok: true, changed, signInUnchanged } };
    },
  }),
  route({
    method: "post",
    path: "/guardian-links/:id/revoke",
    feature: "core",
    permission: "guardian.verify",
    body: reasonSchema,
    summary: "Remove a parent link, keeping history (STU-07)",
    handler: async (ctx, { params, body }) => {
      const link = await ctx.tx.studentGuardians.findFirst({
        where: { id: idParam(params), revoked_at: null },
      });
      if (!link) throw new AppError("NOT_FOUND");
      await ctx.tx.studentGuardians.update({
        where: { id: link.id },
        data: { revoked_at: ctx.services.now(), is_primary: false },
      });
      let newPrimary: string | null = null;
      if (link.is_primary) {
        const next = await ctx.tx.studentGuardians.findFirst({
          where: { student_id: link.student_id, revoked_at: null },
          orderBy: [{ verified_at: { sort: "asc", nulls: "last" } }, { created_at: "asc" }],
        });
        if (next) {
          await ctx.tx.studentGuardians.update({ where: { id: next.id }, data: { is_primary: true } });
          newPrimary = next.id;
        }
      }
      // The parent stops seeing this child at once: access is checked on every request (13.6.4).
      await audit(ctx, {
        action: "guardian.unlink",
        targetType: "student_guardian",
        targetId: link.id,
        reason: body.reason,
        diff: { studentId: link.student_id, guardianId: link.guardian_id, newPrimary },
      });
      return { body: { ok: true, newPrimary } };
    },
  }),
  route({
    method: "post",
    path: "/guardian-links/:id/main-contact",
    feature: "core",
    permission: "student.write",
    summary: "Make this parent the main contact for the student (STU-07)",
    handler: async (ctx, { params }) => {
      const link = await ctx.tx.studentGuardians.findFirst({
        where: { id: idParam(params), revoked_at: null },
      });
      if (!link) throw new AppError("NOT_FOUND");
      await ctx.tx.studentGuardians.updateMany({
        where: { student_id: link.student_id, revoked_at: null, id: { not: link.id } },
        data: { is_primary: false },
      });
      await ctx.tx.studentGuardians.update({ where: { id: link.id }, data: { is_primary: true } });
      await audit(ctx, {
        action: "guardian.main_contact",
        targetType: "student_guardian",
        targetId: link.id,
      });
      return { body: { ok: true } };
    },
  }),

  // ------------------------------------------------------------ enrollment

  route({
    method: "post",
    path: "/students/:id/enrollments",
    feature: "core",
    permission: "enrollment.manage",
    body: enrollSchema,
    summary:
      "Put a student in a class this year; brings back a student who left, same record and number (STU-10, STU-12)",
    handler: async (ctx, { params, body }) => {
      const s = await ctx.tx.students.findUnique({ where: { id: idParam(params) } });
      if (!s) throw new AppError("NOT_FOUND");
      if (s.status === "deceased" || s.status === "graduated")
        throw new AppError("INVALID_STATE", { details: { reason: `student_${s.status}` } });
      const year = await currentYear(ctx);
      const active = await ctx.tx.enrollments.findFirst({
        where: { student_id: s.id, year_id: year.id, status: "active" },
      });
      if (active) throw new AppError("INVALID_STATE", { details: { reason: "already_enrolled" } });
      const { section } = await openSection(ctx, body.sectionId);
      const startsOn = body.startsOn ?? isoDay(ctx.services.now());
      checkDay(ctx, startsOn, year, "startsOn");
      const last = await ctx.tx.enrollments.findFirst({
        where: { student_id: s.id, year_id: year.id },
        orderBy: { starts_on: "desc" },
      });
      if (last?.ends_on && startsOn <= isoDay(last.ends_on))
        throw new AppError("VALIDATION_FAILED", {
          fields: { startsOn: "The start date must be after the date the student left" },
        });
      const id = uuidv7();
      await ctx.tx.enrollments.create({
        data: {
          id,
          school_id: ctx.school!.id,
          student_id: s.id,
          year_id: year.id,
          section_id: section.id,
          starts_on: day(startsOn),
          created_by: ctx.user!.id,
        },
      });
      const readmitted = s.status !== "active";
      if (readmitted)
        await ctx.tx.students.update({ where: { id: s.id }, data: { status: "active", left_on: null } });
      await audit(ctx, {
        action: readmitted ? "student.readmit" : "enrollment.create",
        targetType: "enrollment",
        targetId: id,
        diff: { studentId: s.id, sectionId: section.id, startsOn, previousStatus: s.status },
      });
      return { status: 201, body: { enrollmentId: id, readmitted } };
    },
  }),
  route({
    method: "post",
    path: "/enrollments/:id/move",
    feature: "core",
    permission: "enrollment.manage",
    body: enrollmentMoveSchema,
    summary: "Move to another section; history kept, another class needs a reason (STU-10, D56)",
    handler: async (ctx, { params, body }) => {
      const e = await ctx.tx.enrollments.findFirst({ where: { id: idParam(params), status: "active" } });
      if (!e) throw new AppError("NOT_FOUND");
      if (e.section_id === body.sectionId)
        throw new AppError("VALIDATION_FAILED", {
          fields: { sectionId: "The student is already in this class" },
        });
      const year = await ctx.tx.academicYears.findUnique({ where: { id: e.year_id } });
      const from = await openSection(ctx, e.section_id).catch(async () => ({
        section: (await ctx.tx.sections.findUnique({ where: { id: e.section_id } }))!,
        cls: null,
      }));
      const to = await openSection(ctx, body.sectionId);
      const otherClass = from.section.class_id !== to.section.class_id;
      if (otherClass && !body.reason)
        throw new AppError("VALIDATION_FAILED", {
          fields: { reason: "Say why the student is changing class (at least 10 characters)" },
        });
      const on = body.on ?? isoDay(ctx.services.now());
      checkDay(ctx, on, year!, "on");
      if (on < isoDay(e.starts_on))
        throw new AppError("VALIDATION_FAILED", {
          fields: { on: "The date cannot be before the student started in this class" },
        });
      let newId = e.id;
      if (on === isoDay(e.starts_on)) {
        // Same day as the start: a correction of where the student was placed, not a move.
        await ctx.tx.enrollments.update({ where: { id: e.id }, data: { section_id: to.section.id } });
      } else {
        // Close the old row first: only one active row per student per year (partial unique index).
        await ctx.tx.enrollments.update({
          where: { id: e.id },
          data: { status: "completed", ends_on: day(dayBefore(on)), end_reason: "moved" },
        });
        newId = uuidv7();
        await ctx.tx.enrollments.create({
          data: {
            id: newId,
            school_id: ctx.school!.id,
            student_id: e.student_id,
            year_id: e.year_id,
            section_id: to.section.id,
            starts_on: day(on),
            created_by: ctx.user!.id,
          },
        });
      }
      await audit(ctx, {
        action: "enrollment.move",
        targetType: "enrollment",
        targetId: newId,
        reason: body.reason,
        diff: {
          studentId: e.student_id,
          fromSectionId: e.section_id,
          toSectionId: to.section.id,
          on,
          correction: newId === e.id,
        },
      });
      return { body: { enrollmentId: newId, correction: newId === e.id, otherClass } };
    },
  }),
  route({
    method: "post",
    path: "/enrollments/:id/end",
    feature: "core",
    permission: "enrollment.manage",
    body: enrollmentEndSchema,
    summary: "The student leaves: transfer out, withdraw, graduate or died; records kept (STU-11)",
    handler: async (ctx, { params, body }) => {
      const e = await ctx.tx.enrollments.findFirst({ where: { id: idParam(params), status: "active" } });
      if (!e) throw new AppError("NOT_FOUND");
      const s = (await ctx.tx.students.findUnique({ where: { id: e.student_id } }))!;
      const year = (await ctx.tx.academicYears.findUnique({ where: { id: e.year_id } }))!;
      checkDay(ctx, body.on, year, "on");
      if (body.on < isoDay(e.starts_on))
        throw new AppError("VALIDATION_FAILED", {
          fields: { on: "The date cannot be before the student started in this class" },
        });
      if (body.kind === "graduated") {
        const section = await ctx.tx.sections.findUnique({ where: { id: e.section_id } });
        const cls = await ctx.tx.classes.findUnique({ where: { id: section!.class_id } });
        if (!cls?.is_graduating)
          throw new AppError("INVALID_STATE", { details: { reason: "not_graduating_class" } });
      }
      await ctx.tx.enrollments.update({
        where: { id: e.id },
        data: { status: ENROLLMENT_STATUS[body.kind], ends_on: day(body.on), end_reason: body.kind },
      });
      await ctx.tx.students.update({
        where: { id: s.id },
        data: { status: body.kind, left_on: day(body.on) },
      });
      if (body.kind === "transferred")
        await ctx.tx.studentTransfersOut.create({
          data: {
            id: uuidv7(),
            school_id: ctx.school!.id,
            student_id: s.id,
            enrollment_id: e.id,
            reason: body.reason,
            destination_school: body.destinationSchool ?? null,
            left_on: day(body.on),
            created_by: ctx.user!.id,
          },
        });
      if (body.kind === "deceased") await turnOffStudentSignIn(ctx, s.user_id);
      // Bills are not changed: money owed stays owed and shows on the statement (D56).
      const open = await ctx.tx.invoices.findMany({
        where: { student_id: s.id, status: { in: ["issued", "partly_paid"] } },
        select: { currency: true, balance_minor: true },
      });
      const owed = { USD: 0, LRD: 0 };
      for (const i of open) owed[i.currency as "USD" | "LRD"] += Number(i.balance_minor);
      await audit(ctx, {
        action: "enrollment.end",
        targetType: "student",
        targetId: s.id,
        reason: body.reason,
        diff: {
          kind: body.kind,
          on: body.on,
          enrollmentId: e.id,
          destinationSchool: body.destinationSchool ?? null,
        },
      });
      return { body: { ok: true, owed } };
    },
  }),
];

/** Class history for the profile page: every enrollment this school has for the student. */
export async function enrollmentHistory(ctx: RequestCtx, studentId: string) {
  const rows = await ctx.tx.enrollments.findMany({
    where: { student_id: studentId },
    orderBy: [{ starts_on: "desc" }, { created_at: "desc" }],
    take: 30,
  });
  const sections = await ctx.tx.sections.findMany({ where: { id: { in: rows.map((r) => r.section_id) } } });
  const classes = await ctx.tx.classes.findMany({ where: { id: { in: sections.map((s) => s.class_id) } } });
  const years = await ctx.tx.academicYears.findMany({ where: { id: { in: rows.map((r) => r.year_id) } } });
  return rows.map((r) => {
    const sec = sections.find((x) => x.id === r.section_id)!;
    const cls = classes.find((x) => x.id === sec.class_id)!;
    return {
      id: r.id,
      yearName: years.find((y) => y.id === r.year_id)?.name ?? "",
      sectionId: r.section_id,
      classId: cls.id,
      className: cls.name,
      sectionName: sec.name,
      status: r.status,
      startsOn: isoDay(r.starts_on),
      endsOn: r.ends_on ? isoDay(r.ends_on) : null,
      endReason: r.end_reason,
    };
  });
}
