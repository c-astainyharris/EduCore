// Payment allocation and balances (spec 12.1 FIN-06, 12.2, D10, D11).
// Integer minor units only. A payment pays bills in its own currency only.
import type { Currency } from "@educore/shared";

export interface OpenBill {
  id: string;
  currency: Currency;
  balanceMinor: number;
  dueOn: string; // ISO date
  issuedOn: string; // ISO date
}

export interface Allocation {
  invoiceId: string;
  amountMinor: number;
}

/** D11: oldest due date first, then oldest issue date; the rest becomes credit in the same currency. */
export function allocatePayment(
  amountMinor: number,
  currency: Currency,
  bills: readonly OpenBill[],
): { allocations: Allocation[]; creditMinor: number } {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    throw new Error("amountMinor must be a positive integer");
  const sorted = bills
    .filter((b) => b.currency === currency && b.balanceMinor > 0)
    .sort(
      (a, b) =>
        a.dueOn.localeCompare(b.dueOn) || a.issuedOn.localeCompare(b.issuedOn) || a.id.localeCompare(b.id),
    );
  let left = amountMinor;
  const allocations: Allocation[] = [];
  for (const bill of sorted) {
    if (left === 0) break;
    const take = Math.min(left, bill.balanceMinor);
    allocations.push({ invoiceId: bill.id, amountMinor: take });
    left -= take;
  }
  return { allocations, creditMinor: left };
}

/** 12.2: balance = total − approved reductions − allocations of payments that are not cancelled. */
export function invoiceBalance(
  totalMinor: number,
  approvedDiscountsMinor: number,
  liveAllocationsMinor: number,
): number {
  const balance = totalMinor - approvedDiscountsMinor - liveAllocationsMinor;
  if (balance < 0) throw new Error("Balance below zero: ledger mismatch");
  return balance;
}

export type InvoiceStatus = "issued" | "partly_paid" | "paid" | "void";

export function invoiceStatus(totalMinor: number, balanceMinor: number, isVoid: boolean): InvoiceStatus {
  if (isVoid) return "void";
  if (balanceMinor === 0) return "paid";
  return balanceMinor < totalMinor ? "partly_paid" : "issued";
}

/** FIN-11: a reduction may not exceed the open balance. */
export function canReduce(balanceMinor: number, reductionMinor: number): boolean {
  return Number.isSafeInteger(reductionMinor) && reductionMinor > 0 && reductionMinor <= balanceMinor;
}

/** FIN-15 ageing buckets: 0–30, 31–60, 61–90, 90+ days past due. */
export function ageBucket(dueOn: string, today: string): "0-30" | "31-60" | "61-90" | "90+" {
  const days = Math.floor((Date.parse(today) - Date.parse(dueOn)) / 86_400_000);
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return "90+";
}
