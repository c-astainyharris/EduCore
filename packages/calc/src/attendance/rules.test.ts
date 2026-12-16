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

describe("attendance reports (13.3, ATT-09)", () => {
  const year = { startsOn: "2026-09-07", endsOn: "2027-07-16" };
  it("lists school days in a range, without weekends and days off", async () => {
    const { schoolDaysBetween } = await import("./rules.js");
    // Monday 7 Dec to Sunday 13 Dec 2026, with Thursday 10 Dec off.
    expect(schoolDaysBetween("2026-12-07", "2026-12-13", year, new Set(["2026-12-10"]))).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-11",
    ]);
    expect(schoolDaysBetween("2026-09-01", "2026-09-08", year, new Set())).toEqual([
      "2026-09-07",
      "2026-09-08",
    ]);
  });
  it("present rate counts late as present and is empty with no roll", async () => {
    const { presentRate } = await import("./rules.js");
    expect(presentRate({ present: 30, late: 2, absent: 5, excused: 3 })).toBe("80.0");
    expect(presentRate({ present: 2, late: 0, absent: 1, excused: 0 })).toBe("66.7");
    expect(presentRate({ present: 0, late: 0, absent: 0, excused: 0 })).toBeNull();
  });
  it("finds students absent 3 or more of the last 10 school days", async () => {
    const { repeatedAbsences } = await import("./rules.js");
    const days = ["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9", "d10"];
    const absent = new Map([
      ["ann", ["d1", "d2", "d3"]],
      ["ben", ["d1", "d2", "old"]],
      ["cal", ["d4", "d5", "d6", "d7"]],
    ]);
    expect(repeatedAbsences(days, absent)).toEqual([
      { studentId: "cal", days: 4 },
      { studentId: "ann", days: 3 },
    ]);
  });
});
