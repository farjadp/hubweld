/**
 * Order-currency arithmetic with no server dependencies, so modules imported
 * by client components (requests.ts) can use it. Rates and settings are read
 * by order-pricing.ts.
 *
 * Unit prices are converted and rounded per unit, not per line: every
 * downstream sum (totals, invoices, payouts) is priceCents × quantity, and a
 * unit price that disagreed with its line total would break them. The error is
 * at most half a cent per unit.
 */
import { asCurrency, BASE_CURRENCY, convert, toMicros, withSpread, type Currency, type RateTable } from "@/lib/currency";
import { CAD_SHIPPING, type ShippingRule } from "@/lib/totals";

export type OrderPricing = {
  orderCurrency: Currency;
  rates: RateTable;
  spreadBps: number;
  /** Order currency per 1 CAD, in millionths. */
  fxRateMicros: number;
};

/** A pricing that needs no settings or rates: everything in CAD. */
export const CAD_ONLY: OrderPricing = { orderCurrency: BASE_CURRENCY, rates: { CAD: 1 } as RateTable, spreadBps: 0, fxRateMicros: 1_000_000 };

/** What the buyer pays per unit, in the order currency, for a unit listed in `from`. */
export function unitPrice(p: OrderPricing, listUnitCents: number, from: string): number {
  return withSpread(listUnitCents, asCurrency(from), p.orderCurrency, p.rates, p.spreadBps);
}

/** An amount of HubWeld's own (CAD) converted into the order currency, no spread. */
export function fromCad(p: OrderPricing, cadCents: number): number {
  return convert(cadCents, BASE_CURRENCY, p.orderCurrency, p.rates);
}

/** The CAD ledger value of an order-currency amount. */
export function toCad(p: OrderPricing, cents: number): number {
  return convert(cents, p.orderCurrency, BASE_CURRENCY, p.rates);
}

/** Order-item fields for a line listed in `listCurrency` at `listUnitCents`. */
export function lineFields(p: OrderPricing, listUnitCents: number, listCurrency: string) {
  const c = asCurrency(listCurrency);
  return {
    priceCents: unitPrice(p, listUnitCents, c),
    listCurrency: c,
    listPriceCents: listUnitCents,
    listFxRateMicros: toMicros(p.rates[c]),
  };
}

/** The shop's CAD shipping rule in the order currency. */
export function shippingRule(p: OrderPricing): ShippingRule {
  return { flatCents: fromCad(p, CAD_SHIPPING.flatCents), freeOverCents: fromCad(p, CAD_SHIPPING.freeOverCents) };
}

/** Cart lines priced in the order currency, with what each conversion did. */
export function priceCartLines<T extends { product: { priceCents: number; currency: string } }>(p: OrderPricing, lines: T[]) {
  return lines.map((l) => ({ line: l, ...lineFields(p, l.product.priceCents, l.product.currency), converted: asCurrency(l.product.currency) !== p.orderCurrency }));
}
