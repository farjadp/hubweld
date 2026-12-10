import type { Prisma } from "@prisma/client";
import { payoutAmounts } from "@/lib/commission";
import { asCurrency, BASE_CURRENCY, MICROS, toMicros, type Currency, type RateTable } from "@/lib/currency";

type Tx = Prisma.TransactionClient;

/**
 * Supplier payouts: what HubWeld owes each supplier on an order.
 *
 * The buyer pays HubWeld (an invoice, usually settled through an exchange
 * house). Until this ledger existed nothing recorded the other half — what
 * HubWeld then owes the supplier — and with a commission that is no longer
 * just the line total. See docs/specs/commission.md §6.
 *
 * Rows are created with the order and kept in step by `syncPayouts`, which
 * every route that changes an order's money or goods calls inside its
 * transaction. Orders placed before this existed have no rows and are left
 * alone: guessing whether they were already paid out would be worse.
 */

export const PAYOUT_STATUSES = ["ON_HOLD", "DUE", "PAID", "CANCELLED"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const PAYOUT_METHODS = ["BANK_TRANSFER", "EXCHANGE", "OTHER"] as const;

/** Days after the supplier ships, with no receipt confirmed, before a payout is released. */
export const PAYOUT_HOLD_DAYS = 7;
const DAY_MS = 86_400_000;

type Line = { status: string; fulfilledAt: Date | null };

/**
 * The payout status implied by the order right now.
 *
 * A payout is DUE only when both the money has arrived (a paid invoice) and
 * the goods have (receipt confirmed, or PAYOUT_HOLD_DAYS since the last line
 * shipped). Either alone leaves it ON_HOLD: paying out on a sale that is then
 * refunded is money HubWeld cannot get back. PAID is final.
 */
export function payoutStatusFor(input: {
  current: string;
  orderStatus: string;
  invoicePaid: boolean;
  lines: Line[];
  now: Date;
}): PayoutStatus {
  if (input.current === "PAID") return "PAID";
  const live = input.lines.filter((l) => l.status !== "CANCELLED");
  if (input.orderStatus === "CANCELLED" || live.length === 0) return "CANCELLED";
  if (!input.invoicePaid) return "ON_HOLD";
  if (input.orderStatus === "COMPLETED") return "DUE";
  if (live.some((l) => l.status !== "FULFILLED" || !l.fulfilledAt)) return "ON_HOLD";
  const lastShipped = Math.max(...live.map((l) => l.fulfilledAt!.getTime()));
  return input.now.getTime() - lastShipped >= PAYOUT_HOLD_DAYS * DAY_MS ? "DUE" : "ON_HOLD";
}

/** Freight a supplier priced, in the currency it priced it in. A bare number is in the order currency. */
export type Freight = number | { cents: number; currency: string };

/** Convert between two currencies given each one's units per CAD in millionths. */
function byMicros(cents: number, fromMicros: number, toMicrosValue: number): number {
  if (fromMicros === toMicrosValue) return cents;
  return Math.round((cents * toMicrosValue) / fromMicros);
}

/**
 * Create one ON_HOLD payout per supplier organization on a new order: the
 * company is paid, whoever on its team listed the goods. `freightByOrg` is
 * freight a supplier priced itself (a quote); shop shipping is HubWeld's.
 *
 * The payout is in the organization's payout currency, with its rate frozen
 * on the row (multi-currency.md §2.4): later rate changes never move it.
 * `rates` must hold a fresh rate for every payout currency that is not CAD.
 */
export async function createPayouts(
  tx: Tx,
  orderId: string,
  freightByOrg: Record<string, Freight> = {},
  rates: Partial<RateTable> = { CAD: 1 }
): Promise<void> {
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { currency: true, fxRateMicros: true } });
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { supplierId: true, supplierOrgId: true } });
  // supplierId on the payout is the contact for it: the organization's sales
  // contact when it has one on this order, else the first lister.
  const orgIds = [...new Set(items.map((i) => i.supplierOrgId))];
  const orgs = await tx.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, salesContactUserId: true, payoutCurrency: true } });
  for (const supplierOrgId of orgIds) {
    const listers = items.filter((i) => i.supplierOrgId === supplierOrgId).map((i) => i.supplierId);
    const org = orgs.find((o) => o.id === supplierOrgId);
    const supplierId = org?.salesContactUserId && listers.includes(org.salesContactUserId) ? org.salesContactUserId : listers[0];
    const currency: Currency = asCurrency(org?.payoutCurrency);
    const rate = currency === BASE_CURRENCY ? 1 : rates[currency];
    if (!rate) throw new Error(`No rate for payout currency ${currency}`);
    const fxRateMicros = toMicros(rate);
    const f = freightByOrg[supplierOrgId] ?? 0;
    const freightCents =
      typeof f === "number"
        ? byMicros(f, order.fxRateMicros, fxRateMicros)
        : byMicros(f.cents, toMicros(asCurrency(f.currency) === BASE_CURRENCY ? 1 : rates[asCurrency(f.currency)] ?? NaN), fxRateMicros);
    if (!Number.isFinite(freightCents)) throw new Error("No rate for the freight currency");
    await tx.supplierPayout.create({
      data: { orderId, supplierId, supplierOrgId, currency, fxRateMicros, freightCents, goodsCents: 0, grossCents: freightCents, netCents: freightCents },
    });
  }
  await syncPayouts(tx, orderId);
}

/**
 * Recompute amounts and status of an order's payouts from its current lines,
 * invoices and status. Idempotent. Never touches a PAID row.
 */
export async function syncPayouts(tx: Tx, orderId: string, now: Date = new Date()): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      status: true,
      commissionBps: true,
      currency: true,
      fxRateMicros: true,
      items: { select: { supplierOrgId: true, status: true, fulfilledAt: true, priceCents: true, quantity: true, listCurrency: true, listPriceCents: true, listFxRateMicros: true } },
      invoices: { where: { status: "PAID" }, select: { id: true } },
      payouts: true,
    },
  });
  if (!order || order.payouts.length === 0) return;

  const invoicePaid = order.invoices.length > 0;
  // Commission is summed in the order currency and in CAD, from each payout's
  // own currency at its frozen rate.
  let commissionTotal = 0;
  let commissionCad = 0;
  const addCommission = (cents: number, payoutMicros: number) => {
    commissionTotal += byMicros(cents, payoutMicros, order.fxRateMicros);
    commissionCad += byMicros(cents, payoutMicros, MICROS);
  };

  for (const p of order.payouts) {
    if (p.status === "PAID") {
      addCommission(p.commissionCents, p.fxRateMicros);
      continue;
    }
    const lines = order.items.filter((i) => i.supplierOrgId === p.supplierOrgId);
    // The supplier is paid on its own list prices (multi-currency.md §2.4).
    // A line listed in the order currency carries no spread, so its order
    // price is its list price; that also covers rows from before list prices.
    const goods = lines
      .filter((l) => l.status !== "CANCELLED")
      .reduce((a, l) => {
        const sameAsOrder = l.listCurrency === order.currency;
        const unit = sameAsOrder ? l.priceCents : l.listPriceCents;
        const micros = sameAsOrder ? order.fxRateMicros : l.listFxRateMicros;
        return a + byMicros(unit * l.quantity, micros, p.fxRateMicros);
      }, 0);
    const amounts = payoutAmounts(goods, p.freightCents, order.commissionBps);
    const status = payoutStatusFor({ current: p.status, orderStatus: order.status, invoicePaid, lines, now });
    if (status !== "CANCELLED") addCommission(amounts.commissionCents, p.fxRateMicros);

    const changed =
      status !== p.status ||
      amounts.goodsCents !== p.goodsCents ||
      amounts.grossCents !== p.grossCents ||
      amounts.commissionCents !== p.commissionCents ||
      amounts.netCents !== p.netCents;
    if (!changed) continue;
    await tx.supplierPayout.update({
      where: { id: p.id },
      data: {
        goodsCents: amounts.goodsCents,
        grossCents: amounts.grossCents,
        commissionCents: amounts.commissionCents,
        netCents: amounts.netCents,
        status,
        dueAt: status === "DUE" ? (p.status === "DUE" && p.dueAt ? p.dueAt : now) : null,
      },
    });
  }

  await tx.order.update({ where: { id: orderId }, data: { commissionCents: commissionTotal, commissionCadCents: commissionCad } });
}
