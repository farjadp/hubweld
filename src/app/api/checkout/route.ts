import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { notifyUsers } from "@/lib/push";
import { getOrCreateCart, cartTotals } from "@/lib/cart";
import { asLocale } from "@/lib/email-templates";
import { sendOrderReceivedToBuyer, sendOrderAlertToOps, sendOrderAlertToSupplier } from "@/lib/order-emails";
import { takeStock, StockError } from "@/lib/orders";
import { createPayouts } from "@/lib/payouts";
import { actingOrg, buyProblem, memberIdsWithScope } from "@/lib/org";
import { CurrencyError, pricingFor, priceCartLines, shippingRule, toCad } from "@/lib/order-pricing";
import { FxError } from "@/lib/fx";

const schema = z.object({
  name: z.string().min(2),
  company: z.string().default(""),
  address: z.string().min(3),
  city: z.string().min(1),
  region: z.string().default(""),
  postal: z.string().default(""),
  country: z.string().default("US"),
  phone: z.string().default(""),
  notes: z.string().default(""),
  paymentMethod: z.enum(["contact", "net30"]).default("contact"),
  /** The order currency; must be enabled in /admin/settings. */
  currency: z.string().default("CAD"),
});

export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;

  const buyerOrg = await actingOrg(me);
  const denied = me.role === "ADMIN" ? null : buyProblem(buyerOrg);
  if (denied) return denied;
  const cart = await getOrCreateCart(me.id);
  if (cart.items.length === 0) return NextResponse.json({ error: "Cart is empty" }, { status: 400 });

  // Price every line in the order currency: converted lines carry the FX
  // spread, and the rates used are the ones frozen onto the order.
  let pricing;
  try {
    pricing = await pricingFor({
      orderCurrency: d.currency,
      listCurrencies: cart.items.map((i) => i.product.currency),
      supplierOrgIds: [...new Set(cart.items.map((i) => i.product.organizationId))],
    });
  } catch (e) {
    if (e instanceof CurrencyError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof FxError) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }

  // Validate stock and snapshot prices
  const items = priceCartLines(pricing, cart.items).map(({ line: i, priceCents, listCurrency, listPriceCents, listFxRateMicros }) => ({
    productId: i.productId, supplierId: i.product.supplierId, supplierOrgId: i.product.organizationId,
    name: i.product.name, priceCents, listCurrency, listPriceCents, listFxRateMicros, quantity: i.quantity, stock: i.product.stock,
  }));
  const insufficient = items.find((i) => i.quantity > i.stock);
  if (insufficient) return NextResponse.json({ error: `Insufficient stock for ${insufficient.name}` }, { status: 400 });

  // Tax is a function of the destination province, not a flat rate.
  const totals = cartTotals(items, { country: d.country, region: d.region }, shippingRule(pricing));

  // A product pulled from sale after it went into the cart must not be sold.
  const unavailable = cart.items.find((i) => i.product.status !== "ACTIVE");
  if (unavailable) return NextResponse.json({ error: `${unavailable.product.name} is no longer available` }, { status: 400 });

  let order;
  try {
    order = await prisma.$transaction(async (tx) => {
      const o = await tx.order.create({
        data: {
          buyerId: me.id,
          buyerOrgId: buyerOrg.orgId,
          // No gateway is connected, so nothing has been charged. Every order
          // starts PENDING and is settled by the team contacting the buyer.
          status: "PENDING",
          paymentMethod: d.paymentMethod,
          subtotalCents: totals.subtotalCents,
          shippingCents: totals.shippingCents,
          taxCents: totals.taxCents,
          totalCents: totals.totalCents,
          currency: pricing.orderCurrency,
          fxRateMicros: pricing.fxRateMicros,
          fxSpreadBps: pricing.spreadBps,
          totalCadCents: toCad(pricing, totals.totalCents),
          shipName: d.name, shipCompany: d.company, shipAddress: d.address,
          shipCity: d.city, shipRegion: d.region, shipPostal: d.postal,
          shipCountry: d.country, shipPhone: d.phone, notes: d.notes,
          items: {
            create: items.map((i) => ({
              productId: i.productId, supplierId: i.supplierId, supplierOrgId: i.supplierOrgId,
              nameSnapshot: i.name, priceCents: i.priceCents, quantity: i.quantity,
              listCurrency: i.listCurrency, listPriceCents: i.listPriceCents, listFxRateMicros: i.listFxRateMicros,
            })),
          },
        },
    });
    // The check above is a friendly early answer; this guarded write is what
    // actually stops two buyers taking the last unit.
    await takeStock(tx, items, { requireActive: true });
    // What HubWeld will owe each supplier once the buyer has paid. Shop
    // orders carry no commission (docs/specs/commission.md §2).
    await createPayouts(tx, o.id, {}, pricing.rates);
    // clear cart
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    return o;
    });
  } catch (e) {
    if (e instanceof StockError) {
      return NextResponse.json({ error: `Insufficient stock for ${e.productName}` }, { status: 409 });
    }
    throw e;
  }

  // Notify buyer, the team who must make the promised call, and each supplier.
  // Awaited so failures are logged in the request, but sendMailSafe never
  // throws — a mail outage must not lose a recorded order.
  const suppliers = await prisma.user.findMany({
    where: { id: { in: [...new Set(items.map((i) => i.supplierId))] } },
    select: { id: true, email: true, name: true, locale: true, supplierProfile: { select: { businessName: true } } },
  });
  // Each email goes out in its recipient's language.
  const buyer = await prisma.user.findUnique({ where: { id: me.id }, select: { locale: true } });

  const payload = {
    id: order.id,
    reference: `#${order.id.slice(-8).toUpperCase()}`,
    buyerName: d.name,
    buyerEmail: me.email as string,
    buyerLocale: asLocale(buyer?.locale),
    paymentMethod: d.paymentMethod,
    currency: pricing.orderCurrency,
    items: items.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      priceCents: i.priceCents,
      supplierId: i.supplierId,
      supplier:
        suppliers.find((s) => s.id === i.supplierId)?.supplierProfile?.businessName ??
        suppliers.find((s) => s.id === i.supplierId)?.name,
    })),
    subtotalCents: totals.subtotalCents,
    shippingCents: totals.shippingCents,
    taxCents: totals.taxCents,
    totalCents: totals.totalCents,
    ship: {
      name: d.name, company: d.company, address: d.address, city: d.city,
      region: d.region, postal: d.postal, country: d.country, phone: d.phone,
    },
    notes: d.notes,
  };

  await Promise.all([
    sendOrderReceivedToBuyer(payload),
    sendOrderAlertToOps(payload),
    ...suppliers.map((s) =>
      sendOrderAlertToSupplier(payload, {
        email: s.email,
        name: s.supplierProfile?.businessName || s.name,
        // Matched on supplierId rather than by position: the old index
        // alignment between `items` and `payload.items` was one refactor away
        // from mailing a supplier somebody else's order lines.
        items: payload.items.filter((li) => li.supplierId === s.id),
        locale: asLocale(s.locale),
      })
    ),
  ]);

  // Push to everyone who sells for each supplier organization, not only the
  // member who listed the product.
  for (const orgId of new Set(items.map((i) => i.supplierOrgId))) {
    const lines = items.filter((i) => i.supplierOrgId === orgId).length;
    const listers = items.filter((i) => i.supplierOrgId === orgId).map((i) => i.supplierId);
    const recipients = [...new Set([...listers, ...(await memberIdsWithScope(orgId, "SELL"))])];
    notifyUsers(recipients, {
      title: `New order ${payload.reference}`,
      body: `${lines} line${lines === 1 ? "" : "s"} to fulfil · ship to ${d.city}`,
      data: { type: "supplier-order", orderId: order.id },
    });
  }

  return NextResponse.json({ id: order.id });
}
