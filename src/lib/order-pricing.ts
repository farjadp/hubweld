/**
 * Pricing an order in its order currency (docs/specs/multi-currency.md §2, §4).
 * Server only: reads settings and stored rates. The arithmetic is in
 * order-money.ts.
 */
import { prisma } from "@/lib/prisma";
import { asCurrency, toMicros, type Currency } from "@/lib/currency";
import { FxError, orderRates } from "@/lib/fx";
import { getSetting } from "@/lib/settings";
import { priceCartLines, shippingRule, type OrderPricing } from "@/lib/order-money";
import type { ShippingRule } from "@/lib/totals";

export * from "@/lib/order-money";

export class CurrencyError extends Error {}

/** The currencies orders may be placed in now. */
export async function orderCurrencies(): Promise<Currency[]> {
  return (await getSetting("fx.orderCurrencies")).map(asCurrency);
}

/**
 * Everything needed to price an order: the order currency must be enabled, and
 * every currency the order touches (listings, order, supplier payouts) must
 * have a fresh stored rate. Throws CurrencyError or FxError.
 */
export async function pricingFor(args: { orderCurrency: string; listCurrencies: string[]; supplierOrgIds: string[] }): Promise<OrderPricing> {
  const enabled = await orderCurrencies();
  const orderCurrency = asCurrency(args.orderCurrency);
  if (orderCurrency !== args.orderCurrency || !enabled.includes(orderCurrency)) {
    throw new CurrencyError(`Orders cannot be placed in ${args.orderCurrency} yet. Choose ${enabled.join(" or ")}.`);
  }
  const orgs = await prisma.organization.findMany({ where: { id: { in: args.supplierOrgIds } }, select: { payoutCurrency: true } });
  const needed = [orderCurrency, ...args.listCurrencies.map(asCurrency), ...orgs.map((o) => asCurrency(o.payoutCurrency))];
  const rates = await orderRates(needed);
  const spreadBps = await getSetting("fx.spreadBps");
  return { orderCurrency, rates, spreadBps, fxRateMicros: toMicros(rates[orderCurrency]) };
}


export type PricedCartLine = { id: string; priceCents: number; converted: boolean; listCurrency: Currency; listPriceCents: number };
export type CartQuote =
  | { ok: true; currency: Currency; lines: PricedCartLine[]; shipping: ShippingRule; spreadBps: number }
  | { ok: false; currency: Currency; error: string };

/** A cart priced in one order currency, for the cart and checkout pages. Never throws on rates. */
export async function quoteCart(
  items: Array<{ id: string; product: { priceCents: number; currency: string; organizationId: string } }>,
  currency: string
): Promise<CartQuote> {
  try {
    const p = await pricingFor({
      orderCurrency: currency,
      listCurrencies: items.map((i) => i.product.currency),
      supplierOrgIds: [...new Set(items.map((i) => i.product.organizationId))],
    });
    return {
      ok: true,
      currency: p.orderCurrency,
      spreadBps: p.spreadBps,
      shipping: shippingRule(p),
      lines: priceCartLines(p, items).map((l) => ({ id: l.line.id, priceCents: l.priceCents, converted: l.converted, listCurrency: l.listCurrency, listPriceCents: l.listPriceCents })),
    };
  } catch (e) {
    if (e instanceof CurrencyError || e instanceof FxError) return { ok: false, currency: asCurrency(currency), error: e.message };
    throw e;
  }
}
