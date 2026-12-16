// School profile and settings (SCH-01, SCH-08), plan view (ENT-05), support grants (PLAT-04).
import { z } from "zod";
import { FEATURES } from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { planned, route, type RouteDef } from "../../http/registry.js";

const settingsSchema = z
  .object({
    sms_cutoff: z
      .string()
      .regex(/^\d{2}:\d{2}$/)
      .optional(),
    single_approver_mode: z.boolean().optional(),
    receipt_prefix: z
      .string()
      .regex(/^[A-Z]{2,6}$/)
      .optional(),
    invoice_prefix: z
      .string()
      .regex(/^[A-Z]{2,6}$/)
      .optional(),
    students_see_fees: z.boolean().optional(),
    portal_release_delay_hours: z.number().int().min(0).max(72).optional(),
    /** D53: print Conduct and Progress rows on report cards (default on). */
    report_card_conduct_rows: z.boolean().optional(),
    /** ATT-09: a class with no roll by this time shows on the daily report (default 10:00). */
    roll_due_by: z
      .string()
      .regex(/^\d{2}:\d{2}$/)
      .optional(),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const schoolRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/school",
    feature: "core",
    permission: "dashboard.read",
    summary: "School profile",
    handler: async (ctx) => {
      const s = await ctx.tx.schools.findUniqueOrThrow({ where: { id: ctx.school!.id } });
      return {
        body: {
          id: s.id,
          code: s.code,
          name: s.name,
          county: s.county,
          district: s.district,
          address: s.address,
          phone: s.phone,
          email: s.email,
          motto: s.motto,
          currencies: s.currencies,
          timezone: s.timezone,
          settings: (s.settings ?? {}) as Record<string, unknown>,
        },
      };
    },
  }),
  route({
    method: "patch",
    path: "/school/settings",
    feature: "core",
    permission: "school.settings.manage",
    body: settingsSchema,
    summary: "Change school rules: SMS cut-off, prefixes, single-approver mode (SCH-08, D39)",
    handler: async (ctx, { body }) => {
      const { reason, ...changes } = body;
      const s = await ctx.tx.schools.findUniqueOrThrow({ where: { id: ctx.school!.id } });
      const before = (s.settings ?? {}) as Record<string, unknown>;
      const after = { ...before, ...changes };
      await ctx.tx.schools.update({ where: { id: s.id }, data: { settings: after } });
      await audit(ctx, {
        action: "settings.update",
        targetType: "school",
        targetId: s.id,
        reason,
        diff: { before: pick(before, Object.keys(changes)), after: changes },
      });
      return { body: { settings: after } };
    },
  }),
  route({
    method: "get",
    path: "/school/plan",
    feature: "core",
    permission: "plan.read",
    summary: "This school's plan and feature switches (ENT-05)",
    handler: async (ctx) => {
      const s = await ctx.tx.schools.findUniqueOrThrow({ where: { id: ctx.school!.id } });
      const rows = await ctx.tx.schoolFeatures.findMany({
        select: { feature: true, state: true, until: true },
      });
      return {
        body: {
          plan: s.plan_code,
          features: FEATURES.map((f) => {
            const r = rows.find((x) => x.feature === f.code);
            return { code: f.code, word: f.word, state: r?.state ?? "off", until: r?.until ?? null };
          }),
        },
      };
    },
  }),
  planned("get", "/support-grants", "core", "support.grant", "List support access requests"),
  planned(
    "post",
    "/support-grants/:id/approve",
    "core",
    "support.grant",
    "Approve EduCore support access for 1 to 72 hours (PLAT-04)",
  ),
  planned("post", "/support-grants/:id/revoke", "core", "support.grant", "End support access now"),
];

function pick(o: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}
