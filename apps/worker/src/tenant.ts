// Jobs carry schoolId and run pipeline steps 2–5 before touching data (spec 4.4):
// set the tenant context, check the school is active and the job's feature is on.
import { withTenant, type PrismaClient, type Tx } from "@educore/db";
import {
  checkFeature,
  isFeatureCode,
  type FeatureCode,
  type FeatureMap,
  type FeatureState,
} from "@educore/shared";

export class FeatureOffError extends Error {
  constructor(readonly feature: FeatureCode) {
    super(`feature_off:${feature}`);
  }
}

export async function inSchool<T>(
  db: PrismaClient,
  schoolId: string,
  feature: FeatureCode | null,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return withTenant(db, { userId: null, schoolId }, async (tx) => {
    const school = await tx.schools.findUnique({ where: { id: schoolId } });
    if (!school || school.status !== "active") throw new FeatureOffError(feature ?? "attendance");
    if (feature) {
      const rows = await tx.schoolFeatures.findMany({ select: { feature: true, state: true } });
      const map = Object.fromEntries(
        rows.filter((r) => isFeatureCode(r.feature)).map((r) => [r.feature, r.state as FeatureState]),
      ) as FeatureMap;
      // ENT-03: a job for a feature that is off or view-only does no work.
      if (!checkFeature(map, feature, true).ok) throw new FeatureOffError(feature);
    }
    return fn(tx);
  });
}
