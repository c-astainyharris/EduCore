// Closed error-code enum (spec v4.2, 15.2). Each code has one plain-English
// message in the word resources under "error.<CODE>".

export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  PASSWORD_WEAK: 400,
  CODE_INVALID: 400,
  WEIGHTS_INVALID: 400,
  SCORE_OUT_OF_RANGE: 400,
  UNAUTHENTICATED: 401,
  SESSION_EXPIRED: 401,
  SCHOOL_SUSPENDED: 401,
  FORBIDDEN: 403,
  MFA_REQUIRED: 403,
  CSRF_FAILED: 403,
  SELF_APPROVAL: 403,
  SELF_RELEASE: 403,
  ROLE_ESCALATION: 403,
  FEATURE_OFF: 403,
  FEATURE_READ_ONLY: 403,
  NOT_FOUND: 404,
  NOT_VERIFIED: 409,
  INVALID_STATE: 409,
  VERSION_CONFLICT: 409,
  DAY_CLOSED: 409,
  PERIOD_LOCKED: 409,
  DUPLICATE_REFERENCE: 409,
  GRADESHEET_INCOMPLETE: 409,
  CATEGORY_EMPTY: 409,
  FEATURE_NEEDS: 409,
  ROLE_IN_USE: 409,
  CODE_TAKEN: 409,
  ALREADY_STAFF: 409,
  DATE_OVERLAP: 409,
  PAYLOAD_TOO_LARGE: 413,
  IMPORT_TOO_LARGE: 413,
  IDEMPOTENCY_MISMATCH: 422,
  DATE_NOT_SCHOOL_DAY: 422,
  DISCOUNT_EXCEEDS_BALANCE: 422,
  CURRENCY_MISMATCH: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  NOT_IMPLEMENTED: 501,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;
export const ERROR_CODES = Object.keys(ERROR_STATUS) as ErrorCode[];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    fields?: Record<string, string>;
    requestId?: string;
    details?: Record<string, unknown>;
  };
}
