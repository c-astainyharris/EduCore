import { formatMoney, type Currency } from "@educore/shared";

/** Money always shows its currency; US$ and L$ are never added together (16.1). */
export function Money({
  amountMinor,
  currency,
  className,
}: {
  amountMinor: number;
  currency: Currency;
  className?: string;
}) {
  return <span className={`tabular-nums ${className ?? ""}`}>{formatMoney({ amountMinor, currency })}</span>;
}
