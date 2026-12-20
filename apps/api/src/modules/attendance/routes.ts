// Daily attendance with offline sync (spec 10: ATT-01..09; 10.2 sync protocol; D33, D35).
import { z } from "zod";
import { Prisma } from "@educore/db";
import {
  absenceSmsAllowed,
  isSchoolDay,
  needsOldAmendPermission,
  withinCaptureWindow,
  countStatuses,
} from "@educore/calc";
import {
  hasPermission,
  isUsable,
  rollChangeSchema,
  rollSubmitSchema,
  t,
  uuid,
  uuidv7,
  widestScope,
  type RollSubmitInput,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { withIdempotency } from "../../http/idempotency.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { QUEUES } from "../../jobs/queue.js";
import { sectionLabels, teacherSectionIds } from "../students/routes.js";

/** Sections the user may take attendance for: all (principal, VP) or own (class teacher). */
export async function allowedSections(ctx: RequestCtx): Promise<"all" | string[]> {
  const scope = widestScope(ctx.perms, "attendance.mark");
  if (scope === "all") return "all";
  return teacherSectionIds(ctx.tx, ctx.membership!.id);
}

async function assertSection(ctx: RequestCtx, sectionId: string) {
  const allowed = await allowedSections(ctx);
  if (allowed !== "all" && !allowed.includes(sectionId)) throw new AppError("NOT_FOUND");
  const section = await ctx.tx.sections.findUnique({ where: { id: sectionId } });
  if (!section) throw new AppError("NOT_FOUND");
  return section;
}

async function schoolDayCheck(ctx: RequestCtx, date: string) {
  const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!year) throw new AppError("DATE_NOT_SCHOOL_DAY");
  const off = await ctx.tx.calendarDaysOff.findMany({ where: { year_id: year.id }, select: { date: true } });
  const ok = isSchoolDay(
    date,
    { startsOn: isoDay(year.starts_on), endsOn: isoDay(year.ends_on) },
    new Set(off.map((o) => isoDay(o.date))),
  );
  const today = isoDay(ctx.services.now());
  if (!ok || date > today) throw new AppError("DATE_NOT_SCHOOL_DAY");
  return { year, today };
}

const rosterQuery = z.object({ sectionId: uuid, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();

async function submitRoll(ctx: RequestCtx, body: RollSubmitInput) {
  const section = await assertSection(ctx, body.sectionId);
  const { today } = await schoolDayCheck(ctx, body.date);
  // D35 / ATT-02, ATT-05: capture window 7 days; older changes need attendance.amend.old.
  if (
    !withinCaptureWindow(body.date, today) &&
    !(needsOldAmendPermission(body.date, today) && hasPermission(ctx.perms, "attendance.amend.old"))
  ) {
    throw new AppError("DATE_NOT_SCHOOL_DAY", { details: { reason: "outside_window" } });
  }

  // Lock the (section, date) roll row; create it if this is the first submission.
  const existing = await ctx.tx.$queryRaw<{ id: string; version: number; first_applied_at: Date }[]>`
    SELECT id, version, first_applied_at FROM attendance_sessions WHERE section_id = ${section.id}::uuid AND date = ${body.date}::date FOR UPDATE`;
  const current = existing[0];
  const serverVersion = current?.version ?? 0;
  if (body.baseVersion !== serverVersion) {
    // ATT-04: never overwrite silently; return the server's records.
    const records = current
      ? await ctx.tx.attendanceRecords.findMany({
          where: { session_id: current.id },
          select: { student_id: true, status: true, reason: true },
        })
      : [];
    throw new AppError("VERSION_CONFLICT", {
      details: {
        server: {
          version: serverVersion,
          records: records.map((r) => ({ studentId: r.student_id, status: r.status, reason: r.reason })),
        },
      },
    });
  }
  // Students enrolled in this section on the date.
  const enrolled = await ctx.tx.enrollments.findMany({
    where: {
      section_id: section.id,
      starts_on: { lte: new Date(`${body.date}T00:00:00Z`) },
      OR: [{ ends_on: null }, { ends_on: { gte: new Date(`${body.date}T00:00:00Z`) } }],
    },
    select: { student_id: true },
  });
  const enrolledIds = new Set(enrolled.map((e) => e.student_id));
  const warnings = body.records
    .filter((r) => !enrolledIds.has(r.studentId))
    .map((r) => ({ code: "NOT_ENROLLED_ON_DATE", studentId: r.studentId }));
  const records = body.records.filter((r) => enrolledIds.has(r.studentId));

  const now = ctx.services.now();
  const sessionId = current?.id ?? uuidv7();
  const before = current
    ? await ctx.tx.attendanceRecords.findMany({
        where: { session_id: sessionId },
        select: { student_id: true, status: true },
      })
    : [];
  // ATT-05: changing an earlier day's roll needs a reason, kept with before and after.
  const willChange = records.some(
    (r) => before.find((b) => b.student_id === r.studentId)?.status !== r.status,
  );
  if (current && body.date < today && willChange && !body.changeReason)
    throw new AppError("VALIDATION_FAILED", {
      fields: { changeReason: "Say why this earlier roll is changing (at least 10 characters)" },
    });
  if (!current) {
    await ctx.tx.attendanceSessions.create({
      data: {
        id: sessionId,
        school_id: ctx.school!.id,
        section_id: section.id,
        date: new Date(`${body.date}T00:00:00Z`),
        version: 1,
        submitted_by: ctx.user!.id,
        submitted_at: now,
        captured_at: new Date(body.capturedAt),
        first_applied_at: now,
      },
    });
  } else {
    await ctx.tx.attendanceSessions.update({
      where: { id: sessionId },
      data: { version: { increment: 1 }, submitted_by: ctx.user!.id, submitted_at: now },
    });
  }
  for (const r of records) {
    await ctx.tx.$executeRaw`
      INSERT INTO attendance_records (id, school_id, session_id, student_id, status, reason)
      VALUES (${uuidv7()}::uuid, ${ctx.school!.id}::uuid, ${sessionId}::uuid, ${r.studentId}::uuid, ${r.status}::attendance_status, ${r.reason})
      ON CONFLICT (session_id, student_id) DO UPDATE SET status = EXCLUDED.status, reason = EXCLUDED.reason, updated_at = now()`;
  }
  const version = serverVersion + 1;
  const changed = records
    .map((r) => ({
      studentId: r.studentId,
      from: before.find((b) => b.student_id === r.studentId)?.status ?? null,
      to: r.status,
    }))
    .filter((c) => c.from !== c.to);
  await audit(ctx, {
    action: current ? "attendance.change" : "attendance.submit",
    targetType: "attendance_session",
    targetId: sessionId,
    reason: body.changeReason ?? null,
    diff: { date: body.date, version, changed },
  });

  // ATT-07 / D33: one absence SMS per guardian per student per day, only if the roll was first
  // applied before the cut-off on its own date. ATT-08: cancel queued SMS when absent changes.
  const cutoff = String(ctx.school!.settings.sms_cutoff ?? "16:00");
  if (isUsable(ctx.features, "sms_absence")) {
    const noLongerAbsent = changed
      .filter((c) => c.from === "absent" && c.to !== "absent")
      .map((c) => c.studentId);
    if (noLongerAbsent.length) {
      await ctx.tx.smsMessages.updateMany({
        where: {
          status: "queued",
          kind: "absence",
          student_id: { in: noLongerAbsent },
          dedupe_key: { contains: `:${body.date}:` },
        },
        data: { status: "cancelled", cancel_reason: "status_changed" },
      });
    }
    // D33: an absence SMS goes only if this submission reaches the server before the cut-off
    // on the roll's own date, so a roll changed days later never sends a late SMS.
    if (absenceSmsAllowed(body.date, now.toISOString(), cutoff)) {
      const absent = records.filter((r) => r.status === "absent").map((r) => r.studentId);
      await queueAbsenceSms(ctx, absent, body.date);
    }
  }
  return {
    status: 200,
    body: { result: "applied", sessionId, version, ...(warnings.length ? { warnings } : {}) },
  };
}

async function queueAbsenceSms(ctx: RequestCtx, studentIds: string[], date: string) {
  if (!studentIds.length) return;
  const links = await ctx.tx.studentGuardians.findMany({
    where: { student_id: { in: studentIds }, revoked_at: null, verified_at: { not: null } },
  });
  const guardians = await ctx.tx.guardians.findMany({
    where: { id: { in: links.map((l) => l.guardian_id) }, sms_opt_out: false },
  });
  const students = await ctx.tx.students.findMany({
    where: { id: { in: studentIds } },
    select: { id: true, first_name: true },
  });
  for (const link of links) {
    const g = guardians.find((x) => x.id === link.guardian_id);
    const s = students.find((x) => x.id === link.student_id);
    if (!g || !s) continue;
    const dedupe = `absence:${s.id}:${date}:${g.id}`;
    const id = uuidv7();
    const inserted = await ctx.tx.$executeRaw`
      INSERT INTO sms_messages (id, school_id, to_phone, body, kind, dedupe_key, status, student_id)
      VALUES (${id}::uuid, ${ctx.school!.id}::uuid, ${g.phone}, ${t("sms.absence", { schoolName: ctx.school!.name, studentFirstName: s.first_name, date })}, 'absence', ${dedupe}, 'queued', ${s.id}::uuid)
      ON CONFLICT (school_id, dedupe_key) DO NOTHING`;
    if (inserted > 0)
      await ctx.services.jobs.send(
        ctx.tx,
        QUEUES.smsSend,
        { schoolId: ctx.school!.id, smsId: id },
        { singletonKey: dedupe },
      );
  }
}

export const attendanceRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/attendance/sections",
    feature: "attendance",
    permission: "attendance.mark",
    summary: "Sections this user can take attendance for, with roster for offline caching (16.3)",
    handler: async (ctx) => {
      const allowed = await allowedSections(ctx);
      const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      const sections = await ctx.tx.sections.findMany({
        where: allowed === "all" ? { archived_at: null } : { id: { in: allowed } },
      });
      const classes = await ctx.tx.classes.findMany({
        where: { id: { in: sections.map((s) => s.class_id) } },
      });
      const enr = year
        ? await ctx.tx.enrollments.findMany({
            where: { year_id: year.id, status: "active", section_id: { in: sections.map((s) => s.id) } },
          })
        : [];
      const students = await ctx.tx.students.findMany({
        where: { id: { in: enr.map((e) => e.student_id) } },
        select: { id: true, first_name: true, last_name: true, admission_number: true },
      });
      // Same class names as everywhere else: "Grade 7A" when Grade 7 has several sections.
      const labels = await sectionLabels(
        ctx.tx,
        sections.map((s) => s.id),
      );
      return {
        body: {
          data: sections
            .map((s) => {
              const c = classes.find((x) => x.id === s.class_id)!;
              const roster = enr
                .filter((e) => e.section_id === s.id)
                .map((e) => students.find((st) => st.id === e.student_id)!)
                .sort((a, b) => a.last_name.localeCompare(b.last_name));
              return {
                id: s.id,
                label: labels.get(s.id) ?? c.name,
                classSequence: c.sequence,
                roster: roster.map((r) => ({
                  id: r.id,
                  name: `${r.first_name} ${r.last_name}`,
                  admissionNumber: r.admission_number,
                })),
              };
            })
            .sort((a, b) => a.classSequence - b.classSequence),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/attendance/roster",
    feature: "attendance",
    permission: "attendance.mark",
    query: rosterQuery,
    summary: "Roster and saved statuses for one section and date (ATT-01)",
    handler: async (ctx, { query }) => {
      await assertSection(ctx, query.sectionId);
      const s = await ctx.tx.attendanceSessions.findFirst({
        where: { section_id: query.sectionId, date: new Date(`${query.date}T00:00:00Z`) },
      });
      const records = s ? await ctx.tx.attendanceRecords.findMany({ where: { session_id: s.id } }) : [];
      const enr = await ctx.tx.enrollments.findMany({
        where: { section_id: query.sectionId, status: "active" },
      });
      const students = await ctx.tx.students.findMany({
        where: { id: { in: enr.map((e) => e.student_id) } },
        orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
      });
      const counts = countStatuses(records.map((r) => r.status));
      return {
        body: {
          version: s?.version ?? 0,
          counts,
          students: students.map((st) => {
            const r = records.find((x) => x.student_id === st.id);
            return {
              id: st.id,
              name: `${st.first_name} ${st.last_name}`,
              admissionNumber: st.admission_number,
              status: r?.status ?? null,
              reason: r?.reason ?? null,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/attendance/rolls",
    feature: "attendance",
    permission: "attendance.mark",
    body: rollSubmitSchema,
    idempotent: true,
    summary: "Submit a roll; Idempotency-Key = device operation ID; baseVersion conflict = 409 (10.2)",
    handler: async (ctx, { body }) =>
      withIdempotency(
        ctx,
        "attendance.rolls",
        body,
        () => submitRoll(ctx, body),
        (stored) => ({
          status: 200,
          body: { ...(stored.body as object), result: "duplicate" },
        }),
      ),
  }),
  route({
    method: "patch",
    path: "/attendance/rolls/:id",
    feature: "attendance",
    permission: "attendance.mark",
    body: rollChangeSchema,
    summary: "Change a roll with a reason; older than 7 days needs attendance.amend.old (ATT-05)",
    handler: async (ctx, { params, body }) => {
      const session = await ctx.tx.attendanceSessions.findUnique({ where: { id: idParam(params) } });
      if (!session) throw new AppError("NOT_FOUND");
      return submitRoll(ctx, {
        sectionId: session.section_id,
        date: isoDay(session.date),
        baseVersion: body.version,
        capturedAt: ctx.services.now().toISOString(),
        changeReason: body.reason,
        records: body.records,
      });
    },
  }),
];

export { Prisma };
