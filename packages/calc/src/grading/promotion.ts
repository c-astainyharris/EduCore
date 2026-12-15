// D08 promotion suggestion for number grading: promote if the year result passes in
// every core subject. The principal decides and records a reason for overrides.
import { passed, type Dec } from "./number.js";

export type PromotionDecision = "promote" | "conditional" | "repeat" | "graduate" | "not_to_return";

export function suggestPromotion(
  coreYearResults: readonly (Dec | null)[],
  passMark: number,
  isGraduatingClass: boolean,
): PromotionDecision | null {
  if (coreYearResults.length === 0 || coreYearResults.some((r) => r === null)) return null;
  const allPass = coreYearResults.every((r) => passed(r as Dec, passMark));
  if (!allPass) return "repeat";
  return isGraduatingClass ? "graduate" : "promote";
}
