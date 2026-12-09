import { requestNumber } from "@/lib/requests";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, buyerOrgIdFor, canSell } from "@/lib/org";
import { formatCents } from "@/lib/money";
import { canPostRequest, effectiveStatus } from "@/lib/requests";
import { closesIn, QUOTE_STATUS_LABEL, STATUS_LABEL, STATUS_STYLE } from "@/app/requests/format";

export const dynamic = "force-dynamic";

/** The caller's own requests and, for suppliers, the quotes they have sent. */
export default async function MyRequestsPage() {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/dashboard/requests");
  const now = new Date();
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
        <h1 className="text-3xl font-black tracking-tight">Requests &amp; quotes</h1>
        <div className="flex gap-2">
          {seller && <Link href="/requests" className="btn-secondary text-sm">Open requests</Link>}
          {canPostRequest(me.role) && buyerOrgId && <Link href="/requests/new" className="btn-primary text-sm">Post a request</Link>}
        </div>
      </div>

      {seller && (
        <section className="mt-8">
          <h2 className="mb-3 font-bold">Quotes your company sent</h2>
          {quotes.length === 0 ? (
            <div className="card text-sm text-slate-500">
              No quotes yet. <Link href="/requests" className="font-semibold text-brand hover:underline">Browse open requests</Link>.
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
                        <div className="text-xs text-slate-500">{q.request.shipCity} · {rs === "OPEN" ? closesIn(q.request.closesAt, now) : STATUS_LABEL[rs]}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold">{formatCents(q.subtotalCents + q.shippingCents)}</span>
                        <span className={`badge ${q.status === "ACCEPTED" ? "bg-green-600/15 text-green-700" : "bg-slate-100 text-slate-600"}`}>{QUOTE_STATUS_LABEL[q.status]}</span>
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
          <h2 className="mb-3 font-bold">Your requests</h2>
          {requests.length === 0 ? (
            <div className="card text-sm text-slate-500">
              Need a part the shop doesn&rsquo;t list? <Link href="/requests/new" className="font-semibold text-brand hover:underline">Post a request</Link> and verified suppliers will quote.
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
                          {r._count.items} item{r._count.items === 1 ? "" : "s"} · {r._count.quotes} quote{r._count.quotes === 1 ? "" : "s"}
                          {s === "OPEN" && ` · ${closesIn(r.closesAt, now)}`}
                        </div>
                      </div>
                      <span className={`badge ${STATUS_STYLE[s]}`}>{STATUS_LABEL[s]}</span>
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
