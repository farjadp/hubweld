import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, canSell, ownedBy } from "@/lib/org";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import FulfillButton from "./FulfillButton";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatDate } from "@/lib/i18n/translate";
import { supplier } from "@/lib/i18n/messages/supplier";

type SupKey = keyof typeof supplier.en;
const itemStatus = (t: (k: SupKey) => string, s: string) => (`itemStatus_${s}` in supplier.en ? t(`itemStatus_${s}` as SupKey) : s);

export const dynamic = "force-dynamic";

export default async function SupplierOrderDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const me = session.user;
  const org = await actingOrg(me);
  const locale = await getLocale();
  const t = await getT(supplier, locale);
  if (!canSell(org) && me.role !== "ADMIN") redirect("/dashboard");

  const order = await prisma.order.findUnique({
    where: { id: params.id },
    include: { buyer: true, items: true },
  });
  if (!order) notFound();
  const myItems = order.items.filter((i) => ownedBy(org, i.supplierOrgId) || me.role === "ADMIN");
  if (myItems.length === 0) redirect("/dashboard/supplier/orders");

  return (
    <div>
      <Link href="/dashboard/supplier/orders" className="text-sm text-slate-500 hover:text-slate-900">{t("allOrders")}</Link>
      <h1 className="mt-2 text-3xl font-black tracking-tight">{t("orderRef", { id: order.id.slice(-8).toUpperCase() })}</h1>
      <p className="text-sm text-slate-600">{t("placed", { date: formatDate(order.createdAt, locale, { dateStyle: "medium", timeStyle: "short" }), name: order.buyer.name })}</p>

      <div className="mt-6 grid gap-6 md:grid-cols-[1fr_320px]">
        <ul className="grid gap-3">
          {myItems.map((it) => (
            <li key={it.id} className="card flex items-center justify-between gap-4">
              <div>
                <div className="font-bold">{it.nameSnapshot}</div>
                <div className="text-xs text-slate-600">{t("qtyEach", { n: it.quantity, price: formatCents(it.priceCents) })}</div>
                <div className="text-xs text-slate-500">{t("statusLine", { status: itemStatus(t, it.status) })}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-black">{formatCents(it.priceCents * it.quantity)}</span>
                <FulfillButton itemId={it.id} status={it.status} />
              </div>
            </li>
          ))}
        </ul>

        <aside className="card h-fit space-y-1 text-sm">
          <h3 className="mb-2 font-bold">{t("shipTo")}</h3>
          <div>{order.shipName}{order.shipCompany ? ` · ${order.shipCompany}` : ""}</div>
          <div>{order.shipAddress}</div>
          <div>{order.shipCity}{order.shipRegion ? `, ${order.shipRegion}` : ""} {order.shipPostal}</div>
          <div>{order.shipCountry}</div>
          {order.shipPhone && <div dir="ltr" className="text-start">{order.shipPhone}</div>}
          {order.notes && <><div className="mt-3 font-bold text-slate-700">{t("notes")}</div><div className="text-slate-700">{order.notes}</div></>}
        </aside>
      </div>
    </div>
  );
}
