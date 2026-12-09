import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell, hasScope } from "@/lib/org";
import { formatCents } from "@/lib/money";
import { formatBps } from "@/lib/commission";
import PayoutBadge, { PAYOUT_STATUS_HELP } from "@/components/PayoutBadge";

export const dynamic = "force-dynamic";

/**
 * A supplier's own payouts: what HubWeld owes it per order, the fee taken,
 * and what has been sent. Only the caller's rows; never the buyer's premium
 * or another supplier's lines.
 */
export default async function SupplierPayoutsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier/payouts");
  const me = session.user as any;
  const org = await actingOrg(me);
  if (!canSell(org) && me.role !== "ADMIN") redirect("/dashboard");
  // Payouts are money: members need FINANCE, not only SELL.
  if (!hasScope(org, "FINANCE") && me.role !== "ADMIN") redirect("/dashboard/supplier");

  const [payouts, pending, paid] = await Promise.all([
    prisma.supplierPayout.findMany({
      where: { supplierOrgId: org.orgId },
      include: { order: { select: { id: true, createdAt: true, commissionBps: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.supplierPayout.aggregate({ where: { supplierOrgId: org.orgId, status: { in: ["ON_HOLD", "DUE"] } }, _sum: { netCents: true } }),
    prisma.supplierPayout.aggregate({ where: { supplierOrgId: org.orgId, status: "PAID" }, _sum: { netCents: true } }),
  ]);

  return (
    <div>
      <Link href="/dashboard/supplier" className="text-sm text-slate-500 hover:text-slate-900">← Supplier dashboard</Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight">Payouts</h1>
      <p className="mt-1 max-w-2xl text-slate-600">
        The buyer pays HubWeld. We send you your share once the buyer has paid and the goods have arrived: when the buyer
        confirms receipt, or 7 days after you mark the order shipped.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <div className="card">
          <div className="label">Coming to you</div>
          <div className="text-2xl font-black">{formatCents(pending._sum.netCents ?? 0)}</div>
        </div>
        <div className="card">
          <div className="label">Paid to you</div>
          <div className="text-2xl font-black">{formatCents(paid._sum.netCents ?? 0)}</div>
        </div>
      </div>

      {payouts.length === 0 ? (
        <div className="card mt-6 text-center text-sm text-slate-500">
          No payouts yet. They appear here as soon as someone orders from you.
        </div>
      ) : (
        <ul className="mt-6 grid gap-2">
          {payouts.map((p) => (
            <li key={p.id} className="card flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/dashboard/supplier/orders/${p.order.id}`} className="font-bold hover:text-brand">
                    Order #{p.order.id.slice(-8).toUpperCase()}
                  </Link>
                  <PayoutBadge status={p.status} />
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {p.status === "PAID" && p.paidAt
                    ? `Sent ${p.paidAt.toLocaleDateString("en-CA")} · ref ${p.reference}`
                    : PAYOUT_STATUS_HELP[p.status]}
                </div>
              </div>
              <div className="text-right text-sm">
                <div className="text-lg font-black">{formatCents(p.netCents)}</div>
                <div className="text-xs text-slate-500">
                  {formatCents(p.grossCents)}
                  {p.commissionCents > 0 && <> − HubWeld fee {formatBps(p.order.commissionBps)} ({formatCents(p.commissionCents)})</>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
