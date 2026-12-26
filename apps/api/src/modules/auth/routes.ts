// Sign-in, sessions and MFA (spec 6.1: AUTH-01 to AUTH-11).
import { setContext, type Tx } from "@educore/db";
import {
  activateSchema,
  smsResetSchema,
  activeSchoolSchema,
  hasPermission,
  loginSchema,
  mfaSchema,
  requiresMfa,
  t,
  uuidv7,
  type Permission,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { z } from "zod";
import { AppError } from "../../http/errors.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { loadAccess, loadFeatures } from "../../http/pipeline.js";
import { hit, peek } from "../../security/rateLimit.js";
import { hashPassword, isWeakPassword, verifyPassword } from "../../security/passwords.js";
import { CODE_HOURS, CODE_MAX_ATTEMPTS, codeMatches, createAccountCode } from "../staff/codes.js";
import { decryptSecret, encryptSecret, newTotpSecret, otpauthUri, verifyTotp } from "../../security/mfa.js";
import { randomToken, sha256 } from "../../security/tokens.js";
import { siteSchoolId } from "../../http/site.js";

const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;

/** One spare sign-in code (AUTH-09): 8 URL-safe letters, shown once and stored only hashed. */
const newRecoveryCode = () => randomToken(6).replace(/[-_]/g, "x");

/** "0770 123 456" → "+231770123456"; emails lower-cased; anything else is a student number. */
export function normaliseIdentifier(raw: string): { kind: "phone" | "email" | "student"; value: string } {
  const s = raw.trim();
  if (s.includes("@")) return { kind: "email", value: s.toLowerCase() };
  const digits = s.replace(/[\s()-]/g, "");
  if (/^\+\d{8,15}$/.test(digits)) return { kind: "phone", value: digits };
  if (/^0\d{8,9}$/.test(digits)) return { kind: "phone", value: `+231${digits.slice(1)}` };
  if (/^231\d{8,9}$/.test(digits)) return { kind: "phone", value: `+${digits}` };
  return { kind: "student", value: s.toUpperCase() };
}

interface MembershipSummary {
  membershipId: string;
  schoolId: string;
  schoolName: string;
  schoolCode: string;
  roleCodes: string[];
  requiresMfa: boolean;
  portalOnly: boolean;
}

async function listMemberships(tx: Tx, userId: string, now: Date): Promise<MembershipSummary[]> {
  await setContext(tx, { userId });
  const rows = await tx.schoolMemberships.findMany({ where: { user_id: userId, status: "active" } });
  const out: MembershipSummary[] = [];
  for (const m of rows) {
    await setContext(tx, { schoolId: m.school_id });
    const school = await tx.schools.findUnique({ where: { id: m.school_id } });
    if (!school || school.status !== "active") continue;
    const access = await loadAccess(tx, m.id, now);
    const portalOnly =
      access.roleCodes.length > 0 && access.roleCodes.every((c) => c === "parent" || c === "student");
    out.push({
      membershipId: m.id,
      schoolId: m.school_id,
      schoolName: school.name,
      schoolCode: school.code,
      roleCodes: access.roleCodes,
      requiresMfa: requiresMfa(access.perms),
      portalOnly,
    });
  }
  await setContext(tx, { schoolId: null });
  return out;
}

async function auditSignIn(tx: Tx, schoolIds: string[], userId: string, ok: boolean, ctx: RequestCtx) {
  for (const schoolId of schoolIds) {
    await setContext(tx, { schoolId });
    await tx.auditLogs.create({
      data: {
        id: uuidv7(),
        school_id: schoolId,
        actor_user_id: userId,
        action: ok ? "auth.sign_in" : "auth.sign_in_failed",
        target_type: "user",
        target_id: userId,
        ip: ctx.ip,
        user_agent: ctx.userAgent.slice(0, 300),
        request_id: ctx.requestId,
      },
    });
  }
  await setContext(tx, { schoolId: null });
}

const login = route({
  method: "post",
  path: "/auth/login",
  feature: "public",
  permission: "public",
  body: loginSchema,
  summary: "Sign in with phone, email or student number and password (AUTH-01, AUTH-03)",
  handler: async (ctx, { body }) => {
    const { db, sessions, now } = ctx.services;
    // AUTH-03: after 20 failed attempts from one IP in 15 minutes, refuse for the rest of the window.
    if ((await peek(db, `login-fail-ip:${ctx.ip}`, LOCK_MINUTES * 60)) >= 20)
      throw new AppError("RATE_LIMITED");
    const id = normaliseIdentifier(body.identifier);
    const user =
      id.kind === "phone"
        ? await db.users.findFirst({ where: { phone: id.value } })
        : id.kind === "email"
          ? await db.users.findFirst({ where: { email: { equals: id.value, mode: "insensitive" } } })
          : await db.users.findFirst({ where: { student_number: id.value } });

    const locked = !!user?.locked_until && user.locked_until.getTime() > now().getTime();
    const ok =
      !locked &&
      user?.status === "active" &&
      (await verifyPassword(user?.password_hash ?? null, body.password));
    if (!user || !ok) {
      await hit(db, `login-fail-ip:${ctx.ip}`, LOCK_MINUTES * 60);
      if (user && !locked) {
        const attempts = user.failed_attempts + 1;
        await db.users.update({
          where: { id: user.id },
          data:
            attempts >= LOCK_AFTER
              ? { failed_attempts: 0, locked_until: new Date(now().getTime() + LOCK_MINUTES * 60_000) }
              : { failed_attempts: attempts },
        });
        // The request transaction rolls back on error, so the failure is audited in its own one.
        await db.$transaction(async (tx) => {
          const ms = await listMemberships(tx, user.id, now());
          await auditSignIn(
            tx,
            ms.map((m) => m.schoolId),
            user.id,
            false,
            ctx,
          );
        });
      }
      throw new AppError("UNAUTHENTICATED"); // same message for unknown user and wrong password
    }
    await db.users.update({ where: { id: user.id }, data: { failed_attempts: 0, locked_until: null } });

    const all = await listMemberships(ctx.tx, user.id, now());
    // D72: on a school's address, only that school counts. A suspended school says so; anyone who
    // is not a member gets the same answer as a wrong password, so the page reveals nobody.
    const siteSchool = siteSchoolId(ctx.site);
    if (ctx.site.kind === "suspended") throw new AppError("SCHOOL_SUSPENDED");
    const memberships = siteSchool ? all.filter((m) => m.schoolId === siteSchool) : all;
    if (siteSchool && memberships.length === 0) throw new AppError("UNAUTHENTICATED");
    if (memberships.length === 0 && !user.is_super_admin) throw new AppError("UNAUTHENTICATED");
    const superAdmin = user.is_super_admin && !siteSchool;
    const needsMfa = superAdmin || memberships.some((m) => m.requiresMfa);
    const portal = !superAdmin && memberships.length > 0 && memberships.every((m) => m.portalOnly);
    const active = memberships.length === 1 ? memberships[0]!.schoolId : null;

    const { token, session } = await sessions.create({
      userId: user.id,
      activeSchoolId: active,
      state: needsMfa ? "mfa_pending" : "active",
      mfaVerified: false,
      isPortal: portal,
      siteSchoolId: siteSchool,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    ctx.setSessionCookie(token);
    await auditSignIn(ctx.tx, active ? [active] : [], user.id, true, ctx);
    return {
      body: {
        fullName: user.full_name,
        mfaRequired: needsMfa,
        mfaEnrolled: user.mfa_enabled,
        needsSchoolChoice: !active && memberships.length > 1,
        isPortal: portal,
        csrfToken: session.csrf_token,
      },
    };
  },
});

const mfaEnroll = route({
  method: "post",
  path: "/auth/mfa/enroll",
  feature: "core",
  permission: "signed_in",
  summary: "Start security-code set-up: returns an otpauth link (AUTH-04)",
  handler: async (ctx) => {
    const user = await ctx.services.db.users.findUniqueOrThrow({ where: { id: ctx.user!.id } });
    if (user.mfa_enabled) throw new AppError("INVALID_STATE");
    const secret = newTotpSecret();
    await ctx.services.db.users.update({
      where: { id: user.id },
      data: { mfa_secret_enc: encryptSecret(secret, ctx.services.env.MFA_ENCRYPTION_KEY) },
    });
    return { body: { otpauthUri: otpauthUri(secret, user.phone ?? user.email ?? user.full_name), secret } };
  },
});

const mfa = route({
  method: "post",
  path: "/auth/mfa",
  feature: "core",
  permission: "signed_in",
  body: mfaSchema,
  summary:
    "Check the security code; first success turns MFA on and returns recovery codes (AUTH-04, AUTH-09)",
  handler: async (ctx, { body }) => {
    const { db, sessions, env } = ctx.services;
    const session = ctx.session!;
    if (session.mfa_verified) throw new AppError("INVALID_STATE");
    if ((await peek(db, `mfa-fail:${session.user_id}`, 15 * 60)) >= 10) throw new AppError("RATE_LIMITED");
    const user = await db.users.findUniqueOrThrow({ where: { id: session.user_id } });
    // A recovery code is a one-time way in when the security app is lost (AUTH-09).
    if (!/^\d{6}$/.test(body.code)) {
      const row = await db.mfaRecoveryCodes.findFirst({
        where: {
          user_id: user.id,
          code_hash: sha256(body.code, env.SESSION_PEPPER),
          used_at: null,
        },
      });
      if (!row) {
        await hit(db, `mfa-fail:${session.user_id}`, 15 * 60);
        throw new AppError("UNAUTHENTICATED");
      }
      await db.mfaRecoveryCodes.update({ where: { id: row.id }, data: { used_at: ctx.services.now() } });
      await audit(
        ctx,
        { action: "auth.mfa_recovery", targetType: "user", targetId: user.id },
        session.active_school_id ?? undefined,
      );
      const { token, session: next } = await sessions.rotate(session, {
        state: "active",
        mfa_verified: true,
      });
      ctx.setSessionCookie(token);
      return { body: { ok: true, csrfToken: next.csrf_token } };
    }
    if (!user.mfa_secret_enc) throw new AppError("MFA_REQUIRED");
    const secret = decryptSecret(user.mfa_secret_enc, [
      env.MFA_ENCRYPTION_KEY,
      env.MFA_ENCRYPTION_KEY_PREVIOUS,
    ]);
    if (!verifyTotp(secret, body.code)) {
      await hit(db, `mfa-fail:${session.user_id}`, 15 * 60);
      throw new AppError("UNAUTHENTICATED");
    }
    let recoveryCodes: string[] | undefined;
    if (!user.mfa_enabled) {
      recoveryCodes = Array.from({ length: 10 }, newRecoveryCode);
      await db.users.update({ where: { id: user.id }, data: { mfa_enabled: true } });
      await db.mfaRecoveryCodes.createMany({
        data: recoveryCodes.map((c) => ({
          id: uuidv7(),
          user_id: user.id,
          code_hash: sha256(c, env.SESSION_PEPPER),
          code_enc: encryptSecret(c, env.MFA_ENCRYPTION_KEY),
        })),
      });
    }
    const { token, session: next } = await sessions.rotate(session, { state: "active", mfa_verified: true });
    ctx.setSessionCookie(token);
    return { body: { ok: true, csrfToken: next.csrf_token, ...(recoveryCodes ? { recoveryCodes } : {}) } };
  },
});

/**
 * AUTH-09: spare codes are stored hashed, so they can never be shown again — only counted.
 * Making a new set needs the current password; every unused code is replaced at once.
 */
const recoveryCodesGet = route({
  method: "get",
  path: "/auth/mfa/recovery-codes",
  feature: "core",
  permission: "signed_in",
  summary: "Whether security app is on and how many unused spare codes are left (AUTH-09)",
  handler: async (ctx) => {
    const user = await ctx.services.db.users.findUniqueOrThrow({
      where: { id: ctx.user!.id },
      select: { mfa_enabled: true },
    });
    const unused = user.mfa_enabled
      ? await ctx.services.db.mfaRecoveryCodes.count({
          where: { user_id: ctx.user!.id, used_at: null },
        })
      : 0;
    return { body: { enabled: user.mfa_enabled, unused } };
  },
});

const recoveryCodesNew = route({
  method: "post",
  path: "/auth/mfa/recovery-codes",
  feature: "core",
  permission: "signed_in",
  body: z.object({ password: z.string().min(1).max(256) }).strict(),
  summary: "Make a fresh set of spare codes; the old unused ones stop working (AUTH-09)",
  handler: async (ctx, { body }) => {
    const { db } = ctx.services;
    const user = await db.users.findUniqueOrThrow({ where: { id: ctx.user!.id } });
    if (!user.mfa_enabled) throw new AppError("INVALID_STATE");
    if ((await hit(db, `recovery-codes:${user.id}`, 15 * 60)) > 5) throw new AppError("RATE_LIMITED");
    if (!(await verifyPassword(user.password_hash, body.password)))
      throw new AppError("UNAUTHENTICATED");
    const codes = Array.from({ length: 10 }, newRecoveryCode);
    await db.$transaction([
      db.mfaRecoveryCodes.deleteMany({ where: { user_id: user.id, used_at: null } }),
      db.mfaRecoveryCodes.createMany({
        data: codes.map((c) => ({
          id: uuidv7(),
          user_id: user.id,
          code_hash: sha256(c, ctx.services.env.SESSION_PEPPER),
          code_enc: encryptSecret(c, ctx.services.env.MFA_ENCRYPTION_KEY),
        })),
      }),
    ]);
    await audit(
      ctx,
      { action: "auth.recovery_codes", targetType: "user", targetId: user.id },
      ctx.session!.active_school_id ?? undefined,
    );
    return { body: { recoveryCodes: codes } };
  },
});

const recoveryCodesView = route({
  method: "post",
  path: "/auth/mfa/recovery-codes/view",
  feature: "core",
  permission: "signed_in",
  body: z.object({ password: z.string().min(1).max(256) }).strict(),
  summary: "View existing unused recovery codes (requires password for security)",
  handler: async (ctx, { body }) => {
    const { db, env } = ctx.services;
    const user = await db.users.findUniqueOrThrow({ where: { id: ctx.user!.id } });
    if (!user.mfa_enabled) throw new AppError("INVALID_STATE");
    if ((await hit(db, `recovery-codes:${user.id}`, 15 * 60)) > 5) throw new AppError("RATE_LIMITED");
    if (!(await verifyPassword(user.password_hash, body.password)))
      throw new AppError("UNAUTHENTICATED");

    const records = await db.mfaRecoveryCodes.findMany({
      where: { user_id: user.id, used_at: null, code_enc: { not: null } },
      orderBy: { created_at: "asc" },
    });
    const recoveryCodes = records.map((record) =>
      decryptSecret(record.code_enc!, [env.MFA_ENCRYPTION_KEY, env.MFA_ENCRYPTION_KEY_PREVIOUS]),
    );
    await audit(
      ctx,
      { action: "auth.recovery_codes_view", targetType: "user", targetId: user.id },
      ctx.session!.active_school_id ?? undefined,
    );

    // Since codes are hashed, we can't return them. The user must generate new codes.
    return {
      body: {
        recoveryCodes,
      },
    };
  },
});

const activeSchool = route({
  method: "post",
  path: "/auth/active-school",
  feature: "core",
  permission: "signed_in",
  body: activeSchoolSchema,
  summary: "Choose the school for this session; issues a new session ID (AUTH-06)",
  handler: async (ctx, { body }) => {
    // D72: a session made on a school's address stays with that school.
    const bound = ctx.session!.site_school_id;
    if (bound && body.schoolId !== bound) throw new AppError("NOT_FOUND");
    const m = await ctx.tx.schoolMemberships.findFirst({
      where: { user_id: ctx.user!.id, school_id: body.schoolId, status: "active" },
    });
    if (!m) throw new AppError("NOT_FOUND");
    const { token, session } = await ctx.services.sessions.rotate(ctx.session!, {
      active_school_id: body.schoolId,
    });
    ctx.setSessionCookie(token);
    return { body: { ok: true, csrfToken: session.csrf_token } };
  },
});

/**
 * AUTH-02, AUTH-09: change your own password. The current password is needed; 5 wrong tries in
 * 15 minutes stop further tries. Every other device is signed out; this one gets a new session ID.
 */
const changePassword = route({
  method: "post",
  path: "/auth/password",
  feature: "core",
  permission: "signed_in",
  body: z.object({ current: z.string().min(1).max(256), next: z.string().min(1).max(256) }).strict(),
  summary: "Change own password; other devices are signed out (AUTH-02, AUTH-09)",
  handler: async (ctx, { body }) => {
    const { db } = ctx.services;
    const user = await db.users.findUniqueOrThrow({ where: { id: ctx.user!.id } });
    if ((await hit(db, `password-change:${user.id}`, 900)) > 5) throw new AppError("RATE_LIMITED");
    if (!(await verifyPassword(user.password_hash, body.current)))
      throw new AppError("VALIDATION_FAILED", { fields: { current: t("account.currentWrong") } });
    if (body.next === body.current)
      throw new AppError("VALIDATION_FAILED", { fields: { next: t("account.sameAsCurrent") } });
    if (
      isWeakPassword(body.next, [
        ...user.full_name.split(/\s+/),
        user.phone?.slice(-7) ?? "",
        user.student_number ?? "",
      ])
    )
      throw new AppError("PASSWORD_WEAK");

    await db.users.update({ where: { id: user.id }, data: { password_hash: await hashPassword(body.next) } });
    await db.sessions.updateMany({
      where: { user_id: user.id, revoked_at: null, id: { not: ctx.session!.id } },
      data: { revoked_at: new Date() },
    });
    const { token, session } = await ctx.services.sessions.rotate(ctx.session!, {});
    ctx.setSessionCookie(token);
    // Recorded in the active school, or the person's first school when none is chosen yet.
    const schoolId =
      ctx.school?.id ??
      (
        await db.schoolMemberships.findFirst({
          where: { user_id: user.id, status: "active" },
          orderBy: { created_at: "asc" },
        })
      )?.school_id;
    await audit(ctx, { action: "auth.password_change", targetType: "user", targetId: user.id }, schoolId);
    return { body: { ok: true, csrfToken: session.csrf_token } };
  },
});

const logout = route({
  method: "post",
  path: "/auth/logout",
  feature: "core",
  permission: "signed_in",
  summary: "Sign out this device",
  handler: async (ctx) => {
    await ctx.services.sessions.revoke(ctx.session!.id);
    ctx.setSessionCookie(null);
    return { status: 204, body: null };
  },
});

const me = route({
  method: "get",
  path: "/auth/me",
  feature: "core",
  permission: "signed_in",
  summary: "Who am I: user, school, roles, permissions and features for the UI",
  handler: async (ctx) => {
    const memberships = await ctx.tx.schoolMemberships.findMany({
      where: { user_id: ctx.user!.id, status: "active" },
    });
    const schoolRows = await ctx.tx.schools.findMany({
      where: { id: { in: memberships.map((m) => m.school_id) } },
      select: { id: true, name: true, code: true },
    });
    // Each school's own address (D72), so the menu can link to it.
    const addresses = await ctx.tx.schoolDomains.findMany({
      where: { school_id: { in: schoolRows.map((r) => r.id) }, is_primary: true, status: "active" },
      select: { school_id: true, label: true },
    });
    const schools = schoolRows.map((r) => {
      const label = addresses.find((a) => a.school_id === r.id)?.label;
      return { ...r, address: label ? ctx.services.sites.addressOf(label) : null };
    });
    let permissions: Permission[] = [];
    let features = ctx.features;
    if (ctx.membership && ctx.school) {
      permissions = [...ctx.perms.keys()].filter((p) => hasPermission(ctx.perms, p));
      features = await loadFeatures(ctx.tx);
    }
    const labels = ctx.school
      ? await ctx.tx.schoolRoleLabels.findMany({ where: { role_id: { in: ctx.membership?.roleIds ?? [] } } })
      : [];
    const scopes = Object.fromEntries([...ctx.perms.entries()].map(([k, v]) => [k, [...v]]));
    return {
      body: {
        user: {
          id: ctx.user!.id,
          fullName: ctx.user!.fullName,
          isSuperAdmin: ctx.user!.isSuperAdmin,
          mfaEnabled: (
            await ctx.services.db.users.findUniqueOrThrow({
              where: { id: ctx.user!.id },
              select: { mfa_enabled: true },
            })
          ).mfa_enabled,
        },
        session: { mfaRequired: ctx.session!.state === "mfa_pending", isPortal: ctx.session!.is_portal },
        csrfToken: ctx.session!.csrf_token,
        school: ctx.school ? { id: ctx.school.id, name: ctx.school.name, code: ctx.school.code } : null,
        roles: ctx.membership?.roleCodes ?? [],
        roleLabels: Object.fromEntries(labels.map((l) => [l.role_id, l.label])),
        portalRole: ctx.portalRole,
        permissions,
        permissionScopes: scopes,
        features,
        schools,
        // Where this session lives (D72): the platform address, or one school's address.
        site: { kind: ctx.site.kind, schoolId: ctx.session!.site_school_id },
        // Read-only support access by the EduCore team (D71): the web app shows a banner.
        support: ctx.supportGrantId
          ? {
              grantId: ctx.supportGrantId,
              expiresAt:
                (
                  await ctx.tx.supportGrants.findUnique({ where: { id: ctx.supportGrantId } })
                )?.expires_at?.toISOString() ?? null,
            }
          : null,
      },
    };
  },
});

/**
 * Redeem a one-time code and choose a password (STF-02 set-up, AUTH-07 reset).
 * Public: the person is not signed in yet. Wrong codes count against the code (5 tries) and the IP.
 * Every answer for a wrong person, code or expired code is the same CODE_INVALID.
 */
const activate = route({
  method: "post",
  path: "/auth/activate",
  feature: "public",
  permission: "public",
  body: activateSchema,
  summary: "Choose a password with a one-time set-up or reset code (STF-02, AUTH-07)",
  handler: async (ctx, { body }) => {
    const { db, now, env } = ctx.services;
    const ipKey = `code-fail-ip:${ctx.ip}`;
    if ((await peek(db, ipKey, LOCK_MINUTES * 60)) >= 20) throw new AppError("RATE_LIMITED");
    const fail = async () => {
      await hit(db, ipKey, LOCK_MINUTES * 60);
      return new AppError("CODE_INVALID");
    };

    const id = normaliseIdentifier(body.identifier);
    const user =
      id.kind === "phone"
        ? await db.users.findFirst({ where: { phone: id.value } })
        : id.kind === "email"
          ? await db.users.findFirst({ where: { email: { equals: id.value, mode: "insensitive" } } })
          : await db.users.findFirst({ where: { student_number: id.value } });
    const open = user
      ? await db.accountCodes.findFirst({
          where: { user_id: user.id, used_at: null, revoked_at: null, expires_at: { gt: now() } },
        })
      : null;
    if (!user || user.status !== "active" || !open) throw await fail();
    // D72: on a school's address, only that school's codes work.
    const siteSchool = siteSchoolId(ctx.site);
    if (siteSchool && open.issued_school_id !== siteSchool) throw await fail();

    if (!codeMatches(user.id, body.code, open.code_hash, env.SESSION_PEPPER)) {
      const attempts = open.attempts + 1;
      await db.accountCodes.update({
        where: { id: open.id },
        data: attempts >= CODE_MAX_ATTEMPTS ? { attempts, revoked_at: now() } : { attempts },
      });
      throw await fail();
    }
    // Checked only after the code is right, so a guesser learns nothing from the password rules.
    if (isWeakPassword(body.password, [...user.full_name.split(/\s+/), user.phone?.slice(-7) ?? ""]))
      throw new AppError("PASSWORD_WEAK");

    const passwordHash = await hashPassword(body.password);
    await db.$transaction(async (tx) => {
      // Claim the code first: two requests with the same code cannot both succeed.
      const claimed = await tx.accountCodes.updateMany({
        where: { id: open.id, used_at: null, revoked_at: null },
        data: { used_at: now() },
      });
      if (claimed.count !== 1) throw new AppError("CODE_INVALID");
      await tx.users.update({
        where: { id: user.id },
        data: { password_hash: passwordHash, failed_attempts: 0, locked_until: null },
      });
      // A new password signs the person out everywhere (AUTH-07).
      await tx.sessions.updateMany({
        where: { user_id: user.id, revoked_at: null },
        data: { revoked_at: now() },
      });
      await setContext(tx, { userId: user.id, schoolId: open.issued_school_id });
      // The school's record of a parent or student invitation shows it was used (13.6.3).
      await tx.portalInvites.updateMany({
        where: { user_id: user.id, used_at: null },
        data: { used_at: now() },
      });
      await tx.auditLogs.create({
        data: {
          id: uuidv7(),
          school_id: open.issued_school_id,
          actor_user_id: user.id,
          action: open.purpose === "setup" ? "auth.account_set_up" : "auth.password_reset",
          target_type: "user",
          target_id: user.id,
          ip: ctx.ip,
          user_agent: ctx.userAgent.slice(0, 300),
          request_id: ctx.requestId,
        },
      });
    });
    return { body: { ok: true, purpose: open.purpose } };
  },
});

/**
 * AUTH-10: a parent who forgot their password asks for a code by SMS. The answer is always the
 * same, so it never tells anyone whether a phone number has an account. Staff do not use this:
 * their principal gives them a new code (they hold more powers, often with a security code).
 */
const smsReset = route({
  method: "post",
  path: "/auth/reset/sms-request",
  feature: "public",
  permission: "public",
  body: smsResetSchema,
  summary: "Parent asks for a password code by SMS; same answer for every number (AUTH-10)",
  handler: async (ctx, { body }) => {
    const { db, now } = ctx.services;
    if ((await hit(db, `sms-reset-ip:${ctx.ip}`, 3600)) > 10) throw new AppError("RATE_LIMITED");
    const perPhone = await hit(db, `sms-reset-phone:${body.phone}`, 3600);
    const user = await db.users.findFirst({ where: { phone: body.phone } });
    if (perPhone > 3 || !user || user.status !== "active") return { body: { ok: true } };
    await db.$transaction(async (tx) => {
      await setContext(tx, { userId: user.id });
      const memberships = await tx.schoolMemberships.findMany({
        where: { user_id: user.id, status: "active" },
      });
      const siteSchool = siteSchoolId(ctx.site);
      for (const m of memberships) {
        // D72: on a school's address, only a membership in that school gets a code.
        if (siteSchool && m.school_id !== siteSchool) continue;
        await setContext(tx, { schoolId: m.school_id });
        const school = await tx.schools.findUnique({ where: { id: m.school_id } });
        if (!school || school.status !== "active") continue;
        const access = await loadAccess(tx, m.id, now());
        const parentOnly = access.roleCodes.length > 0 && access.roleCodes.every((c) => c === "parent");
        if (!parentOnly) continue;
        await createAccountCode(tx, ctx.services, {
          userId: user.id,
          schoolId: school.id,
          schoolName: school.name,
          issuedBy: user.id,
          purpose: "reset",
          hours: CODE_HOURS.sms,
          sms: { phone: user.phone, word: "sms.passwordCode" },
        });
        await tx.auditLogs.create({
          data: {
            id: uuidv7(),
            school_id: school.id,
            actor_user_id: user.id,
            action: "auth.sms_code_requested",
            target_type: "user",
            target_id: user.id,
            ip: ctx.ip,
            user_agent: ctx.userAgent.slice(0, 300),
            request_id: ctx.requestId,
          },
        });
        return;
      }
    });
    return { body: { ok: true } };
  },
});

export const authRoutes: RouteDef[] = [
  login,
  mfaEnroll,
  mfa,
  recoveryCodesGet,
  recoveryCodesNew,
  recoveryCodesView,
  activeSchool,
  logout,
  me,
  changePassword,
  activate,
  smsReset,
];
