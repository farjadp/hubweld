import type { Prisma } from "@prisma/client";
import { payoutAmounts } from "@/lib/commission";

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

/**
 * Create one ON_HOLD payout per supplier on a new order. `freightBySupplier`
 * is freight a supplier priced itself (a quote); shop shipping is HubWeld's.
 */
export async function createPayouts(
  tx: Tx,
  orderId: string,
  freightBySupplier: Record<string, number> = {}
): Promise<void> {
  // One row per supplier user, carrying its organization (FINANCE members of
  // the organization see it). Grouping moves to the organization in migration B
  // (docs/specs/organizations.md §3).
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { supplierId: true, supplierOrgId: true } });
  const orgOf = new Map(items.map((i) => [i.supplierId, i.supplierOrgId]));
  for (const [supplierId, supplierOrgId] of orgOf) {
    const freightCents = freightBySupplier[supplierId] ?? 0;
    await tx.supplierPayout.create({
      data: { orderId, supplierId, supplierOrgId, freightCents, goodsCents: 0, grossCents: freightCents, netCents: freightCents },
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
      items: { select: { supplierId: true, status: true, fulfilledAt: true, priceCents: true, quantity: true } },
      invoices: { where: { status: "PAID" }, select: { id: true } },
      payouts: true,
    },
  });
  if (!order || order.payouts.length === 0) return;

  const invoicePaid = order.invoices.length > 0;
  let commissionTotal = 0;

  for (const p of order.payouts) {
    if (p.status === "PAID") {
      commissionTotal += p.commissionCents;
      continue;
    }
    const lines = order.items.filter((i) => i.supplierId === p.supplierId);
    const goods = lines.filter((l) => l.status !== "CANCELLED").reduce((a, l) => a + l.priceCents * l.quantity, 0);
    const amounts = payoutAmounts(goods, p.freightCents, order.commissionBps);
    const status = payoutStatusFor({ current: p.status, orderStatus: order.status, invoicePaid, lines, now });
    if (status !== "CANCELLED") commissionTotal += amounts.commissionCents;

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

  await tx.order.update({ where: { id: orderId }, data: { commissionCents: commissionTotal } });
}
