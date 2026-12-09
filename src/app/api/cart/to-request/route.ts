import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { hiddenUserIds } from "@/lib/blocks";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { MAX_ITEMS, QUICK_REQUEST_DAYS, RequestError, canPostRequest, cartQuoteInput } from "@/lib/requests";
import { createSourcingRequest, notifyInvited, productLine } from "@/lib/sourcing";

export const dynamic = "force-dynamic";

/**
 * POST — Cart → "Ask for quotes instead": one INVITED request per seller
 * organization in the cart, each line linked to its product. The cart lines
 * that went into a request are removed; the rest stay. One submit counts as
 * one request against the daily limit.
 */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canPostRequest(me.role)) return NextResponse.json({ error: "Welders cannot post part requests." }, { status: 403 });
  const org = await actingOrg(me);
  const denied = buyProblem(org);
  if (denied) return denied;

  const parsed = cartQuoteInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.errors[0]?.message ?? "Invalid input" }, { status: 400 });
  const d = parsed.data;

  const cart = await prisma.cart.findUnique({
    where: { userId: me.id },
    include: { items: { include: { product: { include: { organization: { select: { name: true } } } } } } },
  });
  const hidden = new Set(await hiddenUserIds(me.id));
  const usable = (cart?.items ?? []).filter(
    (i) => i.product.status === "ACTIVE" && i.product.organizationId !== org.orgId && !hidden.has(i.product.supplierId)
  );
  if (usable.length === 0) return NextResponse.json({ error: "Nothing in the cart can be quoted." }, { status: 400 });

  const bySeller = new Map<string, typeof usable>();
  for (const i of usable) bySeller.set(i.product.organizationId, [...(bySeller.get(i.product.organizationId) ?? []), i]);
  if ([...bySeller.values()].some((lines) => lines.length > MAX_ITEMS)) {
    return NextResponse.json({ error: `At most ${MAX_ITEMS} lines per seller.` }, { status: 400 });
  }

  const limited = await consume(`request:${org.orgId}`, LIMITS.requestCreate);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  const now = new Date();
  const closesAt = new Date(now.getTime() + QUICK_REQUEST_DAYS * 86_400_000);
  const openToAllAfter = d.openToAllAfterHours === null ? null : new Date(now.getTime() + d.openToAllAfterHours * 3_600_000);
  let created: Array<{ id: string; number: string | null; title: string; closesAt: Date; sellerOrgId: string }>;
  try {
    created = await prisma.$transaction(async (tx) => {
      const out = [];
      for (const [sellerOrgId, lines] of bySeller) {
        const seller = lines[0].product.organization.name;
        const r = await createSourcingRequest(tx, {
          buyerId: me.id,
          buyerOrgId: org.orgId,
          visibility: "INVITED",
          invites: [sellerOrgId],
          openToAllAfter,
          origin: "CART",
          now,
          data: {
            title: `Quote from ${seller}: ${lines.length} item${lines.length === 1 ? "" : "s"}`.slice(0, 160),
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
            items: lines.map((l) => productLine(l.product, l.quantity)),
          },
        });
        out.push({ ...r, sellerOrgId });
      }
      await tx.cartItem.deleteMany({ where: { id: { in: usable.map((i) => i.id) } } });
      return out;
    });
  } catch (e) {
    if (e instanceof RequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  for (const r of created) await notifyInvited(r, [r.sellerOrgId]);
  return NextResponse.json({ requests: created.map((r) => ({ id: r.id, number: r.number })) });
}
