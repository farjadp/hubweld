import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { actingOrg } from "@/lib/org";
import { formatCents } from "@/lib/money";
import { LOT_CONDITION_LABEL, SHIPPING_LABEL, STATUS_LABEL } from "@/lib/auction";
import { loadAuction, viewFor } from "@/lib/auction-server";
import { taxQuoteFor } from "@/lib/totals";
import BidPanel from "./BidPanel";
import SellerPanel from "./SellerPanel";

export const dynamic = "force-dynamic";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function AuctionPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect(`/login?callbackUrl=/auctions/${params.id}`);
  const row = await loadAuction(params.id, me.id);
  if (!row) notFound();
  const org = await actingOrg(me);
  const a = await viewFor(row, { userId: me.id, orgId: org.orgId, role: me.role });
  const taxRate = taxQuoteFor({ country: "CA", region: a.shipRegion }).rate;

  return (
    <div className="py-8">
      <Link href="/auctions" className="text-sm text-slate-500 hover:text-slate-900">← Surplus auctions</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">{a.title}</h1>
          <p className="text-sm text-slate-600">
            {a.seller.name}{a.seller.verified ? " · verified supplier" : ""} · {a.location} · {SHIPPING_LABEL[a.shippingTerms] ?? a.shippingTerms}
          </p>
        </div>
        <span className={`badge ${a.status === "LIVE" ? "bg-green-50 text-green-800" : "bg-slate-100"}`}>{STATUS_LABEL[a.status]}</span>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {a.photos.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {a.photos.map((src) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={src} src={src} alt="" className="aspect-[4/3] w-full rounded-sm object-cover" />
              ))}
            </div>
          )}
          {a.description && <p className="whitespace-pre-line text-slate-700">{a.description}</p>}
          <div className="overflow-x-auto rounded-sm border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
                <tr><th className="px-3 py-2">Item</th><th className="px-3 py-2">Condition</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Seller estimate</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {a.items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-3 py-2">
                      <div className="font-semibold">{i.description}</div>
                      <div className="font-mono text-xs text-slate-500">{[i.manufacturer, i.partNumber, i.productionYear].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="px-3 py-2 text-xs">{LOT_CONDITION_LABEL[i.condition] ?? i.condition}</td>
                    <td className="px-3 py-2 text-right font-mono">{i.quantity}</td>
                    <td className="px-3 py-2 text-right text-xs text-slate-500">{i.estMarketValueCents ? formatCents(i.estMarketValueCents) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Sold as one lot. The seller&rsquo;s estimate is the seller&rsquo;s claim, not HubWeld&rsquo;s. Bids are in CAD, before tax{a.shippingTerms === "SELLER_SHIPS" ? " and freight" : ""}.
          </p>
        </div>

        <aside className="space-y-4">
          <div className="card space-y-1 text-sm">
            <div className="flex justify-between"><span className="text-slate-600">Opening bid</span><strong>{formatCents(a.openingBidCents)}</strong></div>
            <div className="flex justify-between"><span className="text-slate-600">{a.status === "LIVE" ? "Closes" : "Closed"}</span><span>{when(a.closesAt)}</span></div>
            {a.status === "LIVE" && <p className="pt-1 text-xs text-slate-500">Bids are sealed until {when(a.closesAt)}. A bid in the last 10 minutes extends the close by 10 minutes.</p>}
          </div>
          {(a.viewer.isSeller || a.viewer.isAdmin) ? (
            <SellerPanel lot={a} />
          ) : (
            <BidPanel lot={a} taxRate={taxRate} />
          )}
        </aside>
      </div>
    </div>
  );
}
