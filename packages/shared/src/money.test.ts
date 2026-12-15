import { describe, expect, it } from "vitest";
import { formatMoney, toMinor, totalsByCurrency } from "./money.js";

describe("money", () => {
  it("reads typed amounts into minor units without floating point", () => {
    expect(toMinor("12.5")).toBe(1250);
    expect(toMinor("1,250.05")).toBe(125005);
    expect(toMinor("0.1")).toBe(10);
    expect(toMinor("abc")).toBe(0);
    expect(toMinor("1.234")).toBe(0);
    expect(toMinor("-5")).toBe(0);
  });
  it("keeps LRD and USD apart", () => {
    const t = totalsByCurrency([
      { currency: "USD", amountMinor: 100 },
      { currency: "LRD", amountMinor: 500 },
      { currency: "USD", amountMinor: 50 },
    ]);
    expect(t).toEqual({ USD: 150, LRD: 500 });
    expect(formatMoney({ currency: "USD", amountMinor: 150 })).toContain("1.50");
  });
});
