import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { isBlockedBetween } from "@/lib/blocks";
import { notifyUsers } from "@/lib/push";
import { formatCents } from "@/lib/money";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { canQuote, quoteInput, quoteProblem, quoteSubtotal, supplierMayQuote } from "@/lib/requests";

export const dynamic = "force-dynamic";

/**
 * PUT — submit or revise the caller's quote. One quote per supplier per
 * request; a revision replaces its lines. The subtotal is computed here from
 * the lines; a total sent by the client is ignored.
 */
export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (me.role !== "SUPPLIER") return NextResponse.json({ error: "Only suppliers can quote." }, { status: 403 });

  const user = await prisma.user.findUnique({ where: { id: me.id }, select: { role: true, supplierProfile: { select: { approved: true } } } });
  if (!user || !supplierMayQuote(user)) {
    return NextResponse.json({ error: "Your supplier profile is awaiting approval. You can quote once HubWeld has verified it." }, { status: 403 });
  }

  const r = await prisma.request.findUnique({
    where: { id: params.id },
    include: { items: { select: { id: true, quantity: true, conditions: true } } },
  });
  if (!r || r.buyerId === me.id || (await isBlockedBetween(me.id, r.buyerId))) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }
  if (!canQuote(r)) return NextResponse.json({ error: "Request is closed" }, { status: 400 });

  const parsed = quoteInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const q = parsed.data;

  const linked = q.lines.map((l) => l.productId).filter((id): id is string => !!id);
  const own = linked.length
    ? new Set((await prisma.product.findMany({ where: { id: { in: linked }, supplierId: me.id }, select: { id: true } })).map((p) => p.id))
    : new Set<string>();
  const problem = quoteProblem(r, q, own);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const limited = await consume(`quote:${me.id}`, LIMITS.quote);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  const subtotalCents = quoteSubtotal(q.lines);
  const lines = q.lines.map((l) => ({
    requestItemId: l.requestItemId,
    quantity: l.quantity,
    unitPriceCents: l.unitPriceCents,
    condition: l.condition,
    brand: l.brand,
    partNumber: l.partNumber,
    isSubstitute: l.isSubstitute,
    productId: l.productId ?? null,
  }));

  const result = await prisma.$transaction(async (tx) => {
    // Re-read inside the transaction: the request may have closed or been awarded meanwhile.
    const fresh = await tx.request.findUnique({ where: { id: r.id }, select: { status: true, closesAt: true } });
    if (!fresh || !canQuote(fresh)) return null;
    const existing = await tx.quote.findUnique({ where: { requestId_supplierId: { requestId: r.id, supplierId: me.id } } });
    if (existing && existing.status !== "SUBMITTED" && existing.status !== "WITHDRAWN") return null;
    const data = {
      shippingCents: q.shippingCents,
      leadTimeDays: q.leadTimeDays,
      validUntil: q.validUntil,
      note: q.note,
      subtotalCents,
      status: "SUBMITTED",
    };
    if (existing) {
      await tx.quoteLine.deleteMany({ where: { quoteId: existing.id } });
      await tx.quote.update({ where: { id: existing.id }, data: { ...data, lines: { create: lines } } });
      return { id: existing.id, revised: true };
    }
    const created = await tx.quote.create({ data: { ...data, requestId: r.id, supplierId: me.id, lines: { create: lines } } });
    return { id: created.id, revised: false };
  });
  if (!result) return NextResponse.json({ error: "Request is closed" }, { status: 400 });

  notifyUsers(r.buyerId, {
    title: result.revised ? `Quote revised: ${r.title}` : `New quote: ${r.title}`,
    body: `${formatCents(subtotalCents + q.shippingCents)} incl. freight · ${q.leadTimeDays} day lead time`,
    data: { type: "request", requestId: r.id },
  });
  return NextResponse.json({ id: result.id, subtotalCents });
}
