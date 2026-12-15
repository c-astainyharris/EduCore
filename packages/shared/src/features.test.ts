import { describe, expect, it } from "vitest";
import { checkFeature, checkSwitch, planFeatures, PLANS } from "./features.js";

describe("feature checks (7.2)", () => {
  const f = { attendance: "on", fees: "read_only", grades: "off" } as const;
  it("off blocks reads and writes", () => {
    expect(checkFeature(f, "grades", false)).toEqual({ ok: false, code: "FEATURE_OFF" });
  });
  it("read-only allows reads but not writes", () => {
    expect(checkFeature(f, "fees", false)).toEqual({ ok: true });
    expect(checkFeature(f, "fees", true)).toEqual({ ok: false, code: "FEATURE_READ_ONLY" });
  });
  it("missing row counts as off", () => {
    expect(checkFeature({}, "transcripts", false).ok).toBe(false);
  });
});

describe("switch rules (7.1)", () => {
  it("cannot switch on without dependencies", () => {
    expect(checkSwitch({ grades: "off" }, "report_cards", "on")).toEqual({
      ok: false,
      code: "FEATURE_NEEDS",
      missing: ["grades"],
    });
  });
  it("cannot switch off while a dependant is on, unless switched off together", () => {
    const cur = { grades: "on", report_cards: "on", transcripts: "on" } as const;
    expect(checkSwitch(cur, "report_cards", "off").ok).toBe(false);
    expect(checkSwitch(cur, "report_cards", "off", ["transcripts"]).ok).toBe(true);
  });
  it("plans include parent page in Standard and student page in Full (D52)", () => {
    expect(PLANS.standard).toContain("parent_portal");
    expect(PLANS.full).toContain("student_portal");
    expect(planFeatures("basic").fees).toBe("off");
  });
});
