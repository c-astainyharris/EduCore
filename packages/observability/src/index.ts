// Error reporting (spec 18.4: "Sentry or equivalent, PII scrubbing on"; D70).
// Off unless ERROR_TRACKING_DSN is set. Every event is scrubbed before it leaves the server:
// no request (headers, cookies, body, query), no user, no IP address, and phone numbers, email
// addresses and long tokens are removed from every text in the event. No performance tracing.
import * as Sentry from "@sentry/node";

const PHONE = /(?:\+?231|\b0)(?:[\s-]?\d){8,9}\b/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const TOKEN = /\b[A-Za-z0-9_-]{32,}\b/g;

/** Removes personal details and secrets from one text. */
export function scrubText(s: string): string {
  return s.replace(EMAIL, "[email]").replace(PHONE, "[phone]").replace(TOKEN, "[token]");
}

function scrubDeep(v: unknown, depth = 0): unknown {
  if (depth > 6) return "[…]";
  if (typeof v === "string") return scrubText(v);
  if (Array.isArray(v)) return v.map((x) => scrubDeep(x, depth + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      // Fields that may hold secrets or personal details are dropped whole.
      out[k] =
        /pass|secret|token|cookie|authorization|phone|email|full_?name|first_?name|last_?name|^code$/i.test(k)
          ? "[removed]"
          : scrubDeep(x, depth + 1);
    }
    return out;
  }
  return v;
}

/** The scrubbing applied to every event (exported for tests). */
export function scrubEvent<E extends Sentry.ErrorEvent>(event: E): E {
  delete event.request;
  delete event.user;
  delete event.server_name;
  if (event.message) event.message = scrubText(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = scrubText(ex.value);
    for (const f of ex.stacktrace?.frames ?? []) delete f.vars;
  }
  if (event.extra) event.extra = scrubDeep(event.extra) as typeof event.extra;
  if (event.contexts) event.contexts = scrubDeep(event.contexts) as typeof event.contexts;
  if (event.breadcrumbs)
    event.breadcrumbs = event.breadcrumbs.map((b) => ({
      ...b,
      message: b.message ? scrubText(b.message) : b.message,
      data: b.data ? (scrubDeep(b.data) as typeof b.data) : b.data,
    }));
  return event;
}

let on = false;

/** Starts error reporting when a DSN is given. Returns whether it is on. */
export function initErrorReporting(opts: {
  dsn?: string;
  service: "api" | "worker";
  environment: string;
  release?: string;
}): boolean {
  if (!opts.dsn) return false;
  Sentry.init({
    dsn: opts.dsn,
    environment: opts.environment,
    release: opts.release,
    tracesSampleRate: 0,
    defaultIntegrations: false,
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
    ],
    initialScope: { tags: { service: opts.service } },
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: () => null, // breadcrumbs could carry request details
  });
  on = true;
  return true;
}

/** Reports an unexpected error with a few safe tags (ids and names only). */
export function reportError(e: unknown, tags: Record<string, string | undefined> = {}): void {
  if (!on) return;
  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(tags)) if (v) scope.setTag(k, v);
    Sentry.captureException(e);
  });
}

/** Waits for queued reports to be sent (before the process stops). */
export async function flushErrorReporting(ms = 2000): Promise<void> {
  if (on) await Sentry.flush(ms);
}
