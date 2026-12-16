// Promotion (D08 as changed by D62). Each school sets, per level, when a student repeats and when
// a student goes to summer school. A "red mark" is a yearly subject average below the pass mark.
//   1. Any core subject without a yearly result  → no suggestion yet.
//   2. Yearly general average below the line      → repeat.
//   3. More red marks than summer school takes    → repeat.
//   4. More red marks than the school allows      → summer school in the red subjects ("conditional").
//   5. Otherwise                                  → promote (graduate from the last class).
// The principal decides; a decision that differs from the suggestion needs a reason.
import { Decimal } from "decimal.js";

export type PromotionDecision = "promote" | "conditional" | "repeat" | "graduate" | "not_to_return";

export interface PromotionRules {
  /** Repeat when the yearly general average is below this (default 70). */
  repeatBelowAverage: number;
  /** Red marks a student may have and still be promoted outright (default 1). */
  redAllowed: number;
  /** Most red marks that summer school can make up; more means repeat (default 3). */
  summerMaxRed: number;
}

export const DEFAULT_PROMOTION_RULES: PromotionRules = {
  repeatBelowAverage: 70,
  redAllowed: 1,
  summerMaxRed: 3,
};

export interface PromotionInput {
  /** Yearly subject averages as printed (whole numbers), core subjects only; null = not complete. */
  coreYearly: readonly { subjectId: string; display: number | null }[];
  /** Yearly general average as printed on the card (one decimal), all subjects. */
  generalAverage: string | null;
  passMark: number;
  rules: PromotionRules;
  isGraduatingClass: boolean;
}

export interface PromotionSuggestion {
  suggestion: PromotionDecision | null;
  redSubjectIds: string[];
  why: "not_complete" | "average_below" | "too_many_red" | "summer_school" | "passed";
}

export function suggestPromotion(input: PromotionInput): PromotionSuggestion {
  const { coreYearly, generalAverage, passMark, rules } = input;
  const red = coreYearly.filter((s) => s.display !== null && s.display < passMark).map((s) => s.subjectId);
  if (coreYearly.length === 0 || coreYearly.some((s) => s.display === null) || generalAverage === null)
    return { suggestion: null, redSubjectIds: red, why: "not_complete" };
  if (new Decimal(generalAverage).lt(rules.repeatBelowAverage))
    return { suggestion: "repeat", redSubjectIds: red, why: "average_below" };
  if (red.length > rules.summerMaxRed)
    return { suggestion: "repeat", redSubjectIds: red, why: "too_many_red" };
  if (red.length > rules.redAllowed)
    return { suggestion: "conditional", redSubjectIds: red, why: "summer_school" };
  return { suggestion: input.isGraduatingClass ? "graduate" : "promote", redSubjectIds: red, why: "passed" };
}

/** After summer school: promoted only if every summer school subject reached the pass mark. */
export function summerSchoolOutcome(
  scores: readonly (number | null)[],
  passMark: number,
  isGraduatingClass: boolean,
): PromotionDecision | null {
  if (scores.length === 0 || scores.some((s) => s === null)) return null;
  return scores.every((s) => (s as number) >= passMark)
    ? isGraduatingClass
      ? "graduate"
      : "promote"
    : "repeat";
}
