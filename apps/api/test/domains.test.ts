// School web addresses and sign-in branding (D72; docs/domain-management.md).
// Two seeded schools on different addresses with different branding: Sample Hope Academy at
// sha.localhost (split, blue) and Riverside Model School at rms.localhost (banner, maroon).
// supertest's own host (127.0.0.1) is a platform host, as in development.
import pg from "pg";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { totp } from "../src/security/mfa.js";
import { DEV_PASSWORD, DEV_TOTP_SECRET } from "../../../prisma/seed/constants.js";
import { adminSql, app, PHONES, signIn, testServices } from "./helpers.js";
import { testUrls } from "./global-setup.js";

const SHA = "sha.localhost";
const RMS = "rms.localhost";
const TEACHER_ROLE = "00000000-0000-7000-8000-000000000106";
const NEW_PASSWORD = "Cassava-leaf-2027";
// A real 1 × 1 PNG.
const PNG_1x1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

afterAll(async () => {
  await adminSql(`UPDATE schools SET status = 'active' WHERE code = 'RMS'`);
  testServices().sites.clear();
});

const site = (host: string) => request(app()).get("/api/v1/site").set("Host", host);

/** Signs in on one address, passing the security code when asked. Keeps the Host on every call. */
async function signInOn(host: string, identifier: string, password = DEV_PASSWORD) {
  const agent = request.agent(app());
  const res = await agent.post("/api/v1/auth/login").set("Host", host).send({ identifier, password });
  let csrf: string = res.body.csrfToken;
  if (res.status === 200 && res.body.mfaRequired) {
    const m = await agent
      .post("/api/v1/auth/mfa")
      .set("Host", host)
      .set("X-CSRF-Token", csrf)
      .send({ code: totp(DEV_TOTP_SECRET) });
    csrf = m.body.csrfToken;
  }
  return {
    res,
    agent,
    get: (p: string, h = host) => agent.get(`/api/v1${p}`).set("Host", h),
    post: (p: string, body: object = {}, h = host) =>
      agent.post(`/api/v1${p}`).set("Host", h).set("X-CSRF-Token", csrf).send(body),
    put: (p: string, body: object = {}, h = host) =>
      agent.put(`/api/v1${p}`).set("Host", h).set("X-CSRF-Token", csrf).send(body),
  };
}

describe("finding the site from the address (D72 sections 3–4)", () => {
  it("the platform address, two schools with their own branding, and unknown addresses", async () => {
    expect((await site("localhost:5173")).body).toEqual({ kind: "platform" });
    const sha = await site(SHA);
    expect(sha.body.kind).toBe("school");
    expect(sha.body.school).toMatchObject({
      name: "Sample Hope Academy",
      motto: "Learning for life",
      template: "split",
      color: "blue",
      welcomeTitle: "Welcome to Sample Hope Academy",
    });
    const rms = await site(`${RMS}:5173`);
    expect(rms.body.school).toMatchObject({
      name: "Riverside Model School",
      template: "banner",
      color: "maroon",
      motto: null,
    });
    for (const h of ["nope.localhost", "evil.example", "a.sha.localhost", "10.0.0.5", "SHA.LOCALHOST.:80"]) {
      const r = await site(h);
      // The last one is the same address written differently: it must still resolve.
      if (h.startsWith("SHA")) expect(r.body.kind, h).toBe("school");
      else expect(r.body, h).toEqual({ kind: "unknown" });
    }
  });

  it("malformed Host headers are unknown, and forwarded-host headers are ignored", async () => {
    for (const h of [
      "sha.localhost:99999",
      "sha_x.localhost",
      "sha.localhost,rms.localhost",
      "user@sha.localhost",
      "-sha.localhost",
      "[::1]:80",
      `${"a".repeat(64)}.localhost`,
    ]) {
      expect((await site(h)).body, h).toEqual({ kind: "unknown" });
    }
    const spoof = await request(app())
      .get("/api/v1/site")
      .set("Host", "127.0.0.1")
      .set("X-Forwarded-Host", SHA)
      .set("Forwarded", `host=${SHA}`);
    expect(spoof.body).toEqual({ kind: "platform" });
    const spoof2 = await request(app())
      .get("/api/v1/site")
      .set("Host", "nope.localhost")
      .set("X-Forwarded-Host", SHA);
    expect(spoof2.body).toEqual({ kind: "unknown" });
  });

  it("an unknown address answers SITE_NOT_FOUND everywhere except the site lookup and health checks", async () => {
    const login = await request(app())
      .post("/api/v1/auth/login")
      .set("Host", "nope.localhost")
      .send({ identifier: PHONES.owner, password: DEV_PASSWORD });
    expect(login.status).toBe(404);
    expect(login.body.error.code).toBe("SITE_NOT_FOUND");
    expect((await request(app()).get("/api/v1/healthz").set("Host", "api:4000")).status).toBe(200);
    expect((await request(app()).get("/api/v1/auth/me").set("Host", "nope.localhost")).body.error.code).toBe(
      "SITE_NOT_FOUND",
    );
  });

  it("Caddy's certificate check allows only platform hosts and school addresses", async () => {
    const ask = (d: string) => request(app()).get(`/internal/tls/allowed?domain=${encodeURIComponent(d)}`);
    expect((await ask(SHA)).status).toBe(200);
    expect((await ask("localhost")).status).toBe(200);
    expect((await ask("nope.localhost")).status).toBe(404);
    expect((await ask("evil.example")).status).toBe(404);
    expect((await request(app()).get("/internal/tls/allowed")).status).toBe(404);
  });
});

describe("sign-in on a school's address (D72 section 5)", () => {
  it("a member signs in straight into that school; the session is tied to it", async () => {
    const owner = await signInOn(SHA, PHONES.owner);
    expect(owner.res.status).toBe(200);
    expect(owner.res.body.needsSchoolChoice).toBe(false);
    const me = await owner.get("/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.school.code).toBe("SHA");
    expect(me.body.site).toMatchObject({ kind: "school" });
    expect(me.body.schools[0].address).toBe(SHA);
    const [row] = await adminSql<{ site_school_id: string }>(
      `SELECT s.site_school_id FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE u.phone = $1 AND s.revoked_at IS NULL ORDER BY s.created_at DESC LIMIT 1`,
      [PHONES.owner],
    );
    expect(row!.site_school_id).toBe(me.body.school.id);
  });

  it("someone from another school gets the same answer as a wrong password", async () => {
    const other = await signInOn(RMS, PHONES.teacherMath);
    const wrong = await signInOn(RMS, PHONES.rmsOwner, "Not-the-password-1");
    expect(other.res.status).toBe(401);
    expect(other.res.body.error.code).toBe("UNAUTHENTICATED");
    expect(other.res.body.error.message).toBe(wrong.res.body.error.message);
  });

  it("the EduCore team cannot sign in on a school address, and team pages do not exist there", async () => {
    expect((await signInOn(SHA, PHONES.superAdmin)).res.status).toBe(401);
    const admin = await signIn(PHONES.superAdmin);
    expect((await admin.agent.get("/api/v1/platform/schools").set("Host", SHA)).status).toBe(404);
    expect((await admin.get("/platform/schools")).status).toBe(200);
  });

  it("a session is used only on the address it was made on (cross-school and platform)", async () => {
    const owner = await signInOn(SHA, PHONES.owner);
    expect((await owner.get("/students")).status).toBe(200);
    // Even if the browser sent the cookie elsewhere, it would not be accepted there.
    expect((await owner.get("/auth/me", RMS)).status).toBe(401);
    expect((await owner.get("/auth/me", "localhost")).status).toBe(401);
    expect((await owner.get("/students", RMS)).body.error.code).toBe("UNAUTHENTICATED");
    // And a platform-address session is not accepted on a school address.
    const principal = await signIn(PHONES.principal);
    expect((await principal.agent.get("/api/v1/auth/me").set("Host", SHA)).status).toBe(401);
    expect((await principal.get("/auth/me")).status).toBe(200);
  });

  it("set-up codes work only on the address of the school that issued them; several schools stay apart", async () => {
    const shaOwner = await signIn(PHONES.owner);
    const rmsOwner = await signIn(PHONES.rmsOwner);
    const phone = "0770 555 301";
    const a = await shaOwner.post("/staff", { fullName: "Kebeh T. Gaye", phone, roleIds: [TEACHER_ROLE] });
    expect(a.status).toBe(201);
    const b = await rmsOwner.post("/staff", { fullName: "Kebeh T. Gaye", phone, roleIds: [TEACHER_ROLE] });
    expect(b.status).toBe(201);
    const code: string = b.body.setupCode;
    expect(code).toBeTruthy();
    const activate = (host: string) =>
      request(app())
        .post("/api/v1/auth/activate")
        .set("Host", host)
        .send({ identifier: phone, code, password: NEW_PASSWORD });
    expect((await activate(SHA)).body.error?.code).toBe("CODE_INVALID");
    expect((await activate(RMS)).status).toBe(200);

    // In two schools: the platform address offers the chooser...
    const onPlatform = await request(app())
      .post("/api/v1/auth/login")
      .send({ identifier: phone, password: NEW_PASSWORD });
    expect(onPlatform.body.needsSchoolChoice).toBe(true);
    // ...each school's address goes straight into that school only.
    for (const [host, codeWanted, otherHost] of [
      [SHA, "SHA", RMS],
      [RMS, "RMS", SHA],
    ] as const) {
      const s = await signInOn(host, phone, NEW_PASSWORD);
      expect(s.res.body.needsSchoolChoice).toBe(false);
      const me = await s.get("/auth/me");
      expect(me.body.school.code).toBe(codeWanted);
      const other = me.body.schools.find((x: { code: string }) => x.code !== codeWanted);
      expect(other.address).toBe(otherHost);
      // The school cannot be switched on this address.
      const sw = await s.post("/auth/active-school", { schoolId: other.id });
      expect(sw.status).toBe(404);
    }
  });

  it("a suspended school's address says so, without its name or branding", async () => {
    await adminSql(`UPDATE schools SET status = 'suspended' WHERE code = 'RMS'`);
    testServices().sites.clear();
    try {
      expect((await site(RMS)).body).toEqual({ kind: "suspended" });
      const login = await signInOn(RMS, PHONES.rmsOwner);
      expect(login.res.status).toBe(401);
      expect(login.res.body.error.code).toBe("SCHOOL_SUSPENDED");
    } finally {
      await adminSql(`UPDATE schools SET status = 'active' WHERE code = 'RMS'`);
      testServices().sites.clear();
    }
    expect((await signInOn(RMS, PHONES.rmsOwner)).res.status).toBe(200);
  });
});

describe("sign-in branding (D72 section 6)", () => {
  it("only staff with school.settings.manage may change it, and RLS keeps schools apart", async () => {
    const teacher = await signInOn(SHA, PHONES.teacherMath);
    expect((await teacher.get("/school/branding")).status).toBe(403);
    const change = {
      template: "classic",
      color: "teal",
      welcomeTitle: "Hello from SHA",
      welcomeMessage: "Sign in with your phone number.",
      showMotto: false,
      reason: "New look for the new term",
    };
    expect((await teacher.put("/school/branding", change)).status).toBe(403);

    const owner = await signInOn(SHA, PHONES.owner);
    const got = await owner.get("/school/branding");
    expect(got.body.branding.template).toBe("split");
    expect(got.body.addresses).toEqual([{ address: SHA, status: "active", primary: true }]);
    expect((await owner.put("/school/branding", change)).status).toBe(200);
    const after = await site(SHA);
    expect(after.body.school).toMatchObject({ template: "classic", color: "teal", motto: null });
    // The other school is untouched, and its owner sees only its own branding.
    expect((await site(RMS)).body.school.color).toBe("maroon");
    const rmsOwner = await signInOn(RMS, PHONES.rmsOwner);
    expect((await rmsOwner.get("/school/branding")).body.branding.color).toBe("maroon");
    const [log] = await adminSql<{ action: string; reason: string }>(
      `SELECT a.action, a.reason FROM audit_logs a JOIN schools s ON s.id = a.school_id
       WHERE s.code = 'SHA' AND a.action = 'branding.update' ORDER BY a.created_at DESC LIMIT 1`,
    );
    expect(log).toEqual({ action: "branding.update", reason: "New look for the new term" });
  });

  it("refuses colours, layouts and text that are not approved", async () => {
    const owner = await signInOn(SHA, PHONES.owner);
    const base = {
      template: "split",
      color: "blue",
      welcomeTitle: null,
      welcomeMessage: null,
      showMotto: true,
      reason: "Testing rules",
    };
    for (const bad of [
      { color: "pink" },
      { template: "custom" },
      { welcomeTitle: "<script>alert(1)</script>" },
      { welcomeMessage: "x".repeat(301) },
      { css: "body{}" },
    ]) {
      expect((await owner.put("/school/branding", { ...base, ...bad })).status, JSON.stringify(bad)).toBe(
        400,
      );
    }
    expect((await owner.put("/school/branding", base)).status).toBe(200);
  });

  it("the logo is the only public file: PNG or JPEG of the school found from the address", async () => {
    const owner = await signInOn(SHA, PHONES.owner);
    expect((await request(app()).get("/api/v1/site/logo").set("Host", SHA)).status).toBe(404);
    const up = await owner.post("/school/branding/logo", { data: PNG_1x1, reason: "School badge" });
    expect(up.status).toBe(201);
    const logo = await request(app()).get("/api/v1/site/logo").set("Host", SHA);
    expect(logo.status).toBe(200);
    expect(logo.headers["content-type"]).toBe("image/png");
    expect(logo.headers["x-content-type-options"]).toBe("nosniff");
    expect(logo.headers["cache-control"]).toBe("public, max-age=300");
    expect(Buffer.from(logo.body).equals(Buffer.from(PNG_1x1, "base64"))).toBe(true);
    expect((await site(SHA)).body.school.hasLogo).toBe(true);
    // Another school's address never shows it; the platform address has no logo.
    expect((await request(app()).get("/api/v1/site/logo").set("Host", RMS)).status).toBe(404);
    expect((await request(app()).get("/api/v1/site/logo")).status).toBe(404);

    // Not an image, or too many pixels: refused.
    const text = Buffer.from("<svg onload=alert(1)>").toString("base64");
    expect((await owner.post("/school/branding/logo", { data: text, reason: "Bad file" })).status).toBe(400);
    const huge = Buffer.from(PNG_1x1, "base64");
    huge.writeUInt32BE(5000, 16);
    expect(
      (await owner.post("/school/branding/logo", { data: huge.toString("base64"), reason: "Too big" }))
        .status,
    ).toBe(400);
    const teacher = await signInOn(SHA, PHONES.teacherMath);
    expect((await teacher.post("/school/branding/logo", { data: PNG_1x1, reason: "Not mine" })).status).toBe(
      403,
    );

    expect((await owner.post("/school/branding/logo/remove", { reason: "Old badge" })).status).toBe(200);
    expect((await request(app()).get("/api/v1/site/logo").set("Host", SHA)).status).toBe(404);
  });
});

describe("EduCore team address controls (D72 section 7)", () => {
  it("sets an address for a new school, changes it, turns it off and on", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const school = {
      code: "DOMT",
      name: "Domain Test School",
      county: "Margibi",
      district: "Kakata",
      plan: "basic",
    };
    const reserved = await admin.post("/platform/schools", { ...school, subdomain: "admin" });
    expect(reserved.status).toBe(400);
    const taken = await admin.post("/platform/schools", { ...school, subdomain: "sha" });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe("ADDRESS_TAKEN");
    const made = await admin.post("/platform/schools", { ...school, subdomain: "domain-test" });
    expect(made.status).toBe(201);
    const id: string = made.body.id;
    expect((await site("domain-test.localhost")).body.kind).toBe("school");

    const list = await admin.get(`/platform/domains?schoolId=${id}`);
    expect(list.body.data).toMatchObject([
      { address: "domain-test.localhost", status: "active", primary: true },
    ]);

    const short = await admin.post(`/platform/schools/${id}/subdomain`, {
      label: "domain-two",
      reason: "short",
    });
    expect(short.status).toBe(400);
    const changed = await admin.post(`/platform/schools/${id}/subdomain`, {
      label: "domain-two",
      reason: "The school changed its name",
    });
    expect(changed.status).toBe(200);
    expect(changed.body.address).toBe("domain-two.localhost");
    expect((await site("domain-test.localhost")).body.kind).toBe("unknown");
    expect((await site("domain-two.localhost")).body.kind).toBe("school");
    // The retired address stays reserved.
    const back = await admin.post(`/platform/schools/${id}/subdomain`, {
      label: "domain-test",
      reason: "Try the old one",
    });
    expect(back.body.error.code).toBe("ADDRESS_TAKEN");

    const rows = (await admin.get(`/platform/domains?schoolId=${id}`)).body.data as {
      id: string;
      status: string;
      label: string;
    }[];
    expect(rows.map((r) => [r.label, r.status])).toEqual([
      ["domain-test", "retired"],
      ["domain-two", "active"],
    ]);
    const current = rows.find((r) => r.status === "active")!;
    expect(
      (await admin.post(`/platform/domains/${current.id}/disable`, { reason: "Unpaid for three months" }))
        .status,
    ).toBe(200);
    expect((await site("domain-two.localhost")).body.kind).toBe("unknown");
    const retired = rows.find((r) => r.status === "retired")!;
    expect(
      (await admin.post(`/platform/domains/${retired.id}/enable`, { reason: "Bring back the old one" }))
        .status,
    ).toBe(409);
    expect(
      (await admin.post(`/platform/domains/${current.id}/enable`, { reason: "Paid again, thank you" }))
        .status,
    ).toBe(200);
    expect((await site("domain-two.localhost")).body.kind).toBe("school");

    const [log] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM platform_audit_logs WHERE school_id = $1 AND action LIKE 'domain.%'`,
      [id],
    );
    expect(Number(log!.n)).toBe(3);
  });

  it("custom domains stay off: the route is planned and the database refuses an active one", async () => {
    const admin = await signIn(PHONES.superAdmin);
    const [sha] = await adminSql<{ id: string }>(`SELECT id FROM schools WHERE code = 'SHA'`);
    expect((await admin.post(`/platform/schools/${sha!.id}/custom-domains`, {})).status).toBe(501);
    await expect(
      adminSql(
        `INSERT INTO school_domains (id, school_id, kind, hostname, status) VALUES (gen_random_uuid(), $1, 'custom', 'portal.samplehope.example', 'active')`,
        [sha!.id],
      ),
    ).rejects.toThrow(/school_domains_custom_not_released/);
  });
});

describe("back-fill of existing schools (D72 section 8.1)", () => {
  it("gives valid codes an address and reports reserved, invalid and taken ones; changes nothing else", async () => {
    const c = new pg.Client({ connectionString: testUrls().admin.replace(/\/[^/]*$/, `/${testUrls().db}`) });
    await c.connect();
    try {
      await c.query("BEGIN");
      // Codes are 3–8 capital letters today; older data might not be. Loosen that check inside
      // this rolled-back transaction only, to prove the back-fill copes.
      await c.query("ALTER TABLE schools DROP CONSTRAINT schools_code_check");
      await c.query(`INSERT INTO schools (id, code, name, county, district) VALUES
        (gen_random_uuid(), 'WWW', 'Reserved Code School', 'Bong', 'Gbarnga'),
        (gen_random_uuid(), 'X_Y', 'Odd Code School', 'Bong', 'Gbarnga'),
        (gen_random_uuid(), 'NEWB', 'New Code School', 'Bong', 'Gbarnga'),
        (gen_random_uuid(), 'sha', 'Lower Case Twin', 'Bong', 'Gbarnga')`);
      const before = await c.query(`SELECT count(*) FROM schools`);
      const out = await c.query<{ school_code: string; outcome: string }>(
        `SELECT school_code, outcome FROM backfill_school_subdomains()`,
      );
      out.rows.sort((a, b) => (a.school_code < b.school_code ? -1 : 1));
      expect(out.rows).toEqual([
        { school_code: "NEWB", outcome: "created" },
        { school_code: "WWW", outcome: "reserved" },
        { school_code: "X_Y", outcome: "invalid" },
        { school_code: "sha", outcome: "taken" },
      ]);
      // Running it again does nothing for schools that now have an address.
      const again = await c.query<{ school_code: string }>(
        `SELECT school_code FROM backfill_school_subdomains()`,
      );
      expect(again.rows.map((r) => r.school_code).sort()).toEqual(["WWW", "X_Y", "sha"]);
      expect((await c.query(`SELECT count(*) FROM schools`)).rows).toEqual(before.rows);
    } finally {
      await c.query("ROLLBACK");
      await c.end();
    }
  });
});
