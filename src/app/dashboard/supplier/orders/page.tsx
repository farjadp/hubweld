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

type SupKey = keyof typeof supplier.en;
const itemStatus = (t: (k: SupKey) => string, s: string) => (`itemStatus_${s}` in supplier.en ? t(`itemStatus_${s}` as SupKey) : s);

export const dynamic = "force-dynamic";

export default async function SupplierOrdersPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/dashboard/supplier/orders");
  const me = session.user;
  const org = await actingOrg(me);
  const locale = await getLocale();
  const t = await getT(supplier, locale);
  if (!canSell(org) && me.role !== "ADMIN") redirect("/dashboard");

  const items = await prisma.orderItem.findMany({
    where: { supplierOrgId: org.orgId },
    include: { order: { include: { buyer: true } } },
    orderBy: { order: { createdAt: "desc" } },
  });

  return (
    <div>
      <h1 className="mb-2 text-3xl font-black tracking-tight">{t("incomingTitle")}</h1>
      <p className="mb-6 text-slate-600">{t("lineItemsCount", { n: items.length })}</p>
      {items.length === 0 ? (
        <div className="card text-center text-slate-600">{t("noOrders")}</div>
      ) : (
        <ul className="grid gap-2">
          {items.map((it) => (
            <li key={it.id} className="card flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <Link href={`/dashboard/supplier/orders/${it.orderId}`} className="font-bold hover:text-brand line-clamp-1">{it.nameSnapshot}</Link>
                <div className="text-xs text-slate-600">{t("orderRef", { id: it.orderId.slice(-8).toUpperCase() })} · {t("buyer", { name: it.order.buyer.name })} · {formatDate(it.order.createdAt, locale)}</div>
                <div className="text-xs text-slate-500">{t("shipToLine", { place: `${it.order.shipCity}, ${it.order.shipRegion} ${it.order.shipCountry}` })}</div>
              </div>
              <div className="text-end">
                <div className="font-black">{formatCents(it.priceCents * it.quantity)}</div>
                <div className="text-xs text-slate-500">{t("qtyN", { n: it.quantity })}</div>
                <span className="badge mt-1 bg-slate-100 text-xs">{itemStatus(t, it.status)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
