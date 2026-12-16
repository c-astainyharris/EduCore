// Parent and student sign-in (spec 13.6.3: PRT-01..04, PRT-06, PRT-08; STU-07; AUTH-10).
// The school invites parents and students; each gets a one-time code (by SMS and on a printed
// sign-in slip) to choose a password on the Set up account page. The code machinery is shared
// with staff accounts (modules/staff/codes.ts).
import { portalAccessSchema, portalAccountsQuery, displayPhone, uuidv7 } from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { CODE_HOURS, createAccountCode } from "../staff/codes.js";

const ROLE_ID = {
  parent: "00000000-0000-7000-8000-000000000107",
  student: "00000000-0000-7000-8000-000000000108",
} as const;

type Kind = "parent" | "student";
export type AccountStatus = "not_invited" | "invited" | "code_expired" | "active" | "disabled";

/** What goes on a sign-in slip and back to the screen. The code is returned once, never stored. */
export interface Slip {
  kind: Kind;
  name: string;
  signInWith: string; // phone (0770 123 456) or student number
  children: string[]; // parent: children's names and classes; student: own class
  code: string | null; // null: already has a password, no code needed
  expiresAt: string | null;
  smsQueued: boolean;
}

// ---------------------------------------------------------------- lookups

async function currentYearId(ctx: RequestCtx): Promise<string> {
  const y = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!y) throw new AppError("INVALID_STATE", { details: { reason: "no_current_year" } });
  return y.id;
}

/** Active enrollment, section label and whether the level allows student sign-in, per student. */
async function placement(ctx: RequestCtx, studentIds: string[]) {
  const yearId = await currentYearId(ctx);
  const enr = await ctx.tx.enrollments.findMany({
    where: { student_id: { in: studentIds }, year_id: yearId, status: "active" },
  });
  const sections = await ctx.tx.sections.findMany({ where: { id: { in: enr.map((e) => e.section_id) } } });
  const classes = await ctx.tx.classes.findMany({ where: { id: { in: sections.map((s) => s.class_id) } } });
  const levels = await ctx.tx.levels.findMany({ where: { id: { in: classes.map((c) => c.level_id) } } });
  const out = new Map<string, { sectionId: string; label: string; studentSignIn: boolean }>();
  for (const e of enr) {
    const sec = sections.find((s) => s.id === e.section_id)!;
    const cls = classes.find((c) => c.id === sec.class_id)!;
    const lvl = levels.find((l) => l.id === cls.level_id)!;
    out.set(e.student_id, {
      sectionId: sec.id,
      label: `${cls.name}${sec.name}`,
      studentSignIn: lvl.student_sign_in,
    });
  }
  return out;
}

async function studentsInSection(ctx: RequestCtx, sectionId: string): Promise<string[]> {
  const sec = await ctx.tx.sections.findFirst({ where: { id: sectionId } });
  if (!sec) throw new AppError("NOT_FOUND");
  const yearId = await currentYearId(ctx);
  const rows = await ctx.tx.enrollments.findMany({
    where: { section_id: sectionId, year_id: yearId, status: "active" },
    select: { student_id: true },
  });
  return rows.map((r) => r.student_id);
}

/** Account state for a set of users in this school (13.6.3 list). */
async function accountStates(ctx: RequestCtx, userIds: string[]): Promise<Map<string, AccountStatus>> {
  const out = new Map<string, AccountStatus>();
  if (!userIds.length) return out;
  const users = await ctx.tx.users.findMany({ where: { id: { in: userIds } } });
  const members = await ctx.tx.schoolMemberships.findMany({
    where: { school_id: ctx.school!.id, user_id: { in: userIds } },
  });
  const codes = await ctx.tx.accountCodes.findMany({
    where: {
      user_id: { in: userIds },
      used_at: null,
      revoked_at: null,
      expires_at: { gt: ctx.services.now() },
    },
    select: { user_id: true },
  });
  for (const u of users) {
    const m = members.find((x) => x.user_id === u.id);
    if (!m) out.set(u.id, "not_invited");
    else if (m.status !== "active" || u.status !== "active") out.set(u.id, "disabled");
    else if (u.password_hash) out.set(u.id, "active");
    else if (codes.some((c) => c.user_id === u.id)) out.set(u.id, "invited");
    else out.set(u.id, "code_expired");
  }
  return out;
}

// ---------------------------------------------------------------- accounts

/** Make sure the person has a user and a membership in this school with the portal role. */
async function ensurePortalMember(
  ctx: RequestCtx,
  kind: Kind,
  person: { userId: string | null; phone: string | null; studentNumber: string | null; name: string },
): Promise<{ userId: string; hasPassword: boolean }> {
  let user = person.userId ? await ctx.tx.users.findUnique({ where: { id: person.userId } }) : null;
  if (!user && person.phone) user = await ctx.tx.users.findFirst({ where: { phone: person.phone } });
  if (!user && person.studentNumber)
    user = await ctx.tx.users.findFirst({ where: { student_number: person.studentNumber } });
  if (!user) {
    user = await ctx.tx.users.create({
      data: {
        id: uuidv7(),
        phone: kind === "parent" ? person.phone : null,
        student_number: kind === "student" ? person.studentNumber : null,
        full_name: person.name,
        password_hash: null,
        created_by: ctx.user!.id,
      },
    });
  }
  if (user.status !== "active") throw new AppError("INVALID_STATE", { details: { reason: "account_off" } });
  let m = await ctx.tx.schoolMemberships.findFirst({
    where: { school_id: ctx.school!.id, user_id: user.id },
  });
  if (!m) {
    m = await ctx.tx.schoolMemberships.create({
      data: {
        id: uuidv7(),
        school_id: ctx.school!.id,
        user_id: user.id,
        display_name: person.name,
        created_by: ctx.user!.id,
      },
    });
  }
  if (m.status !== "active") throw new AppError("INVALID_STATE", { details: { reason: "account_off" } });
  const has = await ctx.tx.membershipRoles.findFirst({
    where: { membership_id: m.id, role_id: ROLE_ID[kind] },
  });
  if (!has)
    await ctx.tx.membershipRoles.create({
      data: { id: uuidv7(), school_id: ctx.school!.id, membership_id: m.id, role_id: ROLE_ID[kind] },
    });
  return { userId: user.id, hasPassword: !!user.password_hash };
}

/** Give a code (unless the person already has a password) and keep the school's record of it. */
async function invite(
  ctx: RequestCtx,
  kind: Kind,
  who: {
    userId: string;
    hasPassword: boolean;
    phone: string | null;
    guardianId?: string;
    studentId?: string;
  },
): Promise<{ code: string | null; expiresAt: string | null; smsQueued: boolean }> {
  if (who.hasPassword) return { code: null, expiresAt: null, smsQueued: false };
  const issued = await createAccountCode(ctx.tx, ctx.services, {
    userId: who.userId,
    schoolId: ctx.school!.id,
    schoolName: ctx.school!.name,
    issuedBy: ctx.user!.id,
    purpose: "setup",
    hours: CODE_HOURS.setup,
    sms: kind === "parent" ? { phone: who.phone, word: "sms.parentSetup" } : undefined,
  });
  await ctx.tx.portalInvites.create({
    data: {
      id: uuidv7(),
      school_id: ctx.school!.id,
      kind,
      guardian_id: who.guardianId ?? null,
      student_id: who.studentId ?? null,
      user_id: who.userId,
      code_hash: issued.codeHash,
      expires_at: issued.expiresAt,
      issued_by: ctx.user!.id,
      created_by: ctx.user!.id,
    },
  });
  return { code: issued.code, expiresAt: issued.expiresAt.toISOString(), smsQueued: issued.smsQueued };
}

/** Parent slip for one guardian: all their verified, visible children in this school. */
async function inviteGuardian(ctx: RequestCtx, guardianId: string): Promise<Slip> {
  const g = await ctx.tx.guardians.findFirst({ where: { id: guardianId } });
  if (!g) throw new AppError("NOT_FOUND");
  const links = await ctx.tx.studentGuardians.findMany({
    where: { guardian_id: g.id, revoked_at: null, verified_at: { not: null }, portal_access: true },
  });
  if (!links.length) throw new AppError("NOT_VERIFIED");
  const kids = await ctx.tx.students.findMany({
    where: { id: { in: links.map((l) => l.student_id) }, status: "active" },
  });
  const place = await placement(
    ctx,
    kids.map((k) => k.id),
  );
  const acct = await ensurePortalMember(ctx, "parent", {
    userId: g.user_id,
    phone: g.phone,
    studentNumber: null,
    name: g.full_name,
  });
  if (g.user_id !== acct.userId)
    await ctx.tx.guardians.update({ where: { id: g.id }, data: { user_id: acct.userId } });
  const code = await invite(ctx, "parent", { ...acct, phone: g.phone, guardianId: g.id });
  await audit(ctx, {
    action: "portal.invite",
    targetType: "guardian",
    targetId: g.id,
    diff: { codeIssued: !!code.code },
  });
  return {
    kind: "parent",
    name: g.full_name,
    signInWith: displayPhone(g.phone),
    children: kids.map(
      (k) => `${k.first_name} ${k.last_name}${place.get(k.id) ? ` (${place.get(k.id)!.label})` : ""}`,
    ),
    ...code,
  };
}

async function inviteStudent(ctx: RequestCtx, studentId: string): Promise<Slip> {
  const s = await ctx.tx.students.findFirst({ where: { id: studentId } });
  if (!s || s.status !== "active") throw new AppError("NOT_FOUND");
  const place = (await placement(ctx, [s.id])).get(s.id);
  // D48: only levels with student sign-in turned on (usually Junior and Senior High).
  if (!place?.studentSignIn)
    throw new AppError("INVALID_STATE", { details: { reason: "level_no_student_sign_in" } });
  const name = `${s.first_name} ${s.last_name}`;
  const acct = await ensurePortalMember(ctx, "student", {
    userId: s.user_id,
    phone: null,
    studentNumber: s.admission_number,
    name,
  });
  if (s.user_id !== acct.userId)
    await ctx.tx.students.update({ where: { id: s.id }, data: { user_id: acct.userId } });
  const code = await invite(ctx, "student", { ...acct, phone: null, studentId: s.id });
  await audit(ctx, {
    action: "portal.invite",
    targetType: "student",
    targetId: s.id,
    diff: { codeIssued: !!code.code },
  });
  return { kind: "student", name, signInWith: s.admission_number, children: [place.label], ...code };
}

async function revokeSessionsHere(ctx: RequestCtx, userId: string) {
  await ctx.services.db.sessions.updateMany({
    where: {
      user_id: userId,
      revoked_at: null,
      OR: [{ active_school_id: ctx.school!.id }, { active_school_id: null }],
    },
    data: { revoked_at: ctx.services.now() },
  });
}

// ---------------------------------------------------------------- routes

export const portalAccountRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/portal-accounts",
    feature: "core",
    permission: "portal.manage",
    query: portalAccountsQuery,
    summary: "Parents or students with their sign-in status, optionally for one class (13.6.3)",
    handler: async (ctx, { query }) => {
      const studentIds = query.sectionId
        ? await studentsInSection(ctx, query.sectionId)
        : (await ctx.tx.students.findMany({ where: { status: "active" }, select: { id: true } })).map(
            (s) => s.id,
          );
      const students = await ctx.tx.students.findMany({
        where: { id: { in: studentIds } },
        orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
      });
      const place = await placement(ctx, studentIds);
      if (query.kind === "student") {
        const rows = students.filter((s) => place.get(s.id)?.studentSignIn);
        const states = await accountStates(
          ctx,
          rows.map((s) => s.user_id).filter((x): x is string => !!x),
        );
        return {
          body: {
            data: rows.map((s) => ({
              id: s.id,
              userId: s.user_id,
              name: `${s.first_name} ${s.last_name}`,
              signInWith: s.admission_number,
              detail: place.get(s.id)!.label,
              status: (s.user_id && states.get(s.user_id)) || "not_invited",
            })),
          },
        };
      }
      const links = await ctx.tx.studentGuardians.findMany({
        where: { student_id: { in: studentIds }, revoked_at: null },
      });
      const guardians = await ctx.tx.guardians.findMany({
        where: { id: { in: [...new Set(links.map((l) => l.guardian_id))] } },
        orderBy: { full_name: "asc" },
      });
      const states = await accountStates(
        ctx,
        guardians.map((g) => g.user_id).filter((x): x is string => !!x),
      );
      return {
        body: {
          data: guardians.map((g) => {
            const mine = links.filter((l) => l.guardian_id === g.id);
            const kids = mine.map((l) => students.find((s) => s.id === l.student_id)).filter((s) => !!s);
            return {
              id: g.id,
              userId: g.user_id,
              name: g.full_name,
              signInWith: displayPhone(g.phone),
              detail: kids.map((k) => `${k!.first_name} (${place.get(k!.id)?.label ?? "—"})`).join(", "),
              verified: mine.some((l) => !!l.verified_at),
              status: (g.user_id && states.get(g.user_id)) || "not_invited",
            };
          }),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/guardians/:id/portal-invite",
    feature: "parent_portal",
    permission: "portal.manage",
    summary: "Invite one parent: code by SMS and on a sign-in slip (PRT-01, PRT-02, PRT-04)",
    handler: async (ctx, { params }) => ({ body: { slips: [await inviteGuardian(ctx, idParam(params))] } }),
  }),
  route({
    method: "post",
    path: "/sections/:id/parent-invites",
    feature: "parent_portal",
    permission: "portal.manage",
    summary: "Invite every parent of a class who has no account yet; returns sign-in slips (PRT-01, PRT-04)",
    handler: async (ctx, { params }) => {
      const studentIds = await studentsInSection(ctx, idParam(params));
      const links = await ctx.tx.studentGuardians.findMany({
        where: {
          student_id: { in: studentIds },
          revoked_at: null,
          verified_at: { not: null },
          portal_access: true,
        },
      });
      const guardians = await ctx.tx.guardians.findMany({
        where: { id: { in: [...new Set(links.map((l) => l.guardian_id))] } },
        orderBy: { full_name: "asc" },
      });
      const states = await accountStates(
        ctx,
        guardians.map((g) => g.user_id).filter((x): x is string => !!x),
      );
      const slips: Slip[] = [];
      let skipped = 0;
      for (const g of guardians) {
        const st = g.user_id ? states.get(g.user_id) : "not_invited";
        // Already signed in, already holding a working code, or turned off: leave them alone.
        if (st === "active" || st === "invited" || st === "disabled") {
          skipped++;
          continue;
        }
        slips.push(await inviteGuardian(ctx, g.id));
      }
      return { body: { slips, skipped } };
    },
  }),
  route({
    method: "post",
    path: "/students/:id/student-sign-in",
    feature: "student_portal",
    permission: "portal.manage",
    summary: "Make a student's sign-in slip (PRT-03, PRT-04)",
    handler: async (ctx, { params }) => ({ body: { slips: [await inviteStudent(ctx, idParam(params))] } }),
  }),
  route({
    method: "post",
    path: "/sections/:id/student-sign-in",
    feature: "student_portal",
    permission: "portal.manage",
    summary: "Make sign-in slips for every student of a class who has no account yet (PRT-03)",
    handler: async (ctx, { params }) => {
      const ids = await studentsInSection(ctx, idParam(params));
      const place = await placement(ctx, ids);
      if (![...place.values()].some((p) => p.studentSignIn))
        throw new AppError("INVALID_STATE", { details: { reason: "level_no_student_sign_in" } });
      const students = await ctx.tx.students.findMany({
        where: { id: { in: ids }, status: "active" },
        orderBy: [{ last_name: "asc" }, { first_name: "asc" }],
      });
      const states = await accountStates(
        ctx,
        students.map((s) => s.user_id).filter((x): x is string => !!x),
      );
      const slips: Slip[] = [];
      let skipped = 0;
      for (const s of students) {
        const st = s.user_id ? states.get(s.user_id) : "not_invited";
        if (st === "active" || st === "invited" || st === "disabled") {
          skipped++;
          continue;
        }
        slips.push(await inviteStudent(ctx, s.id));
      }
      return { body: { slips, skipped } };
    },
  }),
  route({
    method: "post",
    path: "/guardian-links/:id/verify",
    feature: "core",
    permission: "guardian.verify",
    summary: "Confirm that this parent belongs to this student (STU-07)",
    handler: async (ctx, { params }) => {
      const link = await ctx.tx.studentGuardians.findFirst({
        where: { id: idParam(params), revoked_at: null },
      });
      if (!link) throw new AppError("NOT_FOUND");
      if (!link.verified_at)
        await ctx.tx.studentGuardians.update({
          where: { id: link.id },
          data: { verified_at: ctx.services.now(), verified_by: ctx.user!.id },
        });
      await audit(ctx, { action: "guardian.verify", targetType: "student_guardian", targetId: link.id });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/guardian-links/:id/portal-access",
    feature: "parent_portal",
    permission: "portal.manage",
    body: portalAccessSchema,
    summary: "Hide or show a child to one parent, with a reason when hiding (PRT-06)",
    handler: async (ctx, { params, body }) => {
      const link = await ctx.tx.studentGuardians.findFirst({
        where: { id: idParam(params), revoked_at: null },
      });
      if (!link) throw new AppError("NOT_FOUND");
      await ctx.tx.studentGuardians.update({
        where: { id: link.id },
        data: { portal_access: body.visible, portal_access_reason: body.visible ? null : body.reason! },
      });
      // Access is checked live on every request (13.6.4), so the change takes effect at once.
      await audit(ctx, {
        action: body.visible ? "portal.show_child" : "portal.hide_child",
        targetType: "student_guardian",
        targetId: link.id,
        reason: body.reason,
      });
      return { body: { ok: true } };
    },
  }),
  ...(["disable", "enable"] as const).map((to) =>
    route({
      method: "post",
      path: `/portal-accounts/:id/${to}`,
      feature: "core",
      permission: "portal.manage",
      summary:
        to === "disable"
          ? "Turn off a parent or student account in this school"
          : "Turn a parent or student account back on",
      handler: async (ctx, { params }) => {
        const m = await ctx.tx.schoolMemberships.findFirst({
          where: { school_id: ctx.school!.id, user_id: idParam(params) },
        });
        if (!m) throw new AppError("NOT_FOUND");
        const roles = await ctx.tx.membershipRoles.findMany({ where: { membership_id: m.id } });
        // Only accounts that are parent/student only; staff are managed on the staff page.
        if (!roles.length || roles.some((r) => r.role_id !== ROLE_ID.parent && r.role_id !== ROLE_ID.student))
          throw new AppError("NOT_FOUND");
        await ctx.tx.schoolMemberships.update({
          where: { id: m.id },
          data: { status: to === "disable" ? "disabled" : "active" },
        });
        if (to === "disable") await revokeSessionsHere(ctx, m.user_id);
        await audit(ctx, { action: `portal.${to}`, targetType: "membership", targetId: m.id });
        return { body: { ok: true } };
      },
    }),
  ),
  route({
    method: "post",
    path: "/portal/sign-out-everywhere",
    feature: "portal",
    permission: "portal.account",
    summary: "Sign out on all devices (PRT-08)",
    handler: async (ctx) => {
      await ctx.services.sessions.revokeAllForUser(ctx.user!.id);
      ctx.setSessionCookie(null);
      return { status: 204, body: null };
    },
  }),
];
