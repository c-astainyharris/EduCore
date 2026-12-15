// Scheduled jobs: feature grace expiry (ENT-07) and data retention (21.5).
import type { PrismaClient } from "@educore/db";
import { withTenant } from "@educore/db";

export async function expireFeatures(db: PrismaClient, today: string): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`SELECT platform_expire_features(${today}::date) AS n`;
  return Number(rows[0]?.n ?? 0);
}

/** Idempotency keys after 30 days; expired sessions after 30 days (21.5). */
export async function purgeExpired(
  db: PrismaClient,
  now = new Date(),
): Promise<{ keys: number; sessions: number }> {
  const cutoff = new Date(now.getTime() - 30 * 86_400_000);
  let keys = 0;
  for (const s of await db.schools.findMany({ select: { id: true } })) {
    keys += await withTenant(db, { userId: null, schoolId: s.id }, (tx) =>
      tx.idempotencyKeys.deleteMany({ where: { created_at: { lt: cutoff } } }).then((r) => r.count),
    );
  }
  const sessions = (
    await db.sessions.deleteMany({
      where: { OR: [{ expires_at: { lt: cutoff } }, { revoked_at: { lt: cutoff } }] },
    })
  ).count;
  return { keys, sessions };
}
