import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { withdrawBid } from "@/lib/auction";
import { auctionErrorResponse, loadAuction } from "@/lib/auction-server";

export const dynamic = "force-dynamic";

/** POST — withdraw my bid; only before the close. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!(await loadAuction(params.id, me.id))) return NextResponse.json({ error: "Lot not found" }, { status: 404 });
  const limited = await consume(`auction-bid:${me.id}`, LIMITS.auctionBid);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });
  try {
    await prisma.$transaction((tx) => withdrawBid(tx, { auctionId: params.id, bidderId: me.id, now: new Date() }));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return auctionErrorResponse(e);
  }
}
