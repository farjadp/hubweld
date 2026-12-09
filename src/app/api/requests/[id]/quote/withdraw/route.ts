import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, sellProblem } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { canQuote } from "@/lib/requests";

export const dynamic = "force-dynamic";

/** POST — a supplier withdraws its quote, only while the request is still open. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const org = await actingOrg(me);
  const denied = sellProblem(org);
  if (denied) return denied;
  const r = await prisma.request.findUnique({ where: { id: params.id }, select: { id: true, status: true, closesAt: true } });
  const quote = r && (await prisma.quote.findUnique({ where: { requestId_supplierOrgId: { requestId: r.id, supplierOrgId: org.orgId } } }));
  if (!r || !quote) return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  if (!canQuote(r)) return NextResponse.json({ error: "The request has closed; your quote stands until the buyer decides." }, { status: 400 });

  const { count } = await prisma.quote.updateMany({ where: { id: quote.id, status: "SUBMITTED" }, data: { status: "WITHDRAWN" } });
  if (count === 0) return NextResponse.json({ error: "This quote is no longer open." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
