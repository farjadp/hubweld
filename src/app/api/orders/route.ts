import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerOrgIdFor, scopeMissing } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { toOrderSummary } from "@/lib/api-dto";
import type { OrderSummary } from "@/lib/api-types";

export const dynamic = "force-dynamic";

/** The acting organization's purchases, newest first (members with BUY). */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const buyerOrgId = buyerOrgIdFor(await actingOrg(me));
  if (!buyerOrgId) return scopeMissing("BUY");
  const orders = await prisma.order.findMany({
    where: { buyerOrgId },
    include: { items: { select: { id: true } } },
    orderBy: { createdAt: "desc" },
  });
  const body: OrderSummary[] = orders.map(toOrderSummary);
  return NextResponse.json(body);
}
