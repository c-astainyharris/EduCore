// Server-side sessions (D16, AUTH-05, AUTH-06, AUTH-09). Only a peppered SHA-256 of the
// opaque ID is stored. Staff: 8 h idle / 7 days absolute. Parents and students: 14 days / 30 days.
import type { PrismaClient } from "@educore/db";
import { uuidv7 } from "@educore/shared";
import { randomToken, sha256 } from "./tokens.js";

export const STAFF_IDLE_MS = 8 * 3600_000;
export const STAFF_ABSOLUTE_MS = 7 * 24 * 3600_000;
export const PORTAL_IDLE_MS = 14 * 24 * 3600_000;
export const PORTAL_ABSOLUTE_MS = 30 * 24 * 3600_000;

export interface SessionRow {
  id: string;
  user_id: string;
  active_school_id: string | null;
  state: "mfa_pending" | "active";
  mfa_verified: boolean;
  csrf_token: string;
  is_portal: boolean;
  last_seen_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  /** Set only for a super-admin inside a school under support access (PLAT-04; D71). */
  support_grant_id: string | null;
  /** The school whose address made this session; null for the platform address (D72). */
  site_school_id: string | null;
}

export class SessionStore {
  constructor(
    private readonly db: PrismaClient,
    private readonly pepper: string,
  ) {}

  async create(input: {
    userId: string;
    activeSchoolId: string | null;
    state: "mfa_pending" | "active";
    mfaVerified: boolean;
    isPortal: boolean;
    /** The school of the address signed in on; null on the platform address (D72). */
    siteSchoolId?: string | null;
    ip?: string;
    userAgent?: string;
  }): Promise<{ token: string; session: SessionRow }> {
    const token = randomToken(32);
    const now = Date.now();
    const session = (await this.db.sessions.create({
      data: {
        id: uuidv7(),
        id_hash: sha256(token, this.pepper),
        user_id: input.userId,
        active_school_id: input.activeSchoolId,
        state: input.state,
        mfa_verified: input.mfaVerified,
        csrf_token: randomToken(24),
        is_portal: input.isPortal,
        site_school_id: input.siteSchoolId ?? null,
        expires_at: new Date(now + (input.isPortal ? PORTAL_ABSOLUTE_MS : STAFF_ABSOLUTE_MS)),
        ip: input.ip ?? null,
        user_agent: input.userAgent?.slice(0, 300) ?? null,
      },
    })) as SessionRow;
    return { token, session };
  }

  /** Returns the live session or null (missing, revoked, idle-expired or past absolute expiry). */
  async resolve(token: string | undefined): Promise<SessionRow | null> {
    if (!token || token.length < 20 || token.length > 100) return null;
    const s = (await this.db.sessions.findUnique({
      where: { id_hash: sha256(token, this.pepper) },
    })) as SessionRow | null;
    if (!s || s.revoked_at) return null;
    const now = Date.now();
    const idle = s.is_portal ? PORTAL_IDLE_MS : STAFF_IDLE_MS;
    if (s.expires_at.getTime() <= now || s.last_seen_at.getTime() + idle <= now) return null;
    if (now - s.last_seen_at.getTime() > 60_000) {
      await this.db.sessions.update({ where: { id: s.id }, data: { last_seen_at: new Date(now) } });
    }
    return s;
  }

  /** AUTH-09: a new ID on sign-in, MFA success, school switch and role changes. */
  async rotate(
    old: SessionRow,
    changes: Partial<Pick<SessionRow, "active_school_id" | "state" | "mfa_verified">>,
  ): Promise<{ token: string; session: SessionRow }> {
    await this.revoke(old.id);
    const token = randomToken(32);
    const session = (await this.db.sessions.create({
      data: {
        id: uuidv7(),
        id_hash: sha256(token, this.pepper),
        user_id: old.user_id,
        active_school_id:
          changes.active_school_id !== undefined ? changes.active_school_id : old.active_school_id,
        state: changes.state ?? old.state,
        mfa_verified: changes.mfa_verified ?? old.mfa_verified,
        csrf_token: randomToken(24),
        is_portal: old.is_portal,
        // A session never moves to another address (D72).
        site_school_id: old.site_school_id,
        expires_at: old.expires_at,
        support_grant_id:
          changes.active_school_id !== undefined && changes.active_school_id !== old.active_school_id
            ? null
            : old.support_grant_id,
      },
    })) as SessionRow;
    return { token, session };
  }

  async revoke(id: string): Promise<void> {
    await this.db.sessions.update({ where: { id }, data: { revoked_at: new Date() } });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db.sessions.updateMany({
      where: { user_id: userId, revoked_at: null },
      data: { revoked_at: new Date() },
    });
  }
}
