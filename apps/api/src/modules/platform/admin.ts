// EduCore team tools (PLAT-02, PLAT-03, 7.3; D71): suspend and reactivate a school, add a school's
// first owner, add a plan. Super-admin only, MFA-verified, every action in platform_audit_logs and,
// when it concerns a school, in that school's own activity log too.
import { setContext } from "@educore/db";
import {
  checkSwitch,
  FEATURE_CODES,
  featureCode,
  normalisePhone,
  planCode,
  uuidv7,
  type FeatureCode,
  type FeatureMap,
} from "@educore/shared";
import { z } from "zod";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { CODE_HOURS, createAccountCode } from "../staff/codes.js";

export async function platformAudit(
  ctx: RequestCtx,
  action: string,
  schoolId: string | null,
  target: string,
  reason: string | null,
  diff?: object,
) {
  await ctx.tx.platformAuditLogs.create({
    data: {
      id: uuidv7(),
      admin_user_id: ctx.user!.id,
      action,
      school_id: schoolId,
      target,
      reason,
      diff: diff as object | undefined,
    },
  });
}

/** Writes an entry in the school's own activity log from a platform route (no school context yet). */
export async function schoolAudit(
  ctx: RequestCtx,
  schoolId: string,
  e: {
    action: string;
    targetType: string;
    targetId?: string;
    reason?: string | null;
    diff?: object;
    supportGrantId?: string;
  },
) {
  await setContext(ctx.tx, { schoolId });
  await ctx.tx.auditLogs.create({
    data: {
      id: uuidv7(),
      school_id: schoolId,
      actor_user_id: ctx.user!.id,
      action: e.action,
      target_type: e.targetType,
      target_id: e.targetId ?? null,
      reason: e.reason ?? null,
      diff: e.diff as object | undefined,
      ip: ctx.ip,
      user_agent: ctx.userAgent.slice(0, 300),
      request_id: ctx.requestId,
      support_grant_id: e.supportGrantId ?? null,
    },
  });
  await setContext(ctx.tx, { schoolId: null });
}

/** A plan's features from the database, which is the source of truth for plans (D71). */
export async function planFeatureMap(ctx: RequestCtx, code: string): Promise<FeatureMap> {
  const plan = await ctx.tx.plans.findFirst({ where: { code, archived_at: null } });
  if (!plan) throw new AppError("VALIDATION_FAILED", { fields: { plan: "No plan with this code." } });
  const rows = await ctx.tx.planFeatures.findMany({ where: { plan_id: plan.id } });
  const on = new Set(rows.map((r) => r.feature));
  return Object.fromEntries(FEATURE_CODES.map((c) => [c, on.has(c) ? "on" : "off"])) as FeatureMap;
}

const reasonBody = z.object({ reason: z.string().trim().min(10).max(300) }).strict();

async function school(ctx: RequestCtx, id: string) {
  const s = await ctx.tx.schools.findUnique({ where: { id } });
  if (!s) throw new AppError("NOT_FOUND");
  return s;
}

const ownerBody = z
  .object({
    fullName: z.string().trim().min(3).max(120),
    phone: z
      .string()
      .trim()
      .transform((v, c) => {
        const p = normalisePhone(v);
        if (!p) c.addIssue({ code: "custom", message: "Write a phone number like 0770 123 456" });
        return p ?? "";
      }),
    email: z.string().trim().email().max(200).optional(),
  })
  .strict();

const planBody = z
  .object({
    code: planCode,
    name: z.string().trim().min(3).max(60),
    features: z.array(featureCode).min(1).max(FEATURE_CODES.length),
  })
  .strict();

export const platformAdminRoutes: RouteDef[] = [
  route({
    method: "post",
    path: "/platform/schools/:id/suspend",
    feature: "platform",
    permission: "super_admin",
    body: reasonBody,
    summary:
      "Suspend a school: everyone there is signed out and cannot sign in; nothing is deleted (PLAT-03)",
    handler: async (ctx, { params, body }) => {
      const s = await school(ctx, idParam(params));
      if (s.status === "suspended")
        throw new AppError("INVALID_STATE", { details: { reason: "already_suspended" } });
      await ctx.tx.schools.update({ where: { id: s.id }, data: { status: "suspended" } });
      ctx.services.sites.clear();
      // Staff, parents, students and any support session in this school.
      const signedOut = await ctx.tx.sessions.updateMany({
        where: { active_school_id: s.id, revoked_at: null },
        data: { revoked_at: ctx.services.now() },
      });
      await platformAudit(ctx, "school.suspend", s.id, s.code, body.reason, {
        sessionsEnded: signedOut.count,
      });
      await schoolAudit(ctx, s.id, {
        action: "school.suspend",
        targetType: "school",
        targetId: s.id,
        reason: body.reason,
      });
      return { body: { status: "suspended", sessionsEnded: signedOut.count } };
    },
  }),
  route({
    method: "post",
    path: "/platform/schools/:id/reactivate",
    feature: "platform",
    permission: "super_admin",
    body: reasonBody,
    summary: "Reactivate a suspended school (PLAT-03)",
    handler: async (ctx, { params, body }) => {
      const s = await school(ctx, idParam(params));
      if (s.status !== "suspended")
        throw new AppError("INVALID_STATE", { details: { reason: "not_suspended" } });
      await ctx.tx.schools.update({ where: { id: s.id }, data: { status: "active" } });
      ctx.services.sites.clear();
      await platformAudit(ctx, "school.reactivate", s.id, s.code, body.reason);
      await schoolAudit(ctx, s.id, {
        action: "school.reactivate",
        targetType: "school",
        targetId: s.id,
        reason: body.reason,
      });
      return { body: { status: "active" } };
    },
  }),
  route({
    method: "post",
    path: "/platform/schools/:id/owner",
    feature: "platform",
    permission: "super_admin",
    body: ownerBody,
    summary: "Add the school's first owner with a one-time set-up code (PLAT-02)",
    handler: async (ctx, { params, body }) => {
      const s = await school(ctx, idParam(params));
      const ownerRole = await ctx.tx.roles.findFirst({ where: { code: "owner", school_id: null } });
      if (!ownerRole) throw new AppError("INTERNAL");
      await setContext(ctx.tx, { schoolId: s.id });
      // Only the first owner is added here; later owners are added by the school itself.
      const hasOwner = await ctx.tx.membershipRoles.findFirst({ where: { role_id: ownerRole.id } });
      if (hasOwner) throw new AppError("INVALID_STATE", { details: { reason: "school_has_owner" } });

      let user = await ctx.tx.users.findFirst({ where: { phone: body.phone } });
      if (body.email) {
        const byEmail = await ctx.tx.users.findFirst({
          where: { email: { equals: body.email, mode: "insensitive" } },
        });
        if (byEmail && byEmail.id !== user?.id)
          throw new AppError("VALIDATION_FAILED", {
            fields: { email: "This email belongs to another person." },
          });
      }
      if (user?.is_super_admin)
        // PLAT-06: super-admin accounts are kept apart from school accounts.
        throw new AppError("VALIDATION_FAILED", {
          fields: { phone: "This phone belongs to an EduCore team account." },
        });
      if (user && user.status !== "active") throw new AppError("INVALID_STATE");
      if (!user)
        user = await ctx.tx.users.create({
          data: {
            id: uuidv7(),
            phone: body.phone,
            email: body.email ?? null,
            full_name: body.fullName,
            password_hash: null,
            created_by: ctx.user!.id,
          },
        });
      const membershipId = uuidv7();
      await ctx.tx.schoolMemberships.create({
        data: {
          id: membershipId,
          school_id: s.id,
          user_id: user.id,
          display_name: body.fullName,
          created_by: ctx.user!.id,
        },
      });
      await ctx.tx.membershipRoles.create({
        data: { id: uuidv7(), school_id: s.id, membership_id: membershipId, role_id: ownerRole.id },
      });
      const code = user.password_hash
        ? null
        : await createAccountCode(ctx.tx, ctx.services, {
            userId: user.id,
            schoolId: s.id,
            schoolName: s.name,
            issuedBy: ctx.user!.id,
            purpose: "setup",
            hours: CODE_HOURS.setup,
            sms: { phone: user.phone, word: "sms.staffSetup" },
          });
      await setContext(ctx.tx, { schoolId: null });
      await platformAudit(ctx, "school.owner_add", s.id, membershipId, null, { codeIssued: !!code });
      await schoolAudit(ctx, s.id, {
        action: "staff.add",
        targetType: "membership",
        targetId: membershipId,
        diff: { role: "owner", userId: user.id, codeIssued: !!code },
      });
      return {
        status: 201,
        body: {
          membershipId,
          hasPassword: !!user.password_hash,
          setupCode: code?.code ?? null,
          expiresAt: code?.expiresAt.toISOString() ?? null,
          smsQueued: code?.smsQueued ?? false,
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/platform/plans",
    feature: "platform",
    permission: "super_admin",
    body: planBody,
    summary: "Add a plan: a named set of features; features that need others must include them (7.3)",
    handler: async (ctx, { body }) => {
      if (await ctx.tx.plans.findFirst({ where: { code: body.code } })) throw new AppError("CODE_TAKEN");
      const chosen = new Set<FeatureCode>(body.features);
      const map = Object.fromEntries(
        FEATURE_CODES.map((c) => [c, chosen.has(c) ? "on" : "off"]),
      ) as FeatureMap;
      const missing = [...chosen].flatMap((f) => {
        const check = checkSwitch(map, f, "on");
        return check.ok ? [] : check.missing;
      });
      if (missing.length)
        throw new AppError("FEATURE_NEEDS", { details: { features: [...new Set(missing)] } });
      const id = uuidv7();
      await ctx.tx.plans.create({ data: { id, code: body.code, name: body.name, created_by: ctx.user!.id } });
      await ctx.tx.planFeatures.createMany({
        data: [...chosen].map((feature) => ({
          id: uuidv7(),
          plan_id: id,
          feature,
          created_by: ctx.user!.id,
        })),
      });
      await platformAudit(ctx, "plan.create", null, body.code, null, {
        name: body.name,
        features: [...chosen],
      });
      return { status: 201, body: { code: body.code, name: body.name, features: [...chosen] } };
    },
  }),
];
