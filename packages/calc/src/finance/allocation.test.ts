import { describe, expect, it } from "vitest";
import { ageBucket, allocatePayment, canReduce, invoiceBalance, invoiceStatus } from "./allocation.js";

const bills = [
  { id: "b2", currency: "USD" as const, balanceMinor: 5000, dueOn: "2027-10-01", issuedOn: "2027-09-01" },
  { id: "b1", currency: "USD" as const, balanceMinor: 3000, dueOn: "2027-09-15", issuedOn: "2027-09-01" },
  { id: "l1", currency: "LRD" as const, balanceMinor: 900000, dueOn: "2027-09-01", issuedOn: "2027-08-01" },
];

describe("allocation (D11, D10)", () => {
  it("pays oldest due first and keeps the rest as credit in the same currency", () => {
    expect(allocatePayment(10000, "USD", bills)).toEqual({
      allocations: [
        { invoiceId: "b1", amountMinor: 3000 },
        { invoiceId: "b2", amountMinor: 5000 },
      ],
      creditMinor: 2000,
    });
  });
  it("never touches a bill in the other currency", () => {
    const r = allocatePayment(1000, "USD", bills);
    expect(r.allocations.every((a) => a.invoiceId !== "l1")).toBe(true);
  });
  it("rejects non-integer amounts", () => {
    expect(() => allocatePayment(10.5, "USD", bills)).toThrow();
  });
});

describe("balances and status (12.2)", () => {
  it("computes balance and status", () => {
    expect(invoiceBalance(10000, 1000, 4000)).toBe(5000);
    expect(invoiceStatus(10000, 5000, false)).toBe("partly_paid");
    expect(invoiceStatus(10000, 0, false)).toBe("paid");
    expect(invoiceStatus(10000, 10000, false)).toBe("issued");
    expect(() => invoiceBalance(100, 50, 60)).toThrow();
  });
  it("reduction may not exceed the balance (FIN-11)", () => {
    expect(canReduce(500, 500)).toBe(true);
    expect(canReduce(500, 501)).toBe(false);
  });
  it("ageing buckets (FIN-15)", () => {
    expect(ageBucket("2027-09-01", "2027-09-30")).toBe("0-30");
    expect(ageBucket("2027-09-01", "2027-12-15")).toBe("90+");
  });
});
