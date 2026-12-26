// Closed permission list and built-in roles (spec v4.2, Section 5; D50).
// Schools build their own roles only from this list. The server is the only
// place where permissions are decided; the UI uses them for display only.
import type { FeatureCode } from "./features.js";

export const PERMISSIONS = [
  "school.settings.manage",
  "user.manage",
  "role.manage",
  "plan.read",
  "student.read",
  "student.write",
  "admission.manage",
  "import.run",
  "guardian.verify",
  "enrollment.manage",
  "academic.setup",
  "grading.setup",
  "attendance.mark",
  "attendance.amend.old",
  "grades.enter",
  "grades.release",
  "correction.request",
  "correction.approve",
  "promotion.decide",
  "transfer_grades.enter",
  "report.read",
  "fee.setup",
  "invoice.create",
  "payment.record",
  "payment.verify",
  "day.close",
  "reversal.request",
  "discount.request",
  "invoice.void.request",
  "reversal.approve",
  "discount.approve",
  "invoice.void.approve",
  "finance.read",
  "announcement.send",
  "dashboard.read",
  "audit.read",
  "data.export",
  "support.grant",
  "school.close",
  "portal.manage",
  // Parent and student page permissions (5.2, 13.6)
  "portal.student.read",
  "portal.attendance.read",
  "portal.results.read",
  "portal.report_cards.read",
  "portal.fees.read",
  "portal.messages.read",
  "portal.account",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Record-level qualifier from the matrix: Y = all, Own, Fin (billing fields), Linked/Self for portals. */
export type PermissionScope = "all" | "own" | "billing" | "linked" | "self";

export interface PermissionMeta {
  /** Feature the permission belongs to; "core" is always on. */
  feature: FeatureCode | "core" | "portal";
  /** Word key for the role checklist (On screen column). */
  word: string;
  /** Only the Owner system role may hold it (5.1). */
  ownerReserved?: boolean;
  /** A principal may delegate it (5.5). */
  delegable?: boolean;
  /** Holding it requires an MFA-verified session (AUTH-04). */
  mfa?: boolean;
  /** May appear in a school-made role checklist. */
  schoolRoleAllowed: boolean;
}

const p = (
  feature: PermissionMeta["feature"],
  word: string,
  extra: Partial<PermissionMeta> = {},
): PermissionMeta => ({ feature, word, schoolRoleAllowed: true, ...extra });

export const PERMISSION_META: Record<Permission, PermissionMeta> = {
  "school.settings.manage": p("core", "perm.schoolSettings"),
  "user.manage": p("core", "perm.userManage", { mfa: true }),
  "role.manage": p("core", "perm.roleManage", { ownerReserved: true, mfa: true, schoolRoleAllowed: false }),
  "plan.read": p("core", "perm.planRead"),
  "student.read": p("core", "perm.studentRead"),
  "student.write": p("core", "perm.studentWrite"),
  "admission.manage": p("core", "perm.studentWrite"),
  "import.run": p("core", "perm.studentWrite"),
  "guardian.verify": p("core", "perm.guardianVerify"),
  "enrollment.manage": p("core", "perm.enrollmentManage"),
  "academic.setup": p("core", "perm.academicSetup"),
  "grading.setup": p("grades", "perm.gradingSetup"),
  "attendance.mark": p("attendance", "perm.attendanceMark"),
  "attendance.amend.old": p("attendance", "perm.attendanceAmendOld", { delegable: true }),
  "grades.enter": p("grades", "perm.gradesEnter"),
  "grades.release": p("grades", "perm.gradesRelease", { delegable: true, mfa: true }),
  "correction.request": p("grades", "perm.correctionRequest"),
  "correction.approve": p("grades", "perm.correctionApprove", { delegable: true, mfa: true }),
  "promotion.decide": p("grades", "perm.correctionApprove", { delegable: true }),
  "transfer_grades.enter": p("grades", "perm.transferGrades"),
  "report.read": p("report_cards", "perm.reportRead"),
  "fee.setup": p("fees", "perm.feeSetup", { mfa: true }),
  "invoice.create": p("fees", "perm.feeOperate"),
  "payment.record": p("fees", "perm.feeOperate", { mfa: true }),
  "payment.verify": p("fees", "perm.feeOperate"),
  "day.close": p("fees", "perm.feeOperate"),
  "reversal.request": p("fees", "perm.feeRequest"),
  "discount.request": p("fees", "perm.feeRequest"),
  "invoice.void.request": p("fees", "perm.feeRequest"),
  "reversal.approve": p("fees", "perm.feeApprove", { delegable: true, mfa: true }),
  "discount.approve": p("fees", "perm.feeApprove", { delegable: true, mfa: true }),
  "invoice.void.approve": p("fees", "perm.feeApprove", { delegable: true, mfa: true }),
  "finance.read": p("fees", "perm.financeRead"),
  "announcement.send": p("sms_announcements", "perm.announcementSend"),
  "dashboard.read": p("core", "perm.dashboardRead"),
  "audit.read": p("core", "perm.auditRead", { mfa: true }),
  "data.export": p("core", "perm.auditRead", { mfa: true }),
  "support.grant": p("core", "perm.supportGrant", {
    ownerReserved: true,
    mfa: true,
    schoolRoleAllowed: false,
  }),
  "school.close": p("core", "perm.schoolClose", { ownerReserved: true, mfa: true, schoolRoleAllowed: false }),
  "portal.manage": p("portal", "perm.portalManage"),
  "portal.student.read": p("portal", "perm.portalRead", { schoolRoleAllowed: false }),
  "portal.attendance.read": p("attendance", "perm.portalRead", { schoolRoleAllowed: false }),
  "portal.results.read": p("grades", "perm.portalRead", { schoolRoleAllowed: false }),
  "portal.report_cards.read": p("report_cards", "perm.portalRead", { schoolRoleAllowed: false }),
  "portal.fees.read": p("fees", "perm.portalRead", { schoolRoleAllowed: false }),
  "portal.messages.read": p("sms_announcements", "perm.portalRead", { schoolRoleAllowed: false }),
  "portal.account": p("core", "perm.portalRead", { schoolRoleAllowed: false }),
};

export const OWNER_RESERVED: readonly Permission[] = PERMISSIONS.filter(
  (x) => PERMISSION_META[x].ownerReserved,
);
export const DELEGABLE: readonly Permission[] = PERMISSIONS.filter((x) => PERMISSION_META[x].delegable);

export const ROLE_KINDS = ["system", "builtin", "school"] as const;
export type RoleKind = (typeof ROLE_KINDS)[number];

export const BUILTIN_ROLE_CODES = [
  "owner",
  "teacher",
  "student",
  "parent",
  "principal",
  "vice_principal",
  "registrar",
  "finance_officer",
] as const;
export type BuiltinRoleCode = (typeof BUILTIN_ROLE_CODES)[number];

export interface RoleDefinition {
  code: BuiltinRoleCode;
  kind: Exclude<RoleKind, "school">;
  word: string;
  grants: Partial<Record<Permission, PermissionScope>>;
}

const all = (...perms: Permission[]): Partial<Record<Permission, PermissionScope>> =>
  Object.fromEntries(perms.map((x) => [x, "all"])) as Partial<Record<Permission, PermissionScope>>;

/** Section 5.2 matrix. "Del" cells are not granted by the role; they come only from a live delegation. */
export const BUILTIN_ROLES: readonly RoleDefinition[] = [
  {
    code: "owner",
    kind: "system",
    word: "role.owner",
    grants: all(
      "school.settings.manage",
      "user.manage",
      "role.manage",
      "plan.read",
      "student.read",
      "student.write",
      "admission.manage",
      "import.run",
      "guardian.verify",
      "enrollment.manage",
      "academic.setup",
      "grading.setup",
      "attendance.mark",
      "grades.release",
      "correction.request",
      "correction.approve",
      "promotion.decide",
      "transfer_grades.enter",
      "report.read",
      "fee.setup",
      "reversal.approve",
      "discount.approve",
      "invoice.void.approve",
      "finance.read",
      "announcement.send",
      "dashboard.read",
      "audit.read",
      "data.export",
      "support.grant",
      "school.close",
    ),
  },
  {
    code: "principal",
    kind: "builtin",
    word: "role.principal",
    grants: all(
      "school.settings.manage",
      "user.manage",
      "plan.read",
      "student.read",
      "student.write",
      "admission.manage",
      "import.run",
      "guardian.verify",
      "enrollment.manage",
      "academic.setup",
      "grading.setup",
      "attendance.mark",
      "attendance.amend.old",
      "grades.release",
      "correction.request",
      "correction.approve",
      "promotion.decide",
      "transfer_grades.enter",
      "report.read",
      "reversal.approve",
      "discount.approve",
      "invoice.void.approve",
      "finance.read",
      "announcement.send",
      "dashboard.read",
      "audit.read",
      "data.export",
      "portal.manage",
    ),
  },
  {
    code: "vice_principal",
    kind: "builtin",
    word: "role.vicePrincipal",
    grants: all(
      "student.read",
      "student.write",
      "admission.manage",
      "import.run",
      "guardian.verify",
      "enrollment.manage",
      "academic.setup",
      "grading.setup",
      "attendance.mark",
      "correction.request",
      "transfer_grades.enter",
      "report.read",
      "announcement.send",
      "dashboard.read",
      "portal.manage",
    ),
  },
  {
    code: "registrar",
    kind: "builtin",
    word: "role.registrar",
    grants: all(
      "student.read",
      "student.write",
      "admission.manage",
      "import.run",
      "guardian.verify",
      "enrollment.manage",
      "academic.setup",
      "transfer_grades.enter",
      "report.read",
      "announcement.send",
      "dashboard.read",
      "portal.manage",
    ),
  },
  {
    code: "finance_officer",
    kind: "builtin",
    word: "role.financeOfficer",
    grants: {
      "student.read": "billing",
      ...all(
        "fee.setup",
        "invoice.create",
        "payment.record",
        "payment.verify",
        "day.close",
        "reversal.request",
        "discount.request",
        "invoice.void.request",
        "finance.read",
        "dashboard.read",
      ),
    },
  },
  {
    code: "teacher",
    kind: "system",
    word: "role.teacher",
    grants: {
      "student.read": "own",
      "attendance.mark": "own",
      "grades.enter": "own",
      "correction.request": "own",
      "report.read": "own",
      "dashboard.read": "own",
    },
  },
  {
    code: "parent",
    kind: "system",
    word: "role.parent",
    grants: {
      "portal.student.read": "linked",
      "portal.attendance.read": "linked",
      "portal.results.read": "linked",
      "portal.report_cards.read": "linked",
      "portal.fees.read": "linked",
      "portal.messages.read": "linked",
      "portal.account": "all",
    },
  },
  {
    code: "student",
    kind: "system",
    word: "role.student",
    grants: {
      "portal.student.read": "self",
      "portal.attendance.read": "self",
      "portal.results.read": "self",
      "portal.report_cards.read": "self",
      "portal.fees.read": "self",
      "portal.messages.read": "self",
      "portal.account": "all",
    },
  },
];

export const PORTAL_ROLE_CODES: readonly BuiltinRoleCode[] = ["parent", "student"];

const SCOPE_RANK: Record<PermissionScope, number> = { all: 5, billing: 2, own: 2, linked: 1, self: 1 };

export type PermissionSet = ReadonlyMap<Permission, ReadonlySet<PermissionScope>>;

export interface GrantSource {
  grants: Partial<Record<Permission, PermissionScope>>;
  /** Role code for built-in and fixed roles (null for school-made roles). */
  code?: string | null;
}

/** Union of all roles and live delegations (5, 5.5). Scopes are kept so record checks can use them. */
export function resolvePermissions(
  roles: readonly GrantSource[],
  delegatedScope: readonly Permission[] = [],
): Map<Permission, Set<PermissionScope>> {
  const out = new Map<Permission, Set<PermissionScope>>();
  const add = (perm: Permission, scope: PermissionScope) => {
    const set = out.get(perm) ?? new Set<PermissionScope>();
    set.add(scope);
    out.set(perm, set);
  };
  for (const role of roles) {
    for (const [perm, scope] of Object.entries(role.grants) as [Permission, PermissionScope][]) {
      add(perm, scope);
    }
  }
  for (const perm of delegatedScope) {
    if (PERMISSION_META[perm].delegable) add(perm, "all");
  }
  return out;
}

export function hasPermission(set: PermissionSet, perm: Permission, scope?: PermissionScope): boolean {
  const scopes = set.get(perm);
  if (!scopes || scopes.size === 0) return false;
  if (!scope) return true;
  return scopes.has("all") || scopes.has(scope);
}

/** The widest scope held, for record-level checks. */
export function widestScope(set: PermissionSet, perm: Permission): PermissionScope | undefined {
  const scopes = [...(set.get(perm) ?? [])];
  scopes.sort((a, b) => SCOPE_RANK[b] - SCOPE_RANK[a]);
  return scopes[0];
}

export function requiresMfa(set: PermissionSet): boolean {
  for (const perm of set.keys()) if (PERMISSION_META[perm].mfa) return true;
  return false;
}

export type GrantCheck =
  { ok: true } | { ok: false; reason: "OWNER_RESERVED" | "NOT_HELD" | "PORTAL_ONLY"; permission: Permission };

/**
 * SOD-06: nobody can grant a permission they do not hold with full scope, and
 * owner-reserved or portal permissions never go into a school-made role.
 */
export function checkGrant(granter: PermissionSet, wanted: readonly Permission[]): GrantCheck {
  for (const perm of wanted) {
    const meta = PERMISSION_META[perm];
    if (meta.ownerReserved) return { ok: false, reason: "OWNER_RESERVED", permission: perm };
    if (!meta.schoolRoleAllowed) return { ok: false, reason: "PORTAL_ONLY", permission: perm };
    if (!hasPermission(granter, perm, "all")) return { ok: false, reason: "NOT_HELD", permission: perm };
  }
  return { ok: true };
}

/** SOD-06 for assigning whole roles to a person: the granter must hold every grant of the role. */
/**
 * May this person give this role to someone (SOD-06, D54)?
 * - The owner may give any role: the owner is responsible for the whole school.
 * - Anyone allowed to manage staff may give the fixed Teacher role: its powers cover only the
 *   teacher's own classes, and every school must be able to add teachers.
 * - Otherwise you may give a role only if you hold every power in it, at the same reach or wider.
 */
export function canAssignRole(granter: PermissionSet, role: GrantSource, isOwner: boolean): GrantCheck {
  if (isOwner) return { ok: true };
  if (role.code === "teacher") return { ok: true };
  for (const [perm, scope] of Object.entries(role.grants) as [Permission, PermissionScope][]) {
    if (PERMISSION_META[perm].ownerReserved && !isOwner) {
      return { ok: false, reason: "OWNER_RESERVED", permission: perm };
    }
    if (perm.startsWith("portal.") && perm !== "portal.manage") continue; // fixed Parent/Student roles
    if (!hasPermission(granter, perm, scope === "all" ? "all" : scope)) {
      return { ok: false, reason: "NOT_HELD", permission: perm };
    }
  }
  return { ok: true };
}

export function isPermission(x: string): x is Permission {
  return (PERMISSIONS as readonly string[]).includes(x);
}
