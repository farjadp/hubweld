import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/push";
import { canQuote, revisionRequestInput } from "@/lib/requests";
import { otherSide, quoteParty } from "@/lib/quote-access";

export const dynamic = "force-dynamic";

/**
 * POST — the buyer asks a supplier to revise its quote, with an optional
 * message (it joins the quote's thread). The flag clears when the supplier
 * submits a new version. Body: { message }.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string; quoteId: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const party = await quoteParty(me, params.id, params.quoteId);
  if (!party || party.side !== "BUYER") return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  const parsed = revisionRequestInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const request = await prisma.request.findUniqueOrThrow({ where: { id: params.id }, select: { status: true, closesAt: true } });
  if (!canQuote(request)) return NextResponse.json({ error: "The request is closed, so the quote can no longer change." }, { status: 409 });
  if (party.quote.status !== "SUBMITTED") return NextResponse.json({ error: "Only a live quote can be revised." }, { status: 409 });
  await prisma.$transaction([
    prisma.quote.update({ where: { id: params.quoteId }, data: { revisionRequestedAt: new Date() } }),
    ...(parsed.data.message
      ? [prisma.quoteMessage.create({ data: { quoteId: params.quoteId, fromUserId: me.id, side: "BUYER", body: `Revision requested: ${parsed.data.message}` } })]
      : []),
  ]);
  notifyUsers(await otherSide(party.quote, "BUYER", me.id), {
    title: `Revision requested: ${party.quote.request.number ?? party.quote.request.title}`,
    body: parsed.data.message || "The buyer asked you to revise your quote.",
    data: { type: "request", requestId: params.id },
  });
  return NextResponse.json({ ok: true });
}
