// Number grading (spec v4.2, 11.4; D03–D07). Decimal arithmetic only; every
// stored intermediate value is rounded to 2 decimal places (half up).
import { Decimal } from "decimal.js";

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = InstanceType<typeof D>;

export const toDec = (x: number | string | Dec): Dec => new D(x);
export const round2 = (x: Dec): Dec => x.toDecimalPlaces(2, D.ROUND_HALF_UP);

export interface Category {
  name: string;
  weight: number; // weights total exactly 100 (D03)
}

export interface AssessmentDef {
  id: string;
  category: string;
  maxScore: number;
}

export type Cell = { score: number; flag?: null } | { score?: null; flag: "absent" | "excused" };

export interface NumberScheme {
  categories: Category[];
  examWeight: number; // w, default 0.25 (D04)
  passMark: number; // default 70 (D05)
  bands: { grade: string; min: number }[]; // highest first
  absentScoring: "zero" | "excluded"; // D07a default zero
  rankingEnabled: boolean; // D06
  /** When a student repeats or goes to summer school (D62); defaults apply when not set. */
  promotion?: { repeatBelowAverage: number; redAllowed: number; summerMaxRed: number };
}

export const DEFAULT_SCHEME: NumberScheme = {
  categories: [
    { name: "Test", weight: 40 },
    { name: "Quiz", weight: 20 },
    { name: "Homework", weight: 20 },
    { name: "Participation", weight: 20 },
  ],
  examWeight: 0.25,
  passMark: 70,
  bands: [
    { grade: "A", min: 90 },
    { grade: "B", min: 80 },
    { grade: "C", min: 70 },
    { grade: "D", min: 60 },
    { grade: "F", min: 0 },
  ],
  absentScoring: "zero",
  rankingEnabled: false,
};

export function validateWeights(categories: readonly Category[]): boolean {
  const total = categories.reduce((s, c) => s.plus(c.weight), new D(0));
  return total.eq(100) && categories.every((c) => c.weight > 0);
}

/**
 * One student's period result. Returns null ("—") when every category is excluded
 * (E3: e.g. excused from every item).
 */
export function periodResult(
  scheme: NumberScheme,
  assessments: readonly AssessmentDef[],
  cells: Readonly<Record<string, Cell | undefined>>,
): Dec | null {
  let weighted = new D(0);
  let includedWeight = new D(0);
  for (const cat of scheme.categories) {
    let sum = new D(0);
    let max = new D(0);
    let items = 0;
    for (const a of assessments.filter((x) => x.category === cat.name)) {
      const cell = cells[a.id];
      if (!cell) throw new Error(`Missing cell for assessment ${a.id}`); // blank never counts as zero (D07)
      if (cell.flag === "excused") continue;
      if (cell.flag === "absent") {
        if (scheme.absentScoring === "excluded") continue;
        max = max.plus(a.maxScore);
        items++;
        continue;
      }
      sum = sum.plus(cell.score!);
      max = max.plus(a.maxScore);
      items++;
    }
    if (items === 0) continue; // category excluded; weight redistributed
    const pct = round2(sum.div(max).times(100));
    weighted = weighted.plus(pct.times(cat.weight));
    includedWeight = includedWeight.plus(cat.weight);
  }
  if (includedWeight.isZero()) return null;
  return round2(weighted.div(includedWeight));
}

/** Exam percentage for one student; null when excused. */
export function examPercent(
  maxScore: number,
  cell: Cell,
  absentScoring: NumberScheme["absentScoring"],
): Dec | null {
  if (cell.flag === "excused") return null;
  if (cell.flag === "absent") return absentScoring === "zero" ? new D(0) : null;
  return round2(new D(cell.score!).div(maxScore).times(100));
}

export type PeriodValue = Dec | null | "not_enrolled";

export interface SemesterInput {
  periods: readonly PeriodValue[]; // own results or approved transfer grades
  exam: Dec | null | "not_enrolled"; // null = excused
  examWeight: number;
}

/**
 * semester = periodAvg × (1 − w) + exam × w; = periodAvg if the exam is excused or
 * the student was not enrolled in the exam window; null if there is no counted period.
 * With w = 0.25 and three periods this equals (P1 + P2 + P3 + Exam) / 4.
 */
export function semesterResult(input: SemesterInput): Dec | null {
  const counted = input.periods.filter((p): p is Dec => p !== null && p !== "not_enrolled");
  if (counted.length === 0) return null;
  const periodAvg = round2(counted.reduce((s, p) => s.plus(p), new D(0)).div(counted.length));
  if (input.exam === null || input.exam === "not_enrolled") return periodAvg;
  const w = new D(input.examWeight);
  return round2(periodAvg.times(new D(1).minus(w)).plus(input.exam.times(w)));
}

/** Year = mean of semester results that are not none (D04). */
export function yearResult(semesters: readonly (Dec | null)[]): Dec | null {
  const counted = semesters.filter((s): s is Dec => s !== null);
  if (counted.length === 0) return null;
  return round2(counted.reduce((s, x) => s.plus(x), new D(0)).div(counted.length));
}

export const display = (value: Dec): number => value.toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber();
export const passed = (value: Dec, passMark: number): boolean => display(value) >= passMark;

export function gradeBand(value: Dec, bands: NumberScheme["bands"]): string {
  const d = display(value);
  const band = [...bands].sort((a, b) => b.min - a.min).find((b) => d >= b.min);
  return band?.grade ?? "";
}

/** Dense rank by unrounded value; ties share a rank; students with no value are not ranked. */
export function denseRank(values: Readonly<Record<string, Dec | null>>): Record<string, number | null> {
  const distinct = [
    ...new Set(
      Object.values(values)
        .filter((v): v is Dec => v !== null)
        .map((v) => v.toFixed(2)),
    ),
  ]
    .map((s) => new D(s))
    .sort((a, b) => b.comparedTo(a));
  const out: Record<string, number | null> = {};
  for (const [id, v] of Object.entries(values)) {
    out[id] = v === null ? null : distinct.findIndex((d) => d.eq(v.toFixed(2))) + 1;
  }
  return out;
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", as printed on Liberian report cards. */
export function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

/**
 * Report-card summary rows used on Liberian report cards and transcripts:
 * Aggregate = sum of the displayed subject values in a column; Average = Aggregate ÷
 * number of subjects with a value, to 1 decimal. Subjects with no value are skipped.
 */
export function columnSummary(
  displayed: readonly (number | null)[],
): { aggregate: number; average: string } | null {
  const vals = displayed.filter((v): v is number => v !== null);
  if (vals.length === 0) return null;
  const aggregate = vals.reduce((s, v) => s + v, 0);
  return {
    aggregate,
    average: new D(aggregate).div(vals.length).toDecimalPlaces(1, D.ROUND_HALF_UP).toFixed(1),
  };
}

/**
 * Class position over all subjects (D58): the mean of a student's unrounded subject values
 * (2 decimals), dense-ranked within the class. A student with no value in any subject is
 * not ranked, like rank per subject (11.4).
 */
export function classPositions(
  values: Readonly<Record<string, readonly (Dec | null | undefined)[]>>,
): Record<string, { mean: Dec | null; position: number | null }> {
  const means: Record<string, Dec | null> = {};
  for (const [id, vals] of Object.entries(values)) {
    means[id] =
      vals.length && vals.every((v): v is Dec => v instanceof D)
        ? round2(vals.reduce((s: Dec, v) => s.plus(v as Dec), new D(0)).div(vals.length))
        : null;
  }
  const ranks = denseRank(means);
  return Object.fromEntries(
    Object.keys(values).map((id) => [id, { mean: means[id]!, position: ranks[id]! }]),
  );
}

/** True when two date ranges share at least one day (ISO dates, inclusive). */
export function overlaps(aFrom: string, aTo: string | null, bFrom: string, bTo: string): boolean {
  return aFrom <= bTo && (aTo === null || aTo >= bFrom);
}
