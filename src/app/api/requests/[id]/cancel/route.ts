import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerOrgIdFor } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/push";
import { cancelRequest, effectiveStatus } from "@/lib/requests";

export const dynamic = "force-dynamic";

/** POST — the buyer (or an admin) cancels a request; every open quote is closed with it. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const r = await prisma.request.findUnique({ where: { id: params.id }, select: { id: true, buyerOrgId: true, title: true, status: true, closesAt: true } });
  const mine = !!r && !!r.buyerOrgId && r.buyerOrgId === buyerOrgIdFor(await actingOrg(me));
  if (!r || (!mine && me.role !== "ADMIN")) return NextResponse.json({ error: "Request not found" }, { status: 404 });

  const status = effectiveStatus(r);
  if (status === "AWARDED") return NextResponse.json({ error: "This request was awarded. Cancel the order instead." }, { status: 400 });
  if (r.status === "CANCELLED") return NextResponse.json({ error: "This request is already cancelled." }, { status: 400 });

  const suppliers = await prisma.$transaction((tx) => cancelRequest(tx, r.id));
  notifyUsers(suppliers, {
    title: r.title,
    body: "The buyer cancelled this request, so your quote is closed.",
    data: { type: "request", requestId: r.id },
  });
  return NextResponse.json({ ok: true });
}
