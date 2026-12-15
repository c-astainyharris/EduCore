// Single-approver mode (D39, 5.4): self-approval is allowed only when the school has turned
// the mode on AND no other active member holds the needed permission at that moment.
import type { Tx } from "@educore/db";
import type { Permission } from "@educore/shared";

export async function otherApproverExists(
  tx: Tx,
  permission: Permission,
  excludeUserId: string,
  today: Date,
): Promise<boolean> {
  const rolesWith = await tx.rolePermissions.findMany({ where: { permission }, select: { role_id: true } });
  const viaRole = await tx.membershipRoles.findMany({
    where: { role_id: { in: rolesWith.map((r) => r.role_id) } },
    select: { membership_id: true },
  });
  const viaDelegation = await tx.delegations.findMany({
    where: {
      scope: { has: permission },
      revoked_at: null,
      starts_on: { lte: today },
      ends_on: { gte: today },
    },
    select: { to_membership_id: true },
  });
  const ids = [
    ...new Set([...viaRole.map((m) => m.membership_id), ...viaDelegation.map((d) => d.to_membership_id)]),
  ];
  const others = await tx.schoolMemberships.count({
    where: { id: { in: ids }, status: "active", user_id: { not: excludeUserId } },
  });
  return others > 0;
}

/** Returns whether this approval is a self-approval that single-approver mode allows; throws otherwise. */
export async function selfApprovalAllowed(
  tx: Tx,
  settings: Record<string, unknown>,
  permission: Permission,
  userId: string,
  today: Date,
): Promise<boolean> {
  if (settings.single_approver_mode !== true) return false;
  return !(await otherApproverExists(tx, permission, userId, today));
}
