import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { isBlockedBetween } from "@/lib/blocks";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { QUICK_REQUEST_DAYS, RequestError, canPostRequest, productQuoteInput } from "@/lib/requests";
import { createSourcingRequest, notifyInvited, productLine } from "@/lib/sourcing";

export const dynamic = "force-dynamic";

/**
 * POST — "Request a quote" on a product page: an INVITED one-line request to
 * the product's seller, for volume pricing or terms on a listed item.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canPostRequest(me.role)) return NextResponse.json({ error: "Welders cannot post part requests." }, { status: 403 });
  const org = await actingOrg(me);
  const denied = buyProblem(org);
  if (denied) return denied;

  const parsed = productQuoteInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const d = parsed.data;

  const p = await prisma.product.findUnique({
    where: { id: params.id },
    select: { id: true, name: true, brand: true, partNumber: true, condition: true, status: true, supplierId: true, organizationId: true },
  });
  if (!p || p.status !== "ACTIVE" || (await isBlockedBetween(me.id, p.supplierId))) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 });
  }
  if (p.organizationId === org.orgId) return NextResponse.json({ error: "This is your own listing." }, { status: 400 });

  const limited = await consume(`request:${org.orgId}`, LIMITS.requestCreate);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  const now = new Date();
  const closesAt = new Date(now.getTime() + QUICK_REQUEST_DAYS * 86_400_000);
  try {
    const created = await prisma.$transaction((tx) =>
      createSourcingRequest(tx, {
        buyerId: me.id,
        buyerOrgId: org.orgId,
        visibility: "INVITED",
        invites: [p.organizationId],
        openToAllAfter: d.openToAllAfterHours === null ? null : new Date(now.getTime() + d.openToAllAfterHours * 3_600_000),
        origin: "PRODUCT",
        now,
        data: {
          title: `Quote: ${p.name}`.slice(0, 160),
          description: d.note,
          neededBy: d.neededBy ?? null,
          shipCity: d.shipCity,
          shipRegion: d.shipRegion,
          shipCountry: d.shipCountry,
          targetPriceDollars: null,
          targetPricePublic: false,
          acceptSubstitute: false,
          incoterm: "ANY",
          photos: [],
          closesAt,
          items: [productLine(p, d.quantity)],
        },
      })
    );
    await notifyInvited(created, [p.organizationId]);
    return NextResponse.json({ id: created.id, number: created.number });
  } catch (e) {
    if (e instanceof RequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
