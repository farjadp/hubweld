import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, AWAITING_SELLER_APPROVAL, sellProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { hiddenUserIds } from "@/lib/blocks";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { auctionInput, createAuction, effectiveStatus } from "@/lib/auction";
import { auctionErrorResponse } from "@/lib/auction-server";

export const dynamic = "force-dynamic";

const PAGE = 24;

/**
 * GET — lots that are taking bids or closed in the last 14 days.
 * ?q=, ?region=, ?condition=, ?closingSoon=1 (within 48 h), ?mine=1 (my company's lots), ?page=.
 * Never carries bids: the list is the same for everyone.
 */
export async function GET(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const now = new Date();
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const q = sp.get("q")?.trim();
  const region = sp.get("region")?.trim();
  const condition = sp.get("condition")?.trim();
  const mine = sp.get("mine") === "1";
  const org = mine ? await actingOrg(me) : null;
  const hidden = await hiddenUserIds(me.id);
  const where = {
    sellerId: { notIn: hidden },
    ...(org
      ? { sellerOrgId: org.orgId }
      : { OR: [{ status: "LIVE" }, { closesAt: { gte: new Date(now.getTime() - 14 * 86_400_000) }, status: { in: ["CLOSED", "AWARDED"] } }] }),
    ...(q ? { AND: [{ OR: [{ title: { contains: q } }, { items: { some: { OR: [{ description: { contains: q } }, { partNumber: { contains: q } }, { manufacturer: { contains: q } }] } } }] }] } : {}),
    ...(region ? { shipRegion: region } : {}),
    ...(condition ? { items: { some: { condition } } } : {}),
    ...(sp.get("closingSoon") === "1" ? { status: "LIVE", closesAt: { gt: now, lte: new Date(now.getTime() + 48 * 3_600_000) } } : {}),
  };
  const rows = await prisma.auction.findMany({
    where,
    orderBy: [{ closesAt: "asc" }],
    skip: (page - 1) * PAGE,
    take: PAGE + 1,
    include: {
      _count: { select: { items: true } },
      sellerOrg: { select: { name: true } },
      bids: { where: { bidderId: me.id }, select: { amountCents: true, status: true } },
    },
  });
  return NextResponse.json({
    lots: rows.slice(0, PAGE).map((a) => ({
      id: a.id,
      title: a.title,
      location: a.location,
      shipRegion: a.shipRegion,
      photo: (() => { try { return (JSON.parse(a.photosJson) as string[])[0] ?? null; } catch { return null; } })(),
      items: a._count.items,
      openingBidCents: a.openingBidCents,
      closesAt: a.closesAt.toISOString(),
      status: effectiveStatus(a, now),
      seller: a.sellerOrg.name,
      myBid: a.bids[0] ?? null,
    })),
    hasMore: rows.length > PAGE,
  });
}

/** POST — an approved supplier lists a lot. Linked catalogue stock is reserved. */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const org = await actingOrg(me);
  const denied = sellProblem(org);
  if (denied) return denied;
  if (!org.supplierApproved) return NextResponse.json({ error: AWAITING_SELLER_APPROVAL }, { status: 403 });
  const parsed = auctionInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? "Invalid input" }, { status: 400 });
  const limited = await consume(`auction:${org.orgId}`, LIMITS.auctionCreate);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });
  try {
    const a = await prisma.$transaction((tx) => createAuction(tx, { sellerId: me.id, sellerOrgId: org.orgId, input: parsed.data, now: new Date() }));
    return NextResponse.json({ id: a.id }, { status: 201 });
  } catch (e) {
    return auctionErrorResponse(e);
  }
}
