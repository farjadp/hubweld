import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { awardDeadlineFor, effectiveStatus, extendInput } from "@/lib/auction";

export const dynamic = "force-dynamic";

/** POST — the seller pushes the close out once, by up to 7 days. Body: { days }. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = extendInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Extend by 1 to 7 days" }, { status: 400 });
  const org = await actingOrg(me);
  const a = await prisma.auction.findUnique({ where: { id: params.id } });
  if (!a || a.sellerOrgId !== org.orgId) return NextResponse.json({ error: "Lot not found" }, { status: 404 });
  const now = new Date();
  if (effectiveStatus(a, now) !== "LIVE") return NextResponse.json({ error: "Only a lot taking bids can be extended." }, { status: 409 });
  const closesAt = new Date(a.closesAt.getTime() + parsed.data.days * 86_400_000);
  const { count } = await prisma.auction.updateMany({
    where: { id: a.id, extendedAt: null, status: "LIVE", closesAt: { gt: now } },
    data: { closesAt, awardDeadline: awardDeadlineFor(closesAt), extendedAt: now },
  });
  if (count === 0) return NextResponse.json({ error: "A lot can be extended once." }, { status: 409 });
  return NextResponse.json({ closesAt: closesAt.toISOString() });
}
