import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { bidInput, placeBid } from "@/lib/auction";
import { auctionErrorResponse, loadAuction } from "@/lib/auction-server";
import { newBidNotice } from "@/lib/auction-notify";

export const dynamic = "force-dynamic";

/** PUT — place or raise my bid. Body: { amountDollars, note }. */
export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (me.role === "ADMIN") return NextResponse.json({ error: "Admins do not bid." }, { status: 403 });
  const parsed = bidInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Enter your bid" }, { status: 400 });
  if (!(await loadAuction(params.id, me.id))) return NextResponse.json({ error: "Lot not found" }, { status: 404 });
  const org = await actingOrg(me);
  const denied = buyProblem(org);
  if (denied) return denied;
  const limited = await consume(`auction-bid:${me.id}`, LIMITS.auctionBid);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });
  const now = new Date();
  try {
    const r = await prisma.$transaction((tx) =>
      placeBid(tx, { auctionId: params.id, bidderId: me.id, bidderOrgId: org.orgId, amountCents: parsed.data.amountDollars, note: parsed.data.note, now })
    );
    await newBidNotice({ id: params.id, title: r.title, sellerOrgId: r.sellerOrgId, lastBidNoticeAt: r.lastBidNoticeAt }, now);
    return NextResponse.json({ ok: true, created: r.created, closesAt: r.closesAt.toISOString() });
  } catch (e) {
    return auctionErrorResponse(e);
  }
}
