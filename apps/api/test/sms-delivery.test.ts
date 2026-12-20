// SMS sending and delivery reports against the database (COM-02; D66). The worker's send step is
// run here with a stand-in provider (no real SMS), then the providers' reports are posted to the
// webhooks the way Orange and Twilio send them. Phone numbers are test numbers.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uuidv7 } from "@educore/shared";
import { SmsSendError, twilioSignature, type SmsProvider } from "@educore/sms";
import { processSms } from "../../worker/src/processors/sms.js";
import { createApp } from "../src/app.js";
import { adminSql, PHONES, schoolId, signIn, testServices, TODAY } from "./helpers.js";

const ORANGE_TOKEN = "orange-test-token-0123456789abcdef";
const TWILIO_TOKEN = "twilio-test-auth-token";
const PUBLIC = "https://api.educore.test";

function webhookApp() {
  const s = testServices();
  return createApp({
    ...s,
    env: {
      ...s.env,
      SMS_WEBHOOK_TOKEN: ORANGE_TOKEN,
      TWILIO_AUTH_TOKEN: TWILIO_TOKEN,
      PUBLIC_API_URL: PUBLIC,
    },
  });
}

let school = "";
const made: string[] = [];

/** A queued absence SMS in the seeded school. */
async function queued(): Promise<string> {
  const id = uuidv7();
  await adminSql(
    `INSERT INTO sms_messages (id, school_id, to_phone, body, kind, dedupe_key, status)
     VALUES ($1, $2, '+231770009901', 'Test: your child was absent today.', 'absence', $3, 'queued')`,
    [id, school, `test-delivery:${id}`],
  );
  made.push(id);
  return id;
}

const row = async (id: string) =>
  (
    await adminSql<{
      status: string;
      attempts: number;
      provider: string | null;
      provider_id: string | null;
      last_error: string | null;
    }>(`SELECT status::text, attempts, provider, provider_id, last_error FROM sms_messages WHERE id = $1`, [
      id,
    ])
  )[0]!;
const history = async (id: string) =>
  (
    await adminSql<{ status: string; detail: string | null }>(
      `SELECT status::text, detail FROM sms_message_events WHERE sms_id = $1 ORDER BY at, id`,
      [id],
    )
  ).map((e) => `${e.status}${e.detail ? `:${e.detail}` : ""}`);

function provider(name: string, answer: () => Promise<{ providerId: string }>): SmsProvider {
  return { name, send: answer };
}

const AT_10 = new Date("2026-12-14T10:00:00Z");
// Before the API test clock (08:00), so reports come after the send.
const AT_0730 = new Date("2026-12-14T07:30:00Z");

beforeAll(async () => {
  school = await schoolId("SHA");
});
afterAll(async () => {
  await adminSql(`DELETE FROM sms_message_events WHERE sms_id = ANY($1::uuid[])`, [made]);
  await adminSql(`DELETE FROM sms_provider_refs WHERE sms_id = ANY($1::uuid[])`, [made]);
  await adminSql(`DELETE FROM sms_messages WHERE id = ANY($1::uuid[])`, [made]);
});

describe("sending (COM-02)", () => {
  it("a message handed to the provider is sent, with its id kept for the delivery report", async () => {
    const id = await queued();
    const out = await processSms(
      testServices().db,
      provider("orange", async () => ({ providerId: `or-${id}` })),
      { schoolId: school, smsId: id },
      AT_10,
    );
    expect(out).toBe("sent");
    expect(await row(id)).toMatchObject({
      status: "sent",
      attempts: 1,
      provider: "orange",
      provider_id: `or-${id}`,
    });
    expect(await history(id)).toEqual(["sent"]);
    const [ref] = await adminSql(
      `SELECT school_id FROM sms_provider_refs WHERE provider = 'orange' AND provider_id = $1`,
      [`or-${id}`],
    );
    expect(ref!.school_id).toBe(school);
  });

  it("a busy provider is tried again after 1, 5 and 30 minutes, then the message fails", async () => {
    const id = await queued();
    const busy = provider("orange", async () => {
      throw new SmsSendError("orange HTTP 503", false);
    });
    const db = testServices().db;
    const waits: string[] = [];
    for (let i = 0; i < 4; i++) {
      const out = await processSms(db, busy, { schoolId: school, smsId: id }, AT_10);
      waits.push(typeof out === "object" ? `${(out.retryAt.getTime() - AT_10.getTime()) / 60_000}m` : out);
    }
    expect(waits).toEqual(["1m", "5m", "30m", "failed"]);
    expect(await row(id)).toMatchObject({ status: "failed", attempts: 4, last_error: "orange HTTP 503" });
    expect(await history(id)).toEqual(["failed:orange HTTP 503"]);
  });

  it("a refused message fails at once, without trying again", async () => {
    const id = await queued();
    const refused = provider("twilio", async () => {
      throw new SmsSendError("twilio HTTP 400 code 21211", true);
    });
    expect(await processSms(testServices().db, refused, { schoolId: school, smsId: id }, AT_10)).toBe(
      "failed",
    );
    expect(await row(id)).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("the fallback provider's name is kept when it took the message", async () => {
    const id = await queued();
    const fb: SmsProvider = {
      name: "orange",
      send: async () => ({ providerId: `tw-${id}`, provider: "twilio" }),
    };
    await processSms(testServices().db, fb, { schoolId: school, smsId: id }, AT_10);
    expect(await row(id)).toMatchObject({ provider: "twilio", provider_id: `tw-${id}` });
  });

  it("waits for 07:00 at night", async () => {
    const id = await queued();
    const out = await processSms(
      testServices().db,
      provider("orange", async () => ({ providerId: "x" })),
      { schoolId: school, smsId: id },
      new Date("2026-12-14T21:00:00Z"),
    );
    expect(out).toEqual({ retryAt: new Date("2026-12-15T07:00:00Z") });
    expect((await row(id)).status).toBe("queued");
  });
});

describe("Orange delivery reports", () => {
  const report = (providerId: string, status: string) => ({
    deliveryInfoNotification: {
      callbackData: providerId,
      deliveryInfo: { address: "tel:+231770009901", deliveryStatus: status },
    },
  });

  it("network, then handset: the message becomes delivered and both steps are in its history", async () => {
    const id = await queued();
    await processSms(
      testServices().db,
      provider("orange", async () => ({ providerId: `or-${id}` })),
      { schoolId: school, smsId: id },
      AT_0730,
    );
    const url = `/api/v1/webhooks/sms/orange/${ORANGE_TOKEN}`;
    expect(
      (
        await request(webhookApp())
          .post(url)
          .send(report(`or-${id}`, "DeliveredToNetwork"))
      ).status,
    ).toBe(200);
    expect((await row(id)).status).toBe("sent");
    expect(
      (
        await request(webhookApp())
          .post(url)
          .send(report(`or-${id}`, "DeliveredToTerminal"))
      ).status,
    ).toBe(200);
    // The same report again changes nothing.
    await request(webhookApp())
      .post(url)
      .send(report(`or-${id}`, "DeliveredToTerminal"));
    expect((await row(id)).status).toBe("delivered");
    expect(await history(id)).toEqual(["sent", "sent:DeliveredToNetwork", "delivered:DeliveredToTerminal"]);

    // Staff see the same history, with the phone number hidden.
    const p = await signIn(PHONES.principal);
    const res = await p.get(`/sms-messages/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.toPhone).toBe("+•••••••••901");
    expect(res.body.history.map((h: { status: string }) => h.status)).toEqual([
      "queued",
      "sent",
      "sent",
      "delivered",
    ]);
    const list = await p.get("/sms-messages");
    expect(list.body.data.find((m: { id: string }) => m.id === id).deliveredAt).toBe(TODAY.toISOString());
  });

  it("a report Orange could not deliver makes the message failed", async () => {
    const id = await queued();
    await processSms(
      testServices().db,
      provider("orange", async () => ({ providerId: `or-${id}` })),
      { schoolId: school, smsId: id },
      AT_10,
    );
    await request(webhookApp())
      .post(`/api/v1/webhooks/sms/orange/${ORANGE_TOKEN}`)
      .send(report(`or-${id}`, "DeliveryImpossible"));
    expect(await row(id)).toMatchObject({ status: "failed", last_error: "orange: DeliveryImpossible" });
  });

  it("a wrong token is refused and changes nothing; an unknown id is accepted and ignored", async () => {
    const id = await queued();
    await processSms(
      testServices().db,
      provider("orange", async () => ({ providerId: `or-${id}` })),
      { schoolId: school, smsId: id },
      AT_10,
    );
    const bad = await request(webhookApp())
      .post("/api/v1/webhooks/sms/orange/not-the-token")
      .send(report(`or-${id}`, "DeliveredToTerminal"));
    expect(bad.status).toBe(404);
    expect((await row(id)).status).toBe("sent");
    const unknown = await request(webhookApp())
      .post(`/api/v1/webhooks/sms/orange/${ORANGE_TOKEN}`)
      .send(report("no-such-id", "DeliveredToTerminal"));
    expect(unknown.status).toBe(200);
    const junk = await request(webhookApp())
      .post(`/api/v1/webhooks/sms/orange/${ORANGE_TOKEN}`)
      .send({ hello: "world" });
    expect(junk.status).toBe(400);
  });

  it("with no token set, the Orange address does not exist", async () => {
    const res = await request(createApp(testServices()))
      .post(`/api/v1/webhooks/sms/orange/${ORANGE_TOKEN}`)
      .send({});
    expect(res.status).toBe(404);
  });
});

describe("Twilio delivery reports", () => {
  const sid = (n: number) => `SM${n.toString(16).padStart(32, "0")}`;
  const post = (params: Record<string, string>, signature?: string) =>
    request(webhookApp())
      .post("/api/v1/webhooks/sms/twilio")
      .type("form")
      .set(
        "X-Twilio-Signature",
        signature ?? twilioSignature(TWILIO_TOKEN, `${PUBLIC}/api/v1/webhooks/sms/twilio`, params),
      )
      .send(params);

  it("a signed report is applied; a report with a wrong signature is refused", async () => {
    const id = await queued();
    const providerId = sid(Date.now());
    await processSms(
      testServices().db,
      provider("twilio", async () => ({ providerId })),
      { schoolId: school, smsId: id },
      AT_10,
    );
    const forged = await post({ MessageSid: providerId, MessageStatus: "delivered" }, "bm90LWEtc2lnbmF0dXJl");
    expect(forged.status).toBe(403);
    expect((await row(id)).status).toBe("sent");
    const ok = await post({
      MessageSid: providerId,
      MessageStatus: "undelivered",
      ErrorCode: "30003",
      AccountSid: "AC1",
    });
    expect(ok.status).toBe(200);
    expect(await row(id)).toMatchObject({ status: "failed", last_error: "twilio: undelivered 30003" });
  });

  it("a school can write lookup rows only for itself", async () => {
    const other = await schoolId("RMS");
    const db = testServices().db;
    const { withTenant } = await import("@educore/db");
    const wrong = withTenant(db, { userId: null, schoolId: school }, (tx) =>
      tx.smsProviderRefs.create({
        data: { provider: "orange", provider_id: `x-${uuidv7()}`, school_id: other, sms_id: uuidv7() },
      }),
    );
    await expect(wrong).rejects.toThrow();
  });

  it("every lookup row points at a message of the same school", async () => {
    const [n] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM sms_provider_refs r JOIN sms_messages m ON m.id = r.sms_id AND m.school_id = r.school_id`,
    );
    const [all] = await adminSql<{ n: string }>(`SELECT count(*) AS n FROM sms_provider_refs`);
    expect(n!.n).toBe(all!.n);
  });
});
