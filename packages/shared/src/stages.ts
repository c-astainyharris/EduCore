// School stages (spec 8.1). Each level belongs to one fixed stage.
export const STAGES = ["nursery", "kindergarten", "elementary", "junior_high", "senior_high"] as const;
export type Stage = (typeof STAGES)[number];
export type GradingKind = "number" | "rating";

export const STAGE_DEFAULTS: Record<Stage, { grading: GradingKind; word: string }> = {
  nursery: { grading: "rating", word: "Nursery" },
  kindergarten: { grading: "rating", word: "Kindergarten" },
  elementary: { grading: "number", word: "Elementary" },
  junior_high: { grading: "number", word: "Junior High" },
  senior_high: { grading: "number", word: "Senior High" },
};

/** Default conduct and progress scale seen on Liberian report cards (proposed D53, to confirm). */
export const DEFAULT_CONDUCT_SCALE = [
  { code: "E", label: "Excellent" },
  { code: "G", label: "Good" },
  { code: "S", label: "Satisfactory" },
  { code: "I", label: "Improving" },
  { code: "U", label: "Unsatisfactory" },
] as const;

/** Default rating words for Nursery and Kindergarten (11.5). */
export const DEFAULT_RATING_SCALE = [
  { code: "CD", label: "Can do" },
  { code: "L", label: "Learning" },
  { code: "NY", label: "Not yet" },
] as const;
