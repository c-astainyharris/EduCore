// EduCore team administration (spec 6.3 PLAT-01..06, 7 ENT-01..08). Kept apart from
// school navigation; every route needs a super-admin with an MFA-verified session.
import { setContext } from "@educore/db";
import {
  checkSwitch,
  FEATURE_CODES,
  featureCode,
  featureSwitchSchema,
  planAssignSchema,
  planCode,
  uuidv7,
  type FeatureMap,
  type FeatureState,
  subdomainLabel,
} from "@educore/shared";
import { z } from "zod";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { planFeatureMap, platformAudit, platformAdminRoutes } from "./admin.js";
import { platformSupportRoutes } from "./support.js";
import { addPrimarySubdomain, platformDomainRoutes } from "./domains.js";

async function currentFeatures(ctx: RequestCtx, schoolId: string): Promise<FeatureMap> {
  const rows = await ctx.tx.$queryRaw<
    { feature: string; state: FeatureState }[]
  >`SELECT feature, state FROM platform_get_features(${schoolId}::uuid)`;
  return Object.fromEntries(rows.map((r) => [r.feature, r.state])) as FeatureMap;
}

async function setFeature(
  ctx: RequestCtx,
  schoolId: string,
  feature: string,
  state: FeatureState,
  until: string | null,
  reason: string,
) {
  await ctx.tx
    .$executeRaw`SELECT platform_set_feature(${schoolId}::uuid, ${feature}, ${state}::feature_state, ${until}::date, ${reason})`;
}

const schoolCreate = z
  .object({
    code: z.string().regex(/^[A-Z]{3,8}$/),
    name: z.string().trim().min(3).max(120),
    county: z.string().trim().min(2).max(60),
    district: z.string().trim().min(2).max(80),
    moeRegistrationNo: z.string().trim().max(60).optional(),
    plan: planCode,
    /** The school's address label (D72); the code in lower case when left out. */
    subdomain: subdomainLabel.optional(),
  })
  .strict();

export const platformRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/platform/schools",
    feature: "platform",
    permission: "super_admin",
    summary: "List schools (PLAT-01)",
    handler: async (ctx) => {
      const rows = await ctx.tx.schools.findMany({
        orderBy: { name: "asc" },
        select: { id: true, code: true, name: true, county: true, status: true, plan_code: true },
      });
      return { body: { data: rows } };
    },
  }),
  route({
    method: "post",
    path: "/platform/schools",
    feature: "platform",
    permission: "super_admin",
    body: schoolCreate,
    summary: "Create a school with a plan; first owner is added separately (PLAT-01)",
    handler: async (ctx, { body }) => {
      const id = uuidv7();
      await ctx.tx.schools.create({
        data: {
          id,
          code: body.code,
          name: body.name,
          county: body.county,
          district: body.district,
          moe_registration_no: body.moeRegistrationNo ?? null,
          plan_code: body.plan,
          created_by: ctx.user!.id,
        },
      });
      const features = await planFeatureMap(ctx, body.plan);
      for (const f of FEATURE_CODES)
        await setFeature(ctx, id, f, features[f] ?? "off", null, `Plan ${body.plan}`);
      const label = body.subdomain ?? body.code.toLowerCase();
      await addPrimarySubdomain(ctx.tx, id, label, ctx.user!.id);
      ctx.services.sites.clear();
      await platformAudit(ctx, "school.create", id, body.code, null, { plan: body.plan, subdomain: label });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "get",
    path: "/platform/schools/:id/features",
    feature: "platform",
    permission: "super_admin",
    summary: "A school's feature switches (ENT-05)",
    handler: async (ctx, { params }) => {
      const schoolId = idParam(params);
      const rows = await ctx.tx.$queryRaw<
        { feature: string; state: string; until: Date | null; reason: string; changed_at: Date }[]
      >`SELECT * FROM platform_get_features(${schoolId}::uuid)`;
      return { body: { data: rows } };
    },
  }),
  route({
    method: "patch",
    path: "/platform/schools/:id/features/:code",
    feature: "platform",
    permission: "super_admin",
    body: featureSwitchSchema,
    summary: "Switch one feature on, view-only or off for a school (ENT-04, 15.4)",
    handler: async (ctx, { params, body }) => {
      const schoolId = idParam(params);
      const parsed = featureCode.safeParse(params.code);
      if (!parsed.success) throw new AppError("NOT_FOUND");
      const current = await currentFeatures(ctx, schoolId);
      const check = checkSwitch(current, parsed.data, body.state);
      if (!check.ok) throw new AppError("FEATURE_NEEDS", { details: { features: check.missing } });
      await setFeature(ctx, schoolId, parsed.data, body.state, body.until ?? null, body.reason);
      await platformAudit(ctx, "feature.set", schoolId, parsed.data, body.reason, {
        from: current[parsed.data] ?? "off",
        to: body.state,
        until: body.until ?? null,
      });
      // Also visible in the school's own activity log (ENT-04).
      await setContext(ctx.tx, { schoolId });
      await ctx.tx.auditLogs.create({
        data: {
          id: uuidv7(),
          school_id: schoolId,
          actor_user_id: ctx.user!.id,
          action: "feature.set",
          target_type: "feature",
          target_id: parsed.data,
          reason: body.reason,
          diff: { to: body.state },
          request_id: ctx.requestId,
        },
      });
      await setContext(ctx.tx, { schoolId: null });
      return {
        body: {
          feature: parsed.data,
          state: body.state,
          until: body.until ?? null,
          changedBy: ctx.user!.id,
          changedAt: ctx.services.now().toISOString(),
        },
      };
    },
  }),
  route({
    method: "put",
    path: "/platform/schools/:id/plan",
    feature: "platform",
    permission: "super_admin",
    body: planAssignSchema,
    summary: "Assign a plan: writes its features into the school's switches (7.3)",
    handler: async (ctx, { params, body }) => {
      const schoolId = idParam(params);
      const features = await planFeatureMap(ctx, body.plan);
      for (const f of FEATURE_CODES)
        await setFeature(ctx, schoolId, f, features[f] ?? "off", null, body.reason);
      await ctx.tx.schools.update({ where: { id: schoolId }, data: { plan_code: body.plan } });
      await platformAudit(ctx, "plan.assign", schoolId, body.plan, body.reason);
      return { body: { plan: body.plan, features } };
    },
  }),
  route({
    method: "get",
    path: "/platform/plans",
    feature: "platform",
    permission: "super_admin",
    summary: "List plans and their features",
    handler: async (ctx) => {
      const plans = await ctx.tx.plans.findMany({ where: { archived_at: null }, orderBy: { code: "asc" } });
      const pf = await ctx.tx.planFeatures.findMany();
      return {
        body: {
          data: plans.map((p) => ({
            code: p.code,
            name: p.name,
            isDefault: ["basic", "standard", "full"].includes(p.code),
            features: pf.filter((f) => f.plan_id === p.id).map((f) => f.feature),
          })),
        },
      };
    },
  }),
  ...platformAdminRoutes,
  ...platformSupportRoutes,
  ...platformDomainRoutes,
];
