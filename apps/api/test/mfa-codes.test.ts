// Recovery codes and security-app reset (AUTH-04, AUTH-09): a spare code signs in once,
// a wrong or reused one fails, and staff with user.manage can reset a member's security app.
import request from "supertest";
import { describe, expect, it } from "vitest";
import { adminSql, app, PHONES, signIn } from "./helpers.js";
import { totp } from "../src/security/mfa.js";
import { DEV_PASSWORD } from "../../../prisma/seed/constants.js";

const membershipOf = async (phone: string) =>
  (
    await adminSql<{ id: string }>(
      `SELECT m.id FROM school_memberships m JOIN users u ON u.id = m.user_id
       JOIN schools s ON s.id = m.school_id WHERE u.phone = $1 AND s.code = 'SHA'`,
      [phone],
    )
  )[0]!.id;

/** Raw sign-in that stops before the security-code step; teachers do not need it. */
async function loginRaw(identifier: string) {
  const agent = request.agent(app());
  const res = await agent.post("/api/v1/auth/login").send({ identifier, password: DEV_PASSWORD });
  expect(res.status).toBe(200);
  return { agent, csrf: res.body.csrfToken as string };
}
const mfa = (agent: request.Agent, csrf: string, code: string) =>
  agent.post("/api/v1/auth/mfa").set("X-CSRF-Token", csrf).send({ code });
const logout = (agent: request.Agent, csrf: string) =>
  agent.post("/api/v1/auth/logout").set("X-CSRF-Token", csrf).send({});

describe("security-code recovery and reset (AUTH-04, AUTH-09)", () => {
  it("a spare code signs in once; the same code again and a wrong one fail", async () => {
    const t = await loginRaw(PHONES.teacherMath);
    const enr = await t.agent
      .post("/api/v1/auth/mfa/enroll")
      .set("X-CSRF-Token", t.csrf)
      .send({});
    expect(enr.status).toBe(200);

    const ok = await mfa(t.agent, t.csrf, totp(enr.body.secret));
    expect(ok.status).toBe(200);
    const codes = ok.body.recoveryCodes as string[];
    expect(codes).toHaveLength(10);
    await logout(t.agent, ok.body.csrfToken);

    // A fresh sign-in can use a spare code — typed with a dash, as it was written down.
    const t2 = await loginRaw(PHONES.teacherMath);
    const dashed = `${codes[0]!.slice(0, 4)}-${codes[0]!.slice(4)}`;
    const used = await mfa(t2.agent, t2.csrf, dashed);
    expect(used.status).toBe(200);
    expect(used.body.ok).toBe(true);
    await logout(t2.agent, used.body.csrfToken);

    const t3 = await loginRaw(PHONES.teacherMath);
    const replay = await mfa(t3.agent, t3.csrf, codes[0]!);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("UNAUTHENTICATED");
    const wrong = await mfa(t3.agent, t3.csrf, "zzzzzzzzzz");
    expect(wrong.status).toBe(401);
  });

  it("staff with user.manage reset a member's security app; self and non-managers are refused", async () => {
    const owner = await signIn(PHONES.owner);
    const mid = await membershipOf(PHONES.teacherMath);

    // A teacher cannot reset anyone's security app.
    const teacher = await signIn(PHONES.teacherScience);
    expect((await teacher.post(`/staff/${mid}/mfa-reset`)).status).toBe(403);

    // Nobody resets their own access (SOD-05).
    const selfMid = await membershipOf(PHONES.owner);
    expect((await owner.post(`/staff/${selfMid}/mfa-reset`)).status).toBe(403);

    const res = await owner.post(`/staff/${mid}/mfa-reset`);
    expect(res.status).toBe(200);
    expect(res.body.hadMfa).toBe(true);

    // The secret and every spare code are gone.
    const [u] = await adminSql<{ mfa_enabled: boolean; mfa_secret_enc: string | null }>(
      "SELECT mfa_enabled, mfa_secret_enc FROM users WHERE phone = $1",
      [PHONES.teacherMath],
    );
    expect(u!.mfa_enabled).toBe(false);
    expect(u!.mfa_secret_enc).toBeNull();
    const left = await adminSql(
      "SELECT c.id FROM mfa_recovery_codes c JOIN users u ON u.id = c.user_id WHERE u.phone = $1",
      [PHONES.teacherMath],
    );
    expect(left).toHaveLength(0);

    // At next sign-in the teacher can set up a new security app.
    const t = await loginRaw(PHONES.teacherMath);
    const enr = await t.agent
      .post("/api/v1/auth/mfa/enroll")
      .set("X-CSRF-Token", t.csrf)
      .send({});
    expect(enr.status).toBe(200);
  });

  it("spare codes can be made again with the password; old ones stop working", async () => {
    // Set the app up again (the previous test left it reset).
    const t = await loginRaw(PHONES.teacherMath);
    const enr = await t.agent
      .post("/api/v1/auth/mfa/enroll")
      .set("X-CSRF-Token", t.csrf)
      .send({});
    const first = await mfa(t.agent, t.csrf, totp(enr.body.secret));
    expect(first.status).toBe(200);
    const oldCodes = first.body.recoveryCodes as string[];
    const csrf = first.body.csrfToken as string;
    const authed = (path: string) => t.agent.get(path).set("X-CSRF-Token", csrf);

    const status = await authed("/api/v1/auth/mfa/recovery-codes");
    expect(status.status).toBe(200);
    expect(status.body).toEqual({ enabled: true, unused: 10 });

    // A wrong password makes nothing; the right one replaces every unused code.
    const wrong = await t.agent
      .post("/api/v1/auth/mfa/recovery-codes")
      .set("X-CSRF-Token", csrf)
      .send({ password: "not-the-password" });
    expect(wrong.status).toBe(401);
    const made = await t.agent
      .post("/api/v1/auth/mfa/recovery-codes")
      .set("X-CSRF-Token", csrf)
      .send({ password: DEV_PASSWORD });
    expect(made.status).toBe(200);
    const newCodes = made.body.recoveryCodes as string[];
    expect(newCodes).toHaveLength(10);
    const viewed = await t.agent
      .post("/api/v1/auth/mfa/recovery-codes/view")
      .set("X-CSRF-Token", csrf)
      .send({ password: DEV_PASSWORD });
    expect(viewed.status).toBe(200);
    expect(viewed.body.recoveryCodes).toEqual(newCodes);
    expect(await authed("/api/v1/auth/mfa/recovery-codes").then((r) => r.body.unused)).toBe(10);
    await logout(t.agent, csrf);

    // An old code no longer signs in; a new one does.
    const t2 = await loginRaw(PHONES.teacherMath);
    const stale = await mfa(t2.agent, t2.csrf, oldCodes[0]!);
    expect(stale.status).toBe(401);
    await logout(t2.agent, t2.csrf).catch(() => undefined);

    const t3 = await loginRaw(PHONES.teacherMath);
    const fresh = await mfa(t3.agent, t3.csrf, newCodes[0]!);
    expect(fresh.status).toBe(200);
    await logout(t3.agent, fresh.body.csrfToken);

    // Leave the account without MFA for the test files that run after this one.
    const owner = await signIn(PHONES.owner);
    const mid = await membershipOf(PHONES.teacherMath);
    expect((await owner.post(`/staff/${mid}/mfa-reset`)).status).toBe(200);
  });
});
