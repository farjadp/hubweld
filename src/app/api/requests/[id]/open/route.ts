import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerOrgIdFor } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { canQuote } from "@/lib/requests";

export const dynamic = "force-dynamic";

/** POST — the buyer opens an invited request to every approved supplier, now. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const buyerOrgId = buyerOrgIdFor(await actingOrg(me));
  const r = await prisma.request.findUnique({ where: { id: params.id }, select: { id: true, buyerOrgId: true, status: true, closesAt: true, visibility: true } });
  if (!r || !buyerOrgId || r.buyerOrgId !== buyerOrgId) return NextResponse.json({ error: "Request not found" }, { status: 404 });
  if (!canQuote(r)) return NextResponse.json({ error: "Only an open request can be opened to everyone." }, { status: 400 });
  if (r.visibility === "OPEN") return NextResponse.json({ ok: true });
  // Invites stay: they record who was asked first and how they answered.
  await prisma.request.update({ where: { id: r.id }, data: { visibility: "OPEN", openToAllAfter: null } });
  return NextResponse.json({ ok: true });
}
