// Delegations and school roles (5.5, STF-04, D47, SOD-06): lend approval powers
// for up to 90 days, edit and archive school roles, relabel built-in roles.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, schoolId, signIn, TODAY } from "./helpers.js";

const ROLE = {
  owner: "00000000-0000-7000-8000-000000000101",
  principal: "00000000-0000-7000-8000-000000000102",
  vicePrincipal: "00000000-0000-7000-8000-000000000103",
  registrar: "00000000-0000-7000-8000-000000000104",
  financeOfficer: "00000000-0000-7000-8000-000000000105",
  teacher: "00000000-0000-7000-8000-000000000106",
};

const membershipOf = async (phone: string, schoolCode = "SHA") =>
  (
    await adminSql<{ id: string }>(
      `SELECT m.id FROM school_memberships m JOIN users u ON u.id = m.user_id JOIN schools s ON s.id = m.school_id
       WHERE u.phone = $1 AND s.code = $2`,
      [phone, schoolCode],
    )
  )[0]!.id;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (n: number) => iso(new Date(TODAY.getTime() + n * 86_400_000));

describe("delegations (5.5)", () => {
  it("only someone holding a delegable power can create one", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const res = await teacher.post("/delegations", {
      toMembershipId: await membershipOf(PHONES.vp),
      permissions: ["grades.release"],
      endsOn: plusDays(30),
    });
    expect(res.status).toBe(403);
  });

  it("the granter must hold each power through their own roles", async () => {
    // The owner approves money but holds no attendance or grade powers.
    const owner = await signIn(PHONES.owner);
    const res = await owner.post("/delegations", {
      toMembershipId: await membershipOf(PHONES.vp),
      permissions: ["attendance.amend.old"],
      endsOn: plusDays(30),
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ROLE_ESCALATION");
  });

  it("rejects bad scopes, self-delegation, unknown people and over-long terms", async () => {
    const principal = await signIn(PHONES.principal);
    const vp = await membershipOf(PHONES.vp);
    const own = await membershipOf(PHONES.principal);

    const notDelegable = await principal.post("/delegations", {
      toMembershipId: vp,
      permissions: ["student.read"],
      endsOn: plusDays(30),
    });
    expect(notDelegable.status).toBe(400);

    const tooLong = await principal.post("/delegations", {
      toMembershipId: vp,
      permissions: ["grades.release"],
      endsOn: plusDays(120),
    });
    expect(tooLong.status).toBe(400);

    const self = await principal.post("/delegations", {
      toMembershipId: own,
      permissions: ["grades.release"],
      endsOn: plusDays(30),
    });
    expect(self.status).toBe(400);

    const nobody = await principal.post("/delegations", {
      toMembershipId: "00000000-0000-7000-8000-00000000dead",
      permissions: ["grades.release"],
      endsOn: plusDays(30),
    });
    expect(nobody.status).toBe(404);

    // Approval powers that need a security code cannot go to someone without one.
    const noMfa = await principal.post("/delegations", {
      toMembershipId: vp,
      permissions: ["grades.release"],
      endsOn: plusDays(30),
    });
    expect(noMfa.status).toBe(400);
  });

  it("lends the power until revoked, then takes it back", async () => {
    const principal = await signIn(PHONES.principal);
    const vp = await membershipOf(PHONES.vp);
    const created = await principal.post("/delegations", {
      toMembershipId: vp,
      permissions: ["attendance.amend.old", "promotion.decide"],
      endsOn: plusDays(30),
    });
    expect(created.status).toBe(201);

    // The delegate picks the powers up on the very next request (loadAccess).
    const vpSession = await signIn(PHONES.vp);
    const me = await vpSession.get("/auth/me");
    expect(me.body.permissions).toContain("attendance.amend.old");
    expect(me.body.permissions).toContain("promotion.decide");
    expect(me.body.permissions).not.toContain("grades.release");

    const owner = await signIn(PHONES.owner);
    const list = await owner.get("/delegations");
    const row = list.body.data.find((d: { id: string }) => d.id === created.body.id);
    expect(row.status).toBe("live");
    expect(row.to.name).toBe("Grace M. Doe");
    expect(row.permissions).toEqual(["attendance.amend.old", "promotion.decide"]);

    const revoke = await owner.post(`/delegations/${created.body.id}/revoke`);
    expect(revoke.status).toBe(200);
    const again = await owner.post(`/delegations/${created.body.id}/revoke`);
    expect(again.status).toBe(409);

    const meAfter = await vpSession.get("/auth/me");
    expect(meAfter.body.permissions).not.toContain("attendance.amend.old");
    expect(meAfter.body.permissions).not.toContain("promotion.decide");
  });

  it("shows scheduled, ended and revoked delegations in the list", async () => {
    const owner = await signIn(PHONES.owner);
    const sid = await schoolId("SHA");
    const [u] = await adminSql<{ id: string }>("SELECT id FROM users WHERE phone = $1", [PHONES.owner]);
    const [m] = await adminSql<{ id: string }>(
      "SELECT id FROM school_memberships WHERE school_id = $1 AND user_id = $2",
      [sid, u!.id],
    );
    await adminSql(
      `INSERT INTO delegations (id, school_id, from_membership_id, to_membership_id, scope, starts_on, ends_on, granted_by)
       VALUES
         ('00000000-0000-7000-8000-00000000d001', $1, $2, $2, '{reversal.approve}', $3, $4, $5),
         ('00000000-0000-7000-8000-00000000d002', $1, $2, $2, '{reversal.approve}', $8, $7, $5),
         ('00000000-0000-7000-8000-00000000d003', $1, $2, $2, '{reversal.approve}', $6, $4, $5)`,
      [
        sid,
        m!.id,
        new Date(`${plusDays(-10)}T00:00:00Z`),
        new Date(`${plusDays(-1)}T00:00:00Z`),
        u!.id,
        new Date(`${plusDays(-20)}T00:00:00Z`),
        new Date(`${plusDays(5)}T00:00:00Z`),
        new Date(`${plusDays(2)}T00:00:00Z`),
      ],
    );
    await adminSql(
      "UPDATE delegations SET revoked_at = now() WHERE id = '00000000-0000-7000-8000-00000000d003'",
    );
    const list = await owner.get("/delegations");
    const byId = new Map(
      list.body.data.map((d: { id: string; status: string }) => [d.id, d.status]),
    );
    expect(byId.get("00000000-0000-7000-8000-00000000d001")).toBe("ended");
    expect(byId.get("00000000-0000-7000-8000-00000000d002")).toBe("scheduled");
    expect(byId.get("00000000-0000-7000-8000-00000000d003")).toBe("revoked");
  });
});

describe("school roles (STF-04, D47)", () => {
  it("edits a school role's name and permissions", async () => {
    const owner = await signIn(PHONES.owner);
    const made = await owner.post("/roles", {
      name: "Report Watcher",
      permissions: ["report.read"],
    });
    expect(made.status).toBe(201);

    const id = made.body.id as string;
    const patch = await owner.patch(`/roles/${id}`, {
      name: "Report Lead",
      description: "Watches the reports",
      permissions: ["report.read", "announcement.send"],
    });
    expect(patch.status).toBe(200);

    const roles = await owner.get("/roles");
    const role = roles.body.data.find((r: { id: string }) => r.id === id);
    expect(role.name).toBe("Report Lead");
    expect(role.permissions).toHaveLength(2);
  });

  it("cannot edit built-in or fixed roles", async () => {
    const owner = await signIn(PHONES.owner);
    for (const id of [ROLE.financeOfficer, ROLE.teacher, ROLE.owner]) {
      const res = await owner.patch(`/roles/${id}`, {
        name: "Renamed",
        permissions: ["dashboard.read"],
      });
      expect(res.status).toBe(404);
    }
  });

  it("archives a school role only when nobody holds it", async () => {
    const owner = await signIn(PHONES.owner);
    const made = await owner.post("/roles", {
      name: "Tally Clerk",
      permissions: ["dashboard.read"],
    });
    const id = made.body.id as string;

    // Give it to a new staff member, then archiving must be refused.
    const add = await owner.post("/staff", {
      fullName: "Nehow G. Weseh",
      phone: "0770 555 901",
      roleIds: [id],
    });
    expect(add.status).toBe(201);
    const busy = await owner.post(`/roles/${id}/archive`);
    expect(busy.status).toBe(409);
    expect(busy.body.error.code).toBe("ROLE_IN_USE");

    // An unused school role archives cleanly and leaves the list.
    const spare = await owner.post("/roles", {
      name: "Empty Chair",
      permissions: ["dashboard.read"],
    });
    const spareId = spare.body.id as string;
    const ok = await owner.post(`/roles/${spareId}/archive`);
    expect(ok.status).toBe(200);
    const roles = await owner.get("/roles");
    expect(roles.body.data.some((r: { id: string }) => r.id === spareId)).toBe(false);
  });

  it("relabels a built-in role for this school (D47)", async () => {
    const principal = await signIn(PHONES.principal);
    const res = await principal.put(`/roles/${ROLE.financeOfficer}/label`, { label: "Money Desk" });
    expect(res.status).toBe(200);

    const roles = await principal.get("/roles");
    const role = roles.body.data.find((r: { id: string }) => r.id === ROLE.financeOfficer);
    expect(role.name).toBe("Money Desk");

    // Fixed identity roles keep their names.
    const fixed = await principal.put(`/roles/${ROLE.teacher}/label`, { label: "Class Tutor" });
    expect(fixed.status).toBe(404);
  });
});
