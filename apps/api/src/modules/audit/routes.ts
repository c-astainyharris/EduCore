// Activity log viewer (AUD-04): owner and principal only; filter by date, user, action.
import { z } from "zod";
import { uuid } from "@educore/shared";
import { route, type RouteDef } from "../../http/registry.js";

export const auditRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/audit-logs",
    feature: "core",
    permission: "audit.read",
    query: z
      .object({
        action: z.string().max(60).optional(),
        userId: uuid.optional(),
        targetType: z.string().max(60).optional(),
        targetId: z.string().max(80).optional(),
        q: z.string().trim().min(1).max(80).optional(),
        from: z.string().date().optional(),
        to: z.string().date().optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(10).max(100).default(25),
      })
      .strict(),
    summary: "Paginated activity log with server-side filters (AUD-04)",
    handler: async (ctx, { query }) => {
      const where = {
        ...(query.action ? { action: { startsWith: query.action } } : {}),
        ...(query.userId ? { actor_user_id: query.userId } : {}),
        ...(query.targetType ? { target_type: query.targetType } : {}),
        ...(query.targetId ? { target_id: { contains: query.targetId } } : {}),
        ...(query.q
          ? {
              OR: [
                { action: { contains: query.q, mode: "insensitive" as const } },
                { target_type: { contains: query.q, mode: "insensitive" as const } },
                { target_id: { contains: query.q, mode: "insensitive" as const } },
              ],
            }
          : {}),
        ...(query.from || query.to
          ? {
              created_at: {
                ...(query.from ? { gte: new Date(`${query.from}T00:00:00Z`) } : {}),
                ...(query.to ? { lte: new Date(`${query.to}T23:59:59Z`) } : {}),
              },
            }
          : {}),
      };
      const [total, rows] = await Promise.all([
        ctx.tx.auditLogs.count({ where }),
        ctx.tx.auditLogs.findMany({
          where,
          orderBy: [{ created_at: "desc" }, { id: "desc" }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
      ]);
      const actorIds = [...new Set(rows.map((r) => r.actor_user_id).filter((id): id is string => !!id))];
      const users = actorIds.length
        ? await ctx.tx.users.findMany({ where: { id: { in: actorIds } }, select: { id: true, full_name: true, phone: true } })
        : [];
      const usersById = new Map(users.map((u) => [u.id, u]));
      const pages = Math.max(1, Math.ceil(total / query.limit));
      return {
        body: {
          page: query.page,
          pages,
          total,
          limit: query.limit,
          data: rows.map((r) => ({
            id: r.id,
            at: r.created_at,
            actorUserId: r.actor_user_id,
            actorName: r.actor_user_id ? usersById.get(r.actor_user_id)?.full_name ?? null : null,
            action: r.action,
            targetType: r.target_type,
            targetId: r.target_id,
            reason: r.reason,
            selfApproved: r.self_approved,
          })),
        },
      };
    },
  }),
];
