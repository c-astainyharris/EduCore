// EduCore team controls for school web addresses (D72; docs/domain-management.md section 7).
// Super-admin only, on the platform address, MFA-verified. Every change goes to the platform audit
// log and to the school's own activity log, and clears the address cache.
import type { Tx } from "@educore/db";
import { domainToggleSchema, labelProblem, subdomainChangeSchema, uuidv7 } from "@educore/shared";
import { z } from "zod";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { planned, route, type RouteDef } from "../../http/registry.js";
import { platformAudit, schoolAudit } from "./admin.js";

/** Gives a school a new main subdomain. Throws ADDRESS_TAKEN when the label is used (in any status). */
export async function addPrimarySubdomain(tx: Tx, schoolId: string, label: string, by: string) {
  if (labelProblem(label)) throw new AppError("VALIDATION_FAILED", { fields: { label: "Not allowed" } });
  const taken = await tx.schoolDomains.findFirst({ where: { kind: "subdomain", label } });
  if (taken) throw new AppError("ADDRESS_TAKEN");
  const id = uuidv7();
  await tx.schoolDomains.create({
    data: {
      id,
      school_id: schoolId,
      kind: "subdomain",
      label,
      status: "active",
      is_primary: true,
      created_by: by,
    },
  });
  return id;
}

const listQuery = z.object({ schoolId: z.string().uuid().optional() }).strict();

export const platformDomainRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/platform/domains",
    feature: "platform",
    permission: "super_admin",
    query: listQuery,
    summary: "Every school address with its school, kind and status (D72)",
    handler: async (ctx, { query }) => {
      const rows = await ctx.tx.schoolDomains.findMany({
        where: query.schoolId ? { school_id: query.schoolId } : {},
        orderBy: [{ school_id: "asc" }, { created_at: "asc" }],
      });
      const schools = await ctx.tx.schools.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.school_id))] } },
        select: { id: true, code: true, name: true },
      });
      return {
        body: {
          data: rows.map((r) => {
            const s = schools.find((x) => x.id === r.school_id);
            return {
              id: r.id,
              schoolId: r.school_id,
              schoolCode: s?.code ?? null,
              schoolName: s?.name ?? null,
              kind: r.kind,
              address: r.kind === "subdomain" ? ctx.services.sites.addressOf(r.label!) : r.hostname,
              label: r.label,
              status: r.status,
              primary: r.is_primary,
              disabledReason: r.disabled_reason,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/platform/schools/:id/subdomain",
    feature: "platform",
    permission: "super_admin",
    body: subdomainChangeSchema,
    summary: "Set or change a school's main address; the old one is retired and stays reserved (D72)",
    handler: async (ctx, { params, body }) => {
      const schoolId = idParam(params);
      const school = await ctx.tx.schools.findUnique({ where: { id: schoolId } });
      if (!school) throw new AppError("NOT_FOUND");
      const current = await ctx.tx.schoolDomains.findFirst({
        where: { school_id: schoolId, kind: "subdomain", is_primary: true, status: "active" },
      });
      if (current?.label === body.label)
        throw new AppError("INVALID_STATE", { details: { reason: "same_address" } });
      if (current)
        await ctx.tx.schoolDomains.update({
          where: { id: current.id },
          data: { status: "retired", is_primary: false },
        });
      const id = await addPrimarySubdomain(ctx.tx, schoolId, body.label, ctx.user!.id);
      const diff = { from: current?.label ?? null, to: body.label };
      await platformAudit(ctx, "domain.subdomain_changed", schoolId, body.label, body.reason, diff);
      await schoolAudit(ctx, schoolId, {
        action: "domain.subdomain_changed",
        targetType: "school_domain",
        targetId: id,
        reason: body.reason,
        diff,
      });
      ctx.services.sites.clear();
      return { body: { id, address: ctx.services.sites.addressOf(body.label) } };
    },
  }),
  ...(["disable", "enable"] as const).map((action) =>
    route({
      method: "post",
      path: `/platform/domains/:id/${action}`,
      feature: "platform",
      permission: "super_admin",
      body: domainToggleSchema,
      summary:
        action === "disable"
          ? "Turn a school address off; the school is not suspended (D72)"
          : "Turn a school address back on (D72)",
      handler: async (ctx, { params, body }) => {
        const d = await ctx.tx.schoolDomains.findUnique({ where: { id: idParam(params) } });
        if (!d) throw new AppError("NOT_FOUND");
        if (action === "disable" && d.status !== "active")
          throw new AppError("INVALID_STATE", { details: { reason: "not_active" } });
        if (action === "enable") {
          if (d.status !== "disabled")
            throw new AppError("INVALID_STATE", { details: { reason: "not_disabled" } });
          // Custom domains cannot be switched on until their release (the database refuses too).
          if (d.kind === "custom")
            throw new AppError("INVALID_STATE", { details: { reason: "custom_domains_not_released" } });
          if (d.is_primary) {
            const other = await ctx.tx.schoolDomains.findFirst({
              where: { school_id: d.school_id, is_primary: true, status: "active", NOT: { id: d.id } },
            });
            if (other) throw new AppError("INVALID_STATE", { details: { reason: "school_has_address" } });
          }
        }
        await ctx.tx.schoolDomains.update({
          where: { id: d.id },
          data:
            action === "disable"
              ? { status: "disabled", disabled_reason: body.reason }
              : { status: "active", disabled_reason: null },
        });
        const auditAction = action === "disable" ? "domain.disabled" : "domain.enabled";
        await platformAudit(ctx, auditAction, d.school_id, d.label ?? d.hostname ?? d.id, body.reason);
        await schoolAudit(ctx, d.school_id, {
          action: auditAction,
          targetType: "school_domain",
          targetId: d.id,
          reason: body.reason,
        });
        ctx.services.sites.clear();
        return { body: { status: action === "disable" ? "disabled" : "active" } };
      },
    }),
  ),
  // Later release (D72, docs/domain-management.md section 11): verified custom domains.
  planned(
    "post",
    "/platform/schools/:id/custom-domains",
    "platform",
    "super_admin",
    "Add a school's own domain for DNS checks (later release; D72)",
  ),
];
