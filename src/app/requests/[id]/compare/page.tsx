import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg } from "@/lib/org";
import { completedOrderCounts, requestForViewer, requestInclude, viewerFor } from "@/lib/requests";
import CompareMatrix from "./CompareMatrix";

export const dynamic = "force-dynamic";

/**
 * The buyer's side-by-side view (sourcing-v2 §6): rows are request lines,
 * columns are quotes. The buyer picks one quote per line, or lets the page
 * pick the cheapest or fastest, and awards the choice as one order.
 */
export default async function ComparePage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect(`/login?callbackUrl=/requests/${params.id}/compare`);

  const r = await prisma.request.findUnique({ where: { id: params.id }, include: requestInclude });
  if (!r) notFound();
  const org = await actingOrg(me);
  const counts = await completedOrderCounts(prisma, r.quotes.map((q) => q.supplierId));
  const view = requestForViewer(r, viewerFor(me, org), { blocked: false, completedOrders: counts });
  if (!view || !(view.viewer.isBuyer || view.viewer.isAdmin)) notFound();

  const lastOrder = view.viewer.isBuyer ? await prisma.order.findFirst({ where: { buyerOrgId: org.orgId }, orderBy: { createdAt: "desc" } }) : null;
  const shipDefaults = {
    name: lastOrder?.shipName ?? "",
    company: lastOrder?.shipCompany ?? "",
    address: lastOrder?.shipAddress ?? "",
    city: lastOrder?.shipCity ?? view.shipCity,
    region: lastOrder?.shipRegion ?? view.shipRegion,
    postal: lastOrder?.shipPostal ?? "",
    country: lastOrder?.shipCountry ?? view.shipCountry,
    phone: lastOrder?.shipPhone ?? "",
  };
  const awardable = ["OPEN", "CLOSED", "PARTIALLY_AWARDED"].includes(view.status);
  const mayBuy = view.viewer.isAdmin || org.buyerApproved;

  return (
    <div className="space-y-6 py-6">
      <header>
        <Link href={`/requests/${view.id}`} className="text-sm text-slate-500 hover:text-slate-900">← {view.number}</Link>
        <h1 className="text-3xl font-black tracking-tight">Compare quotes</h1>
        <p className="mt-1 text-sm text-slate-600">
          {view.title} · Pick one quote per line. Freight is charged once per supplier you award. Lines you leave out stay open.
        </p>
      </header>
      <CompareMatrix
        requestId={view.id}
        items={view.items}
        quotes={view.quotes.filter((q) => q.status === "SUBMITTED" || q.status === "ACCEPTED")}
        awardable={awardable && mayBuy}
        blockedReason={!mayBuy ? "Your company is awaiting approval to buy." : !awardable ? "This request can no longer be awarded." : ""}
        shipDefaults={shipDefaults}
      />
    </div>
  );
}
