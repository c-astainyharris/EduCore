// T16, T17: switched-off and view-only features (7.2, ENT-02, ENT-04).
import { describe, expect, it } from "vitest";
import { PHONES, schoolId, signIn, studentByName } from "./helpers.js";

describe("feature switches (T16, T17)", () => {
  it("a feature not in the plan returns FEATURE_OFF", async () => {
    const s = await signIn(PHONES.rmsOwner);
    const st = await studentByName("Zoe", "Gaye");
    const res = await s.get(`/students/${st.id}/statement`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FEATURE_OFF");
  });
  it("only the EduCore team can switch features", async () => {
    const owner = await signIn(PHONES.owner);
    const sha = await schoolId("SHA");
    expect(
      (await owner.patch(`/platform/schools/${sha}/features/fees`, { state: "off", reason: "trying" }))
        .status,
    ).toBe(403);
  });
  it("view-only lets staff read but not write, then switching back on restores it", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const sha = await schoolId("SHA");
    const st = await studentByName("Mercy", "Paye");
    const fo = await signIn(PHONES.finance);

    const ro = await admin.patch(`/platform/schools/${sha}/features/fees`, {
      state: "read_only",
      until: "2027-01-15",
      reason: "Semester 1 fee unpaid (non-payment)",
    });
    expect(ro.status).toBe(200);
    expect((await fo.get(`/students/${st.id}/statement`)).status).toBe(200);
    const write = await fo.post(
      "/payments",
      { studentId: st.id, amountMinor: 500, currency: "USD", method: "cash", receivedOn: "2026-12-14" },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(write.status).toBe(403);
    expect(write.body.error.code).toBe("FEATURE_READ_ONLY");

    expect(
      (
        await admin.patch(`/platform/schools/${sha}/features/fees`, {
          state: "on",
          reason: "Fees paid in full",
        })
      ).status,
    ).toBe(200);
    const again = await fo.post(
      "/payments",
      { studentId: st.id, amountMinor: 500, currency: "USD", method: "cash", receivedOn: "2026-12-14" },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(again.status).toBe(201);
  });
  it("dependencies are enforced (7.1)", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const sha = await schoolId("SHA");
    const res = await admin.patch(`/platform/schools/${sha}/features/report_cards`, {
      state: "off",
      reason: "test dependency",
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("FEATURE_NEEDS");
  });
  it("the school's plan page lists every feature", async () => {
    const s = await signIn(PHONES.owner);
    const res = await s.get("/school/plan");
    expect(res.body.plan).toBe("full");
    expect(res.body.features.find((f: { code: string }) => f.code === "student_portal").state).toBe("on");
  });
});
