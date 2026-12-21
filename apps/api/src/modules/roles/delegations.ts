// Delegations (spec 5.5, STF-04): lend approval powers to a colleague for up to
// 90 days. Only permissions flagged `delegable` can move, the granter must hold
// each one through their own roles (a delegate cannot re-lend borrowed power),
// and `loadAccess` picks live delegations up on the very next request.
import {
  DELEGABLE,
  delegationCreateSchema,
  hasPermission,
  isPermission,
  PERMISSION_META,
  resolvePermissions,
  uuidv7,
  type GrantSource,
  type Permission,
  type PermissionScope,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";

const DAY_MS = 86_400_000;
const MAX_DAYS = 90;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Permission set built from the member's roles only — live delegations excluded. */
async function roleOnlyPerms(ctx: RequestCtx, membershipId: string) {
  const mr = await ctx.tx.membershipRoles.findMany({
    where: { membership_id: membershipId },
    select: { role_id: true },
  });
  const roles = await ctx.tx.roles.findMany({
    where: { id: { in: mr.map((r) => r.role_id) }, archived_at: null },
    select: { id: true },
  });
  const perms = await ctx.tx.rolePermissions.findMany({
    where: { role_id: { in: roles.map((r) => r.id) } },
    select: { role_id: true, permission: true, scope: true },
  });
  const sources: GrantSource[] = roles.map((r) => ({
    grants: Object.fromEntries(
      perms
        .filter((p) => p.role_id === r.id && isPermission(p.permission))
        .map((p) => [p.permission, p.scope as PermissionScope]),
    ) as GrantSource["grants"],
  }));
  return resolvePermissions(sources, []);
}

function delegationView(
  d: {
    id: string;
    from_membership_id: string;
    to_membership_id: string;
    scope: string[];
    starts_on: Date;
    ends_on: Date;
    revoked_at: Date | null;
  },
  names: Map<string, string>,
  today: string,
) {
  const status = d.revoked_at
    ? "revoked"
    : day(d.ends_on) < today
      ? "ended"
      : day(d.starts_on) > today
        ? "scheduled"
        : "live";
  return {
    id: d.id,
    from: { membershipId: d.from_membership_id, name: names.get(d.from_membership_id) ?? "" },
    to: { membershipId: d.to_membership_id, name: names.get(d.to_membership_id) ?? "" },
    permissions: d.scope,
    startsOn: day(d.starts_on),
    endsOn: day(d.ends_on),
    revokedAt: d.revoked_at ? d.revoked_at.toISOString() : null,
    status,
  };
}

export const delegationRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/delegations",
    feature: "core",
    permission: "user.manage",
    summary: "List delegations (5.5)",
    handler: async (ctx) => {
      const rows = await ctx.tx.delegations.findMany({
        where: { school_id: ctx.school!.id },
        orderBy: [{ ends_on: "desc" }, { created_at: "desc" }],
      });
      const members = await ctx.tx.schoolMemberships.findMany({
        where: {
          id: { in: [...new Set(rows.flatMap((d) => [d.from_membership_id, d.to_membership_id]))] },
        },
        select: { id: true, display_name: true },
      });
      const names = new Map(members.map((m) => [m.id, m.display_name]));
      const today = day(ctx.services.now());
      return { body: { data: rows.map((d) => delegationView(d, names, today)) } };
    },
  }),
  route({
    method: "post",
    path: "/delegations",
    feature: "core",
    permission: { anyOf: [...DELEGABLE] },
    body: delegationCreateSchema,
    summary: "Give approval power for up to 90 days (5.5)",
    handler: async (ctx, { body }) => {
      const fields: Record<string, string> = {};
      const wanted = [...new Set(body.permissions)] as Permission[];
      for (const p of wanted) {
        if (!isPermission(p) || !DELEGABLE.includes(p))
          fields.permissions = "Only approval powers can be delegated";
      }
      const startStr = body.startsOn ?? day(ctx.services.now());
      const span = Date.parse(`${body.endsOn}T00:00:00Z`) - Date.parse(`${startStr}T00:00:00Z`);
      if (!(span >= 0 && span <= MAX_DAYS * DAY_MS))
        fields.endsOn = `Pick an end date from today up to ${MAX_DAYS} days away`;
      if (Object.keys(fields).length) throw new AppError("VALIDATION_FAILED", { fields });

      const target = await ctx.tx.schoolMemberships.findFirst({
        where: { id: body.toMembershipId, school_id: ctx.school!.id, status: "active" },
      });
      if (!target) throw new AppError("NOT_FOUND");
      if (target.id === ctx.membership!.id)
        throw new AppError("VALIDATION_FAILED", {
          fields: { toMembershipId: "You cannot delegate power to yourself" },
        });

      // AUTH-04: approval powers need an MFA-verified session, so the delegate
      // must have a security code enrolled or they could never use them.
      if (wanted.some((p) => PERMISSION_META[p].mfa)) {
        const u = await ctx.tx.users.findUnique({
          where: { id: target.user_id },
          select: { mfa_enabled: true },
        });
        if (!u?.mfa_enabled)
          throw new AppError("VALIDATION_FAILED", {
            fields: {
              permissions: "They must set up a security code before they can hold approval powers",
            },
          });
      }

      // The granter lends only what their own roles give them, at full scope.
      const held = await roleOnlyPerms(ctx, ctx.membership!.id);
      for (const p of wanted) {
        if (!hasPermission(held, p, "all"))
          throw new AppError("ROLE_ESCALATION", {
            details: { permission: p, reason: "delegation" },
          });
      }

      const id = uuidv7();
      await ctx.tx.delegations.create({
        data: {
          id,
          school_id: ctx.school!.id,
          from_membership_id: ctx.membership!.id,
          to_membership_id: target.id,
          scope: wanted,
          starts_on: new Date(`${startStr}T00:00:00Z`),
          ends_on: new Date(`${body.endsOn}T00:00:00Z`),
          granted_by: ctx.user!.id,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "delegation.create",
        targetType: "delegation",
        targetId: id,
        diff: { to: target.display_name, permissions: wanted, endsOn: body.endsOn },
      });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "post",
    path: "/delegations/:id/revoke",
    feature: "core",
    permission: "user.manage",
    summary: "End a delegation now",
    handler: async (ctx, { params }) => {
      const id = idParam(params);
      const d = await ctx.tx.delegations.findFirst({
        where: { id, school_id: ctx.school!.id },
      });
      if (!d) throw new AppError("NOT_FOUND");
      if (d.revoked_at) throw new AppError("INVALID_STATE");
      await ctx.tx.delegations.update({ where: { id }, data: { revoked_at: ctx.services.now() } });
      await audit(ctx, { action: "delegation.revoke", targetType: "delegation", targetId: id });
      return { body: { ok: true } };
    },
  }),
];
