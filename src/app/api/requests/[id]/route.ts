import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerOrgIdFor } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { isBlockedBetween } from "@/lib/blocks";
import { notifyUsers } from "@/lib/push";
import { markInviteViewed } from "@/lib/sourcing";
import { normalisePart } from "@/lib/parts";
import {
  MAX_EXTENSION_DAYS,
  canEdit,
  closingTimeProblem,
  completedOrderCounts,
  effectiveStatus,
  requestForViewer,
  requestInclude,
  requestInput,
  bomRequestEditInput,
  viewerFor,
} from "@/lib/requests";

export const dynamic = "force-dynamic";

const NOT_FOUND = () => NextResponse.json({ error: "Request not found" }, { status: 404 });

/** GET — one request, shaped for the caller by requestForViewer. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const r = await prisma.request.findUnique({ where: { id: params.id }, include: requestInclude });
  if (!r) return NOT_FOUND();
  const blocked = me.id !== r.buyerId && (await isBlockedBetween(me.id, r.buyerId));
  const counts = await completedOrderCounts(prisma, r.quotes.map((q) => q.supplierId));
  const org = await actingOrg(me);
  const view = requestForViewer(r, viewerFor(me, org), { blocked, completedOrders: counts });
  if (!view) return NOT_FOUND();
  if (view.viewer.invited) await markInviteViewed(r.id, org.orgId);
  return NextResponse.json(view);
}

const extendInput = z.object({ extendDays: z.number().int().min(1).max(MAX_EXTENSION_DAYS) });

/**
 * PATCH — edit the request (only before anyone has quoted), or push the
 * closing time back once, by up to MAX_EXTENSION_DAYS: `{ extendDays }`.
 */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const r = await prisma.request.findUnique({
    where: { id: params.id },
    include: { _count: { select: { quotes: { where: { status: { not: "WITHDRAWN" } } } } } },
  });
  if (!r || r.buyerOrgId !== buyerOrgIdFor(await actingOrg(me))) return NOT_FOUND();
  const body = await req.json().catch(() => null);

  const ext = extendInput.safeParse(body);
  if (ext.success) {
    if (effectiveStatus(r) !== "OPEN") return NextResponse.json({ error: "Only an open request can be extended." }, { status: 400 });
    const closesAt = new Date(r.closesAt.getTime() + ext.data.extendDays * 86_400_000);
    // Conditional on `extended: false` so a double click cannot extend twice.
    const { count } = await prisma.request.updateMany({ where: { id: r.id, extended: false }, data: { closesAt, extended: true } });
    if (count === 0) return NextResponse.json({ error: "This request has already been extended once." }, { status: 409 });
    const quoters = await prisma.quote.findMany({ where: { requestId: r.id, status: "SUBMITTED" }, select: { supplierId: true } });
    notifyUsers(quoters.map((q) => q.supplierId), {
      title: r.title,
      body: `Now closes ${closesAt.toLocaleDateString("en-CA")}. You can still revise your quote.`,
      data: { type: "request", requestId: r.id },
    });
    return NextResponse.json({ ok: true, closesAt: closesAt.toISOString() });
  }

  if (!canEdit(r, r._count.quotes)) {
    return NextResponse.json(
      { error: "Suppliers have already quoted on this request. You can extend it once or cancel it, but not change it." },
      { status: 409 }
    );
  }
  const parsed = (r.origin === "BOM" ? bomRequestEditInput : requestInput).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const d = parsed.data;
  const problem = closingTimeProblem(d.closesAt);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  try {
    await prisma.$transaction(async (tx) => {
      // Re-checked inside the transaction: a quote may have arrived meanwhile.
      const quotes = await tx.quote.count({ where: { requestId: r.id, status: { not: "WITHDRAWN" } } });
      if (quotes > 0) throw new Error("QUOTED");
      // A line may keep the product it was linked to, never gain a new one.
      const linked = new Set((await tx.requestItem.findMany({ where: { requestId: r.id, productId: { not: null } }, select: { productId: true } })).map((i) => i.productId));
      await tx.requestItem.deleteMany({ where: { requestId: r.id } });
      await tx.request.update({
        where: { id: r.id },
        data: {
          title: d.title,
          description: d.description,
          neededBy: d.neededBy ?? null,
          shipCity: d.shipCity,
          shipRegion: d.shipRegion,
          shipCountry: d.shipCountry,
          targetPriceDollars: d.targetPriceDollars ?? null,
          targetPricePublic: d.targetPricePublic,
          acceptSubstitute: d.acceptSubstitute,
          incoterm: d.incoterm,
          photosJson: JSON.stringify(d.photos),
          closesAt: d.closesAt,
          items: {
            create: d.items.map((i, n) => ({
              description: i.description,
              brand: i.brand,
              partNumber: i.partNumber,
              quantity: i.quantity,
              conditions: i.conditions,
              sortOrder: n,
              productId: i.productId && linked.has(i.productId) ? i.productId : null,
              partKey: normalisePart(i.partNumber),
            })),
          },
        },
      });
    });
  } catch (e) {
    if (e instanceof Error && e.message === "QUOTED") {
      return NextResponse.json({ error: "A supplier quoted while you were editing. You can now only extend or cancel." }, { status: 409 });
    }
    throw e;
  }
  return NextResponse.json({ ok: true });
}
