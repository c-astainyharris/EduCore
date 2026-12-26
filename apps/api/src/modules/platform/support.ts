// Support access (PLAT-04, PLAT-05, D30; D71).
// 1. A super-admin asks a school for access, with a reason and a number of hours (1 to 72).
// 2. The school's owner (permission support.grant) allows it, or says no. The owner can end it
//    at any time; it ends by itself when the hours run out.
// 3. While it is allowed, the super-admin can "open" the school: the session then carries the
//    grant, and the pipeline lets that session read the school's pages only. Every request is
//    written to the school's activity log with the grant's ID.
import { z } from "zod";
import { setContext } from "@educore/db";
import { uuidv7 } from "@educore/shared";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { audit } from "../../audit/audit.js";
import { notify, permissionHolders } from "../notifications/notify.js";
import { platformAudit, schoolAudit } from "./admin.js";

type GrantRow = {
  id: string;
  school_id: string;
  admin_user_id: string;
  reason: string;
  approved_by: string | null;
  starts_at: Date | null;
  expires_at: Date | null;
  revoked_at: Date | null;
  hours: number | null;
  created_at: Date;
};

export type GrantStatus = "pending" | "active" | "expired" | "ended" | "declined";

export function grantStatus(g: GrantRow, now: Date): GrantStatus {
  if (g.revoked_at) return g.approved_by ? "ended" : "declined";
  if (!g.approved_by) return "pending";
  if (g.starts_at && g.expires_at && g.starts_at <= now && now < g.expires_at) return "active";
  return "expired";
}

/** True when this grant lets `userId` read `schoolId` right now (the pipeline's check). */
export function grantIsUsable(
  g: GrantRow | null,
  userId: string,
  schoolId: string | null,
  now: Date,
): boolean {
  return !!g && g.admin_user_id === userId && g.school_id === schoolId && grantStatus(g, now) === "active";
}

async function names(ctx: RequestCtx, ids: (string | null)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const users = await ctx.tx.users.findMany({
    where: { id: { in: list } },
    select: { id: true, full_name: true },
  });
  return new Map(users.map((u) => [u.id, u.full_name]));
}

function view(g: GrantRow, now: Date, who: Map<string, string>, schoolName?: string) {
  return {
    id: g.id,
    schoolId: g.school_id,
    schoolName: schoolName ?? null,
    requestedBy: who.get(g.admin_user_id) ?? null,
    reason: g.reason,
    hours: g.hours,
    status: grantStatus(g, now),
    requestedAt: g.created_at.toISOString(),
    approvedBy: g.approved_by ? (who.get(g.approved_by) ?? null) : null,
    startsAt: g.starts_at?.toISOString() ?? null,
    expiresAt: g.expires_at?.toISOString() ?? null,
  };
}

/** Clears the grant from every session using it, so ended access stops at once. */
async function closeSessions(ctx: RequestCtx, grantId: string) {
  await ctx.tx.sessions.updateMany({
    where: { support_grant_id: grantId },
    data: { support_grant_id: null, active_school_id: null },
  });
}

export const platformSupportRoutes: RouteDef[] = [
  route({
    method: "post",
    path: "/platform/support-grants",
    feature: "platform",
    permission: "super_admin",
    body: z
      .object({
        schoolId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
        hours: z.number().int().min(1).max(72),
      })
      .strict(),
    summary: "Ask a school's owner for read-only support access, 1 to 72 hours, with a reason (PLAT-04)",
    handler: async (ctx, { body }) => {
      const s = await ctx.tx.schools.findUnique({ where: { id: body.schoolId } });
      if (!s) throw new AppError("NOT_FOUND");
      const id = uuidv7();
      await ctx.tx.supportGrants.create({
        data: {
          id,
          school_id: s.id,
          admin_user_id: ctx.user!.id,
          reason: body.reason,
          hours: body.hours,
          created_by: ctx.user!.id,
        },
      });
      await platformAudit(ctx, "support.request", s.id, id, body.reason, { hours: body.hours });
      await schoolAudit(ctx, s.id, {
        action: "support.request",
        targetType: "support_grant",
        targetId: id,
        reason: body.reason,
      });
      // Tell the people who can allow it (PLAT-04). Platform routes have no school
      // context, so set it for this write like schoolAudit does.
      await setContext(ctx.tx, { schoolId: s.id });
      const holders = await permissionHolders(ctx.tx, "support.grant");
      await notify(
        ctx.tx,
        s.id,
        holders,
        {
          kind: "support.requested",
          title: `Support access requested for ${body.hours} hour${body.hours === 1 ? "" : "s"}`,
          body: body.reason,
          link: "/support-access",
        },
        ctx.user!.id,
      );
      await setContext(ctx.tx, { schoolId: null });
      return { status: 201, body: { id, status: "pending" } };
    },
  }),
  route({
    method: "get",
    path: "/platform/support-grants",
    feature: "platform",
    permission: "super_admin",
    summary: "Support requests and grants across schools, newest first (PLAT-04)",
    handler: async (ctx) => {
      const rows = (await ctx.tx.supportGrants.findMany({
        orderBy: { created_at: "desc" },
        take: 200,
      })) as GrantRow[];
      const schools = await ctx.tx.schools.findMany({
        where: { id: { in: rows.map((r) => r.school_id) } },
        select: { id: true, name: true },
      });
      const who = await names(
        ctx,
        rows.flatMap((r) => [r.admin_user_id, r.approved_by]),
      );
      const now = ctx.services.now();
      return {
        body: {
          data: rows.map((r) => view(r, now, who, schools.find((x) => x.id === r.school_id)?.name)),
          current: ctx.session!.support_grant_id ?? null,
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/platform/support-grants/:id/enter",
    feature: "platform",
    permission: "super_admin",
    summary: "Open the school under an allowed grant: read-only, every request audited (PLAT-04, PLAT-05)",
    handler: async (ctx, { params }) => {
      const g = (await ctx.tx.supportGrants.findUnique({
        where: { id: idParam(params) },
      })) as GrantRow | null;
      // Only the person who asked can use a grant; others get the same answer as no grant.
      if (!g || g.admin_user_id !== ctx.user!.id) throw new AppError("NOT_FOUND");
      if (grantStatus(g, ctx.services.now()) !== "active")
        throw new AppError("INVALID_STATE", { details: { reason: "not_allowed_now" } });
      await ctx.tx.sessions.update({
        where: { id: ctx.session!.id },
        data: { active_school_id: g.school_id, support_grant_id: g.id },
      });
      await platformAudit(ctx, "support.enter", g.school_id, g.id, null);
      await schoolAudit(ctx, g.school_id, {
        action: "support.enter",
        targetType: "support_grant",
        targetId: g.id,
        supportGrantId: g.id,
      });
      return { body: { schoolId: g.school_id, expiresAt: g.expires_at!.toISOString() } };
    },
  }),
  route({
    method: "post",
    path: "/platform/support-grants/leave",
    feature: "platform",
    permission: "super_admin",
    summary: "Leave the school opened under support access",
    handler: async (ctx) => {
      const grantId = ctx.session!.support_grant_id;
      await ctx.tx.sessions.update({
        where: { id: ctx.session!.id },
        data: { active_school_id: null, support_grant_id: null },
      });
      if (grantId) await platformAudit(ctx, "support.leave", null, grantId, null);
      return { body: { ok: true } };
    },
  }),
];

const findForSchool = async (ctx: RequestCtx, id: string) => {
  // support_grants is platform data (no row-level security): always filter by this school.
  const g = (await ctx.tx.supportGrants.findFirst({
    where: { id, school_id: ctx.school!.id },
  })) as GrantRow | null;
  if (!g) throw new AppError("NOT_FOUND");
  return g;
};

export const schoolSupportRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/support-grants",
    feature: "core",
    permission: "support.grant",
    summary: "The EduCore team's support requests for this school (PLAT-04)",
    handler: async (ctx) => {
      const rows = (await ctx.tx.supportGrants.findMany({
        where: { school_id: ctx.school!.id },
        orderBy: { created_at: "desc" },
        take: 100,
      })) as GrantRow[];
      const who = await names(
        ctx,
        rows.flatMap((r) => [r.admin_user_id, r.approved_by]),
      );
      const now = ctx.services.now();
      return { body: { data: rows.map((r) => view(r, now, who)) } };
    },
  }),
  route({
    method: "post",
    path: "/support-grants/:id/approve",
    feature: "core",
    permission: "support.grant",
    body: z.object({ hours: z.number().int().min(1).max(72) }).strict(),
    summary: "Allow read-only support access for 1 to 72 hours, starting now (PLAT-04)",
    handler: async (ctx, { params, body }) => {
      const g = await findForSchool(ctx, idParam(params));
      if (grantStatus(g, ctx.services.now()) !== "pending") throw new AppError("INVALID_STATE");
      const now = ctx.services.now();
      const expires = new Date(now.getTime() + body.hours * 3600_000);
      await ctx.tx.supportGrants.update({
        where: { id: g.id },
        data: { approved_by: ctx.user!.id, starts_at: now, expires_at: expires, hours: body.hours },
      });
      await audit(ctx, {
        action: "support.approve",
        targetType: "support_grant",
        targetId: g.id,
        diff: { hours: body.hours },
      });
      return { body: { status: "active", expiresAt: expires.toISOString() } };
    },
  }),
  route({
    method: "post",
    path: "/support-grants/:id/end",
    feature: "core",
    permission: "support.grant",
    summary: "Say no to a request, or end allowed access at once (PLAT-04)",
    handler: async (ctx, { params }) => {
      const g = await findForSchool(ctx, idParam(params));
      const status = grantStatus(g, ctx.services.now());
      if (status !== "pending" && status !== "active") throw new AppError("INVALID_STATE");
      await ctx.tx.supportGrants.update({
        where: { id: g.id },
        data: { revoked_at: ctx.services.now(), revoked_by: ctx.user!.id },
      });
      await closeSessions(ctx, g.id);
      await audit(ctx, {
        action: status === "pending" ? "support.decline" : "support.end",
        targetType: "support_grant",
        targetId: g.id,
      });
      return { body: { status: status === "pending" ? "declined" : "ended" } };
    },
  }),
];
