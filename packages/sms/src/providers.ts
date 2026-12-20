// SMS provider adapters (spec 13.1; D27, D66). Each provider sends one message and reads its own
// delivery reports. Logs and errors never contain phone numbers or message text.
//
// - console: development only; records the message in the log and sends nothing.
// - orange: Orange Liberia's SMS API (developer.orange.com, "SMS Liberia"). OAuth client
//   credentials; delivery reports go to a callback URL registered with Orange. Orange does not
//   sign its reports, so the callback URL carries a secret token.
// - twilio: Twilio's Messages API. Each message carries its own status callback URL, and every
//   report is signed with the account's auth token (X-Twilio-Signature).
import { createHmac, timingSafeEqual } from "node:crypto";
import { smsParts } from "./rules.js";

export type Fetch = typeof fetch;

export interface SmsLog {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

/** A provider error. `permanent` means trying again will not help (bad number, refused text). */
export class SmsSendError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}

export interface SmsProvider {
  readonly name: string;
  send(to: string, text: string, ref: string): Promise<{ providerId: string; provider?: string }>;
}

/** What a delivery report says about one message. */
export interface DeliveryReport {
  provider: string;
  providerId: string;
  /** delivered and failed are final; "pending" only adds to the message's history. */
  outcome: "delivered" | "failed" | "pending";
  /** The provider's own word, kept in the history (for example DeliveredToTerminal). */
  detail: string;
}

// ------------------------------------------------------------------ console

export class ConsoleSmsProvider implements SmsProvider {
  readonly name = "console";
  constructor(private readonly log: SmsLog) {}
  async send(_to: string, text: string, ref: string) {
    this.log.info({ ref, parts: smsParts(text) }, "SMS (console provider, not sent)");
    return { providerId: `console-${ref}` };
  }
}

/** HTTP status → error. 4xx other than 408 and 429 will fail again; the rest may pass later. */
function httpError(provider: string, status: number, code?: string | number): SmsSendError {
  const permanent = status >= 400 && status < 500 && status !== 408 && status !== 429;
  return new SmsSendError(
    `${provider} HTTP ${status}${code !== undefined ? ` code ${code}` : ""}`,
    permanent,
  );
}

async function call(f: Fetch, provider: string, url: string, init: RequestInit): Promise<Response> {
  try {
    return await f(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new SmsSendError(`${provider} network error: ${(e as Error).name}`, false);
  }
}

// ------------------------------------------------------------------ Orange Liberia

export interface OrangeConfig {
  clientId: string;
  clientSecret: string;
  /** The sender number from Orange, digits only with country code, for example 231770000000. */
  senderNumber: string;
  /** Optional approved sender name (11 letters or fewer). */
  senderName?: string;
  baseUrl?: string;
}

export class OrangeSmsProvider implements SmsProvider {
  readonly name = "orange";
  private token: { value: string; until: number } | null = null;
  private readonly base: string;
  constructor(
    private readonly cfg: OrangeConfig,
    private readonly f: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.base = (cfg.baseUrl ?? "https://api.orange.com").replace(/\/$/, "");
    if (!/^\d{8,15}$/.test(cfg.senderNumber)) throw new Error("ORANGE_SENDER_NUMBER: digits only, with 231");
  }

  private async accessToken(fresh = false): Promise<string> {
    if (!fresh && this.token && this.token.until > this.now()) return this.token.value;
    const basic = Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString("base64");
    const res = await call(this.f, "orange", `${this.base}/oauth/v3/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: "grant_type=client_credentials",
    });
    if (!res.ok) {
      // A wrong client id or secret is a set-up problem: keep the message queued for the retry.
      throw new SmsSendError(`orange token HTTP ${res.status}`, false);
    }
    const j = (await res.json()) as { access_token?: string; expires_in?: string | number };
    if (!j.access_token) throw new SmsSendError("orange token missing", false);
    const life = Number(j.expires_in ?? 3600);
    this.token = { value: j.access_token, until: this.now() + Math.max(60, life - 60) * 1000 };
    return this.token.value;
  }

  async send(to: string, text: string, _ref?: string): Promise<{ providerId: string }> {
    const sender = this.cfg.senderNumber;
    const url = `${this.base}/smsmessaging/v1/outbound/${encodeURIComponent(`tel:+${sender}`)}/requests`;
    const body = JSON.stringify({
      outboundSMSMessageRequest: {
        address: `tel:${to}`,
        senderAddress: `tel:+${sender}`,
        ...(this.cfg.senderName ? { senderName: this.cfg.senderName } : {}),
        outboundSMSTextMessage: { message: text },
      },
    });
    const post = async (token: string) =>
      call(this.f, "orange", url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body,
      });
    let res = await post(await this.accessToken());
    if (res.status === 401) res = await post(await this.accessToken(true)); // token expired early
    if (!res.ok) {
      let code: string | undefined;
      try {
        const j = (await res.json()) as {
          requestError?: {
            serviceException?: { messageId?: string };
            policyException?: { messageId?: string };
          };
        };
        code = j.requestError?.serviceException?.messageId ?? j.requestError?.policyException?.messageId;
      } catch {
        // no JSON body
      }
      throw httpError("orange", res.status, code);
    }
    const j = (await res.json().catch(() => ({}))) as {
      outboundSMSMessageRequest?: { resourceURL?: string };
    };
    const ref = j.outboundSMSMessageRequest?.resourceURL ?? res.headers.get("location") ?? "";
    const providerId = ref.split("/").filter(Boolean).pop();
    if (!providerId) throw new SmsSendError("orange answer had no message id", false);
    return { providerId };
  }
}

const ORANGE_STATES: Record<string, DeliveryReport["outcome"]> = {
  DeliveredToTerminal: "delivered",
  DeliveryImpossible: "failed",
  DeliveredToNetwork: "pending",
  MessageWaiting: "pending",
  DeliveryUncertain: "pending",
};

/** Orange's delivery report (JSON). `callbackData` holds the id Orange gave when sending. */
export function parseOrangeReport(body: unknown): DeliveryReport | null {
  const n = (
    body as {
      deliveryInfoNotification?: { callbackData?: unknown; deliveryInfo?: { deliveryStatus?: unknown } };
    }
  )?.deliveryInfoNotification;
  const id = typeof n?.callbackData === "string" ? n.callbackData.trim() : "";
  const status = typeof n?.deliveryInfo?.deliveryStatus === "string" ? n.deliveryInfo.deliveryStatus : "";
  if (!id || !status) return null;
  return {
    provider: "orange",
    providerId: id,
    outcome: ORANGE_STATES[status] ?? "pending",
    detail: status.slice(0, 40),
  };
}

// ------------------------------------------------------------------ Twilio

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  /** A Messaging Service SID (MG…) or a sender: an approved name or a number. */
  messagingServiceSid?: string;
  from?: string;
  /** Full public URL of the API's Twilio webhook, for delivery reports. */
  statusCallbackUrl?: string;
  baseUrl?: string;
}

export class TwilioSmsProvider implements SmsProvider {
  readonly name = "twilio";
  private readonly base: string;
  constructor(
    private readonly cfg: TwilioConfig,
    private readonly f: Fetch = fetch,
  ) {
    this.base = (cfg.baseUrl ?? "https://api.twilio.com").replace(/\/$/, "");
    if (!cfg.messagingServiceSid && !cfg.from)
      throw new Error("Twilio needs TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM");
  }

  async send(to: string, text: string, _ref?: string): Promise<{ providerId: string }> {
    const form = new URLSearchParams({ To: to, Body: text });
    if (this.cfg.messagingServiceSid) form.set("MessagingServiceSid", this.cfg.messagingServiceSid);
    else form.set("From", this.cfg.from!);
    if (this.cfg.statusCallbackUrl) form.set("StatusCallback", this.cfg.statusCallbackUrl);
    const basic = Buffer.from(`${this.cfg.accountSid}:${this.cfg.authToken}`).toString("base64");
    const res = await call(
      this.f,
      "twilio",
      `${this.base}/2010-04-01/Accounts/${this.cfg.accountSid}/Messages.json`,
      {
        method: "POST",
        headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      },
    );
    const j = (await res.json().catch(() => ({}))) as { sid?: string; code?: number };
    if (!res.ok) throw httpError("twilio", res.status, j.code);
    if (!j.sid) throw new SmsSendError("twilio answer had no message id", false);
    return { providerId: j.sid };
  }
}

/** Twilio's signature: HMAC-SHA1 over the full URL followed by each form field name and value, sorted by name. */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  return createHmac("sha1", authToken).update(Buffer.from(data, "utf8")).digest("base64");
}

export function verifyTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
  header: string | undefined,
): boolean {
  if (!header) return false;
  const want = Buffer.from(twilioSignature(authToken, url, params));
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

const TWILIO_STATES: Record<string, DeliveryReport["outcome"]> = {
  delivered: "delivered",
  undelivered: "failed",
  failed: "failed",
};

/** Twilio's status callback (form fields). */
export function parseTwilioReport(params: Record<string, string>): DeliveryReport | null {
  const id = params.MessageSid ?? params.SmsSid ?? "";
  const status = params.MessageStatus ?? params.SmsStatus ?? "";
  if (!/^(SM|MM)[0-9a-f]{32}$/i.test(id) || !status) return null;
  const code = params.ErrorCode ? ` ${params.ErrorCode}`.slice(0, 12) : "";
  return {
    provider: "twilio",
    providerId: id,
    outcome: TWILIO_STATES[status] ?? "pending",
    detail: `${status}${code}`.slice(0, 40),
  };
}

// ------------------------------------------------------------------ fallback

/**
 * Tries the main provider; when it cannot take the message, tries the second one at once
 * (the runbook's provider failover, done for each message). The answer says which one took it.
 */
export class FallbackSmsProvider implements SmsProvider {
  readonly name: string;
  constructor(
    private readonly main: SmsProvider,
    private readonly second: SmsProvider,
    private readonly log: SmsLog,
  ) {
    this.name = main.name;
  }
  async send(to: string, text: string, ref: string) {
    try {
      const r = await this.main.send(to, text, ref);
      return { providerId: r.providerId, provider: r.provider ?? this.main.name };
    } catch (e) {
      this.log.warn(
        { ref, provider: this.main.name, error: (e as Error).message },
        "SMS main provider failed; trying the second",
      );
      const r = await this.second.send(to, text, ref);
      return { providerId: r.providerId, provider: r.provider ?? this.second.name };
    }
  }
}

// ------------------------------------------------------------------ set-up from settings

export type SmsEnv = Partial<
  Record<
    | "SMS_PROVIDER"
    | "SMS_FALLBACK_PROVIDER"
    | "ORANGE_CLIENT_ID"
    | "ORANGE_CLIENT_SECRET"
    | "ORANGE_SENDER_NUMBER"
    | "ORANGE_SENDER_NAME"
    | "TWILIO_ACCOUNT_SID"
    | "TWILIO_AUTH_TOKEN"
    | "TWILIO_MESSAGING_SERVICE_SID"
    | "TWILIO_FROM"
    | "PUBLIC_API_URL",
    string
  >
>;

function need(env: SmsEnv, key: keyof SmsEnv): string {
  const v = env[key];
  if (!v) throw new Error(`${key} is needed for the chosen SMS provider.`);
  return v;
}

function one(name: string, env: SmsEnv, log: SmsLog, f: Fetch): SmsProvider {
  if (name === "console") return new ConsoleSmsProvider(log);
  if (name === "orange")
    return new OrangeSmsProvider(
      {
        clientId: need(env, "ORANGE_CLIENT_ID"),
        clientSecret: need(env, "ORANGE_CLIENT_SECRET"),
        senderNumber: need(env, "ORANGE_SENDER_NUMBER"),
        senderName: env.ORANGE_SENDER_NAME || undefined,
      },
      f,
    );
  if (name === "twilio")
    return new TwilioSmsProvider(
      {
        accountSid: need(env, "TWILIO_ACCOUNT_SID"),
        authToken: need(env, "TWILIO_AUTH_TOKEN"),
        messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID || undefined,
        from: env.TWILIO_FROM || undefined,
        statusCallbackUrl: env.PUBLIC_API_URL
          ? `${env.PUBLIC_API_URL.replace(/\/$/, "")}/api/v1/webhooks/sms/twilio`
          : undefined,
      },
      f,
    );
  throw new Error(`SMS provider "${name}" is not known. Use console, orange or twilio.`);
}

/** The provider the worker sends with, from SMS_PROVIDER and SMS_FALLBACK_PROVIDER. */
export function createSmsProvider(env: SmsEnv, log: SmsLog, f: Fetch = fetch): SmsProvider {
  const main = one(env.SMS_PROVIDER || "console", env, log, f);
  const second = env.SMS_FALLBACK_PROVIDER;
  if (!second || second === main.name) return main;
  return new FallbackSmsProvider(main, one(second, env, log, f), log);
}
