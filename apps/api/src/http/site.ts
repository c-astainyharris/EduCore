// Which site a request is for, from its Host header (D72; docs/domain-management.md sections 3–4).
// Only `Host` is read. X-Forwarded-Host, Forwarded and similar headers are ignored on purpose:
// Caddy keeps the browser's Host and checks it against the TLS name (strict_sni_host).
// The result chooses the sign-in page and the school a new session may be made for. It never
// grants access: membership, school status, features, permissions and RLS still decide.
import type { PrismaClient } from "@educore/db";
import { CUSTOM_DOMAINS_RELEASED, isIpv4, normaliseHost } from "@educore/shared";
import type { Request } from "express";
import type { Env } from "../config/env.js";

export type Site =
  | { kind: "platform"; host: string }
  | { kind: "school"; host: string; schoolId: string; domainId: string }
  | { kind: "suspended"; host: string; schoolId: string }
  | { kind: "unknown"; host: string | null };

const CACHE_MS = 30_000;

/** The raw Host header only. Express's req.hostname is not used: with trust proxy it reads X-Forwarded-Host. */
export const hostHeader = (req: Request): string | undefined => {
  const h = req.headers.host;
  return typeof h === "string" ? h : undefined;
};

export class SiteResolver {
  private readonly platform: Set<string>;
  private readonly base: string;
  private readonly cache = new Map<string, { site: Site; at: number }>();

  constructor(
    private readonly db: PrismaClient,
    env: Pick<Env, "PLATFORM_HOSTS" | "SCHOOL_BASE_DOMAIN">,
  ) {
    this.platform = new Set(
      env.PLATFORM_HOSTS.split(",")
        .map((h) => normaliseHost(h.trim()))
        .filter((h): h is string => !!h),
    );
    this.base = env.SCHOOL_BASE_DOMAIN;
  }

  /** The full address of a subdomain label, for links and the settings page. */
  addressOf(label: string): string {
    return `${label}.${this.base}`;
  }

  /** Forget cached answers (after any address or school-status change). */
  clear(): void {
    this.cache.clear();
  }

  async resolve(raw: string | undefined, now = Date.now()): Promise<Site> {
    const host = normaliseHost(raw);
    if (!host) return { kind: "unknown", host: null };
    if (this.platform.has(host)) return { kind: "platform", host };
    if (isIpv4(host)) return { kind: "unknown", host };
    const hit = this.cache.get(host);
    if (hit && now - hit.at < CACHE_MS) return hit.site;
    const site = await this.lookup(host);
    if (this.cache.size > 5000) this.cache.clear();
    this.cache.set(host, { site, at: now });
    return site;
  }

  private async lookup(host: string): Promise<Site> {
    const suffix = `.${this.base}`;
    let row: { id: string; school_id: string } | null = null;
    if (host.endsWith(suffix)) {
      const label = host.slice(0, -suffix.length);
      // Exactly one label in front of the base domain: a.b.educore.lr is not a school.
      if (label && !label.includes(".")) {
        row = await this.db.schoolDomains.findFirst({
          where: { kind: "subdomain", label, status: "active" },
          select: { id: true, school_id: true },
        });
      }
    } else if (CUSTOM_DOMAINS_RELEASED) {
      // Later release: verified custom domains use the same table and the same answer.
      row = await this.db.schoolDomains.findFirst({
        where: { kind: "custom", hostname: host, status: "active" },
        select: { id: true, school_id: true },
      });
    }
    if (!row) return { kind: "unknown", host };
    const school = await this.db.schools.findUnique({
      where: { id: row.school_id },
      select: { status: true },
    });
    if (!school) return { kind: "unknown", host };
    if (school.status !== "active") return { kind: "suspended", host, schoolId: row.school_id };
    return { kind: "school", host, schoolId: row.school_id, domainId: row.id };
  }

  /** For Caddy's on-demand certificates: platform hosts and working school addresses only. */
  async allowsCertificate(raw: string | undefined): Promise<boolean> {
    const site = await this.resolve(raw);
    return site.kind === "platform" || site.kind === "school" || site.kind === "suspended";
  }
}

/** The school a session must belong to on this site: the school, or null on the platform host. */
export const siteSchoolId = (site: Site): string | null =>
  site.kind === "school" || site.kind === "suspended" ? site.schoolId : null;
