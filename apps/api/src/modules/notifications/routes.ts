// Notices (the bell in the top bar): the person's own notices, newest first, with the
// unread count. Any staff member may read their own; parents and students have none.
import { z } from "zod";
import { route, type RouteDef } from "../../http/registry.js";
import { idParam } from "../../http/params.js";
import { AppError } from "../../http/errors.js";

export const notificationRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/notices",
    feature: "core",
    permission: "dashboard.read",
    query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }).strict(),
    summary: "My notices, newest first, with the unread count",
    handler: async (ctx, { query }) => {
      const where = { school_id: ctx.school!.id, user_id: ctx.user!.id };
      const [rows, unread] = await Promise.all([
        ctx.tx.notices.findMany({
          where,
          orderBy: { created_at: "desc" },
          take: query.limit,
        }),
        ctx.tx.notices.count({ where: { ...where, read_at: null } }),
      ]);
      return {
        body: {
          unread,
          data: rows.map((n) => ({
            id: n.id,
            kind: n.kind,
            title: n.title,
            body: n.body,
            link: n.link,
            read: n.read_at !== null,
            at: n.created_at,
          })),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/notices/:id/read",
    feature: "core",
    permission: "dashboard.read",
    summary: "Mark one of my notices as read",
    handler: async (ctx, { params }) => {
      const n = await ctx.tx.notices.findFirst({
        where: { id: idParam(params), school_id: ctx.school!.id, user_id: ctx.user!.id },
      });
      if (!n) throw new AppError("NOT_FOUND");
      if (!n.read_at)
        await ctx.tx.notices.update({
          where: { id: n.id },
          data: { read_at: ctx.services.now() },
        });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/notices/read-all",
    feature: "core",
    permission: "dashboard.read",
    summary: "Mark all my notices as read",
    handler: async (ctx) => {
      await ctx.tx.notices.updateMany({
        where: { school_id: ctx.school!.id, user_id: ctx.user!.id, read_at: null },
        data: { read_at: ctx.services.now() },
      });
      return { body: { ok: true } };
    },
  }),
];
