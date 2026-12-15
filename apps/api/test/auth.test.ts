// Sign-in, MFA, CSRF and sessions (AUTH-01..09).
import request from "supertest";
import { describe, expect, it } from "vitest";
import { totp } from "../src/security/mfa.js";
import { DEV_PASSWORD, DEV_TOTP_SECRET } from "../../../prisma/seed/constants.js";
import { adminSql, app, PHONES, signIn } from "./helpers.js";

describe("sign in (AUTH-01, AUTH-03)", () => {
  it("same plain message for unknown user and wrong password", async () => {
    const a = await request(app())
      .post("/api/v1/auth/login")
      .send({ identifier: "+231779999999", password: "x".repeat(12) });
    const b = await request(app())
      .post("/api/v1/auth/login")
      .send({ identifier: PHONES.teacherScience, password: "wrong-password-1" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
    expect(a.body.error.message).toBe("Phone number or password is not correct.");
  });
  it("accepts a local Liberian number like 0770 000 020", async () => {
    const res = await request(app())
      .post("/api/v1/auth/login")
      .send({ identifier: "0770 000 020", password: DEV_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.mfaRequired).toBe(false);
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });
  it("locks an account for 15 minutes after 5 failures", async () => {
    for (let i = 0; i < 5; i++)
      await request(app())
        .post("/api/v1/auth/login")
        .send({ identifier: "+231770000022", password: "wrong-password-x" });
    const res = await request(app())
      .post("/api/v1/auth/login")
      .send({ identifier: "+231770000022", password: DEV_PASSWORD });
    expect(res.status).toBe(401);
    await adminSql("UPDATE users SET locked_until = NULL, failed_attempts = 0 WHERE phone = '+231770000022'");
  });
  it("failed sign-in is written to the school's activity log (AUD-02)", async () => {
    const rows = await adminSql("SELECT 1 FROM audit_logs WHERE action = 'auth.sign_in_failed'");
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe("MFA and CSRF (AUTH-04, 18.1)", () => {
  it("a principal must pass the security code before anything else", async () => {
    const agent = request.agent(app());
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ identifier: PHONES.principal, password: DEV_PASSWORD });
    expect(login.body.mfaRequired).toBe(true);
    const blocked = await agent.get("/api/v1/students");
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("MFA_REQUIRED");
    const wrong = await agent
      .post("/api/v1/auth/mfa")
      .set("X-CSRF-Token", login.body.csrfToken)
      .send({ code: "000000" });
    expect(wrong.status).toBe(401);
    const ok = await agent
      .post("/api/v1/auth/mfa")
      .set("X-CSRF-Token", login.body.csrfToken)
      .send({ code: totp(DEV_TOTP_SECRET) });
    expect(ok.status).toBe(200);
    expect((await agent.get("/api/v1/students")).status).toBe(200);
  });
  it("writes without the CSRF token are refused", async () => {
    const s = await signIn(PHONES.teacherMath);
    const res = await s.agent.post("/api/v1/auth/logout");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("CSRF_FAILED");
  });
  it("sign out ends the session", async () => {
    const s = await signIn(PHONES.teacherMath);
    expect((await s.post("/auth/logout")).status).toBe(204);
    expect((await s.get("/auth/me")).status).toBe(401);
  });
  it("/auth/me returns roles, permissions and features for the UI; registrar is also Finance Officer (D41)", async () => {
    const s = await signIn(PHONES.registrarFinance);
    const me = await s.get("/auth/me");
    expect(me.body.roles.sort()).toEqual(["finance_officer", "registrar"]);
    expect(me.body.permissions).toContain("admission.manage");
    expect(me.body.permissions).toContain("payment.record");
    expect(me.body.features.fees).toBe("on");
  });
});
