import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getOrCreateCart, cartTotals } from "@/lib/cart";
import { formatAmount } from "@/lib/money";
import { orderCurrencies, quoteCart } from "@/lib/order-pricing";
import Link from "next/link";
import CartItems from "./CartItems";
import AskForQuotes from "./AskForQuotes";
import { actingOrg, hasScope } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { getLocale, getT } from "@/lib/i18n/server";
import { localizeError } from "@/lib/i18n/errors";
import { cart as cartMsgs } from "@/lib/i18n/messages/cart";
import { common } from "@/lib/i18n/messages/common";

export const dynamic = "force-dynamic";

export default async function CartPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/cart");
  const me = session.user;
  const t = await getT(cartMsgs);
  const tc = await getT(common);
  const cart = await getOrCreateCart(me.id);

  // Priced in the first enabled order currency (CAD), conversions included.
  const quote = cart.items.length ? await quoteCart(cart.items, (await orderCurrencies())[0]) : null;
  const currency = quote?.currency ?? "CAD";
  const items = cart.items.map((i) => {
    const line = quote?.ok ? quote.lines.find((l) => l.id === i.id) : undefined;
    return {
      id: i.id, productId: i.productId, slug: i.product.slug, name: i.product.name,
      imageUrl: i.product.imageUrl, priceCents: line?.priceCents ?? i.product.priceCents, quantity: i.quantity,
      stock: i.product.stock, converted: line?.converted ?? false,
    };
  });
  const totals = cartTotals(items, {}, quote?.ok ? quote.shipping : undefined);
  const formatCents = (c: number) => formatAmount(c, currency);
  // Asking for quotes needs the Buy permission; own listings are left out by the API.
  const org = me.role === "WELDER" ? null : await actingOrg(me);
  const sellers = new Set(cart.items.filter((i) => i.product.status === "ACTIVE" && i.product.organizationId !== org?.orgId).map((i) => i.product.organizationId));
  const canAsk = !!org && hasScope(org, "BUY") && sellers.size > 0;
  const myCity = canAsk ? (await prisma.user.findUnique({ where: { id: me.id }, select: { city: true } }))?.city ?? "" : "";

  return (
    <div>
      <h1 className="mb-6 text-3xl font-black tracking-tight">{t("yourCart")}</h1>
      {items.length === 0 ? (
        <div className="card text-center">
          <p className="text-slate-700">{t("empty")}</p>
          <Link href="/shop" className="btn-primary mt-4 inline-block">{t("browseShop")}</Link>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[1fr_320px]">
          <CartItems initial={items} currency={currency} />
          <aside className="card h-fit sticky top-24">
            <h3 className="mb-3 font-bold">{t("orderSummary")}</h3>
            {quote && !quote.ok && <p role="alert" className="mb-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{localizeError(quote.error, await getLocale())}</p>}
            <Row label={tc("subtotal")} value={formatCents(totals.subtotalCents)} />
            <Row label={totals.shippingCents === 0 ? t("shippingFree") : t("shippingEst")} value={formatCents(totals.shippingCents)} />
            {/* No shipping address yet, so there is no province to tax against. */}
            <Row label={t("tax")} value={t("taxAtCheckout")} />
            <div className="my-3 h-px bg-slate-100" />
            <Row label={t("totalBeforeTax")} value={formatCents(totals.totalCents)} bold />
            <Link href="/checkout" className="btn-primary mt-4 block text-center">{t("proceed")}</Link>
            {canAsk && <AskForQuotes sellerCount={sellers.size} defaultCity={myCity} />}
            <Link href="/shop" className="btn-secondary mt-2 block text-center">{t("continueShopping")}</Link>
            <p className="mt-3 text-xs text-slate-500">{t("net30Hint")}</p>
          </aside>
        </div>
      )}
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between py-1 text-sm ${bold ? "font-black text-base" : "text-slate-700"}`}>
      <span>{label}</span><span className="text-slate-900">{value}</span>
    </div>
  );
}
