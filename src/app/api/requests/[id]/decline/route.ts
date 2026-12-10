import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerRecipients, sellProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/push";
import { DECLINE_REASON_LABEL, canQuote, declineInput, requestNumber, supplierMayQuote } from "@/lib/requests";

export const dynamic = "force-dynamic";

/**
 * POST — an invited supplier declines, with a reason the buyer sees.
 * Only invited organizations can decline; an open-board browser just doesn't quote.
 * A supplier that already quoted withdraws its quote instead.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const org = await actingOrg(me);
  const denied = sellProblem(org);
  if (denied) return denied;
  if (!supplierMayQuote(org)) return NextResponse.json({ error: "Your supplier profile is awaiting approval." }, { status: 403 });

  const parsed = declineInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Pick a reason" }, { status: 400 });

  const r = await prisma.request.findUnique({
    where: { id: params.id },
    select: { id: true, number: true, title: true, status: true, closesAt: true, buyerId: true, buyerOrgId: true },
  });
  const invite = r && (await prisma.requestInvite.findUnique({ where: { requestId_supplierOrgId: { requestId: r.id, supplierOrgId: org.orgId } } }));
  if (!r || !invite) return NextResponse.json({ error: "Request not found" }, { status: 404 });
  if (!canQuote(r)) return NextResponse.json({ error: "This request is closed." }, { status: 400 });
  const quoted = await prisma.quote.count({ where: { requestId: r.id, supplierOrgId: org.orgId, status: "SUBMITTED" } });
  if (quoted > 0) return NextResponse.json({ error: "You have quoted. Withdraw the quote instead." }, { status: 409 });

  await prisma.requestInvite.update({
    where: { id: invite.id },
    data: { status: "DECLINED", declineReason: parsed.data.reason, declineNote: parsed.data.note },
  });
  notifyUsers(await buyerRecipients(r.buyerOrgId, r.buyerId), {
    title: `${org.name} declined ${requestNumber(r)}`,
    body: DECLINE_REASON_LABEL[parsed.data.reason] + (parsed.data.note ? ` — ${parsed.data.note}` : ""),
    data: { type: "request", requestId: r.id },
  });
  return NextResponse.json({ ok: true });
}
