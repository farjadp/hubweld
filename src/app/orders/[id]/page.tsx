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
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/lib/invoices";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({ params, searchParams }: { params: { id: string }; searchParams: { success?: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect(`/login?callbackUrl=/orders/${params.id}`);
  const me = session.user as any;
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
          <h2 className="font-display text-xl font-bold uppercase tracking-wide text-amber-900">Order request received</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-amber-900/90">
            Your order is recorded and reserved, and a confirmation is on its way to your inbox.
            Card payments are temporarily unavailable while we reconnect our gateway, so
            <strong> nothing has been charged</strong> — our team will contact you shortly to confirm the
            order and arrange payment.
          </p>
        </div>
      )}

      <Link href="/orders" className="text-sm text-slate-500 hover:text-slate-900">← All orders</Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black tracking-tight">Order #{order.id.slice(-8).toUpperCase()}</h1>
          <p className="text-sm text-slate-600">Placed {new Date(order.createdAt).toLocaleString()}</p>
        </div>
        <span className="badge bg-slate-100">{order.status}</span>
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
                <div className="text-xs text-slate-600">From {it.supplier.supplierProfile?.businessName || it.supplier.name} · Qty {it.quantity}</div>
                <div className="text-xs text-slate-500">{it.status}</div>
              </div>
              <div className="font-black">{formatCents(it.priceCents * it.quantity)}</div>
            </li>
          ))}
        </ul>
        <aside className="card h-fit space-y-2 text-sm">
          <h3 className="mb-2 font-bold">Summary</h3>
          <Row label="Subtotal" value={formatCents(order.subtotalCents)} />
          {order.buyerPremiumCents > 0 && (
            <Row label={`Buyer's premium (${formatBps(order.buyerPremiumBps)})`} value={formatCents(order.buyerPremiumCents)} />
          )}
          <Row label="Shipping" value={formatCents(order.shippingCents)} />
          <Row label="Tax" value={formatCents(order.taxCents)} />
          {order.source === "AUCTION" && !order.buyerConfirmedAt && order.status === "PENDING" && (
            <p className="rounded-sm bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900">Awaiting buyer details</p>
          )}
          <div className="my-2 h-px bg-slate-100" />
          <Row label="Total" value={formatCents(order.totalCents)} bold />
          <div className="mt-4 text-xs text-slate-600">
            <div className="mb-1 font-bold text-slate-700">Shipping to</div>
            <div>{order.shipName}{order.shipCompany ? ` · ${order.shipCompany}` : ""}</div>
            <div>{order.shipAddress}</div>
            <div>{order.shipCity}{order.shipRegion ? `, ${order.shipRegion}` : ""} {order.shipPostal}</div>
            <div>{order.shipCountry}</div>
            {order.shipPhone && <div>{order.shipPhone}</div>}
          </div>

          <div className="mt-4 text-xs text-slate-600">
            <div className="mb-1 font-bold text-slate-700">Payment</div>
            <div>
              {order.paymentMethod === "net30"
                ? "Net 30 invoice requested (subject to account approval)"
                : "We contact you to arrange payment"}
            </div>
            {invoice && (
              <div className="mt-2 rounded-sm border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex justify-between font-semibold text-slate-900">
                  <span className="font-mono">{invoice.number}</span>
                  <span>{formatCents(invoice.amountCents)}</span>
                </div>
                <div>
                  {invoice.status === "PAID"
                    ? "Paid in full"
                    : `Issued ${invoice.issuedAt.toLocaleDateString("en-CA")}${invoice.dueAt ? ` · due ${invoice.dueAt.toLocaleDateString("en-CA")}` : ""} · ${formatCents(invoice.amountCents - paidCents)} outstanding`}
                </div>
                {invoice.notes && <div className="mt-1">{invoice.notes}</div>}
                {invoice.payments.map((p) => (
                  <div key={p.id} className="mt-1.5 border-t border-slate-200 pt-1.5">
                    Received {formatCents(p.amountCents)} on {p.paidAt.toLocaleDateString("en-CA")} ·{" "}
                    {p.method === "EXCHANGE" ? `${p.exchangeName}${p.exchangeBranch ? `, ${p.exchangeBranch}` : ""}` : PAYMENT_METHOD_LABEL[p.method as PaymentMethod] ?? p.method}
                    {p.reference && <span className="font-mono"> · ref {p.reference}</span>}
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
                  You can confirm receipt once every supplier has shipped their items.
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
              ✓ Receipt confirmed — this order is complete.
            </p>
          )}
          {order.status === "CANCELLED" && (
            <p className="mt-5 border-t border-slate-200 pt-4 text-xs font-semibold text-brand">
              This order was cancelled and the reserved stock was released.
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
