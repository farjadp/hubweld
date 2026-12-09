import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatCents } from "@/lib/money";
import { effectiveStatus, REQUEST_STATUSES, type RequestStatus } from "@/lib/requests";
import { STATUS_LABEL, STATUS_STYLE } from "@/app/requests/format";

export const dynamic = "force-dynamic";

/** Every request, for moderation. Cancelling happens on the request page (admins see the buyer's controls). */
export default async function AdminRequestsPage(props: { searchParams: Promise<{ status?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const me = session?.user as { role: string } | undefined;
  if (!me) redirect("/login?callbackUrl=/admin/requests");
  if (me.role !== "ADMIN") redirect("/dashboard");

  const filter = (REQUEST_STATUSES as readonly string[]).includes(searchParams.status ?? "") ? (searchParams.status as RequestStatus) : null;
  const now = new Date();
  const rows = await prisma.request.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      buyer: { select: { name: true, email: true } },
      _count: { select: { items: true } },
      quotes: { where: { status: { not: "WITHDRAWN" } }, select: { subtotalCents: true, shippingCents: true, status: true } },
    },
  });
  const requests = rows.map((r) => ({ ...r, effective: effectiveStatus(r, now) })).filter((r) => !filter || r.effective === filter);

  return (
    <div>
      <div className="mb-7">
        <h1 className="text-3xl font-black tracking-tight text-slate-900">Requests</h1>
        <p className="mt-1 text-sm text-slate-500">Part requests from buyers and the quotes suppliers sent.</p>
      </div>
      <nav className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {[null, ...REQUEST_STATUSES].map((s) => (
          <Link
            key={s ?? "all"}
            href={s ? `/admin/requests?status=${s}` : "/admin/requests"}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${s === filter ? "border-brand text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900"}`}
          >
            {s ? STATUS_LABEL[s] : "All"}
          </Link>
        ))}
      </nav>
      {requests.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">No requests here.</div>
      ) : (
        <ul className="grid gap-2">
          {requests.map((r) => {
            const won = r.quotes.find((q) => q.status === "ACCEPTED");
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/requests/${r.id}`} className="font-black text-slate-900 hover:text-brand">{r.title}</Link>
                    <span className={`badge ${STATUS_STYLE[r.effective]}`}>{STATUS_LABEL[r.effective]}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {r.buyer.name} · {r.buyer.email} · {r._count.items} items · {r.quotes.length} quotes · closes {r.closesAt.toLocaleDateString("en-CA")}
                  </div>
                </div>
                <div className="text-right text-sm">
                  {won ? (
                    <>
                      <div className="font-black text-slate-900">{formatCents(won.subtotalCents + won.shippingCents)}</div>
                      {r.orderId && <Link href={`/admin/orders/${r.orderId}`} className="text-xs text-brand hover:underline">Order →</Link>}
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">Not awarded</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
