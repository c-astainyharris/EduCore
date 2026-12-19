// Route registry (spec 4.2, 15). Every route declares one feature code and one
// permission; T12 fails the build if any route lacks either. Routes contain no business
// logic: parse, check feature, authorise, call the service, map the result.
import type { z, ZodTypeAny } from "zod";
import type { Tx } from "@educore/db";
import type { FeatureMap, Permission, PermissionSet, RouteFeature } from "@educore/shared";
import type { SessionRow } from "../security/sessions.js";
import type { Services } from "../services.js";
import type { Site } from "./site.js";

export type RoutePermission =
  | Permission
  | { anyOf: Permission[] }
  | "public" // no session (sign-in, health)
  | "signed_in" // any live session, no school needed
  | "super_admin"; // EduCore team only

export interface SchoolInfo {
  id: string;
  code: string;
  name: string;
  status: string;
  settings: Record<string, unknown>;
}

export interface RequestCtx {
  requestId: string;
  /** The site found from the Host header (D72). Chooses a sign-in page; never grants access. */
  site: Site;
  ip: string;
  userAgent: string;
  session: SessionRow | null;
  user: { id: string; fullName: string; isSuperAdmin: boolean } | null;
  /** Set for school routes after pipeline step 3. */
  membership: { id: string; schoolId: string; roleCodes: string[]; roleIds: string[] } | null;
  school: SchoolInfo | null;
  perms: PermissionSet;
  features: FeatureMap;
  /** Set when a super-admin reads this school under support access (PLAT-05; D71). */
  supportGrantId?: string | null;
  /** "parent" or "student" when the membership holds only portal roles. */
  portalRole: "parent" | "student" | null;
  /** The request transaction (tenant context already set). */
  tx: Tx;
  services: Services;
  idempotencyKey: string | null;
  /** Set a cookie or clear it (auth routes only). */
  setSessionCookie: (token: string | null) => void;
}

export interface RouteResult {
  status?: number;
  body: unknown;
  /** A file download instead of JSON. Never cached; the name is cleaned before sending. */
  file?: { data: Buffer; contentType: string; filename: string; inline?: boolean; cacheSeconds?: number };
}

export interface RouteDef<B extends ZodTypeAny = ZodTypeAny, Q extends ZodTypeAny = ZodTypeAny> {
  method: "get" | "post" | "put" | "patch" | "delete";
  path: string;
  feature: RouteFeature;
  permission: RoutePermission;
  body?: B;
  query?: Q;
  /** Answers on any host, even an unknown one (health checks, the site lookup itself; D72). */
  anyHost?: boolean;
  /** Requires the Idempotency-Key header (15.1). */
  idempotent?: boolean;
  /** Routes still to be built answer 501 NOT_IMPLEMENTED after every access check. */
  implemented?: boolean;
  /** Short description for the generated route list (docs/api-design.md). */
  summary: string;
  handler?: (
    ctx: RequestCtx,
    input: {
      body: B extends ZodTypeAny ? z.infer<B> : undefined;
      query: Q extends ZodTypeAny ? z.infer<Q> : undefined;
      params: Record<string, string>;
    },
  ) => Promise<RouteResult>;
}

export function route<B extends ZodTypeAny = ZodTypeAny, Q extends ZodTypeAny = ZodTypeAny>(
  def: RouteDef<B, Q>,
): RouteDef {
  return def as unknown as RouteDef;
}

/** A route still to be built: full access checks, then 501. Kept in the registry so T12 covers it. */
export function planned(
  method: RouteDef["method"],
  path: string,
  feature: RouteFeature,
  permission: RoutePermission,
  summary: string,
): RouteDef {
  return { method, path, feature, permission, summary, implemented: false };
}

export const isWrite = (method: RouteDef["method"]) => method !== "get";
