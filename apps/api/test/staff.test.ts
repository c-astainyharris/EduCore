// Staff accounts: add by phone with a set-up code, redeem it, turn access off and on, reset codes
// (STF-01, STF-02, STF-07, AUTH-07, AUTH-09, SOD-04, SOD-05, SOD-06, D54).
import request from "supertest";
import { describe, expect, it } from "vitest";
import { adminSql, app, jobs, PHONES, signIn } from "./helpers.js";
import { DEV_PASSWORD } from "../../../prisma/seed/constants.js";

const ROLE = {
  owner: "00000000-0000-7000-8000-000000000101",
  principal: "00000000-0000-7000-8000-000000000102",
  financeOfficer: "00000000-0000-7000-8000-000000000105",
  teacher: "00000000-0000-7000-8000-000000000106",
  parent: "00000000-0000-7000-8000-000000000107",
};
const NEW_PASSWORD = "Rain-season-2027";

const activate = (identifier: string, code: string, password = NEW_PASSWORD) =>
  request(app()).post("/api/v1/auth/activate").send({ identifier, code, password });
const login = (identifier: string, password: string) =>
  request(app()).post("/api/v1/auth/login").send({ identifier, password });
const membershipOf = async (phone: string, schoolCode = "SHA") =>
  (
    await adminSql<{ id: string }>(
      `SELECT m.id FROM school_memberships m JOIN users u ON u.id = m.user_id JOIN schools s ON s.id = m.school_id
       WHERE u.phone = $1 AND s.code = $2`,
      [phone, schoolCode],
    )
  )[0]!.id;

describe("adding staff (STF-01, STF-02)", () => {
  it("adds a new teacher by local phone number and gives a one-time set-up code", async () => {
    jobs.sent.length = 0;
    const owner = await signIn(PHONES.owner);
    const res = await owner.post("/staff", {
      fullName: "Mary T. Wesseh",
      phone: "0770 555 101",
      roleIds: [ROLE.teacher],
    });
    expect(res.status).toBe(201);
    expect(res.body.phone).toBe("+231770555101");
    expect(res.body.setupCode).toMatch(/^\d{8}$/);
    expect(res.body.smsQueued).toBe(true);
    expect(jobs.sent.some((j) => j.name === "sms.send")).toBe(true);

    // Only a hash is stored, never the code itself.
    const [stored] = await adminSql<{ code_hash: string; purpose: string }>(
      "SELECT c.code_hash, c.purpose FROM account_codes c JOIN users u ON u.id = c.user_id WHERE u.phone = '+231770555101'",
    );
    expect(stored!.purpose).toBe("setup");
    expect(stored!.code_hash).not.toContain(res.body.setupCode);

    const list = await owner.get("/staff");
    expect(list.body.data.some((m: { name: string }) => m.name === "Mary T. Wesseh")).toBe(true);
  });

  it("the new person cannot sign in before setting a password, then sets one with the code", async () => {
    const owner = await signIn(PHONES.owner);
    const add = await owner.post("/staff", {
      fullName: "Daniel K. Flomo",
      phone: "0770555102",
      roleIds: [ROLE.teacher],
    });
    const code: string = add.body.setupCode;
    expect((await login("0770555102", NEW_PASSWORD)).status).toBe(401);

    const wrong = await activate("0770555102", code === "00000000" ? "11111111" : "00000000");
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe("CODE_INVALID");

    const weak = await activate("0770555102", code, "password123");
    expect(weak.body.error.code).toBe("PASSWORD_WEAK");

    const ok = await activate("0770 555 102", `${code.slice(0, 4)} ${code.slice(4)}`);
    expect(ok.status).toBe(200);
    expect(ok.body.purpose).toBe("setup");
    expect((await login("0770555102", NEW_PASSWORD)).status).toBe(200);

    // A code works once.
    expect((await activate("0770555102", code, "Another-long-pass-1")).body.error.code).toBe("CODE_INVALID");
  });

  it("an unknown phone gets the same answer as a wrong code", async () => {
    const res = await activate("0770999999", "12345678");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("CODE_INVALID");
  });

  it("refuses to add the same person twice", async () => {
    const owner = await signIn(PHONES.owner);
    const res = await owner.post("/staff", {
      fullName: "Samuel Again",
      phone: PHONES.teacherMath,
      roleIds: [ROLE.teacher],
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("ALREADY_STAFF");
  });

  it("someone who already has an EduCore password from another school gets no code", async () => {
    const owner = await signIn(PHONES.owner);
    const res = await owner.post("/staff", {
      fullName: "Annie B. Freeman",
      phone: "+231770000061",
      roleIds: [ROLE.teacher],
    });
    expect(res.status).toBe(201);
    expect(res.body.hasPassword).toBe(true);
    expect(res.body.setupCode).toBeNull();
  });

  it("refuses a phone number that is not a phone number", async () => {
    const owner = await signIn(PHONES.owner);
    const res = await owner.post("/staff", { fullName: "No Phone", phone: "hello", roleIds: [ROLE.teacher] });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });
});

describe("who may give which role (SOD-06, D54)", () => {
  it("the principal may add a teacher", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.post("/staff", {
      fullName: "Ruth M. Kpoto",
      phone: "0770555103",
      roleIds: [ROLE.teacher],
    });
    expect(res.status).toBe(201);
  });
  it("the principal may not add a Finance Officer or an Owner", async () => {
    const p = await signIn(PHONES.principal);
    const fin = await p.post("/staff", {
      fullName: "Cash Person",
      phone: "0770555104",
      roleIds: [ROLE.financeOfficer],
    });
    expect(fin.body.error.code).toBe("ROLE_ESCALATION");
    const own = await p.post("/staff", {
      fullName: "Second Owner",
      phone: "0770555105",
      roleIds: [ROLE.owner],
    });
    expect(own.body.error.code).toBe("ROLE_ESCALATION");
  });
  it("the owner may add a Finance Officer", async () => {
    const o = await signIn(PHONES.owner);
    const res = await o.post("/staff", {
      fullName: "Josephine Sirleaf",
      phone: "0770555106",
      roleIds: [ROLE.financeOfficer],
    });
    expect(res.status).toBe(201);
  });
  it("parent and student roles are not given from the staff list", async () => {
    const o = await signIn(PHONES.owner);
    const res = await o.post("/staff", {
      fullName: "Not Staff",
      phone: "0770555107",
      roleIds: [ROLE.parent],
    });
    expect(res.body.error.code).toBe("INVALID_STATE");
  });
  it("a teacher cannot add staff", async () => {
    const t = await signIn(PHONES.teacherMath);
    const res = await t.post("/staff", { fullName: "Friend", phone: "0770555108", roleIds: [ROLE.teacher] });
    expect(res.status).toBe(403);
  });
});

describe("turning access off and on (STF-07, AUTH-09)", () => {
  it("signs the person out of the school at once and keeps them out until turned back on", async () => {
    const teacher = await signIn(PHONES.teacherScience);
    expect((await teacher.get("/auth/me")).status).toBe(200);
    const owner = await signIn(PHONES.owner);
    const id = await membershipOf(PHONES.teacherScience);

    expect((await owner.post(`/staff/${id}/disable`)).status).toBe(200);
    expect((await teacher.get("/students")).status).toBe(401);
    // The password is still right, but there is no school left to open, so sign-in is refused.
    expect((await login(PHONES.teacherScience, DEV_PASSWORD)).status).toBe(401);
    const staff = await owner.get("/staff");
    expect(staff.body.data.find((m: { membershipId: string }) => m.membershipId === id).status).toBe(
      "disabled",
    );

    expect((await owner.post(`/staff/${id}/enable`)).status).toBe(200);
    const back = await signIn(PHONES.teacherScience);
    expect((await back.get("/students")).status).toBe(200);
  });
  it("nobody turns off their own access (SOD-05)", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.post(`/staff/${await membershipOf(PHONES.principal)}/disable`);
    expect(res.status).toBe(403);
  });
  it("the owner cannot be turned off; only an owner may act on an owner (SOD-04)", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.post(`/staff/${await membershipOf(PHONES.owner)}/disable`);
    expect(res.body.error.code).toBe("ROLE_ESCALATION");
  });
  it("another school's owner cannot touch this school's staff", async () => {
    const rms = await signIn(PHONES.rmsOwner);
    const res = await rms.post(`/staff/${await membershipOf(PHONES.teacherMath)}/disable`);
    expect(res.status).toBe(404);
  });
});

describe("new code for a forgotten password (AUTH-07)", () => {
  it("lets the person choose a new password and signs out their old sessions", async () => {
    const owner = await signIn(PHONES.owner);
    const add = await owner.post("/staff", {
      fullName: "Peter S. Gbor",
      phone: "0770555109",
      roleIds: [ROLE.teacher],
    });
    await activate("0770555109", add.body.setupCode);
    const old = request.agent(app());
    expect(
      (await old.post("/api/v1/auth/login").send({ identifier: "0770555109", password: NEW_PASSWORD }))
        .status,
    ).toBe(200);

    const reset = await owner.post(`/staff/${add.body.membershipId}/reset-code`);
    expect(reset.status).toBe(200);
    expect(reset.body.purpose).toBe("reset");
    // The old password keeps working until the code is used.
    expect((await login("0770555109", NEW_PASSWORD)).status).toBe(200);

    expect((await activate("0770555109", reset.body.code, "Dry-season-2028")).status).toBe(200);
    expect((await old.get("/api/v1/auth/me")).status).toBe(401);
    expect((await login("0770555109", NEW_PASSWORD)).status).toBe(401);
    expect((await login("0770555109", "Dry-season-2028")).status).toBe(200);
  });
  it("a new code replaces the old one", async () => {
    const owner = await signIn(PHONES.owner);
    const id = await membershipOf(PHONES.teacherMath);
    const first = await owner.post(`/staff/${id}/reset-code`);
    const second = await owner.post(`/staff/${id}/reset-code`);
    expect((await activate(PHONES.teacherMath, first.body.code, "Some-new-pass-99")).body.error.code).toBe(
      "CODE_INVALID",
    );
    // Do not use the second code: keep the seeded password for other tests.
    await adminSql(
      "UPDATE account_codes SET revoked_at = now() WHERE used_at IS NULL AND revoked_at IS NULL",
    );
    void second;
  });
  it("a code dies after 5 wrong tries", async () => {
    const owner = await signIn(PHONES.owner);
    const add = await owner.post("/staff", {
      fullName: "Grace B. Kollie",
      phone: "0770555110",
      roleIds: [ROLE.teacher],
    });
    const code: string = add.body.setupCode;
    const wrong = code === "12345678" ? "87654321" : "12345678";
    for (let i = 0; i < 5; i++) await activate("0770555110", wrong);
    expect((await activate("0770555110", code)).body.error.code).toBe("CODE_INVALID");
  });
});

describe("account code storage", () => {
  it("the app role can never delete codes", async () => {
    await expect(adminSql("SET ROLE educore_app; DELETE FROM account_codes")).rejects.toThrow(
      /permission denied/,
    );
  });
});
