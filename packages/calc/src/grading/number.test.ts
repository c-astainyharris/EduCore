import { describe, expect, it } from "vitest";
import {
  columnSummary,
  DEFAULT_SCHEME,
  denseRank,
  display,
  examPercent,
  gradeBand,
  ordinal,
  passed,
  periodResult,
  semesterResult,
  toDec,
  validateWeights,
  yearResult,
  type AssessmentDef,
  type NumberScheme,
} from "./number.js";
import { suggestPromotion, summerSchoolOutcome } from "./promotion.js";

const scheme: NumberScheme = {
  ...DEFAULT_SCHEME,
  categories: [
    { name: "Test", weight: 60 },
    { name: "Quiz", weight: 40 },
  ],
};
const assessments: AssessmentDef[] = [
  { id: "t1", category: "Test", maxScore: 50 },
  { id: "t2", category: "Test", maxScore: 50 },
  { id: "q1", category: "Quiz", maxScore: 20 },
];

describe("period result (11.4)", () => {
  it("weights categories", () => {
    // Test: 80/100 = 80%; Quiz 15/20 = 75% → 80×0.6 + 75×0.4 = 78
    const r = periodResult(scheme, assessments, { t1: { score: 40 }, t2: { score: 40 }, q1: { score: 15 } });
    expect(r?.toFixed(2)).toBe("78.00");
  });
  it("excused items are excluded and the weight redistributed", () => {
    const r = periodResult(scheme, assessments, {
      t1: { score: 45 },
      t2: { score: 45 },
      q1: { flag: "excused" },
    });
    expect(r?.toFixed(2)).toBe("90.00");
  });
  it("unexcused absence scores zero by default (D07a)", () => {
    const r = periodResult(scheme, assessments, {
      t1: { score: 50 },
      t2: { flag: "absent" },
      q1: { score: 20 },
    });
    expect(r?.toFixed(2)).toBe("70.00");
  });
  it("all excused gives no grade instead of dividing by zero (E3)", () => {
    expect(
      periodResult(scheme, assessments, {
        t1: { flag: "excused" },
        t2: { flag: "excused" },
        q1: { flag: "excused" },
      }),
    ).toBeNull();
  });
  it("a blank never counts as zero (D07)", () => {
    expect(() => periodResult(scheme, assessments, { t1: { score: 1 } })).toThrow();
  });
  it("weights must total 100", () => {
    expect(validateWeights(scheme.categories)).toBe(true);
    expect(validateWeights([{ name: "A", weight: 50 }])).toBe(false);
  });
});

describe("semester and year (D04)", () => {
  it("equals (P1 + P2 + P3 + Exam) / 4 with the default 0.25 exam weight", () => {
    const s = semesterResult({
      periods: [toDec(96), toDec(80), toDec(89)],
      exam: toDec(70),
      examWeight: 0.25,
    });
    // (96 + 80 + 89 + 70) / 4 = 83.75 → displayed 84
    expect(s?.toFixed(2)).toBe("83.75");
    expect(display(s!)).toBe(84);
  });
  it("excused exam uses the period average", () => {
    const s = semesterResult({ periods: [toDec(80), toDec(90)], exam: null, examWeight: 0.25 });
    expect(s?.toFixed(2)).toBe("85.00");
  });
  it("mid-year joiner: periods before enrollment are left out (E2, T21)", () => {
    const s1 = semesterResult({
      periods: ["not_enrolled", "not_enrolled", "not_enrolled"],
      exam: "not_enrolled",
      examWeight: 0.25,
    });
    const s2 = semesterResult({
      periods: [toDec(80), toDec(82), toDec(84)],
      exam: toDec(90),
      examWeight: 0.25,
    });
    expect(s1).toBeNull();
    expect(yearResult([s1, s2])?.toFixed(2)).toBe("84.00");
  });
  it("round half up for display and pass test (D05)", () => {
    expect(display(toDec("69.50"))).toBe(70);
    expect(passed(toDec("69.49"), 70)).toBe(false);
    expect(gradeBand(toDec("89.5"), DEFAULT_SCHEME.bands)).toBe("A");
  });
  it("exam percent", () => {
    expect(examPercent(40, { score: 30 }, "zero")?.toFixed(2)).toBe("75.00");
    expect(examPercent(40, { flag: "excused" }, "zero")).toBeNull();
  });
});

describe("rank and report-card summary rows", () => {
  it("dense rank, ties share a rank, no value not ranked", () => {
    expect(denseRank({ a: toDec("90.10"), b: toDec("90.10"), c: toDec("85"), d: null })).toEqual({
      a: 1,
      b: 1,
      c: 2,
      d: null,
    });
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
    ]);
  });
  it("aggregate and average for a 13-subject transcript column", () => {
    // The sample paper transcript's 1st-semester column. Its printed aggregate (1053)
    // was a hand-adding slip; the true sum is 1058, average 81.4.
    const sem1 = [84, 82, 84, 73, 89, 83, 72, 85, 85, 85, 85, 72, 79];
    expect(columnSummary(sem1)).toEqual({ aggregate: 1058, average: "81.4" });
    expect(columnSummary([90, null, 80])).toEqual({ aggregate: 170, average: "85.0" });
  });
  it("promotion follows the school's rules (D62)", () => {
    const rules = { repeatBelowAverage: 70, redAllowed: 1, summerMaxRed: 3 };
    const subj = (...d: (number | null)[]) => d.map((display, i) => ({ subjectId: `s${i}`, display }));
    const go = (d: (number | null)[], avg: string | null, r = rules, last = false) =>
      suggestPromotion({
        coreYearly: subj(...d),
        generalAverage: avg,
        passMark: 70,
        rules: r,
        isGraduatingClass: last,
      });
    // Like the card the school sent: every yearly average 70 or more, general average 87.3.
    expect(go([93, 79, 91, 85], "87.3")).toMatchObject({ suggestion: "promote", redSubjectIds: [] });
    expect(go([93, 79], "86.0", rules, true).suggestion).toBe("graduate");
    // One red mark is allowed by default; a school that allows none sends the student to summer school.
    expect(go([93, 65, 91], "83.0")).toMatchObject({ suggestion: "promote", redSubjectIds: ["s1"] });
    expect(go([93, 65, 91], "83.0", { ...rules, redAllowed: 0 })).toMatchObject({
      suggestion: "conditional",
      redSubjectIds: ["s1"],
    });
    // Two or three red marks: summer school in those subjects.
    expect(go([66, 65, 91, 88], "77.5")).toMatchObject({
      suggestion: "conditional",
      redSubjectIds: ["s0", "s1"],
      why: "summer_school",
    });
    // Four red marks, or a general average below 70: repeat.
    expect(go([66, 65, 60, 69, 95, 99], "75.7").why).toBe("too_many_red");
    expect(go([72, 70, 71, 66], "69.8")).toMatchObject({ suggestion: "repeat", why: "average_below" });
    // A missing yearly result: no suggestion yet.
    expect(go([93, null], null).suggestion).toBeNull();
  });
  it("summer school: promoted only if every subject reaches the pass mark", () => {
    expect(summerSchoolOutcome([75, 70], 70, false)).toBe("promote");
    expect(summerSchoolOutcome([75, 69], 70, false)).toBe("repeat");
    expect(summerSchoolOutcome([80], 70, true)).toBe("graduate");
    expect(summerSchoolOutcome([80, null], 70, false)).toBeNull();
  });
});

describe("class position (D58)", () => {
  it("ranks the mean of unrounded subject values; ties share; anyone missing a subject is not ranked", async () => {
    const { classPositions, toDec } = await import("./number.js");
    const r = classPositions({
      ann: [toDec("80.50"), toDec("90.00")], // 85.25
      ben: [toDec("85.25"), toDec("85.25")], // 85.25, ties with ann
      cee: [toDec("70.00"), toDec("71.00")], // 70.50
      dee: [toDec("99.00"), null],
    });
    expect(r.ann!.position).toBe(1);
    expect(r.ben!.position).toBe(1);
    expect(r.cee!.position).toBe(2);
    expect(r.dee).toEqual({ mean: null, position: null });
    expect(r.ann!.mean!.toFixed(2)).toBe("85.25");
  });
  it("date ranges overlap on a shared day, and an open end counts as still there", async () => {
    const { overlaps } = await import("./number.js");
    expect(overlaps("2026-09-07", "2026-10-16", "2026-10-16", "2026-11-27")).toBe(true);
    expect(overlaps("2026-09-07", "2026-10-15", "2026-10-16", "2026-11-27")).toBe(false);
    expect(overlaps("2026-12-01", null, "2026-09-07", "2027-01-29")).toBe(true);
  });
});
