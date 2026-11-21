import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { effectiveStatus } from "@/lib/requests";

export const dynamic = "force-dynamic";

/** GET — the caller's quotes, newest first, with where each request now stands. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const quotes = await prisma.quote.findMany({
    where: { supplierId: me.id },
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: { request: { select: { id: true, title: true, status: true, closesAt: true, shipCity: true } } },
  });
  return NextResponse.json({
    quotes: quotes.map((q) => ({
      id: q.id,
      status: q.status,
      totalCents: q.subtotalCents + q.shippingCents,
      updatedAt: q.updatedAt.toISOString(),
      request: {
        id: q.request.id,
        title: q.request.title,
        shipCity: q.request.shipCity,
        closesAt: q.request.closesAt.toISOString(),
        status: effectiveStatus(q.request),
      },
    })),
  });
}
