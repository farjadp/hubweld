import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatCents } from "@/lib/money";
import { formatBps } from "@/lib/commission";
import { PAYOUT_STATUSES, type PayoutStatus } from "@/lib/payouts";
import PayoutBadge from "@/components/PayoutBadge";
import PayPayoutButton from "./PayPayoutButton";

export const dynamic = "force-dynamic";

const TABS: Array<{ status: PayoutStatus; label: string }> = [
  { status: "DUE", label: "Due" },
  { status: "ON_HOLD", label: "On hold" },
  { status: "PAID", label: "Paid" },
  { status: "CANCELLED", label: "Cancelled" },
];

/** What HubWeld owes suppliers, and what it has sent. Due first, oldest first. */
export default async function AdminPayoutsPage(props: { searchParams: Promise<{ status?: string }> }) {
  const searchParams = await props.searchParams;
  const session = await getServerSession(authOptions);
  const me = session?.user as any;
  if (!me) redirect("/login?callbackUrl=/admin/payouts");
  if (me.role !== "ADMIN") redirect("/dashboard");

  const status: PayoutStatus = (PAYOUT_STATUSES as readonly string[]).includes(searchParams.status ?? "")
    ? (searchParams.status as PayoutStatus)
    : "DUE";

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [payouts, due, held, paidThisMonth, commissionThisMonth] = await Promise.all([
    prisma.supplierPayout.findMany({
      where: { status },
      include: {
        supplier: { select: { name: true, email: true } },
        supplierOrg: { select: { name: true, legalName: true, payoutCurrency: true } },
        order: { select: { id: true, source: true, commissionBps: true, createdAt: true } },
        recordedBy: { select: { name: true } },
      },
      orderBy: status === "PAID" ? { paidAt: "desc" } : status === "DUE" ? { dueAt: "asc" } : { createdAt: "desc" },
      take: 200,
    }),
    prisma.supplierPayout.aggregate({ where: { status: "DUE" }, _sum: { netCents: true } }),
    prisma.supplierPayout.aggregate({ where: { status: "ON_HOLD" }, _sum: { netCents: true } }),
    prisma.supplierPayout.aggregate({ where: { status: "PAID", paidAt: { gte: monthStart } }, _sum: { netCents: true } }),
    prisma.supplierPayout.aggregate({
      where: { status: { not: "CANCELLED" }, createdAt: { gte: monthStart } },
      _sum: { commissionCents: true },
    }),
  ]);

  return (
    <div>
      <div className="mb-7">
        <h1 className="text-3xl font-black tracking-tight text-slate-900">Payouts</h1>
        <p className="mt-1 text-sm text-slate-500">
          What HubWeld owes suppliers. A payout is due once the buyer has paid and the goods have arrived.
        </p>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Due now" value={formatCents(due._sum.netCents ?? 0)} />
        <Stat label="On hold" value={formatCents(held._sum.netCents ?? 0)} />
        <Stat label="Paid this month" value={formatCents(paidThisMonth._sum.netCents ?? 0)} />
        <Stat label="Commission this month" value={formatCents(commissionThisMonth._sum.commissionCents ?? 0)} />
      </div>

      <nav className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <Link
            key={t.status}
            href={`/admin/payouts?status=${t.status}`}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${
              t.status === status ? "border-brand text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {payouts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          {status === "DUE" ? "Nothing is due. Every supplier who can be paid has been." : "No payouts here."}
        </div>
      ) : (
        <ul className="grid gap-2">
          {payouts.map((p) => {
            const supplierName = p.supplierOrg.name;
            return (
              <li key={p.id} className="rounded-xl border border-slate-200 bg-white px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-slate-900">{supplierName}</span>
                      <PayoutBadge status={p.status} />
                      {p.order.source !== "CART" && (
                        <span className="badge bg-slate-100 text-slate-600">{p.order.source.toLowerCase()}</span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      <Link href={`/admin/orders/${p.order.id}`} className="font-semibold hover:text-brand">
                        Order #{p.order.id.slice(-8).toUpperCase()}
                      </Link>
                      {" · "}
                      {p.supplierOrg.legalName && p.supplierOrg.legalName !== p.supplierOrg.name && <>{p.supplierOrg.legalName} · </>}
                      contact {p.supplier.name} ({p.supplier.email})
                      {p.supplierOrg.payoutCurrency !== "CAD" && <> · pays out in {p.supplierOrg.payoutCurrency}</>}
                      {p.status === "DUE" && p.dueAt && <> · due since {p.dueAt.toLocaleDateString("en-CA")}</>}
                      {p.status === "PAID" && p.paidAt && (
                        <>
                          {" "}· paid {p.paidAt.toLocaleDateString("en-CA")} by {p.method.replace("_", " ").toLowerCase()}, ref {p.reference}
                          {p.recordedBy && <> · recorded by {p.recordedBy.name}</>}
                        </>
                      )}
                    </div>
                    {p.notes && <div className="mt-1 text-xs text-slate-600">{p.notes}</div>}
                  </div>
                  <div className="text-end text-sm">
                    <div className="text-lg font-black text-slate-900">{formatCents(p.netCents)}</div>
                    <div className="text-xs text-slate-500">
                      gross {formatCents(p.grossCents)}
                      {p.commissionCents > 0 && <> − fee {formatCents(p.commissionCents)} ({formatBps(p.order.commissionBps)})</>}
                    </div>
                  </div>
                </div>
                {(p.status === "DUE" || p.status === "ON_HOLD") && (
                  <div className="mt-3 flex justify-end">
                    <PayPayoutButton payoutId={p.id} netCents={p.netCents} supplierName={supplierName} onHold={p.status === "ON_HOLD"} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
      <div className="label">{label}</div>
      <div className="text-2xl font-black text-slate-900">{value}</div>
    </div>
  );
}
