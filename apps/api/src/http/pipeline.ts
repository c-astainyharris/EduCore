// The request pipeline (spec v4.2, 4.4). Every authenticated request passes these steps in
// order; a failure at any step ends the request and rolls back:
//  1 resolve session · 2 open transaction, set app.user_id · 3 load membership ·
//  4 set app.school_id · 5 school status + features · 6 permission · 7 validate ·
//  8 service (record checks, SOD) · 9 audit + jobs in the same transaction, commit.
// Before step 1, step 0 finds the site from the Host header (D72): unknown hosts stop here, and a
// session is only used on the address it was made on.
import { reportError } from "@educore/observability";
import type { Request, Response } from "express";
import type { ZodError, ZodTypeAny } from "zod";
import { setContext, TX_TIMEOUT_MS, classifyDbError, type Tx } from "@educore/db";
import {
  BUILTIN_ROLES,
  checkFeature,
  hasPermission,
  isFeatureCode,
  isPermission,
  isUuid,
  PERMISSION_META,
  PERMISSIONS,
  resolvePermissions,
  type FeatureMap,
  type FeatureState,
  type GrantSource,
  type Permission,
  type PermissionScope,
  type PermissionSet,
} from "@educore/shared";
import { AppError, errorBody } from "./errors.js";
import { isWrite, type RequestCtx, type RouteDef, type RouteResult, type SchoolInfo } from "./registry.js";
import type { Services } from "../services.js";
import type { SessionRow } from "../security/sessions.js";
import { safeEqual } from "../security/tokens.js";
import { hit } from "../security/rateLimit.js";
import { audit } from "../audit/audit.js";
import { grantIsUsable } from "../modules/platform/support.js";
import { hostHeader, siteSchoolId } from "./site.js";

export const SESSION_COOKIE = (secure: boolean) => (secure ? "__Host-sid" : "sid");
const MFA_PENDING_ALLOWED = new Set(["/auth/mfa", "/auth/mfa/enroll", "/auth/logout", "/auth/me"]);
const PORTAL_ROLE_CODES = new Set(["parent", "student"]);

export function createHandler(def: RouteDef, services: Services) {
  return async (req: Request, res: Response): Promise<void> => {
    const requestId = String(res.locals.requestId);
    try {
      const result = await run(def, services, req, res, requestId);
      if (result.status === 204) {
        res.status(204).end();
        return;
      }
      if (result.file) {
        const name = result.file.filename.replace(/[^A-Za-z0-9 ._-]/g, "_").slice(0, 120);
        res
          .status(result.status ?? 200)
          .set({
            "Content-Type": result.file.contentType,
            "Content-Disposition": `${result.file.inline ? "inline" : "attachment"}; filename="${name}"`,
            "Cache-Control": result.file.cacheSeconds
              ? `public, max-age=${result.file.cacheSeconds}`
              : "no-store",
          })
          .send(result.file.data);
        return;
      }
      res.status(result.status ?? 200).json(result.body);
    } catch (e) {
      sendError(e, res, requestId, services);
    }
  };
}

export function sendError(e: unknown, res: Response, requestId: string, services: Services): void {
  const err = toAppError(e);
  if (err.code === "INTERNAL") {
    services.log.error({ err: e, requestId }, "Unhandled error");
    // Scrubbed of personal details before it leaves the server (D70); request id only.
    reportError(err.cause ?? e, {
      requestId,
      route: res.req ? `${res.req.method} ${res.req.route?.path ?? ""}` : undefined,
    });
  }
  if (!res.headersSent) res.status(err.status).json(errorBody(err, requestId));
}

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  const db = classifyDbError(e);
  if (db) {
    switch (db.code) {
      case "UNIQUE_VIOLATION":
        if (db.constraint?.includes("payments_reference") || /external_reference/.test(db.text ?? ""))
          return new AppError("DUPLICATE_REFERENCE");
        if (db.constraint?.includes("schools_code") || /\(`?code`?\)/.test(db.text ?? ""))
          return new AppError("CODE_TAKEN");
        return new AppError("INVALID_STATE", { details: { constraint: db.constraint } });
      case "IMMUTABLE_RECORD":
      case "INVALID_STATE":
        return new AppError("INVALID_STATE");
      case "CHECK_VIOLATION":
        return new AppError("VALIDATION_FAILED");
      case "FK_VIOLATION":
      case "RLS_VIOLATION":
        return new AppError("NOT_FOUND");
      default:
        return new AppError(db.code);
    }
  }
  const msg = String((e as Error)?.message ?? "");
  if (/Transaction already closed|timeout/i.test(msg)) return new AppError("INTERNAL");
  return new AppError("INTERNAL", { cause: e });
}

async function run(
  def: RouteDef,
  services: Services,
  req: Request,
  res: Response,
  requestId: string,
): Promise<RouteResult> {
  const secure = services.env.COOKIE_SECURE === "true";
  const cookieName = SESSION_COOKIE(secure);
  const setSessionCookie = (token: string | null) => {
    if (token === null) res.clearCookie(cookieName, { path: "/", httpOnly: true, secure, sameSite: "lax" });
    else res.cookie(cookieName, token, { path: "/", httpOnly: true, secure, sameSite: "lax" });
  };
  // ---- Step 0: site, from the Host header only (D72) ----
  const site = await services.sites.resolve(hostHeader(req));
  if (site.kind === "unknown" && !def.anyHost) throw new AppError("SITE_NOT_FOUND");
  // EduCore team pages exist only on the platform address.
  if ((def.permission === "super_admin" || def.feature === "platform") && site.kind !== "platform")
    throw new AppError("NOT_FOUND");
  const base = {
    requestId,
    site,
    ip: req.ip ?? "",
    userAgent: String(req.headers["user-agent"] ?? ""),
    services,
    setSessionCookie,
    idempotencyKey: null as string | null,
    perms: new Map() as PermissionSet,
    features: {} as FeatureMap,
    portalRole: null,
    membership: null,
    school: null,
  };

  // ---- Public routes: no session; a transaction with no tenant context ----
  if (def.permission === "public") {
    const input = validate(def, req);
    return services.db.$transaction(
      async (tx) => {
        const ctx: RequestCtx = { ...base, session: null, user: null, tx };
        return invoke(def, ctx, input);
      },
      { timeout: TX_TIMEOUT_MS, maxWait: 5000 },
    );
  }

  // ---- Step 1: session ----
  const token = req.cookies?.[cookieName] as string | undefined;
  const session = await services.sessions.resolve(token);
  if (!session) throw new AppError(token ? "SESSION_EXPIRED" : "UNAUTHENTICATED");
  // A session is used only on the address it was made on (D72). Not ended: that address still works.
  if ((session.site_school_id ?? null) !== siteSchoolId(site)) throw new AppError("UNAUTHENTICATED");
  if (isWrite(def.method)) {
    const header = String(req.headers["x-csrf-token"] ?? "");
    if (!header || !safeEqual(header, session.csrf_token)) throw new AppError("CSRF_FAILED");
  }
  if (session.state === "mfa_pending" && !MFA_PENDING_ALLOWED.has(def.path))
    throw new AppError("MFA_REQUIRED");
  if ((await hit(services.db, `user:${session.user_id}`, 60)) > 300) throw new AppError("RATE_LIMITED");

  const user = await services.db.users.findUnique({ where: { id: session.user_id } });
  if (!user || user.status !== "active") {
    await services.sessions.revokeAllForUser(session.user_id);
    throw new AppError("SESSION_EXPIRED");
  }
  const ctxUser = { id: user.id, fullName: user.full_name, isSuperAdmin: user.is_super_admin };
  // The Idempotency-Key is checked with the other input validation (step 7), after every
  // access check, so a missing key never hides a FORBIDDEN or SUPPORT_READ_ONLY answer.
  const idemKey = () => (def.idempotent ? requireIdempotencyKey(req) : null);

  // ---- EduCore team routes: no school context ----
  if (def.permission === "super_admin" || def.feature === "platform") {
    if (!user.is_super_admin) throw new AppError("FORBIDDEN");
    if (!session.mfa_verified) throw new AppError("MFA_REQUIRED");
    const idempotencyKey = idemKey();
    const input = validate(def, req);
    return services.db.$transaction(
      async (tx) => {
        await setContext(tx, { userId: user.id });
        return invoke(def, { ...base, idempotencyKey, session, user: ctxUser, tx }, input);
      },
      { timeout: TX_TIMEOUT_MS, maxWait: 5000 },
    );
  }

  return services.db.$transaction(
    async (tx) => {
      // ---- Step 2: user context ----
      await setContext(tx, { userId: user.id });
      if (def.permission === "signed_in" && !session.active_school_id) {
        return invoke(
          def,
          { ...base, idempotencyKey: idemKey(), session, user: ctxUser, tx },
          validate(def, req),
        );
      }
      // PLAT-04: without an allowed support grant, school pages do not exist for a super-admin.
      if (!session.active_school_id) throw new AppError(user.is_super_admin ? "NOT_FOUND" : "FORBIDDEN");

      // ---- Step 3: membership for the active school ----
      const membership = await tx.schoolMemberships.findFirst({
        where: { school_id: session.active_school_id, user_id: user.id },
      });
      // Support access is read-only (step 6b): writes are refused before any key check.
      if (!membership && user.is_super_admin)
        return supportRequest(def, req, { ...base, session, user: ctxUser, tx });
      if (!membership || membership.status !== "active") {
        await services.sessions.revoke(session.id);
        throw new AppError("SESSION_EXPIRED");
      }

      // ---- Step 4: school context ----
      await setContext(tx, { schoolId: membership.school_id });

      // ---- Step 5: school status and features ----
      const school = await tx.schools.findUnique({ where: { id: membership.school_id } });
      if (!school || school.status !== "active") throw new AppError("SCHOOL_SUSPENDED");
      const features = await loadFeatures(tx);
      const access = await loadAccess(tx, membership.id, services.now());
      const ctx: RequestCtx = {
        ...base,
        idempotencyKey: null,
        session,
        user: ctxUser,
        tx,
        membership: {
          id: membership.id,
          schoolId: membership.school_id,
          roleCodes: access.roleCodes,
          roleIds: access.roleIds,
        },
        school: {
          id: school.id,
          code: school.code,
          name: school.name,
          status: school.status,
          settings: (school.settings ?? {}) as Record<string, unknown>,
        } satisfies SchoolInfo,
        perms: access.perms,
        features,
        portalRole: access.portalRole,
      };
      checkRouteFeature(def, ctx);

      // ---- Step 6: permission ----
      checkRoutePermission(def, ctx, session);

      // ---- Step 7: validate input (the Idempotency-Key is part of it) ----
      const idempotencyKey = idemKey();
      const input = validate(def, req);

      // ---- Steps 8–9: service, audit, jobs; commit on return ----
      return invoke(def, { ...ctx, idempotencyKey }, input);
    },
    { timeout: TX_TIMEOUT_MS, maxWait: 5000 },
  );
}

/** Every school permission except the parent and student page ones, for reading under support. */
const SUPPORT_PERMS = PERMISSIONS.filter((p) => !p.startsWith("portal."));

/**
 * A super-admin inside a school under support access (PLAT-04, PLAT-05, D30; D71).
 * The grant must be this person's, for this school, allowed and not ended or expired; otherwise
 * the page does not exist (404). Only reading is possible: any request that would change
 * something is refused. Every request is written to the school's activity log with the grant ID.
 */
async function supportRequest(
  def: RouteDef,
  req: Request,
  partial: Omit<RequestCtx, "membership" | "school" | "perms" | "features" | "portalRole">,
): Promise<RouteResult> {
  const { session, user, tx, services } = partial;
  const now = services.now();
  const grant = session!.support_grant_id
    ? await tx.supportGrants.findUnique({ where: { id: session!.support_grant_id } })
    : null;
  if (!grantIsUsable(grant, user!.id, session!.active_school_id, now)) throw new AppError("NOT_FOUND");
  if (!session!.mfa_verified) throw new AppError("MFA_REQUIRED");
  // Account routes (sign out, who am I) are not school data; everything else is read-only.
  if (req.method !== "GET" && def.permission !== "signed_in") throw new AppError("SUPPORT_READ_ONLY");

  await setContext(tx, { schoolId: grant!.school_id });
  const school = await tx.schools.findUnique({ where: { id: grant!.school_id } });
  if (!school || school.status !== "active") throw new AppError("SCHOOL_SUSPENDED");
  const ctx: RequestCtx = {
    ...partial,
    membership: { id: SUPPORT_MEMBERSHIP_ID, schoolId: school.id, roleCodes: ["support"], roleIds: [] },
    school: {
      id: school.id,
      code: school.code,
      name: school.name,
      status: school.status,
      settings: (school.settings ?? {}) as Record<string, unknown>,
    } satisfies SchoolInfo,
    perms: resolvePermissions(
      [{ grants: Object.fromEntries(SUPPORT_PERMS.map((p) => [p, "all"])) as GrantSource["grants"] }],
      [],
    ),
    features: await loadFeatures(tx),
    portalRole: null,
    supportGrantId: grant!.id,
  };
  checkRouteFeature(def, ctx);
  checkRoutePermission(def, ctx, session!);
  const result = await invoke(def, ctx, validate(def, req));
  // PLAT-05: the route and the grant, never the answer itself.
  await audit(ctx, {
    action: "support.read",
    targetType: "route",
    targetId: `${def.method.toUpperCase()} ${def.path}`,
  });
  return result;
}

/** Stands in for a membership under support access; matches no real membership. */
export const SUPPORT_MEMBERSHIP_ID = "00000000-0000-7000-8000-00000000c0de";

function invoke(def: RouteDef, ctx: RequestCtx, input: ReturnType<typeof validate>): Promise<RouteResult> {
  if (def.implemented === false || !def.handler) throw new AppError("NOT_IMPLEMENTED");
  return def.handler(ctx, input as never);
}

function requireIdempotencyKey(req: Request): string {
  const key = String(req.headers["idempotency-key"] ?? "");
  if (!isUuid(key))
    throw new AppError("VALIDATION_FAILED", {
      fields: { "Idempotency-Key": "Send a UUID in the Idempotency-Key header" },
    });
  return key.toLowerCase();
}

export async function loadFeatures(tx: Tx): Promise<FeatureMap> {
  const rows = await tx.schoolFeatures.findMany({ select: { feature: true, state: true } });
  const out: Partial<Record<string, FeatureState>> = {};
  for (const r of rows) if (isFeatureCode(r.feature)) out[r.feature] = r.state as FeatureState;
  return out as FeatureMap;
}

/** Union of the membership's roles and live delegations (5, 5.5). */
export async function loadAccess(tx: Tx, membershipId: string, now: Date) {
  const mr = await tx.membershipRoles.findMany({
    where: { membership_id: membershipId },
    select: { role_id: true },
  });
  const roleIds = mr.map((r) => r.role_id);
  const roles = await tx.roles.findMany({
    where: { id: { in: roleIds }, archived_at: null },
    select: { id: true, code: true },
  });
  const perms = await tx.rolePermissions.findMany({
    where: { role_id: { in: roles.map((r) => r.id) } },
    select: { role_id: true, permission: true, scope: true },
  });
  const sources: GrantSource[] = roles.map((r) => ({
    grants: Object.fromEntries(
      perms
        .filter((p) => p.role_id === r.id && isPermission(p.permission))
        .map((p) => [p.permission, p.scope as PermissionScope]),
    ) as GrantSource["grants"],
  }));
  const today = now.toISOString().slice(0, 10);
  const delegations = await tx.delegations.findMany({
    where: {
      to_membership_id: membershipId,
      revoked_at: null,
      starts_on: { lte: new Date(today) },
      ends_on: { gte: new Date(today) },
    },
    select: { scope: true },
  });
  const delegated = delegations.flatMap((d) => d.scope).filter(isPermission) as Permission[];
  const roleCodes = roles.map((r) => r.code).filter((c): c is string => !!c);
  const staff = roleCodes.some((c) => !PORTAL_ROLE_CODES.has(c)) || roles.some((r) => !r.code);
  const portalRole: "parent" | "student" | null = roleCodes.includes("parent")
    ? "parent"
    : roleCodes.includes("student")
      ? "student"
      : null;
  void staff;
  return { perms: resolvePermissions(sources, delegated), roleIds, roleCodes, portalRole };
}

function checkRouteFeature(def: RouteDef, ctx: RequestCtx): void {
  if (def.feature === "core" || def.feature === "public") return;
  let code = def.feature;
  if (code === "portal") {
    if (ctx.portalRole === "parent") code = "parent_portal";
    else if (ctx.portalRole === "student") code = "student_portal";
    else throw new AppError("FORBIDDEN");
  }
  if (!isFeatureCode(code)) return;
  const decision = checkFeature(ctx.features, code, isWrite(def.method));
  if (!decision.ok) throw new AppError(decision.code, { details: { feature: code } });
}

function checkRoutePermission(def: RouteDef, ctx: RequestCtx, session: SessionRow): void {
  const p = def.permission;
  if (p === "signed_in") return;
  if (p === "public" || p === "super_admin") return;
  const wanted: Permission[] = typeof p === "string" ? [p] : p.anyOf;
  const held = wanted.filter((x) => hasPermission(ctx.perms, x));
  if (held.length === 0) throw new AppError("FORBIDDEN");
  // AUTH-04: approval, money, staff and audit powers need an MFA-verified session.
  if (held.some((x) => PERMISSION_META[x].mfa) && !session.mfa_verified) throw new AppError("MFA_REQUIRED");
}

function validate(def: RouteDef, req: Request) {
  const parse = (schema: ZodTypeAny | undefined, value: unknown, where: string) => {
    if (!schema) return undefined;
    const r = schema.safeParse(value ?? (where === "query" ? {} : undefined));
    if (!r.success) throw new AppError("VALIDATION_FAILED", { fields: zodFields(r.error) });
    return r.data;
  };
  return {
    body: parse(def.body, req.body, "body"),
    query: parse(def.query, req.query, "query"),
    params: (req.params ?? {}) as Record<string, string>,
  };
}

function zodFields(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) out[issue.path.join(".") || "_"] = issue.message;
  return out;
}

export { BUILTIN_ROLES };
