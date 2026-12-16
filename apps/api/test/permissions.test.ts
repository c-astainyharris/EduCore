// T3, T18, T28: record-level checks, no privilege escalation, portal users never reach staff routes.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn, studentByName } from "./helpers.js";

describe("record-level access (T3)", () => {
  it("a teacher sees only students in assigned sections", async () => {
    const s = await signIn(PHONES.teacherMath);
    const own = await studentByName("Blessing", "Jones"); // Grade 7A
    const other = await studentByName("Peter", "Doe"); // Grade 10A
    expect((await s.get(`/students/${own.id}`)).status).toBe(200);
    expect((await s.get(`/students/${other.id}`)).status).toBe(404);
    const list = await s.get("/students");
    expect(list.body.data.every((x: { classLabel: string }) => x.classLabel === "Grade 7A")).toBe(true);
  });
  it("Finance Officer sees billing fields only", async () => {
    const s = await signIn(PHONES.finance);
    const st = await studentByName("Blessing", "Jones");
    const res = await s.get(`/students/${st.id}`);
    expect(res.status).toBe(200);
    expect(res.body.dateOfBirth).toBeUndefined();
    expect(res.body.admissionNumber).toBeTruthy();
  });
  it("a teacher cannot release grades", async () => {
    const s = await signIn(PHONES.teacherMath);
    expect((await s.get("/approvals")).status).toBe(403);
  });
});

describe("no privilege escalation (SOD-06, T18)", () => {
  it("principal cannot put a power they lack into a school role", async () => {
    const s = await signIn(PHONES.principal);
    const res = await s.post("/roles", { name: "Cashier helper", permissions: ["payment.record"] });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN"); // principal also lacks role.manage
  });
  it("owner cannot put an owner-only power into a school role", async () => {
    const s = await signIn(PHONES.owner);
    const res = await s.post("/roles", { name: "Helper", permissions: ["support.grant"] });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ROLE_ESCALATION");
  });
  it("owner can make a school role from powers they hold", async () => {
    const s = await signIn(PHONES.owner);
    const res = await s.post("/roles", {
      name: "Money viewer",
      permissions: ["finance.read", "dashboard.read"],
    });
    expect(res.status).toBe(201);
  });
  it("principal cannot give the Finance Officer role (does not hold its powers)", async () => {
    const s = await signIn(PHONES.principal);
    const [m] = await adminSql<{ id: string }>(
      "SELECT m.id FROM school_memberships m JOIN users u ON u.id = m.user_id WHERE u.phone = $1",
      [PHONES.teacherScience],
    );
    // Teacher may always be given (D54); Finance Officer has payment powers the principal lacks.
    const res = await s.post(`/staff/${m!.id}/roles`, {
      roleIds: ["00000000-0000-7000-8000-000000000106", "00000000-0000-7000-8000-000000000105"],
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ROLE_ESCALATION");
  });
  it("nobody can change their own roles (SOD-05)", async () => {
    const s = await signIn(PHONES.principal);
    const me = await s.get("/auth/me");
    const [m] = await adminSql<{ id: string }>("SELECT id FROM school_memberships WHERE user_id = $1", [
      me.body.user.id,
    ]);
    expect(
      (await s.post(`/staff/${m!.id}/roles`, { roleIds: ["00000000-0000-7000-8000-000000000102"] })).status,
    ).toBe(403);
  });
});

describe("parents never reach staff routes (T28)", () => {
  it("parent gets 403 on staff endpoints", async () => {
    const s = await signIn(PHONES.parent);
    expect((await s.get("/students")).status).toBe(403);
    expect((await s.get("/gradesheets")).status).toBe(403);
  });
});
