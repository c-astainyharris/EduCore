// EduCore team tools (PLAT-02..05; D71): plans, a new school's first owner, suspension, and
// read-only support access approved by the owner. The RMS school is suspended for one test and
// put back afterwards.
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { app, adminSql, PHONES, schoolId, signIn } from "./helpers.js";

afterAll(async () => {
  await adminSql(`UPDATE schools SET status = 'active' WHERE code = 'RMS'`);
});

describe("plans (7.3)", () => {
  it("a new plan must include what its features need, and codes are unique", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const bad = await admin.post("/platform/plans", {
      code: "cards_only",
      name: "Cards only",
      features: ["report_cards"],
    });
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe("FEATURE_NEEDS");
    const ok = await admin.post("/platform/plans", {
      code: "pilot_roll",
      name: "Pilot roll",
      features: ["attendance"],
    });
    expect(ok.status).toBe(201);
    const again = await admin.post("/platform/plans", {
      code: "pilot_roll",
      name: "Again",
      features: ["attendance"],
    });
    expect(again.body.error.code).toBe("CODE_TAKEN");
    const list = await admin.get("/platform/plans");
    expect(list.body.data.find((p: { code: string }) => p.code === "pilot_roll")).toMatchObject({
      name: "Pilot roll",
      features: ["attendance"],
      isDefault: false,
    });
  });
});

describe("a new school and its first owner (PLAT-01, PLAT-02)", () => {
  let id = "";
  it("creates the school on a plan from the database", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const res = await admin.post("/platform/schools", {
      code: "PLTA",
      name: "Pilot Test Academy",
      county: "Montserrado",
      district: "Greater Monrovia",
      plan: "pilot_roll",
    });
    expect(res.status).toBe(201);
    id = res.body.id;
    const f = await admin.get(`/platform/schools/${id}/features`);
    const on = f.body.data
      .filter((r: { state: string }) => r.state === "on")
      .map((r: { feature: string }) => r.feature);
    expect(on).toEqual(["attendance"]);
    expect(
      (
        await admin.post("/platform/schools", {
          code: "PLTB",
          name: "X School",
          county: "Bong",
          district: "Gbarnga",
          plan: "nope",
        })
      ).status,
    ).toBe(400);
  });

  it("adds the first owner with a set-up code that works; only once", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const res = await admin.post(`/platform/schools/${id}/owner`, {
      fullName: "Grace Tester",
      phone: "0886 900 111",
    });
    expect(res.status).toBe(201);
    expect(res.body.setupCode).toMatch(/^\d{8}$/);
    expect(res.body.smsQueued).toBe(true);
    const second = await admin.post(`/platform/schools/${id}/owner`, {
      fullName: "Other Person",
      phone: "0886 900 112",
    });
    expect(second.status).toBe(409);
    expect(second.body.error.details.reason).toBe("school_has_owner");
    const act = await request(app())
      .post("/api/v1/auth/activate")
      .send({ identifier: "0886900111", code: res.body.setupCode, password: "Plantain-chips-2027" });
    expect(act.status).toBe(200);
    const [role] = await adminSql<{ code: string }>(
      `SELECT r.code FROM membership_roles mr JOIN roles r ON r.id = mr.role_id JOIN school_memberships m ON m.id = mr.membership_id
       JOIN users u ON u.id = m.user_id WHERE u.phone = '+231886900111'`,
    );
    expect(role!.code).toBe("owner");
  });

  it("an EduCore team account cannot be made a school owner (PLAT-06)", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const res = await admin.post(`/platform/schools/${id}/owner`, {
      fullName: "Team",
      phone: PHONES.superAdmin,
    });
    expect([400, 409]).toContain(res.status);
  });
});

describe("suspend and reactivate (PLAT-03)", () => {
  it("signs everyone out, refuses sign-in, and lets them back after reactivation", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const rms = await schoolId("RMS");
    const owner = await signIn(PHONES.rmsOwner);
    expect((await owner.get("/auth/me")).status).toBe(200);

    expect((await admin.post(`/platform/schools/${rms}/suspend`, { reason: "short" })).status).toBe(400);
    const s = await admin.post(`/platform/schools/${rms}/suspend`, {
      reason: "Unpaid for the first semester",
    });
    expect(s.status).toBe(200);
    expect(s.body.sessionsEnded).toBeGreaterThanOrEqual(1);
    expect((await owner.get("/auth/me")).status).toBe(401);
    await expect(signIn(PHONES.rmsOwner)).rejects.toThrow();
    expect(
      (await admin.post(`/platform/schools/${rms}/suspend`, { reason: "Unpaid for the first semester" }))
        .status,
    ).toBe(409);

    const [log] = await adminSql<{ action: string; reason: string }>(
      `SELECT action, reason FROM audit_logs WHERE school_id = $1 AND action = 'school.suspend'`,
      [rms],
    );
    expect(log).toMatchObject({ action: "school.suspend", reason: "Unpaid for the first semester" });

    expect(
      (await admin.post(`/platform/schools/${rms}/reactivate`, { reason: "Paid in full on 20 December" }))
        .status,
    ).toBe(200);
    expect((await (await signIn(PHONES.rmsOwner)).get("/auth/me")).status).toBe(200);
  });
});

describe("support access (PLAT-04, PLAT-05, D30)", () => {
  let grant = "";
  it("without an allowed grant, school pages do not exist for the EduCore team", async () => {
    const admin = await signIn(PHONES.superAdmin);
    expect((await admin.get("/students")).status).toBe(404);
    const sha = await schoolId("SHA");
    const res = await admin.post("/platform/support-grants", {
      schoolId: sha,
      reason: "Help with the Grade 7A roll",
      hours: 3,
    });
    expect(res.status).toBe(201);
    grant = res.body.id;
    // Asked, not yet allowed: still nothing.
    expect((await admin.post(`/platform/support-grants/${grant}/enter`)).status).toBe(409);
  });

  it("only the owner allows it; then the team can read, never change, and every request is logged", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    expect((await teacher.post(`/support-grants/${grant}/approve`, { hours: 2 })).status).toBe(403);
    const owner = await signIn(PHONES.owner);
    const list = await owner.get("/support-grants");
    expect(list.body.data[0]).toMatchObject({
      id: grant,
      status: "pending",
      hours: 3,
      reason: "Help with the Grade 7A roll",
    });
    const ok = await owner.post(`/support-grants/${grant}/approve`, { hours: 2 });
    expect(ok.status).toBe(200);

    const admin = await signIn(PHONES.superAdmin);
    expect((await admin.post(`/platform/support-grants/${grant}/enter`)).status).toBe(200);
    const me = await admin.get("/auth/me");
    expect(me.body.school.code).toBe("SHA");
    expect(me.body.support.grantId).toBe(grant);
    const students = await admin.get("/students");
    expect(students.status).toBe(200);
    expect(students.body.data.length).toBeGreaterThan(0);
    const write = await admin.post("/announcements", { title: "x", body: "y" });
    expect(write.status).toBe(403);
    expect(write.body.error.code).toBe("SUPPORT_READ_ONLY");

    const logged = await adminSql<{ action: string; target_id: string }>(
      `SELECT action, target_id FROM audit_logs WHERE support_grant_id = $1 ORDER BY created_at`,
      [grant],
    );
    expect(logged.map((l) => `${l.action} ${l.target_id}`)).toEqual(
      expect.arrayContaining([
        "support.enter " + grant,
        "support.read GET /auth/me",
        "support.read GET /students",
      ]),
    );
  });

  it("the owner can end it at once; the team's session leaves the school", async () => {
    const owner = await signIn(PHONES.owner);
    const admin = await signIn(PHONES.superAdmin);
    expect((await admin.post(`/platform/support-grants/${grant}/enter`)).status).toBe(200);
    expect((await admin.get("/students")).status).toBe(200);
    expect((await owner.post(`/support-grants/${grant}/end`)).body.status).toBe("ended");
    expect((await admin.get("/students")).status).toBe(404);
    expect((await admin.post(`/platform/support-grants/${grant}/enter`)).status).toBe(409);
  });

  it("an expired grant stops working by itself", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const owner = await signIn(PHONES.owner);
    const sha = await schoolId("SHA");
    const g = (
      await admin.post("/platform/support-grants", {
        schoolId: sha,
        reason: "Check the fee report totals",
        hours: 1,
      })
    ).body.id;
    await owner.post(`/support-grants/${g}/approve`, { hours: 1 });
    expect((await admin.post(`/platform/support-grants/${g}/enter`)).status).toBe(200);
    await adminSql(
      `UPDATE support_grants SET starts_at = starts_at - interval '2 hours', expires_at = expires_at - interval '2 hours' WHERE id = $1`,
      [g],
    );
    expect((await admin.get("/students")).status).toBe(404);
    const all = await admin.get("/platform/support-grants");
    expect(all.body.data.find((x: { id: string }) => x.id === g).status).toBe("expired");
  });
});
