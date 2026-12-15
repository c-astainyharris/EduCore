import { describe, expect, it } from "vitest";
import { isUuid, uuidv7 } from "./ids.js";
import { formatMoney, sumMoney, totalsByCurrency } from "./money.js";

describe("uuidv7 (D22)", () => {
  it("is a valid v7 UUID and sorts by time", () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(isUuid(a)).toBe(true);
    expect(a[14]).toBe("7");
    expect(a < b).toBe(true);
  });
  it("stays ordered within one millisecond", () => {
    const ids = Array.from({ length: 50 }, () => uuidv7(1_800_000_000_000));
    expect([...ids].sort()).toEqual(ids);
  });
});

describe("money", () => {
  it("formats with currency", () => {
    expect(formatMoney({ amountMinor: 2500, currency: "USD" })).toBe("US$25.00");
    expect(formatMoney({ amountMinor: 450000, currency: "LRD" })).toBe("L$4,500.00");
  });
  it("never adds LRD and USD", () => {
    expect(() =>
      sumMoney(
        [
          { amountMinor: 1, currency: "USD" },
          { amountMinor: 1, currency: "LRD" },
        ],
        "USD",
      ),
    ).toThrow("CURRENCY_MISMATCH");
    expect(
      totalsByCurrency([
        { amountMinor: 5, currency: "LRD" },
        { amountMinor: 7, currency: "USD" },
      ]),
    ).toEqual({ LRD: 5, USD: 7 });
  });
});
