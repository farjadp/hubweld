import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { actingOrg, buyerOrgIdFor, buyProblem, memberIdsWithScope } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/push";
import { orderReference } from "@/lib/api-dto";
import { StockError } from "@/lib/orders";
import { awardInput, awardLines, awardQuote, awardScope, RequestError } from "@/lib/requests";
import { CurrencyError, pricingFor } from "@/lib/order-pricing";
import { FxError } from "@/lib/fx";
import { asCurrency } from "@/lib/currency";
import { asLocale } from "@/lib/email-templates";
import { sendOrderAlertToOps, sendOrderAlertToSupplier, sendOrderReceivedToBuyer, type OrderForEmail } from "@/lib/order-emails";

export const dynamic = "force-dynamic";

/**
 * POST — the buyer (or an admin) awards a quote. The award creates a PENDING
 * order that runs through the normal invoice, payment and payout flow.
 * Body: { quoteId, ship: {...}, paymentMethod, notes }.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = awardInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Enter the delivery details" }, { status: 400 });

  const org = await actingOrg(me);
  const denied = me.role === "ADMIN" ? null : buyProblem(org);
  if (denied) return denied;
  const actor = { id: me.id, role: me.role, buyerOrgId: buyerOrgIdFor(org) };

  if (!parsed.data.quoteId && !parsed.data.lines?.length) return NextResponse.json({ error: "Choose what to award" }, { status: 400 });

  // Rates and settings are read before the transaction: every quote currency,
  // the order currency and each supplier's payout currency must be fresh.
  const scope = await awardScope(prisma, params.id, parsed.data);
  if (!scope) return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  let pricing;
  try {
    pricing = await pricingFor({ orderCurrency: parsed.data.currency, listCurrencies: scope.currencies, supplierOrgIds: scope.supplierOrgIds });
  } catch (e) {
    if (e instanceof CurrencyError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof FxError) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }

  let result;
  try {
    result = await prisma.$transaction((tx) =>
      parsed.data.lines?.length
        ? awardLines(tx, { requestId: params.id, actor, lineIds: scope.lineIds, input: parsed.data, pricing })
        : awardQuote(tx, { requestId: params.id, actor, input: parsed.data, pricing })
    );
  } catch (e) {
    if (e instanceof RequestError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof StockError) {
      return NextResponse.json({ error: `The supplier no longer has enough stock of ${e.productName}. Ask them to revise the quote.` }, { status: 409 });
    }
    throw e;
  }

  // Same mail as a cart order: the buyer, ops (who must call and invoice) and the supplier.
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: result.orderId },
    include: {
      items: true,
      buyer: { select: { email: true, locale: true } },
    },
  });
  const suppliers = await prisma.user.findMany({
    where: { id: { in: result.winners.map((w) => w.supplierId) } },
    select: { id: true, email: true, name: true, locale: true, supplierProfile: { select: { businessName: true } } },
  });
  const nameOf = (id: string) => {
    const u = suppliers.find((x) => x.id === id);
    return u ? u.supplierProfile?.businessName || u.name : "Supplier";
  };
  const payload: OrderForEmail = {
    id: order.id,
    reference: orderReference(order.id),
    buyerName: order.shipName,
    buyerEmail: order.buyer.email,
    buyerLocale: asLocale(order.buyer.locale),
    paymentMethod: order.paymentMethod as "contact" | "net30",
    currency: asCurrency(order.currency),
    items: order.items.map((i) => ({ name: i.nameSnapshot, quantity: i.quantity, priceCents: i.priceCents, supplierId: i.supplierId, supplier: nameOf(i.supplierId) })),
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    taxCents: order.taxCents,
    totalCents: order.totalCents,
    ship: {
      name: order.shipName, company: order.shipCompany, address: order.shipAddress, city: order.shipCity,
      region: order.shipRegion, postal: order.shipPostal, country: order.shipCountry, phone: order.shipPhone,
    },
    notes: order.notes,
  };
  await Promise.all([
    sendOrderReceivedToBuyer(payload),
    sendOrderAlertToOps(payload),
    ...result.winners.map((w) => {
      const u = suppliers.find((x) => x.id === w.supplierId);
      const items = payload.items.filter((i) => i.supplierId === w.supplierId);
      return u ? sendOrderAlertToSupplier(payload, { email: u.email, name: nameOf(u.id), items, locale: asLocale(u.locale) }) : Promise.resolve();
    }),
  ]);

  for (const w of result.winners) {
    notifyUsers([w.supplierId, ...(await memberIdsWithScope(w.supplierOrgId, "SELL"))], {
      title: result.complete ? "Your quote won" : "Lines of your quote won",
      body: `${result.title} · order ${payload.reference}`,
      data: { type: "supplier-order", orderId: order.id },
    });
  }
  notifyUsers(result.losers, {
    title: result.title,
    body: "The buyer awarded this request to another supplier.",
    data: { type: "request", requestId: params.id },
  });
  return NextResponse.json({ orderId: order.id, complete: result.complete });
}
