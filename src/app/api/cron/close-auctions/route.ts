import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cronAuthorised } from "@/lib/cron";
import { endWithoutSale } from "@/lib/auction";
import { email, push, sellerIds } from "@/lib/auction-notify";

export const dynamic = "force-dynamic";

const HOUR = 3_600_000;

/**
 * Surplus-auction housekeeping, every 10 minutes (the soft close needs it).
 * Reads already treat time as passed; this persists it and sends messages:
 *
 *  1. LIVE past closesAt → CLOSED; seller told to award, bidders told it closed.
 *  2. Past awardDeadline without an award → UNSOLD; stock restored once.
 *  3. Reminders: bidders 24 h and 1 h before close; seller 24 h before the deadline.
 *
 * Each message has its own timestamp column, so the job is idempotent.
 */
export async function GET(request: Request) {
  if (!cronAuthorised(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const now = new Date();
  const out = { closed: 0, unsold: 0, reminders: 0 };

  // 2 first, so a lot past both its close and deadline goes straight to UNSOLD.
  const expired = await prisma.auction.findMany({ where: { status: { in: ["LIVE", "CLOSED"] }, awardDeadline: { lte: now } }, select: { id: true, title: true, sellerOrgId: true }, take: 500 });
  for (const a of expired) {
    const r = await prisma.$transaction((tx) => endWithoutSale(tx, { auctionId: a.id, to: "UNSOLD", from: ["LIVE", "CLOSED"] }));
    if (!r) continue;
    out.unsold++;
    push(r.bidderIds, "Lot not sold", a.title, a.id);
    push(await sellerIds(a.sellerOrgId), "Lot ended unsold", `${a.title}: reserved stock is back in your catalogue.`, a.id);
  }

  const toClose = await prisma.auction.findMany({
    where: { status: "LIVE", closesAt: { lte: now } },
    select: { id: true, title: true, sellerOrgId: true, awardDeadline: true, bids: { where: { status: "ACTIVE" }, select: { bidderId: true } } },
    take: 500,
  });
  for (const a of toClose) {
    const { count } = await prisma.auction.updateMany({ where: { id: a.id, status: "LIVE", closesAt: { lte: now } }, data: { status: "CLOSED", closeNoticeAt: now } });
    if (count === 0) continue;
    out.closed++;
    const deadline = a.awardDeadline.toLocaleDateString("en-CA", { month: "long", day: "numeric" });
    const sellers = await sellerIds(a.sellerOrgId);
    const n = a.bids.length;
    push(sellers, "Bidding closed", `${a.title}: ${n} bid${n === 1 ? "" : "s"}, award by ${deadline}`, a.id);
    await email(sellers, `Bidding closed: ${a.title}`, "Your lot has closed", [`"${a.title}" closed with ${n} bid${n === 1 ? "" : "s"}.`, n ? `Choose a winner by ${deadline}, or the lot ends unsold and reserved stock returns.` : "Nobody bid. You can list it again with a lower opening bid."], `/auctions/${a.id}`, "See the bids");
    push(a.bids.map((b) => b.bidderId), "Bidding closed", `${a.title}: the seller is deciding`, a.id);
  }

  // Bidder reminders before the close.
  for (const [col, ms, label] of [["reminder24At", 24 * HOUR, "24 hours"], ["reminder1At", HOUR, "1 hour"]] as const) {
    const due = await prisma.auction.findMany({
      where: { status: "LIVE", closesAt: { gt: now, lte: new Date(now.getTime() + ms) }, [col]: null },
      select: { id: true, title: true, bids: { where: { status: "ACTIVE" }, select: { bidderId: true } } },
      take: 500,
    });
    for (const a of due) {
      const { count } = await prisma.auction.updateMany({ where: { id: a.id, [col]: null }, data: { [col]: now } });
      if (count === 0) continue;
      out.reminders++;
      push(a.bids.map((b) => b.bidderId), `Closes in ${label}`, a.title, a.id);
    }
  }

  // Seller: award deadline in 24 h, nothing awarded.
  const late = await prisma.auction.findMany({
    where: { status: "CLOSED", awardDeadline: { gt: now, lte: new Date(now.getTime() + 24 * HOUR) }, deadlineNoticeAt: null },
    select: { id: true, title: true, sellerOrgId: true },
    take: 500,
  });
  for (const a of late) {
    const { count } = await prisma.auction.updateMany({ where: { id: a.id, deadlineNoticeAt: null }, data: { deadlineNoticeAt: now } });
    if (count === 0) continue;
    out.reminders++;
    push(await sellerIds(a.sellerOrgId), "Award deadline tomorrow", `${a.title}: choose a bid or the lot ends unsold.`, a.id);
  }

  return NextResponse.json(out);
}
