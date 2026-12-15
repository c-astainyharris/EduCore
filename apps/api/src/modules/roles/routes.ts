// Staff and roles (spec 5, 6.2: STF-01..07; SOD-04..06; D46, D47, D50).
import {
  BUILTIN_ROLES,
  canAssignRole,
  checkGrant,
  hasPermission,
  PERMISSION_META,
  PERMISSIONS,
  assignRolesSchema,
  schoolRoleSchema,
  uuidv7,
  type GrantSource,
  type Permission,
  type PermissionScope,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { planned, route, type RequestCtx, type RouteDef } from "../../http/registry.js";

const MAX_SCHOOL_ROLES = 30;

async function roleGrants(ctx: RequestCtx, roleIds: string[]) {
  const roles = await ctx.tx.roles.findMany({ where: { id: { in: roleIds } } });
  const perms = await ctx.tx.rolePermissions.findMany({ where: { role_id: { in: roleIds } } });
  return roles.map((r) => ({
    role: r,
    grants: Object.fromEntries(
      perms.filter((p) => p.role_id === r.id).map((p) => [p.permission, p.scope as PermissionScope]),
    ) as GrantSource["grants"],
  }));
}

export const rolesRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/permissions",
    feature: "core",
    permission: "user.manage",
    summary: "The closed permission list with plain-word labels for the role checklist (D50)",
    handler: async () => ({
      body: {
        data: PERMISSIONS.filter((p) => PERMISSION_META[p].schoolRoleAllowed).map((p) => ({
          code: p,
          word: PERMISSION_META[p].word,
          feature: PERMISSION_META[p].feature,
        })),
      },
    }),
  }),
  route({
    method: "get",
    path: "/roles",
    feature: "core",
    permission: "user.manage",
    summary: "System, built-in and school roles with their permissions",
    handler: async (ctx) => {
      const roles = await ctx.tx.roles.findMany({
        where: { archived_at: null },
        orderBy: [{ kind: "asc" }, { name: "asc" }],
      });
      const perms = await ctx.tx.rolePermissions.findMany({
        where: { role_id: { in: roles.map((r) => r.id) } },
      });
      const labels = await ctx.tx.schoolRoleLabels.findMany();
      return {
        body: {
          data: roles.map((r) => ({
            id: r.id,
            code: r.code,
            kind: r.kind,
            name: labels.find((l) => l.role_id === r.id)?.label ?? r.name,
            description: r.description,
            permissions: perms
              .filter((p) => p.role_id === r.id)
              .map((p) => ({ code: p.permission, scope: p.scope })),
          })),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/roles",
    feature: "custom_roles",
    permission: "role.manage",
    body: schoolRoleSchema,
    summary: "Make a school role from the permission checklist (STF-04, SOD-06)",
    handler: async (ctx, { body }) => {
      const wanted = [...new Set(body.permissions)] as Permission[];
      const grant = checkGrant(ctx.perms, wanted);
      if (!grant.ok)
        throw new AppError("ROLE_ESCALATION", {
          details: { permission: grant.permission, reason: grant.reason },
        });
      const count = await ctx.tx.roles.count({ where: { kind: "school", archived_at: null } });
      if (count >= MAX_SCHOOL_ROLES) throw new AppError("INVALID_STATE");
      const id = uuidv7();
      await ctx.tx.roles.create({
        data: {
          id,
          school_id: ctx.school!.id,
          kind: "school",
          name: body.name,
          description: body.description ?? null,
          created_by: ctx.user!.id,
        },
      });
      await ctx.tx.rolePermissions.createMany({
        data: wanted.map((p) => ({
          id: uuidv7(),
          school_id: ctx.school!.id,
          role_id: id,
          permission: p,
          scope: "all",
        })),
      });
      await audit(ctx, {
        action: "role.create",
        targetType: "role",
        targetId: id,
        diff: { name: body.name, permissions: wanted },
      });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "get",
    path: "/staff",
    feature: "core",
    permission: "user.manage",
    summary: "Staff with their roles (STF-05)",
    handler: async (ctx) => {
      const members = await ctx.tx.schoolMemberships.findMany({
        where: { school_id: ctx.school!.id },
        orderBy: { display_name: "asc" },
      });
      const mr = await ctx.tx.membershipRoles.findMany({
        where: { membership_id: { in: members.map((m) => m.id) } },
      });
      const roles = await ctx.tx.roles.findMany({
        where: { id: { in: [...new Set(mr.map((x) => x.role_id))] } },
      });
      const portalOnly = (ids: string[]) =>
        ids.length > 0 &&
        ids.every((id) => ["parent", "student"].includes(roles.find((r) => r.id === id)?.code ?? ""));
      return {
        body: {
          data: members
            .map((m) => {
              const ids = mr.filter((x) => x.membership_id === m.id).map((x) => x.role_id);
              return {
                membershipId: m.id,
                name: m.display_name,
                status: m.status,
                roles: ids.map((id) => {
                  const r = roles.find((x) => x.id === id);
                  return { id, code: r?.code ?? null, name: r?.name ?? "" };
                }),
                portalOnly: portalOnly(ids),
              };
            })
            .filter((m) => !m.portalOnly),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/staff/:id/roles",
    feature: "core",
    permission: "user.manage",
    body: assignRolesSchema,
    summary: "Set a staff member's roles; any combination is allowed (STF-03, SOD-04..06)",
    handler: async (ctx, { params, body }) => {
      const membershipId = idParam(params);
      if (membershipId === ctx.membership!.id)
        throw new AppError("FORBIDDEN", { details: { rule: "SOD-05" } });
      const target = await ctx.tx.schoolMemberships.findFirst({
        where: { id: membershipId, school_id: ctx.school!.id },
      });
      if (!target) throw new AppError("NOT_FOUND");
      const wanted = await roleGrants(ctx, body.roleIds);
      if (wanted.length !== new Set(body.roleIds).size) throw new AppError("NOT_FOUND");
      const isOwner = ctx.membership!.roleCodes.includes("owner");
      for (const w of wanted) {
        if (w.role.code === "student" || w.role.code === "parent") throw new AppError("INVALID_STATE");
        const check = canAssignRole(ctx.perms, { grants: w.grants }, isOwner);
        if (!check.ok)
          throw new AppError("ROLE_ESCALATION", {
            details: { role: w.role.name, permission: check.permission },
          });
      }
      const current = await ctx.tx.membershipRoles.findMany({ where: { membership_id: membershipId } });
      const ownerRole = BUILTIN_ROLES.find((r) => r.code === "owner");
      const ownerRoleRow = await ctx.tx.roles.findFirst({ where: { code: "owner", school_id: null } });
      const losingOwner =
        ownerRoleRow &&
        current.some((c) => c.role_id === ownerRoleRow.id) &&
        !body.roleIds.includes(ownerRoleRow.id);
      if (losingOwner) {
        // SOD-04: never remove the last active owner.
        const owners = await ctx.tx.membershipRoles.count({ where: { role_id: ownerRoleRow!.id } });
        if (owners <= 1) throw new AppError("INVALID_STATE", { details: { rule: "SOD-04" } });
        if (!isOwner) throw new AppError("ROLE_ESCALATION");
      }
      void ownerRole;
      await ctx.tx.membershipRoles.deleteMany({
        where: { membership_id: membershipId, role_id: { notIn: body.roleIds } },
      });
      for (const roleId of body.roleIds) {
        if (!current.some((c) => c.role_id === roleId)) {
          await ctx.tx.membershipRoles.create({
            data: { id: uuidv7(), school_id: ctx.school!.id, membership_id: membershipId, role_id: roleId },
          });
        }
      }
      // AUTH-09: the person's live sessions must pick up the change; revoke them.
      await ctx.services.db.sessions.updateMany({
        where: { user_id: target.user_id, revoked_at: null },
        data: { revoked_at: ctx.services.now() },
      });
      await audit(ctx, {
        action: "membership.roles",
        targetType: "membership",
        targetId: membershipId,
        diff: { before: current.map((c) => c.role_id), after: body.roleIds },
      });
      return { body: { ok: true } };
    },
  }),
  planned("post", "/staff", "core", "user.manage", "Add a staff member by phone (STF-01, STF-02)"),
  planned("patch", "/staff/:id", "core", "user.manage", "Change a staff member's name"),
  planned(
    "post",
    "/staff/:id/disable",
    "core",
    "user.manage",
    "Disable a staff member and revoke sessions (STF-07)",
  ),
  planned(
    "post",
    "/staff/:id/reset-code",
    "core",
    "user.manage",
    "Issue a one-time password reset code (AUTH-07)",
  ),
  planned("patch", "/roles/:id", "custom_roles", "role.manage", "Change a school role (STF-04)"),
  planned("post", "/roles/:id/archive", "custom_roles", "role.manage", "Archive a school role (5.1)"),
  planned("put", "/roles/:id/label", "core", "school.settings.manage", "Change a role's display label (D47)"),
  planned("get", "/delegations", "core", "user.manage", "List delegations (5.5)"),
  planned(
    "post",
    "/delegations",
    "core",
    { anyOf: ["grades.release", "correction.approve"] },
    "Give approval power for up to 90 days (5.5)",
  ),
  planned("post", "/delegations/:id/revoke", "core", "user.manage", "End a delegation now"),
];

export function holds(ctx: RequestCtx, p: Permission) {
  return hasPermission(ctx.perms, p);
}
