import { describe, expect, it } from "vitest";
import { missingRatings, validateScale } from "./rating.js";

const scale = {
  words: [
    { code: "CD", label: "Can do" },
    { code: "L", label: "Learning" },
    { code: "NY", label: "Not yet" },
  ],
};
const area = {
  key: "num",
  name: "Numbers",
  items: [
    { key: "count20", label: "Counts to 20" },
    { key: "shapes", label: "Knows shapes" },
  ],
};

describe("rating grading (11.5, RES-10)", () => {
  it("validates scales of 2 to 6 unique words", () => {
    expect(validateScale(scale)).toBe(true);
    expect(validateScale({ words: [{ code: "A", label: "A" }] })).toBe(false);
  });
  it("lists items still empty", () => {
    const missing = missingRatings(
      area,
      ["s1", "s2"],
      {
        s1: { count20: { ratingCode: "CD" }, shapes: { notAssessed: true } },
        s2: { count20: { ratingCode: "XX" } },
      },
      scale,
    );
    expect(missing).toEqual([
      { studentId: "s2", itemKey: "count20" },
      { studentId: "s2", itemKey: "shapes" },
    ]);
  });
});
