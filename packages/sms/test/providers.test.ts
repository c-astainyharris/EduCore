// Provider adapters against a fake network: the requests they make and how they read answers.
// No real message is sent. Phone numbers here are test numbers.
import { describe, expect, it } from "vitest";
import {
  createSmsProvider,
  FallbackSmsProvider,
  nextSendTime,
  OrangeSmsProvider,
  parseOrangeReport,
  parseTwilioReport,
  retryAt,
  smsParts,
  SmsSendError,
  TwilioSmsProvider,
  twilioSignature,
  verifyTwilioSignature,
  type Fetch,
  type SmsProvider,
} from "../src/index.js";

const log = { info: () => undefined, warn: () => undefined };

interface Call {
  url: string;
  init: RequestInit;
}
function fakeFetch(answers: Array<{ status: number; body?: unknown; headers?: Record<string, string> }>) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const a = answers.shift();
    if (!a) throw new Error("no answer left");
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), {
      status: a.status,
      headers: { "Content-Type": "application/json", ...(a.headers ?? {}) },
    });
  }) as unknown as Fetch;
  return { f, calls };
}

const ORANGE = { clientId: "id", clientSecret: "secret", senderNumber: "231770000000" };
const tokenOk = { status: 200, body: { token_type: "Bearer", access_token: "tok-1", expires_in: "3600" } };
const sentOk = {
  status: 201,
  body: {
    outboundSMSMessageRequest: {
      resourceURL:
        "https://api.orange.com/smsmessaging/v1/outbound/tel%3A%2B231770000000/requests/9f4c1a2e-0b1c-4d5e-8f90-123456789abc",
    },
  },
};

describe("SMS rules", () => {
  it("no SMS between 20:00 and 07:00 (COM-06)", () => {
    expect(nextSendTime(new Date("2026-12-14T08:00:00Z"))).toBeNull();
    expect(nextSendTime(new Date("2026-12-14T21:30:00Z"))?.toISOString()).toBe("2026-12-15T07:00:00.000Z");
    expect(nextSendTime(new Date("2026-12-15T05:00:00Z"))?.toISOString()).toBe("2026-12-15T07:00:00.000Z");
  });
  it("counts message parts (COM-04)", () => {
    expect(smsParts("a".repeat(160))).toBe(1);
    expect(smsParts("a".repeat(161))).toBe(2);
    expect(smsParts("a".repeat(459))).toBe(3);
  });
  it("tries again after 1, 5 and 30 minutes, then stops (COM-02)", () => {
    const now = new Date("2026-12-14T10:00:00Z");
    expect(retryAt(1, now)?.toISOString()).toBe("2026-12-14T10:01:00.000Z");
    expect(retryAt(2, now)?.toISOString()).toBe("2026-12-14T10:05:00.000Z");
    expect(retryAt(3, now)?.toISOString()).toBe("2026-12-14T10:30:00.000Z");
    expect(retryAt(4, now)).toBeNull();
  });
});

describe("Orange Liberia", () => {
  it("gets a token, sends to the right address and keeps Orange's message id", async () => {
    const { f, calls } = fakeFetch([tokenOk, sentOk]);
    const p = new OrangeSmsProvider({ ...ORANGE, senderName: "SHA School" }, f);
    const r = await p.send("+231770000011", "Peter was absent today.", "ref-1");
    expect(r.providerId).toBe("9f4c1a2e-0b1c-4d5e-8f90-123456789abc");
    expect(calls[0]!.url).toBe("https://api.orange.com/oauth/v3/token");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from("id:secret").toString("base64")}`,
    );
    expect(calls[0]!.init.body).toBe("grant_type=client_credentials");
    expect(calls[1]!.url).toBe(
      "https://api.orange.com/smsmessaging/v1/outbound/tel%3A%2B231770000000/requests",
    );
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({
      outboundSMSMessageRequest: {
        address: "tel:+231770000011",
        senderAddress: "tel:+231770000000",
        senderName: "SHA School",
        outboundSMSTextMessage: { message: "Peter was absent today." },
      },
    });
  });

  it("reuses the token, and gets a new one when Orange says it has expired", async () => {
    const { f, calls } = fakeFetch([
      tokenOk,
      sentOk,
      { status: 401 },
      { ...tokenOk, body: { access_token: "tok-2", expires_in: 3600 } },
      sentOk,
    ]);
    const p = new OrangeSmsProvider(ORANGE, f);
    await p.send("+231770000011", "a", "r1");
    await p.send("+231770000011", "b", "r2");
    expect(calls.map((c) => c.url.includes("/oauth/"))).toEqual([true, false, false, true, false]);
    expect((calls[4]!.init.headers as Record<string, string>).Authorization).toBe("Bearer tok-2");
  });

  it("a refused message is permanent; a busy or broken service is tried again", async () => {
    const bad = fakeFetch([
      tokenOk,
      { status: 400, body: { requestError: { serviceException: { messageId: "SVC0004" } } } },
    ]);
    const e1 = await new OrangeSmsProvider(ORANGE, bad.f)
      .send("+231770000011", "a", "r")
      .catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(SmsSendError);
    expect((e1 as SmsSendError).permanent).toBe(true);
    expect((e1 as SmsSendError).message).toBe("orange HTTP 400 code SVC0004");
    const busy = fakeFetch([tokenOk, { status: 503 }]);
    const e2 = await new OrangeSmsProvider(ORANGE, busy.f)
      .send("+231770000011", "a", "r")
      .catch((e: unknown) => e);
    expect((e2 as SmsSendError).permanent).toBe(false);
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as Fetch;
    const e3 = await new OrangeSmsProvider(ORANGE, down)
      .send("+231770000011", "a", "r")
      .catch((e: unknown) => e);
    expect((e3 as SmsSendError).permanent).toBe(false);
    expect(String((e3 as Error).message)).not.toContain("231770000011");
  });

  it("reads delivery reports", () => {
    const report = (status: string) => ({
      deliveryInfoNotification: {
        callbackData: "9f4c1a2e",
        deliveryInfo: { address: "tel:+231770000011", deliveryStatus: status },
      },
    });
    expect(parseOrangeReport(report("DeliveredToTerminal"))).toEqual({
      provider: "orange",
      providerId: "9f4c1a2e",
      outcome: "delivered",
      detail: "DeliveredToTerminal",
    });
    expect(parseOrangeReport(report("DeliveryImpossible"))?.outcome).toBe("failed");
    expect(parseOrangeReport(report("DeliveredToNetwork"))?.outcome).toBe("pending");
    expect(parseOrangeReport(report("MessageWaiting"))?.outcome).toBe("pending");
    expect(parseOrangeReport({ hello: 1 })).toBeNull();
  });
});

describe("Twilio", () => {
  const SID = "AC" + "0".repeat(32);
  it("sends with the messaging service and asks for delivery reports", async () => {
    const { f, calls } = fakeFetch([{ status: 201, body: { sid: "SM" + "a".repeat(32), status: "queued" } }]);
    const p = new TwilioSmsProvider(
      {
        accountSid: SID,
        authToken: "tok",
        messagingServiceSid: "MG1",
        statusCallbackUrl: "https://api.example.test/api/v1/webhooks/sms/twilio",
      },
      f,
    );
    expect((await p.send("+231880000050", "Hello", "r")).providerId).toBe("SM" + "a".repeat(32));
    expect(calls[0]!.url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`);
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(Object.fromEntries(form)).toEqual({
      To: "+231880000050",
      Body: "Hello",
      MessagingServiceSid: "MG1",
      StatusCallback: "https://api.example.test/api/v1/webhooks/sms/twilio",
    });
  });

  it("an invalid number is permanent; too many requests is tried again", async () => {
    const p = (status: number) =>
      new TwilioSmsProvider(
        { accountSid: SID, authToken: "t", from: "EduCore" },
        fakeFetch([{ status, body: { code: 21211 } }]).f,
      );
    expect(
      (
        (await p(400)
          .send("+1", "a", "r")
          .catch((e: unknown) => e)) as SmsSendError
      ).permanent,
    ).toBe(true);
    expect(
      (
        (await p(429)
          .send("+1", "a", "r")
          .catch((e: unknown) => e)) as SmsSendError
      ).permanent,
    ).toBe(false);
  });

  it("checks the signature of a delivery report", () => {
    // Worked example from Twilio's documentation on validating requests (twilio.com/docs/usage/security).
    const url = "https://example.com/myapp.php?foo=1&bar=2";
    const params = {
      CallSid: "CA1234567890ABCDE",
      Caller: "+14158675310",
      Digits: "1234",
      From: "+14158675310",
      To: "+18005551212",
    };
    expect(twilioSignature("12345", url, params)).toBe("L/OH5YylLD5NRKLltdqwSvS0BnU=");
    expect(verifyTwilioSignature("12345", url, params, "L/OH5YylLD5NRKLltdqwSvS0BnU=")).toBe(true);
    expect(
      verifyTwilioSignature("12345", url, { ...params, Digits: "9999" }, "L/OH5YylLD5NRKLltdqwSvS0BnU="),
    ).toBe(false);
    expect(verifyTwilioSignature("12345", url, params, undefined)).toBe(false);
  });

  it("reads status callbacks", () => {
    const id = "SM" + "b".repeat(32);
    expect(parseTwilioReport({ MessageSid: id, MessageStatus: "delivered" })?.outcome).toBe("delivered");
    expect(parseTwilioReport({ MessageSid: id, MessageStatus: "undelivered", ErrorCode: "30003" })).toEqual({
      provider: "twilio",
      providerId: id,
      outcome: "failed",
      detail: "undelivered 30003",
    });
    expect(parseTwilioReport({ MessageSid: id, MessageStatus: "sent" })?.outcome).toBe("pending");
    expect(parseTwilioReport({ MessageSid: "nope", MessageStatus: "sent" })).toBeNull();
  });
});

describe("choosing providers", () => {
  it("falls back to the second provider when the first cannot take the message", async () => {
    const broken: SmsProvider = {
      name: "orange",
      send: async () => {
        throw new SmsSendError("orange HTTP 503", false);
      },
    };
    const ok: SmsProvider = { name: "twilio", send: async () => ({ providerId: "SMx" }) };
    const p = new FallbackSmsProvider(broken, ok, log);
    expect(await p.send("+231770000011", "a", "r")).toEqual({ providerId: "SMx", provider: "twilio" });
  });

  it("builds from settings and refuses missing keys", () => {
    expect(createSmsProvider({}, log).name).toBe("console");
    expect(() => createSmsProvider({ SMS_PROVIDER: "orange" }, log)).toThrow("ORANGE_CLIENT_ID is needed");
    expect(() => createSmsProvider({ SMS_PROVIDER: "carrier-pigeon" }, log)).toThrow("not known");
    const both = createSmsProvider(
      {
        SMS_PROVIDER: "orange",
        SMS_FALLBACK_PROVIDER: "twilio",
        ORANGE_CLIENT_ID: "i",
        ORANGE_CLIENT_SECRET: "s",
        ORANGE_SENDER_NUMBER: "231770000000",
        TWILIO_ACCOUNT_SID: "AC1",
        TWILIO_AUTH_TOKEN: "t",
        TWILIO_FROM: "EduCore",
      },
      log,
    );
    expect(both).toBeInstanceOf(FallbackSmsProvider);
  });
});
