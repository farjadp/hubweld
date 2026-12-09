import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getOrCreateCart } from "@/lib/cart";
import CheckoutForm, { type CurrencyOption } from "./CheckoutForm";
import { orderCurrencies, quoteCart } from "@/lib/order-pricing";
import { actingOrg, hasScope } from "@/lib/org";
import { listAddresses } from "@/lib/org-addresses";
import { getT } from "@/lib/i18n/server";
import { cart as cartMsgs } from "@/lib/i18n/messages/cart";

export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login?callbackUrl=/checkout");
  const me = session.user;
  const t = await getT(cartMsgs);
  const cart = await getOrCreateCart(me.id);
  if (cart.items.length === 0) redirect("/cart");

  const items = cart.items.map((i) => ({
    id: i.id, name: i.product.name, priceCents: i.product.priceCents,
    quantity: i.quantity, imageUrl: i.product.imageUrl,
  }));

  // The order summary lives inside the form now: sales tax depends on the
  // destination province, so the total has to be recomputed as it is typed.
  // A server-rendered aside could only ever show a pre-address guess.
  // Buying needs the Buy permission in the acting company and, for companies
  // that joined after approval began, HubWeld's approval. The API enforces it;
  // this says why before the buyer fills in an address.
  const org = await actingOrg(me);
  const blocked =
    me.role === "ADMIN"
      ? null
      : !hasScope(org, "BUY")
        ? t("noBuyScope", { org: org.name })
        : !org.buyerApproved
          ? t("awaitingApproval")
          : null;
  if (blocked) {
    return (
      <div>
        <h1 className="mb-6 text-3xl font-black tracking-tight">{t("checkout")}</h1>
        <p role="status" className="rounded border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">{blocked}</p>
      </div>
    );
  }

  // One priced version of the cart per enabled order currency; the buyer
  // picks one (the choice is hidden while CAD is the only one).
  const addresses = (await listAddresses(org.orgId)).map((a) => ({
    id: a.id, label: a.label, name: a.name, company: a.company, address: a.address, city: a.city,
    region: a.region, postal: a.postal, country: a.country, phone: a.phone, isDefault: a.isDefault,
  }));
  const options: CurrencyOption[] = await Promise.all((await orderCurrencies()).map((c) => quoteCart(cart.items, c)));

  return (
    <div>
      <h1 className="mb-6 text-3xl font-black tracking-tight">{t("checkout")}</h1>
      <CheckoutForm defaultName={me.name ?? ""} items={items} options={options} addresses={addresses} />
    </div>
  );
}
