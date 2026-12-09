import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import { hiddenUserIds } from "@/lib/blocks";
import { formatCents } from "@/lib/money";
import { effectiveStatus, LOT_CONDITION_LABEL, LOT_CONDITIONS, parsePhotos, STATUS_LABEL } from "@/lib/auction";
import { feeRates, formatBps } from "@/lib/commission";

export const dynamic = "force-dynamic";
export const metadata = { title: "Surplus auctions | HubWeld" };

function left(closesAt: Date, now: Date): string {
  const ms = closesAt.getTime() - now.getTime();
  if (ms <= 0) return "Closed";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  if (h >= 1) return `${h} h left`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min left`;
}

export default async function AuctionsPage({ searchParams }: { searchParams: { q?: string; condition?: string; mine?: string; bids?: string } }) {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/auctions");
  const org = await actingOrg(me);
  const seller = canSell(org) && org.supplierApproved;
  const now = new Date();
  const q = searchParams.q?.trim();
  const mine = searchParams.mine === "1" && seller;
  const myBids = searchParams.bids === "1";
  const hidden = await hiddenUserIds(me.id);
  const lots = await prisma.auction.findMany({
    where: {
      sellerId: { notIn: hidden },
      ...(mine
        ? { sellerOrgId: org.orgId }
        : myBids
          ? { bids: { some: { bidderId: me.id } } }
          : { OR: [{ status: "LIVE" }, { status: { in: ["CLOSED", "AWARDED"] }, closesAt: { gte: new Date(now.getTime() - 14 * 86_400_000) } }] }),
      ...(q ? { AND: [{ OR: [{ title: { contains: q } }, { items: { some: { OR: [{ description: { contains: q } }, { partNumber: { contains: q } }, { manufacturer: { contains: q } }] } } }] }] } : {}),
      ...(searchParams.condition ? { items: { some: { condition: searchParams.condition } } } : {}),
    },
    orderBy: { closesAt: mine || myBids ? "desc" : "asc" },
    take: 60,
    include: { _count: { select: { items: true } }, sellerOrg: { select: { name: true } }, bids: { where: { bidderId: me.id }, select: { amountCents: true, status: true } } },
  });
  const premium = feeRates().auctionBuyerPremiumBps;
  const tab = (href: string, label: string, on: boolean) => (
    <Link href={href} className={`border-b-2 px-1 pb-2 text-sm font-semibold ${on ? "border-brand text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900"}`}>{label}</Link>
  );

  return (
    <div className="py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Surplus auctions</h1>
          <p className="mt-2 max-w-2xl text-slate-600">
            Stock lots from verified suppliers. Bids are sealed: nobody sees another bid. When a lot closes the seller picks one.
            {premium > 0 && ` A buyer's premium of ${formatBps(premium)} is added to the winning bid.`}
          </p>
        </div>
        {seller && <Link href="/auctions/new" className="btn-primary">List surplus</Link>}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-5 border-b border-slate-200">
        {tab("/auctions", "All lots", !mine && !myBids)}
        {tab("/auctions?bids=1", "My bids", myBids)}
        {seller && tab("/auctions?mine=1", "My lots", mine)}
      </div>
      <form className="mt-4 flex flex-wrap gap-2">
        {mine && <input type="hidden" name="mine" value="1" />}
        {myBids && <input type="hidden" name="bids" value="1" />}
        <input name="q" defaultValue={q} placeholder="Search lots, part numbers, brands" className="input max-w-sm" />
        <select name="condition" defaultValue={searchParams.condition ?? ""} className="input max-w-[12rem]">
          <option value="">Any condition</option>
          {LOT_CONDITIONS.map((c) => <option key={c} value={c}>{LOT_CONDITION_LABEL[c]}</option>)}
        </select>
        <button className="btn-secondary">Filter</button>
      </form>

      {lots.length === 0 ? (
        <p className="mt-10 text-slate-500">{mine ? "You have not listed a lot yet." : myBids ? "You have not bid on a lot yet." : "No lots are taking bids right now."}</p>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {lots.map((a) => {
            const status = effectiveStatus(a, now);
            const photo = parsePhotos(a.photosJson)[0];
            const my = a.bids[0];
            return (
              <li key={a.id}>
                <Link href={`/auctions/${a.id}`} className="card block h-full p-0 hover:border-slate-400">
                  {photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo} alt="" className="h-40 w-full rounded-t-sm object-cover" />
                  ) : (
                    <div className="flex h-24 items-center justify-center rounded-t-sm bg-slate-100 font-mono text-xs uppercase tracking-wider text-slate-400">{a._count.items} item{a._count.items === 1 ? "" : "s"}</div>
                  )}
                  <div className="space-y-1.5 p-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`badge ${status === "LIVE" ? "bg-green-50 text-green-800" : "bg-slate-100 text-slate-600"}`}>{STATUS_LABEL[status]}</span>
                      <span className="text-slate-500">{status === "LIVE" ? left(a.closesAt, now) : a.closesAt.toLocaleDateString("en-CA")}</span>
                    </div>
                    <h2 className="font-bold leading-snug">{a.title}</h2>
                    <p className="text-xs text-slate-600">{a.sellerOrg.name} · {a.location} · {a._count.items} item{a._count.items === 1 ? "" : "s"}</p>
                    <p className="text-sm">Opening bid <strong>{formatCents(a.openingBidCents)}</strong></p>
                    {my && (
                      <p className="text-xs font-semibold text-brand">
                        Your bid: {formatCents(my.amountCents)}{my.status !== "ACTIVE" ? ` · ${my.status.toLowerCase()}` : ""}
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
