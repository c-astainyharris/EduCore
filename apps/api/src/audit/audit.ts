// Audit entries (AUD-01, AUD-02), written in the same transaction as the change.
// Never contains passwords, MFA secrets, session IDs or full documents.
import { uuidv7 } from "@educore/shared";
import type { RequestCtx } from "../http/registry.js";

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId?: string | null;
  reason?: string | null;
  diff?: Record<string, unknown> | null;
  selfApproved?: boolean;
}

export async function audit(ctx: RequestCtx, entry: AuditEntry, schoolId = ctx.school?.id): Promise<void> {
  if (!schoolId) return;
  await ctx.tx.auditLogs.create({
    data: {
      id: uuidv7(),
      school_id: schoolId,
      actor_user_id: ctx.user?.id ?? null,
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId ?? null,
      reason: entry.reason ?? null,
      diff: (entry.diff ?? undefined) as object | undefined,
      ip: ctx.ip,
      user_agent: ctx.userAgent.slice(0, 300),
      request_id: ctx.requestId,
      self_approved: entry.selfApproved ?? false,
      // PLAT-05: everything done under support access carries the grant.
      support_grant_id: ctx.supportGrantId ?? null,
    },
  });
}
