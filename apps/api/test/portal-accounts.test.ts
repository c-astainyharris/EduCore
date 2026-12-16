// Parent and student sign-in: invitations, sign-in slips, hiding a child, turning accounts off,
// signing out everywhere and the parent SMS password code (PRT-01..04, PRT-06, PRT-08, STU-07, AUTH-10).
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { adminSql, app, PHONES, signIn, studentByName } from "./helpers.js";

const NEW_PASSWORD = "Cassava-leaf-2027";
const activate = (identifier: string, code: string, password = NEW_PASSWORD) =>
  request(app()).post("/api/v1/auth/activate").send({ identifier, code, password });
const login = (identifier: string, password: string) =>
  request(app()).post("/api/v1/auth/login").send({ identifier, password });

async function sectionId(className: string, school = "SHA"): Promise<string> {
  const rows = await adminSql<{ id: string }>(
    `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id JOIN schools sc ON sc.id = s.school_id
     WHERE c.name = $1 AND sc.code = $2 ORDER BY s.name LIMIT 1`,
    [className, school],
  );
  return rows[0]!.id;
}
const restoreParentPassword = () =>
  adminSql(
    `UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE phone = $1) WHERE phone = $2`,
    [PHONES.teacherMath, PHONES.parent],
  );

afterAll(async () => {
  // Leave Rebecca S. Toe as the seed made her, for the parent page tests.
  await restoreParentPassword();
  await adminSql(
    `UPDATE school_memberships SET status = 'active' WHERE user_id = (SELECT id FROM users WHERE phone = $1)`,
    [PHONES.parent],
  );
  await adminSql(`UPDATE student_guardians SET portal_access = true, portal_access_reason = NULL`);
});

describe("parent and student account list (13.6.3)", () => {
  it("shows each parent of a class with their sign-in status", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.get(`/portal-accounts?kind=parent&sectionId=${await sectionId("Grade 7")}`);
    expect(res.status).toBe(200);
    const rebecca = res.body.data.find((r: { name: string }) => r.name === "Rebecca S. Toe");
    expect(rebecca.status).toBe("active");
    expect(rebecca.signInWith).toBe("0770 000 050");
    expect(res.body.data.some((r: { status: string }) => r.status === "not_invited")).toBe(true);
  });
  it("a teacher cannot see the list", async () => {
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get("/portal-accounts?kind=parent")).status).toBe(403);
  });
});

describe("inviting parents (PRT-01, PRT-02, PRT-04)", () => {
  it("invites every parent of a class who has no account and returns printable slips once", async () => {
    const p = await signIn(PHONES.principal);
    const sec = await sectionId("Grade 7");
    const res = await p.post(`/sections/${sec}/parent-invites`);
    expect(res.status).toBe(200);
    expect(res.body.slips.length).toBeGreaterThan(3);
    expect(res.body.skipped).toBeGreaterThanOrEqual(1); // Rebecca already signs in
    const slip = res.body.slips[0];
    expect(slip.kind).toBe("parent");
    expect(slip.code).toMatch(/^\d{8}$/);
    expect(slip.smsQueued).toBe(true);
    expect(slip.children[0]).toMatch(/Grade 7/);

    // Asking again does not make new codes for people who already have one.
    const again = await p.post(`/sections/${sec}/parent-invites`);
    expect(again.body.slips).toHaveLength(0);

    // The parent sets a password with the code from the slip and sees their child.
    const phone = slip.signInWith.replace(/\s/g, "");
    expect((await activate(phone, slip.code)).status).toBe(200);
    const agent = request.agent(app());
    const li = await agent.post("/api/v1/auth/login").send({ identifier: phone, password: NEW_PASSWORD });
    expect(li.status).toBe(200);
    expect(li.body.isPortal).toBe(true);
    const kids = await agent.get("/api/v1/portal/students");
    expect(kids.status).toBe(200);
    expect(kids.body.data).toHaveLength(1);

    const [inv] = await adminSql<{ used_at: Date | null }>(
      `SELECT i.used_at FROM portal_invites i JOIN users u ON u.id = i.user_id WHERE u.phone = $1`,
      [`+231${phone.slice(1)}`],
    );
    expect(inv!.used_at).not.toBeNull();
  });

  it("a parent whose link is not confirmed cannot be invited until it is confirmed (STU-07)", async () => {
    const st = await studentByName("Peter", "Doe");
    const [g] = await adminSql<{ id: string }>(
      `INSERT INTO guardians (id, school_id, full_name, phone) VALUES (gen_random_uuid(), $1, 'Comfort P. Doe', '+231770777001') RETURNING id`,
      [st.school_id],
    );
    const [link] = await adminSql<{ id: string }>(
      `INSERT INTO student_guardians (id, school_id, student_id, guardian_id, relationship) VALUES (gen_random_uuid(), $1, $2, $3, 'Aunt') RETURNING id`,
      [st.school_id, st.id, g!.id],
    );
    const p = await signIn(PHONES.principal);
    const first = await p.post(`/guardians/${g!.id}/portal-invite`);
    expect(first.status).toBe(409);
    expect(first.body.error.code).toBe("NOT_VERIFIED");
    expect((await p.post(`/guardian-links/${link!.id}/verify`)).status).toBe(200);
    const second = await p.post(`/guardians/${g!.id}/portal-invite`);
    expect(second.status).toBe(200);
    expect(second.body.slips[0].children[0]).toMatch(/Peter Doe/);
  });
});

describe("student sign-in slips (PRT-03, D48)", () => {
  it("makes slips for a class whose level allows student sign-in; the student signs in with the number", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.post(`/sections/${await sectionId("Grade 7")}/student-sign-in`);
    expect(res.status).toBe(200);
    const slip = res.body.slips[0];
    expect(slip.kind).toBe("student");
    expect(slip.signInWith).toMatch(/^SHA-/);
    expect(slip.smsQueued).toBe(false);
    expect((await activate(slip.signInWith, slip.code)).status).toBe(200);
    const li = await login(slip.signInWith, NEW_PASSWORD);
    expect(li.status).toBe(200);
    expect(li.body.isPortal).toBe(true);
  });
  it("refuses Nursery and KG children", async () => {
    const p = await signIn(PHONES.principal);
    const kid = await studentByName("Little", "Toe");
    const res = await p.post(`/students/${kid.id}/student-sign-in`);
    expect(res.status).toBe(409);
  });
  it("a school without the student page in its plan cannot make student slips", async () => {
    const rms = await signIn(PHONES.rmsOwner);
    const res = await rms.post(`/sections/${await sectionId("Grade 7")}/student-sign-in`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FEATURE_OFF");
  });
});

describe("hiding a child, turning accounts off, signing out everywhere (PRT-06, PRT-08)", () => {
  it("hides one child from one parent at once, with a reason, and shows them again", async () => {
    const parent = await signIn(PHONES.parent);
    expect((await parent.get("/portal/students")).body.data).toHaveLength(2);
    const aaron = await studentByName("Aaron", "Toe");
    const [link] = await adminSql<{ id: string }>(
      `SELECT l.id FROM student_guardians l JOIN guardians g ON g.id = l.guardian_id WHERE l.student_id = $1 AND g.phone = $2`,
      [aaron.id, PHONES.parent],
    );
    const p = await signIn(PHONES.principal);
    expect((await p.post(`/guardian-links/${link!.id}/portal-access`, { visible: false })).status).toBe(400);
    expect(
      (
        await p.post(`/guardian-links/${link!.id}/portal-access`, {
          visible: false,
          reason: "Court order received today.",
        })
      ).status,
    ).toBe(200);
    const kids = await parent.get("/portal/students");
    expect(kids.body.data).toHaveLength(1);
    expect((await parent.get(`/portal/students/${aaron.id}/attendance`)).status).toBe(404);
    await p.post(`/guardian-links/${link!.id}/portal-access`, { visible: true });
    expect((await parent.get("/portal/students")).body.data).toHaveLength(2);
  });
  it("turning a parent account off signs them out; turning it on lets them back", async () => {
    const parent = await signIn(PHONES.parent);
    const [u] = await adminSql<{ id: string }>("SELECT id FROM users WHERE phone = $1", [PHONES.parent]);
    const p = await signIn(PHONES.principal);
    expect((await p.post(`/portal-accounts/${u!.id}/disable`)).status).toBe(200);
    expect((await parent.get("/portal/students")).status).toBe(401);
    expect((await p.post(`/portal-accounts/${u!.id}/enable`)).status).toBe(200);
    expect((await (await signIn(PHONES.parent)).get("/portal/students")).status).toBe(200);
  });
  it("staff accounts cannot be turned off from here", async () => {
    const [u] = await adminSql<{ id: string }>("SELECT id FROM users WHERE phone = $1", [PHONES.teacherMath]);
    const p = await signIn(PHONES.principal);
    expect((await p.post(`/portal-accounts/${u!.id}/disable`)).status).toBe(404);
  });
  it("sign out everywhere ends every session of that parent", async () => {
    const phone = await signIn(PHONES.parent);
    const laptop = await signIn(PHONES.parent);
    expect((await laptop.post("/portal/sign-out-everywhere")).status).toBe(204);
    expect((await phone.get("/portal/students")).status).toBe(401);
  });
});

describe("parent password code by SMS (AUTH-10)", () => {
  const lastCodeSms = async (phone: string) =>
    (
      await adminSql<{ body: string }>(
        `SELECT body FROM sms_messages WHERE to_phone = $1 AND kind = 'account_code' ORDER BY created_at DESC LIMIT 1`,
        [phone],
      )
    )[0]?.body;

  it("sends a short-lived code to a parent and lets them choose a new password", async () => {
    const res = await request(app()).post("/api/v1/auth/reset/sms-request").send({ phone: "0770 000 050" });
    expect(res.status).toBe(200);
    const body = await lastCodeSms(PHONES.parent);
    const code = /(\d{4} \d{4})/.exec(body ?? "")![1]!;
    expect((await activate("0770000050", code, "Palm-butter-2028")).status).toBe(200);
    expect((await login("0770000050", "Palm-butter-2028")).status).toBe(200);
    await restoreParentPassword();
  });
  it("gives the same answer for unknown numbers and for staff, and sends nothing", async () => {
    const count = async () =>
      Number(
        (
          await adminSql<{ n: string }>(`SELECT count(*) AS n FROM sms_messages WHERE kind = 'account_code'`)
        )[0]!.n,
      );
    const before = await count();
    for (const phone of ["0770 999 111", "0770 000 020"]) {
      const res = await request(app()).post("/api/v1/auth/reset/sms-request").send({ phone });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
    }
    expect(await count()).toBe(before);
  });
});
