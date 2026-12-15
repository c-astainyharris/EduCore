import { describe, expect, it } from "vitest";
import { nextSendTime, smsParts } from "../src/providers/sms.js";

describe("SMS rules", () => {
  it("no SMS between 20:00 and 07:00 (COM-06)", () => {
    expect(nextSendTime(new Date("2026-12-14T08:00:00Z"))).toBeNull();
    expect(nextSendTime(new Date("2026-12-14T21:30:00Z"))?.toISOString()).toBe("2026-12-15T07:00:00.000Z");
    expect(nextSendTime(new Date("2026-12-15T05:00:00Z"))?.toISOString()).toBe("2026-12-15T07:00:00.000Z");
  });
  it("counts message parts (COM-04)", () => {
    expect(smsParts("a".repeat(160))).toBe(1);
    expect(smsParts("a".repeat(161))).toBe(2);
    expect(smsParts("a".repeat(459))).toBe(3);
  });
});
