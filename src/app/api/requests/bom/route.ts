import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { hiddenUserIds } from "@/lib/blocks";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { normalisePart } from "@/lib/parts";
import { bomDescription } from "@/lib/bom";
import { MAX_INVITES, RequestError, bomSubmitInput, canPostRequest, closingTimeProblem } from "@/lib/requests";
import { createSourcingRequest, matchPartKeys, notifyInvited } from "@/lib/sourcing";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;

/**
 * POST — act on a matched BOM in one go (sourcing-v2 §4.4–4.5):
 *   BUY          → the matched listing goes into the cart (stock must cover it)
 *   ASK_MATCHED  → the line goes into a request INVITED to the matched suppliers
 *   ASK_ALL      → the line goes into a request open to every approved supplier
 * All asked lines land in ONE request: invited when any line asks matched
 * suppliers, opening to all at `openToAll` (immediately when a line asks
 * everyone, unless the buyer gives the invited 24 h first). Matches are
 * recomputed here; nothing the client says about a match is trusted.
 */
export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canPostRequest(me.role)) return NextResponse.json({ error: "Welders cannot post part requests." }, { status: 403 });
  const org = await actingOrg(me);
  const denied = buyProblem(org);
  if (denied) return denied;

  const parsed = bomSubmitInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const d = parsed.data;

  const lines = d.lines.map((l) => ({ ...l, partKey: normalisePart(l.partNumber) }));
  const buy = lines.filter((l) => l.action === "BUY");
  const askMatched = lines.filter((l) => l.action === "ASK_MATCHED");
  const askAll = lines.filter((l) => l.action === "ASK_ALL");
  const asked = [...askMatched, ...askAll];
  if (buy.length === 0 && asked.length === 0) return NextResponse.json({ error: "Choose what to do with at least one line." }, { status: 400 });

  const matches = await matchPartKeys(
    [...buy, ...askMatched].map((l) => l.partKey),
    { userId: me.id, orgId: org.orgId, hiddenUserIds: await hiddenUserIds(me.id) }
  );
  for (const l of buy) {
    const m = (matches[l.partKey] ?? []).find((x) => x.productId === l.productId);
    if (!m) return NextResponse.json({ error: `${l.partNumber || "A line"}: that listing is not a match any more.` }, { status: 400 });
    if (m.stock < l.quantity) return NextResponse.json({ error: `${l.partNumber}: only ${m.stock} in stock. Ask for quotes instead.` }, { status: 400 });
  }
  const invites = [...new Set(askMatched.flatMap((l) => (matches[l.partKey] ?? []).map((m) => m.orgId)))];
  if (askMatched.some((l) => (matches[l.partKey] ?? []).length === 0)) {
    return NextResponse.json({ error: "A line asks matched suppliers but has no match. Ask everyone for it instead." }, { status: 400 });
  }
  if (invites.length > MAX_INVITES) {
    return NextResponse.json({ error: `These lines match ${invites.length} suppliers; invite at most ${MAX_INVITES}, or ask everyone.` }, { status: 400 });
  }

  const now = new Date();
  const closesAt = d.closesAt ?? new Date(now.getTime() + 7 * DAY);
  if (asked.length > 0) {
    if (!d.shipCity) return NextResponse.json({ error: "Where does it ship to?" }, { status: 400 });
    const problem = closingTimeProblem(closesAt, now);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }

  const limited = await consume(`request:${org.orgId}`, LIMITS.requestCreate);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  const visibility = askMatched.length > 0 ? "INVITED" : "OPEN";
  const openToAllAfter =
    visibility === "OPEN"
      ? null
      : d.openToAll === "NOW"
        ? now
        : d.openToAll === "24H" || askAll.length > 0
          ? new Date(now.getTime() + DAY)
          : null;

  let result: { request: { id: string; number: string | null; title: string; closesAt: Date } | null; cartLines: number };
  try {
    result = await prisma.$transaction(async (tx) => {
      let cartLines = 0;
      if (buy.length) {
        const cart = await tx.cart.upsert({ where: { userId: me.id }, create: { userId: me.id }, update: {} });
        for (const l of buy) {
          const existing = await tx.cartItem.findFirst({ where: { cartId: cart.id, productId: l.productId! } });
          if (existing) await tx.cartItem.update({ where: { id: existing.id }, data: { quantity: existing.quantity + l.quantity } });
          else await tx.cartItem.create({ data: { cartId: cart.id, productId: l.productId!, quantity: l.quantity } });
          cartLines++;
        }
      }
      if (asked.length === 0) return { request: null, cartLines };
      const request = await createSourcingRequest(tx, {
        buyerId: me.id,
        buyerOrgId: org.orgId,
        visibility,
        invites,
        openToAllAfter,
        origin: "BOM",
        now,
        data: {
          title: d.title,
          description: d.description,
          neededBy: d.neededBy ?? null,
          shipCity: d.shipCity,
          shipRegion: d.shipRegion,
          shipCountry: d.shipCountry,
          targetPriceDollars: null,
          targetPricePublic: false,
          acceptSubstitute: d.acceptSubstitute,
          incoterm: "ANY",
          photos: [],
          closesAt,
          items: asked.map((l) => ({
            description: bomDescription(l),
            brand: l.brand,
            partNumber: l.partNumber,
            quantity: l.quantity,
            conditions: d.conditions,
            productId: null,
          })),
        },
      });
      return { request, cartLines };
    });
  } catch (e) {
    if (e instanceof RequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
  if (result.request && invites.length) await notifyInvited(result.request, invites);
  return NextResponse.json({
    cartLines: result.cartLines,
    request: result.request ? { id: result.request.id, number: result.request.number, visibility, invited: invites.length } : null,
  });
}
