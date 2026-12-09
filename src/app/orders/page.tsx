import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { actingOrg, buyerOrgIdFor } from "@/lib/org";
import { redirect } from "next/navigation";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { getT, getLocale } from "@/lib/i18n/server";
import { orders as ordersMsgs, orderStatus } from "@/lib/i18n/messages/orders";
import { formatDate } from "@/lib/i18n/translate";

export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/orders");
  const me = session.user;
  const locale = await getLocale();
  const t = await getT(ordersMsgs, locale);
  const org = await actingOrg(me);
  const buyerOrgId = buyerOrgIdFor(org);
  // Orders belong to the company: every member with BUY sees all of them.
  const orders = buyerOrgId
    ? await prisma.order.findMany({
        where: { buyerOrgId },
        include: { items: true, buyer: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      })
    : [];
  const team = org.kind === "COMPANY";

  return (
    <div>
      <h1 className="mb-6 text-3xl font-black tracking-tight">{team ? t("companyOrders", { org: org.name }) : t("myOrders")}</h1>
      {!buyerOrgId ? (
        <div className="card text-slate-700">
          {t("noBuyScope", { org: org.name })}
        </div>
      ) : orders.length === 0 ? (
        <div className="card text-center">
          <p className="text-slate-700">{t("noOrders")}</p>
          <Link href="/shop" className="btn-primary mt-4 inline-block">{t("browseShop")}</Link>
        </div>
      ) : (
        <ul className="grid gap-3">
          {orders.map((o) => (
            <li key={o.id} className="card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link href={`/orders/${o.id}`} className="font-bold hover:text-brand">{t("orderNo", { no: o.id.slice(-8).toUpperCase() })}</Link>
                  <div className="text-xs text-slate-600">
                    {formatDate(o.createdAt, locale)} · {t("itemCount", { n: o.items.length })}
                    {team && ` · ${o.buyer.id === me.id ? t("placedByYou") : t("placedBy", { name: o.buyer.name })}`}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="badge bg-slate-100">{orderStatus(o.status, t)}</span>
                  <span className="font-black">{formatCents(o.totalCents)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
