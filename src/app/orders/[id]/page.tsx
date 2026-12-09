import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buysFor } from "@/lib/org";
import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { formatBps } from "@/lib/commission";
import ConfirmReceiptButton from "./ConfirmReceiptButton";
import CancelOrderButton from "./CancelOrderButton";
import ConfirmDetailsForm from "./ConfirmDetailsForm";
import { getT, getLocale } from "@/lib/i18n/server";
import { orders as ordersMsgs, orderStatus, paymentMethod } from "@/lib/i18n/messages/orders";
import { common } from "@/lib/i18n/messages/common";
import { formatDate } from "@/lib/i18n/translate";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ success?: string }> }) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  const session = await getServerSession(authOptions);
  if (!session) redirect(`/login?callbackUrl=/orders/${params.id}`);
  const me = session.user;
  const locale = await getLocale();
  const t = await getT(ordersMsgs, locale);
  const tc = await getT(common, locale);
  const order = await prisma.order.findUnique({
    where: { id: params.id },
    include: {
      items: { include: { supplier: { include: { supplierProfile: true } } } },
      invoices: { where: { status: { not: "VOID" } }, include: { payments: { orderBy: { paidAt: "asc" } } } },
    },
  });
  if (!order) notFound();
  const isBuyer = await buysFor(me, order.buyerOrgId);
  if (!isBuyer && me.role !== "ADMIN") redirect("/orders");
  const invoice = order.invoices[0];
  const paidCents = invoice?.payments.reduce((a, p) => a + p.amountCents, 0) ?? 0;

  return (
    <div>
      {searchParams.success && (
        <div className="card mb-6 border-amber-500/40 bg-amber-50">
          <h2 className="font-display text-xl font-bold uppercase tracking-wide text-amber-900">{t("receivedTitle")}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-amber-900/90">
            {t("receivedBefore")} <strong>{t("receivedStrong")}</strong>{t("receivedAfter")}
          </p>
        </div>
      )}

      <Link href="/orders" className="text-sm text-slate-500 hover:text-slate-900"><span className="inline-block rtl:-scale-x-100">←</span> {t("allOrders")}</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">{t("orderNo", { no: order.id.slice(-8).toUpperCase() })}</h1>
          <p className="text-sm text-slate-600">{t("placedAt", { date: formatDate(order.createdAt, locale, { dateStyle: "medium", timeStyle: "short" }) })}</p>
        </div>
        <span className="badge bg-slate-100">{orderStatus(order.status, t)}</span>
      </div>

      {isBuyer && order.source === "AUCTION" && !order.buyerConfirmedAt && order.status === "PENDING" && (
        <ConfirmDetailsForm
          orderId={order.id}
          initial={{
            name: order.shipName, company: order.shipCompany, address: order.shipAddress === "To be confirmed" ? "" : order.shipAddress,
            city: order.shipCity, region: order.shipRegion, postal: order.shipPostal, country: order.shipCountry, phone: order.shipPhone,
          }}
        />
      )}

      <div className="mt-8 grid gap-6 md:grid-cols-[1fr_320px]">
        <ul className="grid gap-3">
          {order.items.map((it) => (
            <li key={it.id} className="card flex items-center justify-between gap-4">
              <div>
                <div className="font-bold">{it.nameSnapshot}</div>
                <div className="text-xs text-slate-600">{t("fromQty", { supplier: it.supplier.supplierProfile?.businessName || it.supplier.name, n: it.quantity })}</div>
                <div className="text-xs text-slate-500">{orderStatus(it.status, t)}</div>
              </div>
              <div className="font-black">{formatCents(it.priceCents * it.quantity)}</div>
            </li>
          ))}
        </ul>
        <aside className="card h-fit space-y-2 text-sm">
          <h3 className="mb-2 font-bold">{t("summary")}</h3>
          <Row label={tc("subtotal")} value={formatCents(order.subtotalCents)} />
          {order.buyerPremiumCents > 0 && (
            <Row label={t("buyerPremium", { rate: formatBps(order.buyerPremiumBps) })} value={formatCents(order.buyerPremiumCents)} />
          )}
          <Row label={t("shipping")} value={formatCents(order.shippingCents)} />
          <Row label={t("tax")} value={formatCents(order.taxCents)} />
          {order.source === "AUCTION" && !order.buyerConfirmedAt && order.status === "PENDING" && (
            <p className="rounded-sm bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">{t("awaitingDetails")}</p>
          )}
          <div className="my-2 h-px bg-slate-100" />
          <Row label={tc("total")} value={formatCents(order.totalCents)} bold />
          <div className="mt-4 text-xs text-slate-600">
            <div className="mb-1 font-bold text-slate-700">{t("shippingTo")}</div>
            <div>{order.shipName}{order.shipCompany ? ` · ${order.shipCompany}` : ""}</div>
            <div>{order.shipAddress}</div>
            <div>{order.shipCity}{order.shipRegion ? `, ${order.shipRegion}` : ""} {order.shipPostal}</div>
            <div>{order.shipCountry}</div>
            {order.shipPhone && <div>{order.shipPhone}</div>}
          </div>

          <div className="mt-4 text-xs text-slate-600">
            <div className="mb-1 font-bold text-slate-700">{t("payment")}</div>
            <div>
              {order.paymentMethod === "net30"
                ? t("payNet30")
                : t("payContact")}
            </div>
            {invoice && (
              <div className="mt-2 rounded-sm border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex justify-between font-semibold text-slate-900">
                  <span className="font-mono">{invoice.number}</span>
                  <span>{formatCents(invoice.amountCents)}</span>
                </div>
                <div>
                  {invoice.status === "PAID"
                    ? t("paidInFull")
                    : `${t("issued", { date: formatDate(invoice.issuedAt, locale) })}${invoice.dueAt ? ` · ${t("due", { date: formatDate(invoice.dueAt, locale) })}` : ""} · ${t("outstanding", { amount: formatCents(invoice.amountCents - paidCents) })}`}
                </div>
                {invoice.notes && <div className="mt-1">{invoice.notes}</div>}
                {invoice.payments.map((p) => (
                  <div key={p.id} className="mt-1.5 border-t border-slate-200 pt-1.5">
                    {t("receivedPayment", { amount: formatCents(p.amountCents), date: formatDate(p.paidAt, locale) })} ·{" "}
                    {p.method === "EXCHANGE" ? `${p.exchangeName}${p.exchangeBranch ? `, ${p.exchangeBranch}` : ""}` : paymentMethod(p.method, t)}
                    {p.reference && <span className="font-mono"> · {t("ref", { ref: p.reference })}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Closes the loop: suppliers ship, the buyer confirms, the order ends. */}
          {isBuyer && order.status !== "COMPLETED" && order.status !== "CANCELLED" && (
            <div className="mt-5 border-t border-slate-200 pt-4">
              {order.items.every((i) => i.status !== "PENDING") ? (
                <ConfirmReceiptButton orderId={order.id} />
              ) : (
                <p className="text-xs text-slate-500">
                  {t("receiptAfterShipping")}
                </p>
              )}
            </div>
          )}
          {/* Nothing is charged until we call, so a buyer may walk away while
              the order is still PENDING. Cancelling releases the stock. */}
          {(isBuyer || me.role === "ADMIN") &&
            order.status !== "COMPLETED" &&
            order.status !== "CANCELLED" &&
            (me.role === "ADMIN" || order.status === "PENDING") && (
              <div className="mt-3">
                <CancelOrderButton orderId={order.id} />
              </div>
            )}
          {order.status === "COMPLETED" && (
            <p className="mt-5 border-t border-slate-200 pt-4 text-xs font-semibold text-green-700">
              {t("completeNote")}
            </p>
          )}
          {order.status === "CANCELLED" && (
            <p className="mt-5 border-t border-slate-200 pt-4 text-xs font-semibold text-brand">
              {t("cancelledNote")}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-black text-base" : "text-slate-700"}`}>
      <span>{label}</span><span className="text-slate-900">{value}</span>
    </div>
  );
}
