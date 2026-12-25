// Staff accounts (spec 6.2: STF-01, STF-02, STF-07; AUTH-07, AUTH-09; SOD-04, SOD-05).
// Add a person by phone with their roles, give them a one-time set-up code, change their name,
// turn their access off and on, and give a new code when they forget their password.
import { canAssignRole, staffCreateSchema, staffRenameSchema, uuidv7 } from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { roleGrants } from "../roles/routes.js";
import { issueAccountCode } from "./codes.js";

const OWNER_CODE = "owner";

async function loadTarget(ctx: RequestCtx, membershipId: string) {
  const m = await ctx.tx.schoolMemberships.findFirst({
    where: { id: membershipId, school_id: ctx.school!.id },
  });
  if (!m) throw new AppError("NOT_FOUND");
  const links = await ctx.tx.membershipRoles.findMany({ where: { membership_id: m.id } });
  const roles = await ctx.tx.roles.findMany({ where: { id: { in: links.map((l) => l.role_id) } } });
  const codes = roles.map((r) => r.code).filter((c): c is string => !!c);
  // Parents and students are managed from the student's page, not the staff list.
  if (codes.length > 0 && codes.every((c) => c === "parent" || c === "student"))
    throw new AppError("NOT_FOUND");
  const user = await ctx.tx.users.findUniqueOrThrow({ where: { id: m.user_id } });
  return { membership: m, user, isOwner: codes.includes(OWNER_CODE) };
}

/** SOD-05: nobody manages their own access. Only an owner may act on an owner. */
function guardTarget(ctx: RequestCtx, target: { membership: { id: string }; isOwner: boolean }) {
  if (target.membership.id === ctx.membership!.id)
    throw new AppError("FORBIDDEN", { details: { rule: "SOD-05" } });
  if (target.isOwner && !ctx.membership!.roleCodes.includes(OWNER_CODE))
    throw new AppError("ROLE_ESCALATION", { details: { rule: "owner" } });
}

/** Sign the person out of this school now (AUTH-09). Sessions in their other schools are kept. */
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

export const staffRoutes: RouteDef[] = [
  route({
    method: "post",
    path: "/staff",
    feature: "core",
    permission: "user.manage",
    body: staffCreateSchema,
    summary: "Add a staff member by phone with their roles; gives a one-time set-up code (STF-01, STF-02)",
    handler: async (ctx, { body }) => {
      const input = body;
      // Same rules as changing roles: no parent/student roles here, and no power the adder lacks.
      const wanted = await roleGrants(ctx, input.roleIds);
      if (wanted.length !== new Set(input.roleIds).size) throw new AppError("NOT_FOUND");
      const adderIsOwner = ctx.membership!.roleCodes.includes(OWNER_CODE);
      for (const w of wanted) {
        if (w.role.code === "student" || w.role.code === "parent") throw new AppError("INVALID_STATE");
        if (w.role.school_id && w.role.school_id !== ctx.school!.id) throw new AppError("NOT_FOUND");
        const check = canAssignRole(ctx.perms, { grants: w.grants, code: w.role.code }, adderIsOwner);
        if (!check.ok)
          throw new AppError("ROLE_ESCALATION", {
            details: { role: w.role.name, permission: check.permission },
          });
        if (w.role.code === OWNER_CODE && !adderIsOwner) throw new AppError("ROLE_ESCALATION");
      }

      let user = await ctx.tx.users.findFirst({ where: { phone: input.phone } });
      if (input.email) {
        const byEmail = await ctx.tx.users.findFirst({
          where: { email: { equals: input.email, mode: "insensitive" } },
        });
        if (byEmail && byEmail.id !== user?.id)
          throw new AppError("VALIDATION_FAILED", {
            fields: { email: "This email belongs to another person." },
          });
      }
      if (user) {
        const existing = await ctx.tx.schoolMemberships.findFirst({
          where: { school_id: ctx.school!.id, user_id: user.id },
        });
        if (existing) throw new AppError("ALREADY_STAFF", { details: { membershipId: existing.id } });
        if (user.status !== "active") throw new AppError("INVALID_STATE");
      } else {
        user = await ctx.tx.users.create({
          data: {
            id: uuidv7(),
            phone: input.phone,
            email: input.email ?? null,
            full_name: input.fullName,
            password_hash: null,
            created_by: ctx.user!.id,
          },
        });
      }

      const membershipId = uuidv7();
      await ctx.tx.schoolMemberships.create({
        data: {
          id: membershipId,
          school_id: ctx.school!.id,
          user_id: user.id,
          display_name: input.fullName,
          created_by: ctx.user!.id,
        },
      });
      await ctx.tx.membershipRoles.createMany({
        data: input.roleIds.map((roleId) => ({
          id: uuidv7(),
          school_id: ctx.school!.id,
          membership_id: membershipId,
          role_id: roleId,
        })),
      });

      // Someone who already has an EduCore password (for example from another school) just signs in.
      const code = user.password_hash
        ? null
        : await issueAccountCode(ctx, { userId: user.id, phone: user.phone }, "setup");
      await audit(ctx, {
        action: "staff.add",
        targetType: "membership",
        targetId: membershipId,
        diff: { userId: user.id, roleIds: input.roleIds, codeIssued: !!code },
      });
      return {
        status: 201,
        body: {
          membershipId,
          name: input.fullName,
          phone: user.phone,
          hasPassword: !!user.password_hash,
          setupCode: code?.code ?? null,
          expiresAt: code?.expiresAt.toISOString() ?? null,
          smsQueued: code?.smsQueued ?? false,
        },
      };
    },
  }),
  route({
    method: "patch",
    path: "/staff/:id",
    feature: "core",
    permission: "user.manage",
    body: staffRenameSchema,
    summary: "Change a staff member's name as shown in this school",
    handler: async (ctx, { params, body }) => {
      const target = await loadTarget(ctx, idParam(params));
      if (target.isOwner && !ctx.membership!.roleCodes.includes(OWNER_CODE))
        throw new AppError("ROLE_ESCALATION");
      await ctx.tx.schoolMemberships.update({
        where: { id: target.membership.id },
        data: { display_name: body.fullName },
      });
      await audit(ctx, {
        action: "staff.rename",
        targetType: "membership",
        targetId: target.membership.id,
        diff: { before: target.membership.display_name, after: body.fullName },
      });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/staff/:id/disable",
    feature: "core",
    permission: "user.manage",
    summary: "Turn off a staff member's access to this school and sign them out (STF-07)",
    handler: async (ctx, { params }) => {
      const target = await loadTarget(ctx, idParam(params));
      guardTarget(ctx, target);
      // SOD-04: the school must always keep an owner who can sign in; take the owner role away first.
      if (target.isOwner) throw new AppError("INVALID_STATE", { details: { rule: "SOD-04" } });
      if (target.membership.status === "disabled") return { body: { ok: true } };
      await ctx.tx.schoolMemberships.update({
        where: { id: target.membership.id },
        data: { status: "disabled" },
      });
      await revokeSessionsHere(ctx, target.user.id);
      await audit(ctx, { action: "staff.disable", targetType: "membership", targetId: target.membership.id });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/staff/:id/enable",
    feature: "core",
    permission: "user.manage",
    summary: "Turn a staff member's access back on (STF-07)",
    handler: async (ctx, { params }) => {
      const target = await loadTarget(ctx, idParam(params));
      guardTarget(ctx, target);
      if (target.membership.status === "active") return { body: { ok: true } };
      await ctx.tx.schoolMemberships.update({
        where: { id: target.membership.id },
        data: { status: "active" },
      });
      await audit(ctx, { action: "staff.enable", targetType: "membership", targetId: target.membership.id });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/staff/:id/reset-code",
    feature: "core",
    permission: "user.manage",
    summary: "Give a staff member a new one-time code to set a password (AUTH-07, STF-02)",
    handler: async (ctx, { params }) => {
      const target = await loadTarget(ctx, idParam(params));
      guardTarget(ctx, target);
      if (target.membership.status !== "active" || target.user.status !== "active")
        throw new AppError("INVALID_STATE");
      const purpose = target.user.password_hash ? "reset" : "setup";
      const code = await issueAccountCode(ctx, { userId: target.user.id, phone: target.user.phone }, purpose);
      await audit(ctx, {
        action: "staff.code",
        targetType: "membership",
        targetId: target.membership.id,
        diff: { purpose },
      });
      return {
        body: {
          purpose,
          phone: target.user.phone,
          code: code.code,
          expiresAt: code.expiresAt.toISOString(),
          smsQueued: code.smsQueued,
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/staff/:id/mfa-reset",
    feature: "core",
    permission: "user.manage",
    summary:
      "Reset a staff member's security app and spare codes so they can set up a new one (AUTH-04, AUTH-09)",
    handler: async (ctx, { params }) => {
      const target = await loadTarget(ctx, idParam(params));
      guardTarget(ctx, target);
      // The EduCore team's own sign-in is not a school's to reset.
      if (target.user.is_super_admin) throw new AppError("FORBIDDEN");
      const hadMfa = target.user.mfa_enabled;
      if (hadMfa) {
        await ctx.tx.users.update({
          where: { id: target.user.id },
          data: { mfa_enabled: false, mfa_secret_enc: null },
        });
        await ctx.tx.mfaRecoveryCodes.deleteMany({ where: { user_id: target.user.id } });
      }
      await revokeSessionsHere(ctx, target.user.id);
      await audit(ctx, {
        action: "staff.mfa_reset",
        targetType: "membership",
        targetId: target.membership.id,
        diff: { hadMfa },
      });
      return { body: { ok: true, hadMfa } };
    },
  }),
];
