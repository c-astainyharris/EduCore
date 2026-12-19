import { route, type RouteDef } from "../../http/registry.js";

export const healthRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/healthz",
    feature: "public",
    permission: "public",
    anyHost: true,
    summary: "Liveness",
    handler: async () => ({ body: { ok: true } }),
  }),
  route({
    method: "get",
    path: "/readyz",
    feature: "public",
    permission: "public",
    anyHost: true,
    summary: "Readiness: database reachable",
    handler: async (ctx) => {
      await ctx.tx.$queryRaw`SELECT 1`;
      return { body: { ok: true } };
    },
  }),
];
