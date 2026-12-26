import type { FeatureMap, LoginBranding, Permission, PermissionScope } from "@educore/shared";

export interface Me {
  user: { id: string; fullName: string; isSuperAdmin: boolean; mfaEnabled: boolean };
  session: { mfaRequired: boolean; isPortal: boolean };
  csrfToken: string;
  school: { id: string; name: string; code: string } | null;
  roles: string[];
  roleLabels: Record<string, string>;
  portalRole: "parent" | "student" | null;
  permissions: Permission[];
  permissionScopes: Partial<Record<Permission, PermissionScope[]>>;
  features: FeatureMap;
  /** Each school's own address (D72), for links; null when it has none. */
  schools: { id: string; name: string; code: string; address: string | null }[];
  /** Where this session lives (D72): the platform address or one school's address. */
  site?: { kind: "platform" | "school" | "suspended" | "unknown"; schoolId: string | null };
  /** Read-only support access by the EduCore team (D71). */
  support?: { grantId: string; expiresAt: string | null } | null;
}

export interface Paged<T> {
  data: T[];
  nextCursor?: string | null;
}

/** What this address is (D72): from GET /site, before anyone signs in. */
export type SiteInfo =
  | { kind: "platform" | "suspended" | "unknown" }
  | { kind: "school"; school: SchoolBrand };

export interface SchoolBrand extends LoginBranding {
  name: string;
  motto: string | null;
  hasLogo: boolean;
}
