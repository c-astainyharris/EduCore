import { describe, expect, it } from "vitest";
import {
  BUILTIN_ROLES,
  canAssignRole,
  checkGrant,
  hasPermission,
  requiresMfa,
  resolvePermissions,
  widestScope,
  type RoleDefinition,
} from "./permissions.js";

const role = (code: string): RoleDefinition => {
  const r = BUILTIN_ROLES.find((x) => x.code === code);
  if (!r) throw new Error(code);
  return r;
};

describe("permission union (5)", () => {
  it("Registrar + Finance Officer holds both sets (D41)", () => {
    const set = resolvePermissions([role("registrar"), role("finance_officer")]);
    expect(hasPermission(set, "admission.manage")).toBe(true);
    expect(hasPermission(set, "payment.record")).toBe(true);
    expect(widestScope(set, "student.read")).toBe("all");
  });

  it("teacher has own scope only", () => {
    const set = resolvePermissions([role("teacher")]);
    expect(hasPermission(set, "student.read", "own")).toBe(true);
    expect(hasPermission(set, "student.read", "all")).toBe(false);
    expect(hasPermission(set, "grades.release")).toBe(false);
  });

  it("vice principal gets release only through a live delegation", () => {
    expect(hasPermission(resolvePermissions([role("vice_principal")]), "grades.release")).toBe(false);
    const delegated = resolvePermissions([role("vice_principal")], ["grades.release", "user.manage"]);
    expect(hasPermission(delegated, "grades.release")).toBe(true);
    // user.manage is not delegable
    expect(hasPermission(delegated, "user.manage")).toBe(false);
  });

  it("there is no examination officer role (D40)", () => {
    expect(BUILTIN_ROLES.map((r) => r.code)).not.toContain("exam_officer");
  });

  it("MFA required for approval and money powers (AUTH-04)", () => {
    expect(requiresMfa(resolvePermissions([role("teacher")]))).toBe(false);
    expect(requiresMfa(resolvePermissions([role("finance_officer")]))).toBe(true);
    expect(requiresMfa(resolvePermissions([role("parent")]))).toBe(false);
  });
});

describe("SOD-06 no escalation", () => {
  const principal = resolvePermissions([role("principal")]);
  it("cannot put owner-reserved permissions in a school role", () => {
    expect(checkGrant(principal, ["support.grant"])).toMatchObject({ ok: false, reason: "OWNER_RESERVED" });
    expect(checkGrant(resolvePermissions([role("owner")]), ["role.manage"])).toMatchObject({ ok: false });
  });
  it("cannot grant what you do not hold", () => {
    expect(checkGrant(principal, ["payment.record"])).toMatchObject({ ok: false, reason: "NOT_HELD" });
    expect(checkGrant(principal, ["finance.read", "student.write"])).toEqual({ ok: true });
  });
  it("portal permissions never go into a school role", () => {
    expect(checkGrant(principal, ["portal.results.read"])).toMatchObject({
      ok: false,
      reason: "PORTAL_ONLY",
    });
  });
  it("principal cannot give the Owner role, or a role with powers the principal lacks (SOD-06)", () => {
    expect(canAssignRole(principal, role("owner"), false)).toMatchObject({ ok: false });
    expect(canAssignRole(principal, role("registrar"), false)).toEqual({ ok: true });
    expect(canAssignRole(principal, role("finance_officer"), false)).toMatchObject({
      ok: false,
      reason: "NOT_HELD",
    });
  });
  it("the owner may give any role, and staff managers may always give the Teacher role (D54)", () => {
    const owner = resolvePermissions([role("owner")]);
    expect(canAssignRole(owner, role("finance_officer"), true)).toEqual({ ok: true });
    expect(canAssignRole(principal, role("teacher"), false)).toEqual({ ok: true });
    const registrar = resolvePermissions([role("registrar")]);
    expect(canAssignRole(registrar, role("principal"), false)).toMatchObject({ ok: false });
  });
});
