/**
 * Currency handling (docs/specs/multi-currency.md).
 *
 * Price in any, transact in one, account in CAD:
 * - a product or quote is priced in its listing currency (one of CURRENCIES);
 * - an order has one order currency, from the enabled order currencies
 *   (the `fx.orderCurrencies` setting; CAD only until HubWeld can receive more);
 * - every order also stores its CAD ledger value, fixed at creation.
 *
 * This module is imported by client components too, so it must stay free of
 * server-only APIs. Stored daily rates live in fx.ts (server); the table below
 * is the display fallback, so rendering a page never waits on a rate provider.
 */
export const BASE_CURRENCY = "CAD" as const;

export const CURRENCIES = ["CAD", "USD", "EUR", "AED", "TRY"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CURRENCY_LABEL: Record<Currency, string> = {
  CAD: "CAD $",
  USD: "USD $",
  EUR: "EUR €",
  AED: "AED د.إ",
  TRY: "TRY ₺",
};

/**
 * Display fallback: units of the currency per 1 CAD. Orders never use these;
 * they need a fresh stored rate (fx.ts). Source: exchangerate-api.com.
 */
export const RATES_AS_OF = "22 August 2026";
export const RATES: Record<Currency, number> = {
  CAD: 1,
  USD: Number(process.env.FX_RATE_USD) || 0.7266,
  EUR: Number(process.env.FX_RATE_EUR) || 0.6217,
  // AED is pegged at 3.6725 per USD.
  AED: Number(process.env.FX_RATE_AED) || 2.6684,
  TRY: Number(process.env.FX_RATE_TRY) || 30.6,
};

export const CURRENCY_COOKIE = "hw_currency";

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);
}

export function asCurrency(v: unknown): Currency {
  return isCurrency(v) ? v : BASE_CURRENCY;
}

/** Units of `currency` per 1 CAD, by currency. */
export type RateTable = Record<Currency, number>;

export const MICROS = 1_000_000;
export const toMicros = (rate: number) => Math.round(rate * MICROS);
export const fromMicros = (micros: number) => micros / MICROS;

/**
 * Convert an amount between currencies through CAD, rounding half up once.
 * Call it on a line total, not a unit price, where the caller can.
 */
export function convert(cents: number, from: Currency, to: Currency, rates: RateTable): number {
  if (from === to) return cents;
  return Math.round((cents / rates[from]) * rates[to]);
}

/** Convert an amount of CAD cents into cents of the display currency (display table). */
export function convertFromBase(cents: number, to: Currency): number {
  return convert(cents, BASE_CURRENCY, to, RATES);
}

/**
 * What a buyer pays in the order currency for an amount listed in another:
 * converted, plus the FX spread. Same currency: unchanged, no spread.
 */
export function withSpread(cents: number, from: Currency, to: Currency, rates: RateTable, spreadBps: number): number {
  if (from === to) return cents;
  return Math.round(((cents / rates[from]) * rates[to] * (10_000 + spreadBps)) / 10_000);
}
