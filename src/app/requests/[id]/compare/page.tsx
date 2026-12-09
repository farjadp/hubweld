import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { defaultShipFor } from "@/lib/org-addresses";
import { actingOrg } from "@/lib/org";
import { completedOrderCounts, requestForViewer, requestInclude, viewerFor } from "@/lib/requests";
import CompareMatrix from "./CompareMatrix";
import { getT } from "@/lib/i18n/server";
import { compareQuotes } from "@/lib/i18n/messages/requests-quotes";

export const dynamic = "force-dynamic";

/**
 * The buyer's side-by-side view (sourcing-v2 §6): rows are request lines,
 * columns are quotes. The buyer picks one quote per line, or lets the page
 * pick the cheapest or fastest, and awards the choice as one order.
 */
export default async function ComparePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect(`/login?callbackUrl=/requests/${params.id}/compare`);

  const r = await prisma.request.findUnique({ where: { id: params.id }, include: requestInclude });
  if (!r) notFound();
  const org = await actingOrg(me);
  const counts = await completedOrderCounts(prisma, r.quotes.map((q) => q.supplierId));
  const view = requestForViewer(r, viewerFor(me, org), { blocked: false, completedOrders: counts });
  if (!view || !(view.viewer.isBuyer || view.viewer.isAdmin)) notFound();

  // The company's default address, else its last order's, else the request's city.
  const shipDefaults = await defaultShipFor(prisma, view.viewer.isBuyer ? org.orgId : null, {
    city: view.shipCity,
    region: view.shipRegion,
    country: view.shipCountry,
  });
  const t = await getT(compareQuotes);
  const awardable = ["OPEN", "CLOSED", "PARTIALLY_AWARDED"].includes(view.status);
  const mayBuy = view.viewer.isAdmin || org.buyerApproved;

  return (
    <div className="space-y-6 py-6">
      <header>
        <Link href={`/requests/${view.id}`} className="text-sm text-slate-500 hover:text-slate-900">← {view.number}</Link>
        <h1 className="text-3xl font-black tracking-tight">{t("title")}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {t("intro", { title: view.title })}
        </p>
      </header>
      <CompareMatrix
        requestId={view.id}
        items={view.items}
        quotes={view.quotes.filter((q) => q.status === "SUBMITTED" || q.status === "ACCEPTED")}
        awardable={awardable && mayBuy}
        blockedReason={!mayBuy ? t("awaitingBuy") : !awardable ? t("notAwardable") : ""}
        shipDefaults={shipDefaults}
      />
    </div>
  );
}
