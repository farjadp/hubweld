import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerRecipients } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { awardAuction, awardInput } from "@/lib/auction";
import { auctionErrorResponse } from "@/lib/auction-server";
import { email, push } from "@/lib/auction-notify";
import { CurrencyError, pricingFor } from "@/lib/order-pricing";
import { FxError } from "@/lib/fx";

export const dynamic = "force-dynamic";

/**
 * POST — the seller (or an admin) awards a bid after the close. Creates a
 * PENDING order (source AUCTION) the winner confirms and ops invoices.
 * Body: { bidId }.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = awardInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a bid" }, { status: 400 });
  const org = await actingOrg(me);
  const lot = await prisma.auction.findUnique({ where: { id: params.id }, select: { sellerOrgId: true } });
  if (!lot || (lot.sellerOrgId !== org.orgId && me.role !== "ADMIN")) return NextResponse.json({ error: "Lot not found" }, { status: 404 });

  let rates;
  try {
    rates = (await pricingFor({ orderCurrency: "CAD", listCurrencies: ["CAD"], supplierOrgIds: [lot.sellerOrgId] })).rates;
  } catch (e) {
    if (e instanceof CurrencyError || e instanceof FxError) return NextResponse.json({ error: "Rates are being updated, please try again shortly." }, { status: 503 });
    throw e;
  }
  try {
    const r = await prisma.$transaction((tx) =>
      awardAuction(tx, { auctionId: params.id, actor: { id: me.id, role: me.role, orgId: org.orgId }, bidId: parsed.data.bidId, now: new Date(), rates })
    );
    const winners = await buyerRecipients(r.winnerOrgId, r.winnerId);
    push(winners, "You won the lot", r.title, params.id);
    await email(winners, { kind: "won", title: r.title }, `/orders/${r.orderId}`);
    push(r.loserIds, "Lot sold to another bidder", r.title, params.id);
    return NextResponse.json({ orderId: r.orderId });
  } catch (e) {
    return auctionErrorResponse(e);
  }
}
