import { requestNumber } from "@/lib/requests";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, buyerOrgIdFor, canSell } from "@/lib/org";
import { formatCents } from "@/lib/money";
import { canPostRequest, effectiveStatus } from "@/lib/requests";
import { closesIn, enumLabel, STATUS_STYLE } from "@/app/requests/format";
import { getLocale, getT } from "@/lib/i18n/server";
import { requestsList } from "@/lib/i18n/messages/requests-list";

export const dynamic = "force-dynamic";

/** The caller's own requests and, for suppliers, the quotes they have sent. */
export default async function MyRequestsPage() {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/dashboard/requests");
  const now = new Date();
  const locale = await getLocale();
  const t = await getT(requestsList, locale);
  const org = await actingOrg(me);
  const seller = canSell(org);
  const buyerOrgId = buyerOrgIdFor(org);

  const [requests, quotes] = await Promise.all([
    buyerOrgId
      ? prisma.request.findMany({
          where: { buyerOrgId },
          orderBy: { createdAt: "desc" },
          take: 100,
          include: { _count: { select: { items: true, quotes: { where: { status: { not: "WITHDRAWN" } } } } } },
        })
      : Promise.resolve([]),
    seller
      ? prisma.quote.findMany({
          where: { supplierOrgId: org.orgId },
          orderBy: { updatedAt: "desc" },
          take: 100,
          include: { request: { select: { id: true, number: true, title: true, status: true, closesAt: true, shipCity: true } } },
        })
      : Promise.resolve([]),
  ]);

  return (
    <div className="py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-black tracking-tight">{t("pageTitle")}</h1>
        <div className="flex gap-2">
          {seller && <Link href="/requests" className="btn-secondary text-sm">{t("openRequests")}</Link>}
          {canPostRequest(me.role) && buyerOrgId && <Link href="/requests/new" className="btn-primary text-sm">{t("postRequest")}</Link>}
        </div>
      </div>

      {seller && (
        <section className="mt-8">
          <h2 className="mb-3 font-bold">{t("quotesSent")}</h2>
          {quotes.length === 0 ? (
            <div className="card text-sm text-slate-500">
              {t("noQuotes")} <Link href="/requests" className="font-semibold text-brand hover:underline">{t("browseOpen")}</Link>
            </div>
          ) : (
            <ul className="grid gap-2">
              {quotes.map((q) => {
                const rs = effectiveStatus(q.request, now);
                return (
                  <li key={q.id}>
                    <Link href={`/requests/${q.request.id}`} className="card flex flex-wrap items-center justify-between gap-3 p-4 hover:border-slate-400">
                      <div>
                        <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{requestNumber(q.request)}</div>
                        <div className="font-bold text-slate-900">{q.request.title}</div>
                        <div className="text-xs text-slate-500">{q.request.shipCity} · {rs === "OPEN" ? closesIn(q.request.closesAt, now, locale) : enumLabel("status", rs, locale)}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold">{formatCents(q.subtotalCents + q.shippingCents)}</span>
                        <span className={`badge ${q.status === "ACCEPTED" ? "bg-green-600/15 text-green-700" : "bg-slate-100 text-slate-600"}`}>{enumLabel("quoteStatus", q.status, locale)}</span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {(canPostRequest(me.role) || requests.length > 0) && (
        <section className="mt-8">
          <h2 className="mb-3 font-bold">{t("yourRequests")}</h2>
          {requests.length === 0 ? (
            <div className="card text-sm text-slate-500">
              {t("emptyBefore")} <Link href="/requests/new" className="font-semibold text-brand hover:underline">{t("emptyLink")}</Link> {t("emptyAfter")}
            </div>
          ) : (
            <ul className="grid gap-2">
              {requests.map((r) => {
                const s = effectiveStatus(r, now);
                return (
                  <li key={r.id}>
                    <Link href={`/requests/${r.id}`} className="card flex flex-wrap items-center justify-between gap-3 p-4 hover:border-slate-400">
                      <div>
                        <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{requestNumber(r)}</div>
                        <div className="font-bold text-slate-900">{r.title}</div>
                        <div className="text-xs text-slate-500">
                          {t("counts", { items: r._count.items, quotes: r._count.quotes })}
                          {s === "OPEN" && ` · ${closesIn(r.closesAt, now, locale)}`}
                        </div>
                      </div>
                      <span className={`badge ${STATUS_STYLE[s]}`}>{enumLabel("status", s, locale)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
