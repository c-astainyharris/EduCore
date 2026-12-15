import { describe, expect, it } from "vitest";
import { absenceSmsAllowed, isSchoolDay, needsOldAmendPermission, withinCaptureWindow } from "./rules.js";

describe("attendance rules", () => {
  it("capture window is today and 7 days back (D35)", () => {
    expect(withinCaptureWindow("2027-09-14", "2027-09-14")).toBe(true);
    expect(withinCaptureWindow("2027-09-07", "2027-09-14")).toBe(true);
    expect(withinCaptureWindow("2027-09-06", "2027-09-14")).toBe(false);
    expect(withinCaptureWindow("2027-09-15", "2027-09-14")).toBe(false);
  });
  it("school days exclude weekends, days off and dates outside the year (ATT-06)", () => {
    const year = { startsOn: "2027-09-06", endsOn: "2028-07-16" };
    expect(isSchoolDay("2027-09-14", year, new Set())).toBe(true);
    expect(isSchoolDay("2027-09-18", year, new Set())).toBe(false); // Saturday
    expect(isSchoolDay("2027-09-14", year, new Set(["2027-09-14"]))).toBe(false);
    expect(isSchoolDay("2027-08-30", year, new Set())).toBe(false);
  });
  it("absence SMS only before the cut-off on the same day (D33, T13)", () => {
    expect(absenceSmsAllowed("2027-09-14", "2027-09-14T08:12:03Z")).toBe(true);
    expect(absenceSmsAllowed("2027-09-14", "2027-09-14T16:00:00Z")).toBe(false);
    expect(absenceSmsAllowed("2027-09-14", "2027-09-15T08:00:00Z")).toBe(false);
  });
  it("old changes need the special permission (ATT-05)", () => {
    expect(needsOldAmendPermission("2027-09-01", "2027-09-14")).toBe(true);
    expect(needsOldAmendPermission("2027-09-10", "2027-09-14")).toBe(false);
  });
});
