import type { FeatureMap, Permission, PermissionScope } from "@educore/shared";

export interface Me {
  user: { id: string; fullName: string; isSuperAdmin: boolean };
  session: { mfaRequired: boolean; isPortal: boolean };
  csrfToken: string;
  school: { id: string; name: string; code: string } | null;
  roles: string[];
  roleLabels: Record<string, string>;
  portalRole: "parent" | "student" | null;
  permissions: Permission[];
  permissionScopes: Partial<Record<Permission, PermissionScope[]>>;
  features: FeatureMap;
  schools: { id: string; name: string; code: string }[];
}

export interface Paged<T> {
  data: T[];
  nextCursor?: string | null;
}
