import { describe, expect, it } from "vitest";
import {
  BUILTIN_ROLES,
  hasPermission,
  resolvePermissions,
  widestScope,
  type FeatureCode,
  type Permission,
} from "@educore/shared";
import { filterNav, SCHOOL_NAV } from "./navigation";

const navFor = (roles: string[], off: FeatureCode[] = []) => {
  const set = resolvePermissions(BUILTIN_ROLES.filter((r) => roles.includes(r.code)));
  return filterNav(
    SCHOOL_NAV,
    (ps: Permission[]) => ps.some((p) => hasPermission(set, p)),
    (f) => !off.includes(f),
    (ps: Permission[]) => ps.some((p) => widestScope(set, p) === "all"),
  ).flatMap((g) => g.items.map((i) => i.to));
};

describe("role-aware navigation", () => {
  it("a teacher sees teaching items, not money or setup", () => {
    const nav = navFor(["teacher"]);
    expect(nav).toContain("/attendance");
    expect(nav).toContain("/gradesheets");
    expect(nav).not.toContain("/fees");
    expect(nav).not.toContain("/staff");
  });
  it("Registrar + Finance Officer sees both sets (D41)", () => {
    const nav = navFor(["registrar", "finance_officer"]);
    expect(nav).toContain("/students/new");
    expect(nav).toContain("/fees");
  });
  it("report cards are for school-wide staff, never teachers (D59)", () => {
    expect(navFor(["teacher"])).not.toContain("/report-cards");
    expect(navFor(["principal"])).toContain("/report-cards");
    expect(navFor(["registrar"])).toContain("/report-cards");
  });
  it("features that are off are hidden", () => {
    expect(navFor(["principal"], ["attendance"])).not.toContain("/attendance");
  });
});
