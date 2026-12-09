import { BASE_CURRENCY, RATES, convert, type Currency } from "@/lib/currency";

/**
 * Format an amount held in `from` cents (CAD unless given), shown in `currency`.
 *
 * With the same currency nothing is converted: correct for carts, checkout and
 * order records, which show what is charged. With a different display currency
 * the amount is converted with the display table and is indicative only.
 */
export function formatCents(cents: number, currency: Currency = BASE_CURRENCY, from: Currency = BASE_CURRENCY) {
  return new Intl.NumberFormat(currency === "EUR" ? "en-IE" : "en-CA", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).format(convert(cents, from, currency, RATES) / 100);
}

/** Format an amount already denominated in `currency`, no conversion applied. */
export function formatAmount(cents: number, currency: Currency = BASE_CURRENCY) {
  return new Intl.NumberFormat(currency === "EUR" ? "en-IE" : "en-CA", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).format(cents / 100);
}

/**
 * Format a whole-dollar amount. Job budgets and bid amounts are stored as
 * whole dollars (Int), not cents, so they need their own formatter.
 */
export function formatDollars(dollars: number, currency: Currency = BASE_CURRENCY) {
  return formatAmount(Math.round(dollars * 100), currency);
}
