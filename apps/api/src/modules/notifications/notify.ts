// In-app notices (the bell in the top bar). Producers call notify() inside the same
// transaction as the change, so a notice never exists without its event. One row per
// person; read state is theirs alone. Rows are never deleted.
import { uuidv7, type Permission } from "@educore/shared";
import type { Tx } from "@educore/db";
import type { RequestCtx } from "../../http/registry.js";

export interface NoticeInput {
  /** Stable kind for screens and filters, e.g. "gradesheet.returned". */
  kind: string;
  title: string;
  body?: string | null;
  /** In-app path the notice opens, e.g. "/gradesheets/<id>". */
  link?: string | null;
}

const MAX_RECIPIENTS = 200;

/** Writes one notice row per person. Empty list writes nothing. */
export async function notify(
  tx: Tx,
  schoolId: string,
  userIds: readonly string[],
  n: NoticeInput,
  createdBy: string | null = null,
): Promise<void> {
  const ids = [...new Set(userIds)].slice(0, MAX_RECIPIENTS);
  if (ids.length === 0) return;
  await tx.notices.createMany({
    data: ids.map((user_id) => ({
      id: uuidv7(),
      school_id: schoolId,
      user_id,
      kind: n.kind,
      title: n.title.slice(0, 200),
      body: n.body?.slice(0, 500) ?? null,
      link: n.link ?? null,
      created_by: createdBy,
    })),
  });
}

/** Convenience for school routes: the request transaction and school are already set. */
export async function notifyUsers(
  ctx: RequestCtx,
  userIds: readonly string[],
  n: NoticeInput,
): Promise<void> {
  if (!ctx.school) return;
  await notify(ctx.tx, ctx.school.id, userIds, n, ctx.user?.id ?? null);
}

/**
 * Notifies every active member whose role grants `permission` (delegations not counted —
 * they are temporary and the holder still sees the item in the normal screens).
 */
export async function notifyPermission(
  ctx: RequestCtx,
  permission: Permission,
  n: NoticeInput,
  excludeUserId?: string,
): Promise<void> {
  if (!ctx.school) return;
  const userIds = await permissionHolders(ctx.tx, permission, excludeUserId);
  await notifyUsers(ctx, userIds, n);
}

/** Active user ids whose role grants `permission` (delegations not counted). */
export async function permissionHolders(
  tx: Tx,
  permission: Permission,
  excludeUserId?: string,
): Promise<string[]> {
  const roles = await tx.rolePermissions.findMany({
    where: { permission },
    select: { role_id: true },
  });
  if (roles.length === 0) return [];
  const members = await tx.membershipRoles.findMany({
    where: { role_id: { in: roles.map((r) => r.role_id) } },
    select: { membership_id: true },
  });
  const users = await tx.schoolMemberships.findMany({
    where: {
      id: { in: [...new Set(members.map((m) => m.membership_id))] },
      status: "active",
      ...(excludeUserId ? { user_id: { not: excludeUserId } } : {}),
    },
    select: { user_id: true },
  });
  return users.map((u) => u.user_id);
}
