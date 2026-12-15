// Feature catalogue, plans and states (spec v4.2, Section 7; D42, D49, D51).
// Feature switches are data in the database per school. FEATURE_FLAGS in the
// environment is only for staged rollout and is never used for billing.

export const FEATURE_CODES = [
  "attendance",
  "attendance_offline",
  "sms_absence",
  "sms_announcements",
  "grades",
  "report_cards",
  "transcripts",
  "fees",
  "custom_roles",
  "parent_portal",
  "student_portal",
] as const;

export type FeatureCode = (typeof FEATURE_CODES)[number];
/** "core" is always on; "portal" resolves to parent_portal or student_portal by the session's role. */
export type RouteFeature = FeatureCode | "core" | "portal" | "platform" | "public";

export const FEATURE_STATES = ["on", "read_only", "off"] as const;
export type FeatureState = (typeof FEATURE_STATES)[number];

export interface FeatureDefinition {
  code: FeatureCode;
  word: string;
  needs: readonly FeatureCode[];
}

export const FEATURES: readonly FeatureDefinition[] = [
  { code: "attendance", word: "feature.attendance", needs: [] },
  { code: "attendance_offline", word: "feature.attendanceOffline", needs: ["attendance"] },
  { code: "sms_absence", word: "feature.smsAbsence", needs: ["attendance"] },
  { code: "sms_announcements", word: "feature.smsAnnouncements", needs: [] },
  { code: "grades", word: "feature.grades", needs: [] },
  { code: "report_cards", word: "feature.reportCards", needs: ["grades"] },
  { code: "transcripts", word: "feature.transcripts", needs: ["report_cards"] },
  { code: "fees", word: "feature.fees", needs: [] },
  { code: "custom_roles", word: "feature.customRoles", needs: [] },
  { code: "parent_portal", word: "feature.parentPortal", needs: [] },
  { code: "student_portal", word: "feature.studentPortal", needs: [] },
];

export const PLAN_CODES = ["basic", "standard", "full"] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

/** Default plans (7.3). Final contents are confirmed with pricing (D31). */
export const PLANS: Record<PlanCode, readonly FeatureCode[]> = {
  basic: ["attendance", "sms_absence"],
  standard: [
    "attendance",
    "sms_absence",
    "attendance_offline",
    "grades",
    "report_cards",
    "sms_announcements",
    "parent_portal",
  ],
  full: [
    "attendance",
    "sms_absence",
    "attendance_offline",
    "grades",
    "report_cards",
    "sms_announcements",
    "parent_portal",
    "transcripts",
    "fees",
    "custom_roles",
    "student_portal",
  ],
};

/** D51 default grace period for non-payment. */
export const NON_PAYMENT_GRACE_DAYS = 30;

export type FeatureMap = Readonly<Partial<Record<FeatureCode, FeatureState>>>;

export type FeatureDecision = { ok: true } | { ok: false; code: "FEATURE_OFF" | "FEATURE_READ_ONLY" };

/** Pipeline step 5 (4.4): off = no access; read-only = reads only. */
export function checkFeature(features: FeatureMap, feature: FeatureCode, isWrite: boolean): FeatureDecision {
  const state = features[feature] ?? "off";
  if (state === "off") return { ok: false, code: "FEATURE_OFF" };
  if (state === "read_only" && isWrite) return { ok: false, code: "FEATURE_READ_ONLY" };
  return { ok: true };
}

export function isUsable(features: FeatureMap, feature: FeatureCode): boolean {
  return (features[feature] ?? "off") !== "off";
}

export type SwitchCheck = { ok: true } | { ok: false; code: "FEATURE_NEEDS"; missing: FeatureCode[] };

/**
 * 7.1 rules: switching on needs every dependency on; switching off is refused
 * while an "on" feature needs it, unless those are switched off together.
 */
export function checkSwitch(
  current: FeatureMap,
  feature: FeatureCode,
  next: FeatureState,
  alsoSwitchingOff: readonly FeatureCode[] = [],
): SwitchCheck {
  const def = FEATURES.find((f) => f.code === feature);
  if (!def) return { ok: false, code: "FEATURE_NEEDS", missing: [] };
  if (next !== "off") {
    const missing = def.needs.filter((dep) => (current[dep] ?? "off") === "off");
    return missing.length ? { ok: false, code: "FEATURE_NEEDS", missing } : { ok: true };
  }
  const dependants = FEATURES.filter(
    (f) =>
      f.needs.includes(feature) && (current[f.code] ?? "off") !== "off" && !alsoSwitchingOff.includes(f.code),
  ).map((f) => f.code);
  return dependants.length ? { ok: false, code: "FEATURE_NEEDS", missing: dependants } : { ok: true };
}

export function planFeatures(plan: PlanCode): FeatureMap {
  const on = new Set(PLANS[plan]);
  return Object.fromEntries(FEATURE_CODES.map((c) => [c, on.has(c) ? "on" : "off"])) as FeatureMap;
}

export function isFeatureCode(x: string): x is FeatureCode {
  return (FEATURE_CODES as readonly string[]).includes(x);
}
