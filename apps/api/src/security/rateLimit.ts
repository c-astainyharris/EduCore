// Fixed-window rate limiting in PostgreSQL (D37, AUTH-03, 15.1 Limits). No extra service.
import type { PrismaClient } from "@educore/db";

export async function hit(db: PrismaClient, key: string, windowSeconds: number): Promise<number> {
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits (key, window_start, count)
    VALUES (${key}, to_timestamp(floor(extract(epoch FROM now()) / ${windowSeconds}) * ${windowSeconds}), 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limits.count + 1
    RETURNING count`;
  return Number(rows[0]?.count ?? 0);
}

export async function peek(db: PrismaClient, key: string, windowSeconds: number): Promise<number> {
  const rows = await db.$queryRaw<{ count: number }[]>`
    SELECT count FROM rate_limits
    WHERE key = ${key} AND window_start = to_timestamp(floor(extract(epoch FROM now()) / ${windowSeconds}) * ${windowSeconds})`;
  return Number(rows[0]?.count ?? 0);
}
