// Idempotency keys (15.1, ATT-03, FIN-04): the first response for a key is stored for 30 days
// and returned again for a repeat; the same key with a different body is refused.
import { createHash } from "node:crypto";
import type { RequestCtx, RouteResult } from "./registry.js";
import { AppError } from "./errors.js";

export async function withIdempotency(
  ctx: RequestCtx,
  route: string,
  body: unknown,
  fn: () => Promise<RouteResult>,
  onDuplicate?: (stored: RouteResult) => RouteResult,
): Promise<RouteResult> {
  const key = ctx.idempotencyKey;
  const schoolId = ctx.school?.id;
  if (!key || !schoolId)
    throw new AppError("VALIDATION_FAILED", { fields: { "Idempotency-Key": "Required" } });
  const hash = createHash("sha256")
    .update(JSON.stringify(body ?? null))
    .digest("hex");
  // Serialise concurrent requests with the same key inside this school.
  await ctx.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${schoolId + ":" + key}, 0))`;
  const existing = await ctx.tx.idempotencyKeys.findUnique({
    where: { school_id_key: { school_id: schoolId, key } },
  });
  if (existing) {
    if (existing.request_hash !== hash || existing.route !== route)
      throw new AppError("IDEMPOTENCY_MISMATCH");
    const stored = { status: existing.status_code, body: existing.response };
    return onDuplicate ? onDuplicate(stored) : stored;
  }
  const result = await fn();
  await ctx.tx.idempotencyKeys.create({
    data: {
      school_id: schoolId,
      key,
      user_id: ctx.user!.id,
      route,
      request_hash: hash,
      response: JSON.parse(JSON.stringify(result.body ?? null)),
      status_code: result.status ?? 200,
    },
  });
  return result;
}
