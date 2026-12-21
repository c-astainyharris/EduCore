// Staff and roles (spec 5, 6.2: STF-01..07; SOD-04..06; D46, D47, D50).
import {
  BUILTIN_ROLES,
  canAssignRole,
  checkGrant,
  hasPermission,
  PERMISSION_META,
  PERMISSIONS,
  assignRolesSchema,
  roleLabelSchema,
  schoolRoleSchema,
  uuidv7,
  type GrantSource,
  type Permission,
  type PermissionScope,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { delegationRoutes } from "./delegations.js";

const MAX_SCHOOL_ROLES = 30;

export async function roleGrants(ctx: RequestCtx, roleIds: string[]) {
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
            label: labels.find((l) => l.role_id === r.id)?.label ?? null,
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
                isYou: m.user_id === ctx.user!.id,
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
        const check = canAssignRole(ctx.perms, { grants: w.grants, code: w.role.code }, isOwner);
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
  route({
    method: "patch",
    path: "/roles/:id",
    feature: "custom_roles",
    permission: "role.manage",
    body: schoolRoleSchema,
    summary: "Change a school role (STF-04)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const role = await ctx.tx.roles.findFirst({
        where: { id, kind: "school", school_id: ctx.school!.id, archived_at: null },
      });
      if (!role) throw new AppError("NOT_FOUND");
      const wanted = [...new Set(body.permissions)] as Permission[];
      const grant = checkGrant(ctx.perms, wanted);
      if (!grant.ok)
        throw new AppError("ROLE_ESCALATION", {
          details: { permission: grant.permission, reason: grant.reason },
        });
      const before = await ctx.tx.rolePermissions.findMany({ where: { role_id: id } });
      await ctx.tx.rolePermissions.deleteMany({ where: { role_id: id } });
      await ctx.tx.rolePermissions.createMany({
        data: wanted.map((p) => ({
          id: uuidv7(),
          school_id: ctx.school!.id,
          role_id: id,
          permission: p,
          scope: "all",
        })),
      });
      await ctx.tx.roles.update({
        where: { id },
        data: { name: body.name, description: body.description ?? null },
      });
      await audit(ctx, {
        action: "role.update",
        targetType: "role",
        targetId: id,
        diff: {
          before: {
            name: role.name,
            permissions: before.map((p) => p.permission),
          },
          after: { name: body.name, permissions: wanted },
        },
      });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/roles/:id/archive",
    feature: "custom_roles",
    permission: "role.manage",
    summary: "Archive a school role no one holds (5.1)",
    handler: async (ctx, { params }) => {
      const id = idParam(params);
      const role = await ctx.tx.roles.findFirst({
        where: { id, kind: "school", school_id: ctx.school!.id, archived_at: null },
      });
      if (!role) throw new AppError("NOT_FOUND");
      const inUse = await ctx.tx.membershipRoles.count({ where: { role_id: id } });
      if (inUse > 0) throw new AppError("ROLE_IN_USE");
      await ctx.tx.roles.update({ where: { id }, data: { archived_at: ctx.services.now() } });
      await audit(ctx, { action: "role.archive", targetType: "role", targetId: id });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "put",
    path: "/roles/:id/label",
    feature: "core",
    permission: "school.settings.manage",
    body: roleLabelSchema,
    summary: "Change a role's display label (D47)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const role = await ctx.tx.roles.findFirst({ where: { id, archived_at: null } });
      if (!role || (role.kind !== "builtin" && role.kind !== "school")) throw new AppError("NOT_FOUND");
      await ctx.tx.schoolRoleLabels.upsert({
        where: { school_id_role_id: { school_id: ctx.school!.id, role_id: id } },
        create: {
          id: uuidv7(),
          school_id: ctx.school!.id,
          role_id: id,
          label: body.label,
          created_by: ctx.user!.id,
        },
        update: { label: body.label },
      });
      await audit(ctx, {
        action: "role.label",
        targetType: "role",
        targetId: id,
        diff: { label: body.label },
      });
      return { body: { ok: true } };
    },
  }),
  ...delegationRoutes,
];

export function holds(ctx: RequestCtx, p: Permission) {
  return hasPermission(ctx.perms, p);
}
