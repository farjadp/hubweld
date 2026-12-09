import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, ownedBy, sellProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/push";
import { orderReference } from "@/lib/api-dto";
import { restoreStockFor, orderStatusFromItems, takeStock, StockError } from "@/lib/orders";
import { syncPayouts } from "@/lib/payouts";

const schema = z.object({ status: z.enum(["PENDING", "FULFILLED", "CANCELLED"]) });

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const item = await prisma.orderItem.findUnique({ where: { id: params.id } });
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (me.role !== "ADMIN") {
    const org = await actingOrg(me);
    if (!ownedBy(org, item.supplierOrgId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const denied = sellProblem(org);
    if (denied) return denied;
  }

  const next = parsed.data.status;
  if (next === item.status) return NextResponse.json({ ok: true });

  // A cancelled order has already had its stock returned, and a completed one
  // is closed. Touching a line on either would double-count the inventory.
  const parent = await prisma.order.findUnique({
    where: { id: item.orderId },
    select: { status: true, buyerId: true },
  });
  if (parent?.status === "CANCELLED") {
    return NextResponse.json({ error: "This order was cancelled" }, { status: 400 });
  }
  if (parent?.status === "COMPLETED") {
    return NextResponse.json({ error: "This order is already complete" }, { status: 400 });
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.orderItem.update({
        where: { id: item.id },
        // Shipping starts the payout hold clock; walking it back stops it.
        data: { status: next, fulfilledAt: next === "FULFILLED" ? new Date() : null },
      });

      // Cancelling a line releases its units; un-cancelling takes them again,
      // and only if they are still there.
      if (next === "CANCELLED" && item.status !== "CANCELLED") {
        await restoreStockFor(tx, [item]);
      } else if (item.status === "CANCELLED" && next !== "CANCELLED") {
        await takeStock(tx, [{ productId: item.productId, quantity: item.quantity, name: item.nameSnapshot }]);
      }

      // Roll the order status up from its items. A cancelled line used to block
      // this forever, leaving a shipped order stuck at PENDING.
      const siblings = await tx.orderItem.findMany({
        where: { orderId: item.orderId },
        select: { status: true },
      });
      const rolled = orderStatusFromItems(siblings.map((s) => s.status));
      if (rolled) {
        const order = await tx.order.findUnique({ where: { id: item.orderId }, select: { status: true } });
        // Never walk back a finished order.
        if (order && order.status !== "COMPLETED" && order.status !== rolled) {
          await tx.order.update({ where: { id: item.orderId }, data: { status: rolled } });
        }
      }

      // A cancelled line lowers the payout; a shipped one moves it toward DUE.
      await syncPayouts(tx, item.orderId);
    });
  } catch (e) {
    if (e instanceof StockError) {
      return NextResponse.json({ error: `Not enough stock left to restore ${e.productName}` }, { status: 409 });
    }
    throw e;
  }

  if (parent && (next === "FULFILLED" || next === "CANCELLED")) {
    notifyUsers(parent.buyerId, {
      title: next === "FULFILLED" ? `Shipped: ${item.nameSnapshot}` : `Cancelled: ${item.nameSnapshot}`,
      body: `Order ${orderReference(item.orderId)}`,
      data: { type: "order", orderId: item.orderId },
    });
  }

  return NextResponse.json({ ok: true });
}
