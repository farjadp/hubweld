import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cronAuthorised } from "@/lib/cron";
import { syncPayouts } from "@/lib/payouts";

export const dynamic = "force-dynamic";

/**
 * Release payouts whose hold has run out.
 *
 * Every event that changes an order already syncs its payouts, but "7 days
 * after shipping with no receipt" is the passing of time, not an event, so
 * something has to look again. Idempotent; run hourly by
 * .github/workflows/hourly-cron.yml.
 */
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const held = await prisma.supplierPayout.findMany({
    where: { status: "ON_HOLD" },
    select: { orderId: true },
    distinct: ["orderId"],
    take: 500,
  });
  const before = await prisma.supplierPayout.count({ where: { status: "DUE" } });
  for (const { orderId } of held) {
    await prisma.$transaction((tx) => syncPayouts(tx, orderId));
  }
  const after = await prisma.supplierPayout.count({ where: { status: "DUE" } });
  return NextResponse.json({ checked: held.length, released: Math.max(0, after - before) });
}
