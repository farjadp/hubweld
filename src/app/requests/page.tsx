import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { Clock, MapPin, Package, Search } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import { contains } from "@/lib/search";
import { hiddenUserIds } from "@/lib/blocks";
import { closesIn } from "./format";
import { requestNumber, visibleToSupplier } from "@/lib/requests";

export const dynamic = "force-dynamic";

/**
 * The Request Board. Suppliers see open requests they can quote, closing
 * soonest first. Everyone else is sent to post a request or to their own.
 */
export default async function RequestBoardPage({ searchParams }: { searchParams: { q?: string; soon?: string } }) {
  const session = await getServerSession(authOptions);
  const me = session?.user as { id: string; role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/requests");
  const org = await actingOrg(me);

  if (!canSell(org) && me.role !== "ADMIN") {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <span className="section-label">Request Board</span>
        <h1 className="mt-3 text-3xl font-black tracking-tight">Need a part that isn&rsquo;t in the shop?</h1>
        <p className="mt-3 text-slate-600">
          Tell verified suppliers what you need, how many and where it ships. They send priced quotes; you compare them side
          by side and accept the one that fits. Nothing is charged until you accept a quote and we invoice you.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {me.role !== "WELDER" && <Link href="/requests/new" className="btn-primary">Post a request</Link>}
          <Link href="/dashboard/requests" className="btn-secondary">My requests</Link>
        </div>
        {me.role === "WELDER" && (
          <p className="mt-4 text-sm text-slate-500">Part requests are for buyers and suppliers. Welders find work on the job board.</p>
        )}
      </div>
    );
  }

  const awaitingApproval = canSell(org) && !org.supplierApproved;
  const q = searchParams.q?.trim() ?? "";
  const soon = searchParams.soon === "1";
  const now = new Date();
  const hidden = await hiddenUserIds(me.id);

  const requests = await prisma.request.findMany({
    where: {
      status: "OPEN",
      closesAt: soon ? { gt: now, lte: new Date(now.getTime() + 48 * 3_600_000) } : { gt: now },
      buyerId: { notIn: [me.id, ...hidden] },
      NOT: { buyerOrgId: org.orgId },
      AND: [
        // Invited requests reach only the invited until they open to all.
        visibleToSupplier(org.orgId, now),
        ...(q
          ? [
              {
                OR: [
                  { title: contains(q) },
                  { number: contains(q) },
                  { items: { some: { OR: [{ description: contains(q) }, { partNumber: contains(q) }, { brand: contains(q) }] } } },
                ],
              },
            ]
          : []),
      ],
    },
    orderBy: [{ closesAt: "asc" }, { id: "asc" }],
    take: 60,
    include: {
      items: { orderBy: { sortOrder: "asc" }, take: 3, select: { description: true, quantity: true } },
      _count: { select: { items: true } },
      quotes: { where: { supplierOrgId: org.orgId, status: { not: "WITHDRAWN" } }, select: { id: true } },
      invites: { where: { supplierOrgId: org.orgId }, select: { status: true } },
    },
  });
  requests.sort((a, b) => Number(b.invites.length > 0) - Number(a.invites.length > 0));

  return (
    <div className="py-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="section-label">Request Board</span>
          <h1 className="mt-3 text-3xl font-black tracking-tight">Open requests</h1>
          <p className="mt-1 text-slate-600">Buyers looking for parts. Quote what you can supply; the buyer accepts one quote.</p>
        </div>
        <Link href="/dashboard/requests" className="btn-secondary text-sm">My quotes</Link>
      </div>

      {awaitingApproval && (
        <div className="mt-6 rounded-sm border border-amber-500/40 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your supplier profile is awaiting verification. You can read requests now and quote as soon as HubWeld approves your
          profile. <Link href="/dashboard/account" className="font-semibold underline">Check your business details</Link>.
        </div>
      )}

      <form className="mt-6 flex flex-wrap gap-2" action="/requests">
        <label className="relative min-w-[240px] flex-1">
          <span className="sr-only">Search requests</span>
          <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input name="q" defaultValue={q} placeholder="Part number, brand or item" className="input ps-9" />
        </label>
        <label className="flex items-center gap-2 rounded-sm border border-slate-300 bg-white px-4 text-sm text-slate-700">
          <input type="checkbox" name="soon" value="1" defaultChecked={soon} /> Closing in 48 h
        </label>
        <button className="btn-primary">Search</button>
      </form>

      {requests.length === 0 ? (
        <div className="card mt-6 text-center">
          <p className="font-semibold text-slate-900">{q || soon ? "No open request matches that." : "No open requests right now."}</p>
          <p className="mt-1 text-sm text-slate-500">New requests appear here as buyers post them.</p>
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 md:grid-cols-2">
          {requests.map((r) => (
            <li key={r.id}>
              <Link href={`/requests/${r.id}`} className="card block h-full transition-colors hover:border-slate-400">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500">{requestNumber(r)}</div>
                    <h2 className="font-bold text-slate-900">{r.title}</h2>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {r.invites[0] && r.invites[0].status !== "QUOTED" && (
                      <span className={`badge ${r.invites[0].status === "DECLINED" ? "bg-slate-200 text-slate-600" : "bg-brand/10 text-brand"}`}>
                        {r.invites[0].status === "DECLINED" ? "Declined" : "Invited"}
                      </span>
                    )}
                    {r.quotes.length > 0 && <span className="badge bg-green-600/15 text-green-700">Quoted</span>}
                  </div>
                </div>
                <ul className="mt-2 space-y-0.5 text-sm text-slate-600">
                  {r.items.map((i, n) => (
                    <li key={n} className="truncate">{i.quantity} × {i.description}</li>
                  ))}
                  {r._count.items > r.items.length && <li className="text-slate-400">+ {r._count.items - r.items.length} more</li>}
                </ul>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1"><MapPin size={12} /> {[r.shipCity, r.shipRegion].filter(Boolean).join(", ")}</span>
                  <span className="inline-flex items-center gap-1"><Package size={12} /> {r._count.items} item{r._count.items === 1 ? "" : "s"}</span>
                  <span className="inline-flex items-center gap-1"><Clock size={12} /> {closesIn(r.closesAt, now)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
