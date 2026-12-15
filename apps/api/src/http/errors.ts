import { ERROR_STATUS, t, type ErrorCode, type WordKey, type ApiErrorBody } from "@educore/shared";

/** Typed domain error (spec 18.3), mapped by one error handler to the 15.2 shape. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly details?: Record<string, unknown>;
  constructor(
    code: ErrorCode,
    opts: { fields?: Record<string, string>; details?: Record<string, unknown>; cause?: unknown } = {},
  ) {
    super(code, { cause: opts.cause });
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.fields = opts.fields;
    this.details = opts.details;
  }
}

export function errorBody(err: AppError, requestId: string): ApiErrorBody {
  return {
    error: {
      code: err.code,
      message: t(`error.${err.code}` as WordKey),
      ...(err.fields ? { fields: err.fields } : {}),
      ...(err.details ? { details: err.details } : {}),
      requestId,
    },
  };
}
