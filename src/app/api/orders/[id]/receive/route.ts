import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { syncPayouts } from "@/lib/payouts";

/**
 * Buyer confirms receipt, closing the order.
 *
 * Without this the order lifecycle dead-ended at SHIPPED: suppliers marked
 * their items fulfilled and nothing ever reached COMPLETED, so neither side
 * had a record of the transaction being finished.
 */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const order = await prisma.order.findUnique({
    where: { id: params.id },
    include: { items: { select: { status: true } } },
  });
  if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (order.buyerId !== me.id && me.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (order.status === "COMPLETED") {
    return NextResponse.json({ error: "This order is already complete" }, { status: 400 });
  }
  if (order.status === "CANCELLED") {
    return NextResponse.json({ error: "This order was cancelled" }, { status: 400 });
  }

  const outstanding = order.items.filter((i) => i.status === "PENDING").length;
  if (outstanding > 0) {
    return NextResponse.json(
      { error: `${outstanding} item${outstanding === 1 ? "" : "s"} not shipped yet` },
      { status: 400 }
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.order.update({ where: { id: order.id }, data: { status: "COMPLETED" } });
    // The goods have arrived; if the money has too, the suppliers are owed.
    await syncPayouts(tx, order.id);
  });
  return NextResponse.json({ ok: true });
}
