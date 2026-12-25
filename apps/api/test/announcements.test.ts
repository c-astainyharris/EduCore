// Announcements with preview and cost (COM-01, COM-03) and portal messages (13.6.2).
import { uuidv7 } from "@educore/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminSql, jobs, PHONES, schoolId, signIn, studentByName, TODAY } from "./helpers.js";

let sha = "";
let sec7a = "";
let aaron = { id: "", admission_number: "" };

beforeAll(async () => {
  sha = await schoolId("SHA");
  const secs = await adminSql<{ id: string }>(
    `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id
     WHERE s.school_id = $1 AND c.name = 'Grade 7' AND s.name = 'A'`,
    [sha],
  );
  sec7a = secs[0]!.id;
  aaron = await studentByName("Aaron", "Toe");
});

const BODY = "School closes at 2pm on Friday for the holiday. Please plan accordingly.";
const audience = () => ({ kind: "section", sectionId: sec7a }) as const;

describe("announcement preview (COM-01)", () => {
  it("counts the phones, parts and cost before anything is sent", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.post("/announcements/preview", { audience: audience(), body: BODY });
    expect(res.status).toBe(200);
    // Grade 7A: 12 students, each with a verified guardian; price is 25 US cents a part.
    expect(res.body.data).toMatchObject({
      recipients: 12,
      students: 12,
      parts: 1,
      costMinor: 300,
      currency: "USD",
      pricePerPartMinor: 25,
    });
  });

  it("a longer text costs more parts; a class reaches every section", async () => {
    const p = await signIn(PHONES.principal);
    const long = "x".repeat(200);
    const res = await p.post("/announcements/preview", {
      audience: { kind: "class", classId: await classId() },
      body: long,
    });
    expect(res.status).toBe(200);
    expect(res.body.data.parts).toBe(2);
    expect(res.body.data.recipients).toBe(12);
    expect(res.body.data.costMinor).toBe(12 * 2 * 25);
  });

  it("guardians who opted out are not counted", async () => {
    const p = await signIn(PHONES.principal);
    await adminSql("UPDATE guardians SET sms_opt_out = true WHERE phone = '+231770001100'");
    const res = await p.post("/announcements/preview", { audience: audience(), body: BODY });
    expect(res.body.data.recipients).toBe(11);
    await adminSql("UPDATE guardians SET sms_opt_out = false WHERE phone = '+231770001100'");
  });

  it("teachers cannot preview or send", async () => {
    const t = await signIn(PHONES.teacherMath);
    expect((await t.post("/announcements/preview", { audience: audience(), body: BODY })).status).toBe(403);
    expect(
      (
        await t.post(
          "/announcements",
          { audience: audience(), body: BODY, confirm: true },
          { "Idempotency-Key": uuidv7() },
        )
      ).status,
    ).toBe(403);
  });
});

async function classId() {
  const rows = await adminSql<{ id: string }>(
    `SELECT id FROM classes WHERE school_id = $1 AND name = 'Grade 7'`,
    [sha],
  );
  return rows[0]!.id;
}

describe("sending an announcement (COM-03)", () => {
  it("queues one SMS per phone and records the announcement", async () => {
    const p = await signIn(PHONES.principal);
    const before = jobs.sent.filter((j) => j.name === "sms.send").length;
    const key = uuidv7();
    const res = await p.post(
      "/announcements",
      { audience: audience(), body: BODY, confirm: true },
      { "Idempotency-Key": key },
    );
    expect(res.status).toBe(201);
    const d = res.body.data;
    expect(d).toMatchObject({ recipients: 12, queued: 12, parts: 1, costMinor: 300 });
    const sms = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM sms_messages WHERE announcement_id = $1 AND kind = 'announcement' AND status = 'queued'`,
      [d.id],
    );
    expect(sms[0]!.n).toBe("12");
    expect(jobs.sent.filter((j) => j.name === "sms.send").length - before).toBe(12);
    const ann = await adminSql<{ recipient_count: number; sent_by: string }>(
      `SELECT recipient_count, sent_by FROM announcements WHERE id = $1`,
      [d.id],
    );
    expect(ann[0]!.recipient_count).toBe(12);
  });

  it("replaying the same idempotency key does not send twice", async () => {
    const p = await signIn(PHONES.principal);
    const key = uuidv7();
    const body = { audience: audience(), body: "Sports day is next Monday. Wear PE kit.", confirm: true };
    const first = await p.post("/announcements", body, { "Idempotency-Key": key });
    const again = await p.post("/announcements", body, { "Idempotency-Key": key });
    expect(again.body.data.id).toBe(first.body.data.id);
    const sms = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM sms_messages WHERE announcement_id = $1`,
      [first.body.data.id],
    );
    expect(sms[0]!.n).toBe("12");
  });

  it("refuses without confirm, with a long text, or with nobody to reach", async () => {
    const p = await signIn(PHONES.principal);
    const noConfirm = await p.post(
      "/announcements",
      { audience: audience(), body: BODY },
      { "Idempotency-Key": uuidv7() },
    );
    expect(noConfirm.status).toBe(400);
    const long = await p.post(
      "/announcements",
      { audience: audience(), body: "x".repeat(460), confirm: true },
      { "Idempotency-Key": uuidv7() },
    );
    expect(long.status).toBe(400);
    const nobody = await p.post(
      "/announcements",
      {
        audience: { kind: "students", studentIds: [uuidv7()] },
        body: BODY,
        confirm: true,
      },
      { "Idempotency-Key": uuidv7() },
    );
    expect(nobody.status).toBe(400);
    expect(nobody.body.error.details.reason).toBe("no_recipients");
  });

  it("lists sent announcements with delivery counts", async () => {
    const p = await signIn(PHONES.principal);
    const list = await p.get("/announcements");
    expect(list.status).toBe(200);
    const row = list.body.data.find((a: { body: string }) => a.body === BODY);
    expect(row).toBeTruthy();
    expect(row.recipientCount).toBe(12);
    expect(row.delivery.queued).toBe(12);
    expect(row.sentByName).toBeTruthy();
  });
});

describe("portal messages (13.6.2)", () => {
  it("a parent sees the announcement that reached their phone, and only their children's", async () => {
    const p = await signIn(PHONES.principal);
    await p.post(
      "/announcements",
      {
        audience: { kind: "students", studentIds: [aaron.id] },
        body: "Aaron: see the nurse tomorrow.",
        confirm: true,
      },
      { "Idempotency-Key": uuidv7() },
    );
    const parent = await signIn(PHONES.parent);
    const aaronMsgs = await parent.get(`/portal/students/${aaron.id}/messages`);
    expect(aaronMsgs.status).toBe(200);
    expect(aaronMsgs.body.data.some((m: { body: string }) => m.body.includes("see the nurse"))).toBe(true);
    // The Grade 7A announcement was about Aaron alone on this phone, so it shows under Aaron…
    expect(aaronMsgs.body.data.some((m: { body: string }) => m.body === BODY)).toBe(true);
    // …but not under his sister, even though the same phone got the text.
    const little = await studentByName("Little", "Toe");
    const littleMsgs = await parent.get(`/portal/students/${little.id}/messages`);
    expect(
      littleMsgs.body.data.some((m: { body: string }) => m.body.includes("see the nurse") || m.body === BODY),
    ).toBe(false);
    // A student in another class sees nothing of it.
    const peter = await studentByName("Peter", "Doe");
    const s = await signIn(peter.admission_number);
    const peterMsgs = await s.get(`/portal/students/${peter.id}/messages`);
    expect(peterMsgs.body.data.length).toBe(0);
  });

  it("shows messages about the student and hides ones older than 90 days", async () => {
    const old = new Date(TODAY.getTime() - 100 * 86_400_000).toISOString();
    await adminSql(
      `INSERT INTO sms_messages (id, school_id, to_phone, body, kind, dedupe_key, status, student_id, created_at)
       VALUES ($1, $2, '+231770000050', 'Old notice', 'absence', $3, 'sent', $4, $5)`,
      [uuidv7(), sha, `test-old:${uuidv7()}`, aaron.id, old],
    );
    const parent = await signIn(PHONES.parent);
    const res = await parent.get(`/portal/students/${aaron.id}/messages`);
    expect(res.body.data.some((m: { body: string }) => m.body === "Old notice")).toBe(false);
  });
});

afterAll(async () => {
  await adminSql(`DELETE FROM sms_messages WHERE body IN ('Old notice')`);
});
