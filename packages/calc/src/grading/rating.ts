// Rating grading for Nursery and Kindergarten (spec 11.5): no averages,
// pass marks, exams or ranks. Each skill item gets one rating word per period.

export interface RatingScale {
  words: { code: string; label: string }[]; // 2 to 6, ordered best first
}

export interface SkillArea {
  key: string;
  name: string;
  items: { key: string; label: string }[]; // 1 to 20
}

export type RatingCell =
  { ratingCode: string; notAssessed?: false } | { ratingCode?: null; notAssessed: true };

export function validateScale(scale: RatingScale): boolean {
  const codes = new Set(scale.words.map((w) => w.code));
  return scale.words.length >= 2 && scale.words.length <= 6 && codes.size === scale.words.length;
}

/** RES-10: every item needs a rating or "not assessed" before submission. */
export function missingRatings(
  area: SkillArea,
  studentIds: readonly string[],
  cells: Readonly<Record<string, Readonly<Record<string, RatingCell | undefined>>>>,
  scale: RatingScale,
): { studentId: string; itemKey: string }[] {
  const codes = new Set(scale.words.map((w) => w.code));
  const missing: { studentId: string; itemKey: string }[] = [];
  for (const studentId of studentIds) {
    for (const item of area.items) {
      const cell = cells[studentId]?.[item.key];
      const ok =
        cell && (cell.notAssessed === true || (cell.ratingCode != null && codes.has(cell.ratingCode)));
      if (!ok) missing.push({ studentId, itemKey: item.key });
    }
  }
  return missing;
}

/** D08 for rating levels: the default suggestion is promote. */
export const ratingPromotionSuggestion = (): "promote" => "promote";
