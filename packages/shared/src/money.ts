// Money rules (spec 1.2, 12.2): integer minor units with an ISO 4217 code.
// LRD and USD are never added together anywhere.

export const CURRENCIES = ["LRD", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface Money {
  amountMinor: number;
  currency: Currency;
}

const SYMBOL: Record<Currency, string> = { USD: "US$", LRD: "L$" };

/** 2500 USD → "US$25.00"; 450000 LRD → "L$4,500.00". */
export function formatMoney(m: Money): string {
  if (!Number.isSafeInteger(m.amountMinor)) throw new Error("amountMinor must be a safe integer");
  const negative = m.amountMinor < 0;
  const abs = Math.abs(m.amountMinor);
  const major = Math.floor(abs / 100);
  const minor = abs % 100;
  const grouped = major.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${SYMBOL[m.currency]}${grouped}.${minor.toString().padStart(2, "0")}`;
}

/** Sum amounts of ONE currency. Throws if currencies are mixed. */
export function sumMoney(items: readonly Money[], currency: Currency): Money {
  let total = 0;
  for (const item of items) {
    if (item.currency !== currency) throw new Error("CURRENCY_MISMATCH");
    total += item.amountMinor;
    if (!Number.isSafeInteger(total)) throw new Error("Amount too large");
  }
  return { amountMinor: total, currency };
}

/** Totals per currency; never a combined figure. */
export function totalsByCurrency(items: readonly Money[]): Record<Currency, number> {
  const out: Record<Currency, number> = { LRD: 0, USD: 0 };
  for (const item of items) out[item.currency] += item.amountMinor;
  return out;
}

export function isCurrency(x: string): x is Currency {
  return (CURRENCIES as readonly string[]).includes(x);
}

/** "1,250.50" → 125050 minor units. Returns 0 for anything that is not a positive amount with at most 2 decimals. */
export function toMinor(input: string): number {
  const s = input.replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return 0;
  const [whole, frac = ""] = s.split(".");
  const n = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(n) ? n : 0;
}
