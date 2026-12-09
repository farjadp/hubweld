import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import { hiddenUserIds } from "@/lib/blocks";
import { formatCents } from "@/lib/money";
import { effectiveStatus, LOT_CONDITIONS, parsePhotos } from "@/lib/auction";
import { feeRates } from "@/lib/commission";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatDate, formatNumber, type T } from "@/lib/i18n/translate";
import { auctionLabel, auctionLabels, auctionList } from "@/lib/i18n/messages/auctions";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: (await getT(auctionList))("metaTitle") };
}

function left(closesAt: Date, now: Date, t: T<keyof typeof auctionList.en>): string {
  const ms = closesAt.getTime() - now.getTime();
  if (ms <= 0) return t("closed");
  const h = Math.floor(ms / 3_600_000);
  if (h >= 48) return t("leftDays", { n: Math.floor(h / 24) });
  if (h >= 1) return t("leftHours", { n: h });
  return t("leftMinutes", { n: Math.max(1, Math.floor(ms / 60_000)) });
}

export default async function AuctionsPage(props: { searchParams: Promise<{ q?: string; condition?: string; mine?: string; bids?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/auctions");
  const locale = await getLocale();
  const t = await getT(auctionList, locale);
  const tl = await getT(auctionLabels, locale);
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
          <h1 className="text-3xl font-black tracking-tight">{t("title")}</h1>
          <p className="mt-2 max-w-2xl text-slate-600">
            {t("intro")}
            {premium > 0 && ` ${t("premiumNote", { pct: formatNumber(premium / 10_000, locale, { style: "percent", maximumFractionDigits: 2 }) })}`}
          </p>
        </div>
        {seller && <Link href="/auctions/new" className="btn-primary">{t("listSurplus")}</Link>}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-5 border-b border-slate-200">
        {tab("/auctions", t("tabAll"), !mine && !myBids)}
        {tab("/auctions?bids=1", t("tabMyBids"), myBids)}
        {seller && tab("/auctions?mine=1", t("tabMyLots"), mine)}
      </div>
      <form className="mt-4 flex flex-wrap gap-2">
        {mine && <input type="hidden" name="mine" value="1" />}
        {myBids && <input type="hidden" name="bids" value="1" />}
        <input name="q" defaultValue={q} placeholder={t("searchPlaceholder")} className="input max-w-sm" />
        <select name="condition" defaultValue={searchParams.condition ?? ""} className="input max-w-[12rem]">
          <option value="">{t("anyCondition")}</option>
          {LOT_CONDITIONS.map((c) => <option key={c} value={c}>{auctionLabel(tl, "cond", c)}</option>)}
        </select>
        <button className="btn-secondary">{t("filter")}</button>
      </form>

      {lots.length === 0 ? (
        <p className="mt-10 text-slate-500">{mine ? t("emptyMine") : myBids ? t("emptyBids") : t("emptyAll")}</p>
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
                    <div className="flex h-24 items-center justify-center rounded-t-sm bg-slate-100 font-mono text-xs uppercase tracking-wider text-slate-400">{t("items", { n: a._count.items })}</div>
                  )}
                  <div className="space-y-1.5 p-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`badge ${status === "LIVE" ? "bg-green-50 text-green-800" : "bg-slate-100 text-slate-600"}`}>{auctionLabel(tl, "status", status)}</span>
                      <span className="text-slate-500">{status === "LIVE" ? left(a.closesAt, now, t) : formatDate(a.closesAt, locale)}</span>
                    </div>
                    <h2 className="font-bold leading-snug">{a.title}</h2>
                    <p className="text-xs text-slate-600">{a.sellerOrg.name} · {a.location} · {t("items", { n: a._count.items })}</p>
                    <p className="text-sm">{t("openingBid")} <strong>{formatCents(a.openingBidCents)}</strong></p>
                    {my && (
                      <p className="text-xs font-semibold text-brand">
                        {t("yourBid", { amount: formatCents(my.amountCents) })}{my.status !== "ACTIVE" ? ` · ${auctionLabel(tl, "bid", my.status)}` : ""}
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
