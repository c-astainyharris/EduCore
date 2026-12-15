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
        from: z.string().date().optional(),
        to: z.string().date().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      })
      .strict(),
    summary: "Activity log with filters (AUD-04)",
    handler: async (ctx, { query }) => {
      const rows = await ctx.tx.auditLogs.findMany({
        where: {
          ...(query.action ? { action: { startsWith: query.action } } : {}),
          ...(query.userId ? { actor_user_id: query.userId } : {}),
          ...(query.from || query.to
            ? {
                created_at: {
                  ...(query.from ? { gte: new Date(query.from) } : {}),
                  ...(query.to ? { lte: new Date(`${query.to}T23:59:59Z`) } : {}),
                },
              }
            : {}),
        },
        orderBy: { created_at: "desc" },
        take: query.limit,
      });
      return {
        body: {
          data: rows.map((r) => ({
            id: r.id,
            at: r.created_at,
            actorUserId: r.actor_user_id,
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
