import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hiddenUserIds } from "@/lib/blocks";
import { AuctionError, auctionForViewer, auctionInclude, type AuctionRow, type Viewer } from "@/lib/auction";

/** Load a lot for a viewer, or null when it does not exist or a block hides it. */
export async function loadAuction(id: string, viewerUserId: string | null): Promise<AuctionRow | null> {
  const a = await prisma.auction.findUnique({ where: { id }, include: auctionInclude });
  if (!a) return null;
  if (viewerUserId && (await hiddenUserIds(viewerUserId)).includes(a.sellerId)) return null;
  return a;
}

export async function viewFor(a: AuctionRow, viewer: Viewer, now = new Date()) {
  const privileged = viewer.role === "ADMIN" || (!!viewer.orgId && viewer.orgId === a.sellerOrgId);
  let counts: Record<string, number> = {};
  if (privileged && a.bids.length) {
    const rows = await prisma.order.groupBy({ by: ["buyerOrgId"], where: { buyerOrgId: { in: a.bids.map((b) => b.bidderOrgId) }, status: { not: "CANCELLED" } }, _count: true });
    counts = Object.fromEntries(rows.map((r) => [r.buyerOrgId, r._count]));
  }
  return auctionForViewer(a, viewer, now, counts);
}

export function auctionErrorResponse(e: unknown): NextResponse {
  if (e instanceof AuctionError) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
}
