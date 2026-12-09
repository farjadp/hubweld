import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell } from "@/lib/org";
import { redirect } from "next/navigation";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatDate } from "@/lib/i18n/translate";
import { supplier } from "@/lib/i18n/messages/supplier";
import { common } from "@/lib/i18n/messages/common";

type SupKey = keyof typeof supplier.en;
const itemStatus = (t: (k: SupKey) => string, s: string) => (`itemStatus_${s}` in supplier.en ? t(`itemStatus_${s}` as SupKey) : s);

export const dynamic = "force-dynamic";

export default async function SupplierDashboardPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier");
  const me = session.user;
  const org = await actingOrg(me);
  const locale = await getLocale();
  const t = await getT(supplier, locale);
  const tc = await getT(common, locale);
  if (!canSell(org) && me.role !== "ADMIN") redirect("/dashboard");

  const [profile, productCount, activeCount, recentItems, allPaidItems] = await Promise.all([
    prisma.supplierProfile.findFirst({ where: { organizationId: org.orgId } }),
    prisma.product.count({ where: { organizationId: org.orgId } }),
    prisma.product.count({ where: { organizationId: org.orgId, status: "ACTIVE" } }),
    prisma.orderItem.findMany({
      where: { supplierOrgId: org.orgId },
      include: { order: true },
      orderBy: { order: { createdAt: "desc" } },
      take: 5,
    }),
    prisma.orderItem.findMany({
      where: { supplierOrgId: org.orgId, order: { status: { in: ["PAID", "SHIPPED", "COMPLETED"] } } },
      select: { priceCents: true, quantity: true },
    }),
  ]);
  const totalRevenue = allPaidItems.reduce((a: number, i: { priceCents: number; quantity: number }) => a + i.priceCents * i.quantity, 0);
  const totalUnits = allPaidItems.reduce((a: number, i: { quantity: number }) => a + i.quantity, 0);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">{profile?.businessName || org.name}</h1>
          <p className="text-slate-600">{t("dashboardTitle")} {org.supplierApproved ? <span className="badge ms-2 border border-emerald-600/30 bg-emerald-600/10 text-emerald-700">{t("verified")}</span> : <span className="badge ms-2 bg-slate-100">{t("pendingVerification")}</span>}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/dashboard/team" className="btn-secondary text-sm">{t("team")}</Link>
          {(org.scopes.has("FINANCE") || me.role === "ADMIN") && <Link href="/dashboard/supplier/payouts" className="btn-secondary text-sm">{t("payouts")}</Link>}
          <Link href="/dashboard/supplier/products" className="btn-secondary text-sm">{t("myProducts")}</Link>
          <Link href="/dashboard/supplier/products/new" className="btn-primary text-sm">{t("newProduct")}</Link>
        </div>
      </div>

      <div className="mt-6 grid gap-3 md:grid-cols-4">
        <Stat label={t("totalProducts")} value={productCount} />
        <Stat label={t("activeListings")} value={activeCount} />
        <Stat label={t("itemsSold")} value={totalUnits} />
        <Stat label={t("grossRevenue")} value={formatCents(totalRevenue)} />
      </div>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold">{t("recentOrders")}</h2>
            <Link href="/dashboard/supplier/orders" className="text-sm text-brand hover:underline">{tc("viewAll")}</Link>
          </div>
          {recentItems.length === 0 ? (
            <div className="card text-center text-slate-600">{t("noOrders")}</div>
          ) : (
            <ul className="grid gap-2">
              {recentItems.map((it) => (
                <li key={it.id} className="card flex items-center justify-between">
                  <div>
                    <Link href={`/dashboard/supplier/orders/${it.orderId}`} className="font-bold hover:text-brand line-clamp-1">{it.nameSnapshot}</Link>
                    <div className="text-xs text-slate-600">{t("orderRef", { id: it.orderId.slice(-8).toUpperCase() })} · {t("qtyN", { n: it.quantity })} · {formatDate(it.order.createdAt, locale)}</div>
                  </div>
                  <div className="text-end">
                    <div className="font-black">{formatCents(it.priceCents * it.quantity)}</div>
                    <div className="text-xs text-slate-500">{itemStatus(t, it.status)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2 className="mb-2 font-bold">{t("supplierProfile")}</h2>
          {profile ? (
            <>
              <p className="text-sm text-slate-700">{profile.description || <em className="text-slate-500">{t("noDescription")}</em>}</p>
              <div className="mt-2 text-xs text-slate-500">{profile.website || t("noWebsite")}</div>
            </>
          ) : <p className="text-sm text-slate-600">{t("profileNotConfigured")}</p>}
          {!profile?.approved && (
            <p className="mt-3 text-xs text-slate-500">{t("requestVerified")}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return <div className="card"><div className="text-3xl font-black">{value}</div><div className="text-sm text-slate-600">{label}</div></div>;
}
