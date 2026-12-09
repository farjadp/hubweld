import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/push";
import { consume, LIMITS, tooManyMessage } from "@/lib/rate-limit";
import { ANONYMISE_SUPPLIERS, maskContact, quoteMessageInput } from "@/lib/requests";
import { otherSide, quoteParty } from "@/lib/quote-access";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ id: string; quoteId: string }> };

/**
 * GET — the thread between the buyer and one supplier about one quote.
 * Until the quote is accepted, emails and phone numbers the other side wrote
 * are masked (ANONYMISE_SUPPLIERS), so the deal stays on HubWeld.
 */
export async function GET(_req: Request, props: P) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const party = await quoteParty(me, params.id, params.quoteId);
  if (!party) return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  const rows = await prisma.quoteMessage.findMany({ where: { quoteId: params.quoteId }, orderBy: { createdAt: "asc" }, take: 500 });
  const mask = ANONYMISE_SUPPLIERS && party.quote.status !== "ACCEPTED" && party.side !== "ADMIN";
  return NextResponse.json({
    messages: rows.map((m) => ({
      id: m.id,
      side: m.side,
      mine: m.fromUserId === me.id,
      body: mask && m.side !== party.side ? maskContact(m.body) : m.body,
      createdAt: m.createdAt.toISOString(),
    })),
  });
}

/** POST — add a message. Body: { body }. */
export async function POST(req: Request, props: P) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const party = await quoteParty(me, params.id, params.quoteId);
  if (!party || party.side === "ADMIN") return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  const parsed = quoteMessageInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Write a message" }, { status: 400 });
  const limited = await consume(`quote-message:${me.id}`, LIMITS.quoteMessage);
  if (!limited.ok) return NextResponse.json({ error: tooManyMessage(limited.retryAfterSec) }, { status: 429 });
  const m = await prisma.quoteMessage.create({ data: { quoteId: params.quoteId, fromUserId: me.id, side: party.side, body: parsed.data.body } });
  const label = party.quote.request.number ?? party.quote.request.title;
  notifyUsers(await otherSide(party.quote, party.side, me.id), {
    title: `New message on ${label}`,
    body: party.side === "BUYER" ? "The buyer wrote about your quote." : "A supplier wrote about its quote.",
    data: { type: "request", requestId: params.id },
  });
  return NextResponse.json({ id: m.id }, { status: 201 });
}
