import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { cancelInput, endWithoutSale } from "@/lib/auction";
import { push } from "@/lib/auction-notify";

export const dynamic = "force-dynamic";

/** POST — the seller or an admin cancels a lot. With bids, a reason is required and logged. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = cancelInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const org = await actingOrg(me);
  const lot = await prisma.auction.findUnique({ where: { id: params.id }, select: { sellerOrgId: true, title: true, _count: { select: { bids: { where: { status: "ACTIVE" } } } } } });
  if (!lot || (lot.sellerOrgId !== org.orgId && me.role !== "ADMIN")) return NextResponse.json({ error: "Lot not found" }, { status: 404 });
  const withBids = lot._count.bids > 0;
  if (withBids && parsed.data.reason.length < 5) return NextResponse.json({ error: "This lot has bids. Say why you are cancelling." }, { status: 400 });
  const r = await prisma.$transaction((tx) => endWithoutSale(tx, { auctionId: params.id, to: "CANCELLED", reason: parsed.data.reason, from: ["LIVE", "CLOSED"] }));
  if (!r) return NextResponse.json({ error: "This lot has already ended." }, { status: 409 });
  if (withBids) {
    // The lot keeps the reason and its (now LOST) bids; /admin/auctions lists these for review.
    push(r.bidderIds, "Lot cancelled", lot.title, params.id);
  }
  return NextResponse.json({ ok: true });
}
