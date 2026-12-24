// Rating grading definitions (11.5, RES-10): the scheme's skill areas and rating words,
// read from the stored JSON in the shapes the setup screen and seed write.
import { missingRatings, type RatingCell, type RatingScale, type SkillArea } from "@educore/calc";
import type { Tx } from "@educore/db";
import { uuidv7 } from "@educore/shared";

export interface RatingItem {
  key: string;
  label: string;
}
export interface RatingArea {
  key: string;
  name: string;
  items: RatingItem[];
}

interface RawDef {
  scale?: unknown;
  skillAreas?: unknown;
}

const asItems = (v: unknown): RatingItem[] => {
  const raw = Array.isArray(v)
    ? v
    : v && typeof v === "object"
      ? ((v as { items?: unknown }).items ?? [])
      : [];
  return (raw as { key?: unknown; label?: unknown }[])
    .filter((i) => typeof i?.key === "string" && typeof i?.label === "string")
    .map((i) => ({ key: i.key as string, label: i.label as string }));
};

/** Every skill area in a rating scheme definition, in stored order. */
export function ratingAreasOf(def: unknown, names: Record<string, string> = {}): RatingArea[] {
  const areas = (def as RawDef | null)?.skillAreas;
  if (!areas || typeof areas !== "object") return [];
  return Object.entries(areas as Record<string, unknown>).map(([key, v]) => ({
    key,
    name: names[key] ?? key,
    items: asItems(v),
  }));
}

/** The items one rating gradesheet covers: the skill area matching its subject's code. */
export function ratingItemsOf(def: unknown, subjectCode: string): RatingItem[] {
  return ratingAreasOf(def).find((a) => a.key === subjectCode)?.items ?? [];
}

/** The rating words of a rating scheme, best first. */
export function ratingScaleOf(def: unknown): { code: string; label: string }[] {
  const s = (def as RawDef | null)?.scale;
  const words = Array.isArray(s) ? s : (s as { words?: unknown } | null)?.words;
  if (!Array.isArray(words)) return [];
  return words
    .filter(
      (w): w is { code: string; label: string } =>
        !!w && typeof w === "object" && typeof (w as { code?: unknown }).code === "string",
    )
    .map((w) => ({ code: w.code, label: typeof w.label === "string" ? w.label : w.code }));
}

/** How many rating cells a sheet still lacks before it can be sent (RES-10). */
export async function missingRatingCells(
  tx: Tx,
  gs: { id: string; section_id: string; subject_id: string; scheme_id: string },
): Promise<number> {
  const [scheme, subject, enr, saved] = await Promise.all([
    tx.gradingSchemes.findUniqueOrThrow({ where: { id: gs.scheme_id } }),
    tx.subjects.findUniqueOrThrow({ where: { id: gs.subject_id } }),
    tx.enrollments.findMany({
      where: { section_id: gs.section_id, status: "active" },
      select: { student_id: true },
    }),
    tx.gradesheetRatings.findMany({ where: { gradesheet_id: gs.id } }),
  ]);
  const items = ratingItemsOf(scheme.definition, subject.code);
  if (!items.length) return 0;
  const scale = { words: ratingScaleOf(scheme.definition) } as RatingScale;
  const area: SkillArea = { key: subject.code, name: subject.name, items };
  const cells: Record<string, Record<string, RatingCell>> = {};
  for (const r of saved)
    (cells[r.student_id] ??= {})[r.item_key] = r.not_assessed
      ? { notAssessed: true }
      : { ratingCode: r.rating_code ?? "" };
  return missingRatings(area, [...new Set(enr.map((e) => e.student_id))], cells, scale).length;
}

/** Upsert rating cells; the caller validates keys and codes first. */
export async function saveRatingCells(
  tx: Tx,
  schoolId: string,
  gradesheetId: string,
  cells: { studentId: string; itemKey: string; ratingCode?: string | null; notAssessed?: boolean }[],
  userId: string,
) {
  for (const c of cells) {
    await tx.$executeRaw`
      INSERT INTO gradesheet_ratings (id, school_id, gradesheet_id, student_id, item_key, rating_code, not_assessed, created_by)
      VALUES (${uuidv7()}::uuid, ${schoolId}::uuid, ${gradesheetId}::uuid, ${c.studentId}::uuid, ${c.itemKey}, ${c.ratingCode ?? null}, ${c.notAssessed === true}, ${userId}::uuid)
      ON CONFLICT (gradesheet_id, student_id, item_key) DO UPDATE SET
        rating_code = EXCLUDED.rating_code, not_assessed = EXCLUDED.not_assessed, updated_at = now()`;
  }
}
