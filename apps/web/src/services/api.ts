// API client: same-origin fetch with the session cookie, CSRF header and plain error mapping.
// A success message is shown only after the server has confirmed the save.
import { t, type ErrorCode, type WordKey } from "@educore/shared";

let csrfToken = "";
export const setCsrf = (token: string | undefined | null) => {
  if (token) csrfToken = token;
};

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | "NETWORK",
    message: string,
    readonly status: number,
    readonly fields?: Record<string, string>,
    readonly requestId?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface RequestOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-CSRF-Token"] = csrfToken;
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: opts.signal,
    });
  } catch {
    throw new ApiError("NETWORK", t("error.network"), 0);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error ?? {};
    const code = (e.code ?? "INTERNAL") as ErrorCode;
    throw new ApiError(
      code,
      e.message ?? t(`error.${code}` as WordKey),
      res.status,
      e.fields,
      e.requestId,
      e.details,
    );
  }
  if (data && typeof data === "object" && "csrfToken" in data)
    setCsrf((data as { csrfToken?: string }).csrfToken);
  return data as T;
}

export const api = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>("GET", path, undefined, opts),
  post: <T>(path: string, body: unknown = {}, opts?: RequestOptions) => request<T>("POST", path, body, opts),
  put: <T>(path: string, body: unknown = {}, opts?: RequestOptions) => request<T>("PUT", path, body, opts),
  patch: <T>(path: string, body: unknown = {}, opts?: RequestOptions) =>
    request<T>("PATCH", path, body, opts),
  del: <T>(path: string, opts?: RequestOptions) => request<T>("DELETE", path, undefined, opts),
};

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
