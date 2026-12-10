import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { buysFor } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { taxQuoteFor } from "@/lib/totals";

export const dynamic = "force-dynamic";

const input = z.object({
  name: z.string().trim().min(2).max(120),
  company: z.string().trim().max(120).default(""),
  address: z.string().trim().min(4, "Enter the street address").max(200),
  city: z.string().trim().min(2).max(120),
  region: z.string().trim().max(60).default(""),
  postal: z.string().trim().max(20).default(""),
  country: z.string().trim().min(2).max(60).default("CA"),
  phone: z.string().trim().max(40).default(""),
});

/**
 * POST — the winner of an auction confirms the delivery details
 * (surplus-auction §5). A lot that ships is taxed where it goes, so the
 * tax is recomputed here; a pickup lot keeps the tax of where it is.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the address" }, { status: 400 });
  const order = await prisma.order.findUnique({ where: { id: params.id } });
  if (!order || !(await buysFor(me, order.buyerOrgId))) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  if (order.source !== "AUCTION" || order.buyerConfirmedAt || order.status !== "PENDING") {
    return NextResponse.json({ error: "These details are already confirmed." }, { status: 409 });
  }
  const d = parsed.data;
  const lot = order.sourceId ? await prisma.auction.findUnique({ where: { id: order.sourceId }, select: { shippingTerms: true } }) : null;
  const retax = lot && lot.shippingTerms !== "PICKUP";
  const taxCents = retax ? Math.round((order.subtotalCents + order.buyerPremiumCents) * taxQuoteFor({ country: d.country, region: d.region }).rate) : order.taxCents;
  const totalCents = order.subtotalCents + order.buyerPremiumCents + order.shippingCents + taxCents;
  const { count } = await prisma.order.updateMany({
    where: { id: order.id, buyerConfirmedAt: null },
    data: {
      shipName: d.name, shipCompany: d.company, shipAddress: d.address, shipCity: d.city, shipRegion: d.region,
      shipPostal: d.postal, shipCountry: d.country, shipPhone: d.phone, buyerConfirmedAt: new Date(),
      taxCents, totalCents, totalCadCents: totalCents,
    },
  });
  if (count === 0) return NextResponse.json({ error: "These details are already confirmed." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
