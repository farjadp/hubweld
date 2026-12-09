import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/**
 * Put the units from these order items back into stock.
 *
 * Checkout decrements stock when the order is recorded, so anything that
 * cancels has to put it back or the catalogue leaks inventory. Shared by the
 * whole-order cancel and the per-item supplier cancel so the two can never
 * drift apart.
 */
export async function restoreStockFor(
  tx: Tx,
  items: Array<{ productId: string | null; quantity: number }>
): Promise<void> {
  for (const i of items) {
    // Quoted and auction lines are not catalogue products; nothing to return.
    if (!i.productId) continue;
    // The product may have been deleted since the order was placed; a missing
    // row must not roll back a legitimate cancellation.
    const exists = await tx.product.findUnique({ where: { id: i.productId }, select: { id: true } });
    if (!exists) continue;
    await tx.product.update({
      where: { id: i.productId },
      data: { stock: { increment: i.quantity } },
    });
  }
}

/** Thrown inside a transaction when a product cannot cover a line; rolls it back. */
export class StockError extends Error {
  constructor(public readonly productName: string) {
    super(`Not enough stock for ${productName}`);
    this.name = "StockError";
  }
}

/**
 * Take units out of stock, refusing to go below zero.
 *
 * Checkout used to check stock before its transaction and then decrement
 * unconditionally, so two buyers of the last unit both got an order and the
 * stock went negative. The condition is now part of the write itself: the
 * update only matches while enough stock remains (and, for a sale, while the
 * product is still ACTIVE), so concurrent orders cannot both pass.
 */
export async function takeStock(
  tx: Tx,
  items: Array<{ productId: string | null; quantity: number; name: string }>,
  opts: { requireActive?: boolean } = {}
): Promise<void> {
  for (const i of items) {
    if (!i.productId) continue;
    const { count } = await tx.product.updateMany({
      where: {
        id: i.productId,
        stock: { gte: i.quantity },
        ...(opts.requireActive ? { status: "ACTIVE" } : {}),
      },
      data: { stock: { decrement: i.quantity } },
    });
    if (count === 0) throw new StockError(i.name);
  }
}

/**
 * The order status implied by its items.
 *
 * `null` means leave the order status alone — there is still something
 * outstanding. This exists because the old roll-up only looked for "every item
 * FULFILLED": one cancelled line meant the order could never reach SHIPPED,
 * and it sat at PENDING while the rest of it was already in transit.
 */
export function orderStatusFromItems(
  statuses: string[]
): "SHIPPED" | "CANCELLED" | null {
  if (statuses.length === 0) return null;
  if (statuses.some((s) => s === "PENDING")) return null;
  // Everything is settled one way or the other.
  if (statuses.every((s) => s === "CANCELLED")) return "CANCELLED";
  return "SHIPPED";
}
