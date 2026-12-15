import { isUuid } from "@educore/shared";
import { AppError } from "./errors.js";

/** Path IDs must be UUIDs; anything else is simply "not found" (never a database error). */
export function idParam(params: Record<string, string>, name = "id"): string {
  const v = params[name];
  if (!isUuid(v)) throw new AppError("NOT_FOUND");
  return v.toLowerCase();
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const dateOnly = (iso: string) => new Date(`${iso}T00:00:00Z`);
