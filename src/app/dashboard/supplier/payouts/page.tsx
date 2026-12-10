import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell, hasScope } from "@/lib/org";
import { formatCents } from "@/lib/money";
import { formatBps } from "@/lib/commission";
import PayoutBadge from "@/components/PayoutBadge";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatDate } from "@/lib/i18n/translate";
import { supplier } from "@/lib/i18n/messages/supplier";

type SupKey = keyof typeof supplier.en;
/** Buyer confirms receipt, or this many days after the supplier marks the order shipped. */
const AUTO_RELEASE_DAYS = 7;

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
  const locale = await getLocale();
  const t = await getT(supplier, locale);
  const help = (s: string) => (`payoutHelp_${s}` in supplier.en ? t(`payoutHelp_${s}` as SupKey) : "");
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
      <Link href="/dashboard/supplier" className="text-sm text-slate-500 hover:text-slate-900">{t("backToDashboard")}</Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight">{t("payouts")}</h1>
      <p className="mt-1 max-w-2xl text-slate-600">
        {t("payoutsIntro", { days: AUTO_RELEASE_DAYS })}
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <div className="card">
          <div className="label">{t("comingToYou")}</div>
          <div className="text-2xl font-black">{formatCents(pending._sum.netCents ?? 0)}</div>
        </div>
        <div className="card">
          <div className="label">{t("paidToYou")}</div>
          <div className="text-2xl font-black">{formatCents(paid._sum.netCents ?? 0)}</div>
        </div>
      </div>

      {payouts.length === 0 ? (
        <div className="card mt-6 text-center text-sm text-slate-500">
          {t("noPayouts")}
        </div>
      ) : (
        <ul className="mt-6 grid gap-2">
          {payouts.map((p) => (
            <li key={p.id} className="card flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/dashboard/supplier/orders/${p.order.id}`} className="font-bold hover:text-brand">
                    {t("orderRef", { id: p.order.id.slice(-8).toUpperCase() })}
                  </Link>
                  <PayoutBadge status={p.status} />
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {p.status === "PAID" && p.paidAt
                    ? t("sent", { date: formatDate(p.paidAt, locale), ref: p.reference })
                    : help(p.status)}
                </div>
              </div>
              <div className="text-end text-sm">
                <div className="text-lg font-black">{formatCents(p.netCents)}</div>
                <div className="text-xs text-slate-500">
                  {formatCents(p.grossCents)}
                  {p.commissionCents > 0 && <> {t("fee", { rate: formatBps(p.order.commissionBps), amount: formatCents(p.commissionCents) })}</>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
