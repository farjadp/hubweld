import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { Prisma } from "@prisma/client";
import { actingOrg, sellProblem, buyerRecipients } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { isBlockedBetween } from "@/lib/blocks";
import { notifyUsers } from "@/lib/push";
import { formatAmount } from "@/lib/money";
import { asCurrency } from "@/lib/currency";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { canQuote, openToAll, quoteInput, quoteProblem, quoteSubtotal, supplierMayQuote } from "@/lib/requests";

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
  const org = await actingOrg(me);
  const denied = sellProblem(org);
  if (denied) return denied;
  if (!supplierMayQuote(org)) {
    return NextResponse.json({ error: "Your supplier profile is awaiting approval. You can quote once HubWeld has verified it." }, { status: 403 });
  }

  const r = await prisma.request.findUnique({
    where: { id: params.id },
    include: {
      items: { select: { id: true, quantity: true, conditions: true } },
      invites: { where: { supplierOrgId: org.orgId }, select: { id: true } },
      quotes: { where: { supplierOrgId: org.orgId }, select: { id: true } },
    },
  });
  if (!r || r.buyerId === me.id || r.buyerOrgId === org.orgId || (await isBlockedBetween(me.id, r.buyerId))) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }
  // An invited request answers 404 to anyone not invited, until it opens to all.
  if (!openToAll(r) && r.invites.length === 0 && r.quotes.length === 0) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }
  if (!canQuote(r)) return NextResponse.json({ error: "Request is closed" }, { status: 400 });

  const parsed = quoteInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const q = parsed.data;

  const linked = q.lines.map((l) => l.productId).filter((id): id is string => !!id);
  const own = linked.length
    ? new Set((await prisma.product.findMany({ where: { id: { in: linked }, organizationId: org.orgId }, select: { id: true } })).map((p) => p.id))
    : new Set<string>();
  const problem = quoteProblem(r, q, own);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const limited = await consume(`quote:${org.orgId}`, LIMITS.quote);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });

  const subtotalCents = quoteSubtotal(q.lines);
  // The supplier prices in its own currency; the buyer sees "≈" conversions.
  const currency = q.currency ?? asCurrency((await prisma.organization.findUnique({ where: { id: org.orgId }, select: { defaultCurrency: true } }))?.defaultCurrency);
  const lines = q.lines.map((l) => ({
    requestItemId: l.requestItemId,
    quantity: l.quantity,
    unitPriceCents: l.unitPriceCents,
    condition: l.condition,
    brand: l.brand,
    partNumber: l.partNumber,
    isSubstitute: l.isSubstitute,
    productId: l.productId ?? null,
    leadTimeDays: l.leadTimeDays ?? null,
    countryOfOrigin: l.countryOfOrigin,
  }));
  // The quote's lead time is its slowest line.
  const leadTimeDays = Math.max(q.leadTimeDays, ...lines.map((l) => l.leadTimeDays ?? 0));

  let result: { id: string; revised: boolean; before: number | null } | null;
  try {
    result = await prisma.$transaction(async (tx) => {
      // Re-read inside the transaction: the request may have closed or been awarded meanwhile.
      const fresh = await tx.request.findUnique({ where: { id: r.id }, select: { status: true, closesAt: true } });
      if (!fresh || !canQuote(fresh)) return null;
      // One quote per organization: a colleague's submission is revised, not duplicated.
      const existing = await tx.quote.findUnique({ where: { requestId_supplierOrgId: { requestId: r.id, supplierOrgId: org.orgId } } });
      if (existing && existing.status !== "SUBMITTED" && existing.status !== "WITHDRAWN") return null;
      const data = {
        currency,
        shippingCents: q.shippingCents,
        leadTimeDays,
        allowPartial: q.allowPartial,
        validUntil: q.validUntil,
        note: q.note,
        subtotalCents,
        status: "SUBMITTED",
      };
      // An invited organization that quotes (even after declining) is QUOTED.
      await tx.requestInvite.updateMany({ where: { requestId: r.id, supplierOrgId: org.orgId }, data: { status: "QUOTED", declineReason: "", declineNote: "" } });
      if (existing) {
        // Keep what the buyer saw: a submitted quote that changes is snapshotted first.
        const wasLive = existing.status === "SUBMITTED";
        if (wasLive) {
          const old = await tx.quoteLine.findMany({ where: { quoteId: existing.id } });
          await tx.quoteRevision.create({
            data: {
              quoteId: existing.id,
              revision: existing.revision,
              snapshot: JSON.stringify({
                currency: existing.currency, shippingCents: existing.shippingCents, leadTimeDays: existing.leadTimeDays,
                validUntil: existing.validUntil, note: existing.note, subtotalCents: existing.subtotalCents, allowPartial: existing.allowPartial,
                lines: old.map((l) => ({ requestItemId: l.requestItemId, quantity: l.quantity, unitPriceCents: l.unitPriceCents, condition: l.condition, brand: l.brand, partNumber: l.partNumber, isSubstitute: l.isSubstitute, leadTimeDays: l.leadTimeDays, countryOfOrigin: l.countryOfOrigin })),
              }),
            },
          });
        }
        await tx.quoteLine.deleteMany({ where: { quoteId: existing.id } });
        await tx.quote.update({
          where: { id: existing.id },
          data: { ...data, revision: wasLive ? existing.revision + 1 : existing.revision, revisionRequestedAt: null, lines: { create: lines } },
        });
        return { id: existing.id, revised: wasLive, before: wasLive ? existing.subtotalCents + existing.shippingCents : null };
      }
      const created = await tx.quote.create({
        data: { ...data, requestId: r.id, supplierId: me.id, supplierOrgId: org.orgId, lines: { create: lines } },
      });
      return { id: created.id, revised: false, before: null };
    });
  } catch (e) {
    // (requestId, supplierId) is still unique: this person already quoted the
    // request for another organization they belong to.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json({ error: "You already quoted this request for another company." }, { status: 409 });
    }
    throw e;
  }
  if (!result) return NextResponse.json({ error: "Request is closed" }, { status: 400 });

  const now = subtotalCents + q.shippingCents;
  const change = result.before ? Math.round(((now - result.before) / result.before) * 1000) / 10 : null;
  notifyUsers(await buyerRecipients(r.buyerOrgId, r.buyerId), {
    title: result.revised ? `Quote revised${change ? ` (${change > 0 ? "+" : ""}${change}%)` : ""}: ${r.title}` : `New quote: ${r.title}`,
    body: `${formatAmount(now, currency)} incl. freight · ${leadTimeDays} day lead time`,
    data: { type: "request", requestId: r.id },
  });
  return NextResponse.json({ id: result.id, subtotalCents });
}
