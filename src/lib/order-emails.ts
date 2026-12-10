import { SITE_URL } from "@/lib/site";
import { formatAmount } from "@/lib/money";
import { asCurrency, type Currency } from "@/lib/currency";
import { sendMailSafe, opsAddress } from "@/lib/email";
import { layout, button, notice, itemsTable, addressBlock, escapeHtml, htmlT, type LineItem, textT } from "@/lib/email-templates";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { emailLayout, orderEmails } from "@/lib/i18n/messages/emails";

export type OrderForEmail = {
  /** The order currency; CAD when absent. */
  currency?: Currency;
  id: string;
  reference: string;
  buyerName: string;
  buyerEmail: string;
  /** The buyer's User.locale; their email is written in it. English when absent. */
  buyerLocale?: Locale;
  paymentMethod: "contact" | "net30";
  items: LineItem[];
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  ship: {
    name: string;
    company: string;
    address: string;
    city: string;
    region: string;
    postal: string;
    country: string;
    phone: string;
  };
  notes: string;
};

const P = (t: string) => `<p style="margin:0 0 14px 0;">${t}</p>`;

const cur = (o: { currency?: string }) => asCurrency(o.currency);

/** Plain-text item lines, shared by every order email. */
function itemLines(items: LineItem[], order: OrderForEmail, locale: Locale): string[] {
  const t = textT(emailLayout, locale);
  return items.map((i) => `  ${t("itemLine", { qty: i.quantity, name: i.name, amount: formatAmount(i.priceCents * i.quantity, cur(order)) })}`);
}

function addressLines(s: OrderForEmail["ship"]): string[] {
  return [
    s.name,
    s.company,
    s.address,
    [s.city, s.region].filter(Boolean).join(", ") + (s.postal ? ` ${s.postal}` : ""),
    s.country,
    s.phone,
  ];
}

/** To the buyer, in their language: the gateway is down, the order is recorded, we will call. */
export async function sendOrderReceivedToBuyer(order: OrderForEmail) {
  const locale = order.buyerLocale ?? DEFAULT_LOCALE;
  const t = textT(orderEmails, locale);
  const h = htmlT(orderEmails, locale);
  const l = textT(emailLayout, locale);
  const totals = {
    subtotalCents: order.subtotalCents,
    shippingCents: order.shippingCents,
    taxCents: order.taxCents,
    totalCents: order.totalCents,
  };
  const ref = { ref: order.reference };

  const html = layout({
    locale,
    preheader: t("buyerPreheader", ref),
    heading: t("buyerHeading", ref),
    body: `
      ${P(h("buyerThanks", { name: order.buyerName }))}
      ${notice(t("gatewayTitle"), t("gatewayBody"), locale)}
      ${P(`<strong style="color:#16181D;">${h("askedLabel")}</strong> ${
        order.paymentMethod === "net30" ? h("askedNet30") : h("askedContact")
      }.`)}
      ${itemsTable(order.items, totals, locale)}
      ${addressBlock(addressLines(order.ship), locale)}
      ${order.notes ? P(`<strong style="color:#16181D;">${h("notesLabel")}</strong> ${escapeHtml(order.notes)}`) : ""}
      ${button(`${SITE_URL}/orders/${order.id}`, t("viewOrder"), locale)}
      ${P(`<span style="font-size:13px;color:#6B7280;">${h("replyHint")}</span>`)}
    `,
  });

  // English keeps its column alignment; other scripts don't align with spaces.
  const sum = (label: string, width: number) => (locale === "en" ? label.padEnd(width) : label);
  const text = [
    t("buyerHeading", ref),
    ``,
    t("buyerThanks", { name: order.buyerName }),
    ``,
    t("gatewayTitleText"),
    t("gatewayText"),
    ``,
    order.paymentMethod === "net30" ? t("askedNet30Line") : t("askedContactLine"),
    ``,
    t("itemsText"),
    ...itemLines(order.items, order, locale),
    ``,
    `${sum(l("subtotal"), 8)} ${formatAmount(order.subtotalCents, cur(order))}`,
    `${sum(l("shipping"), 8)} ${formatAmount(order.shippingCents, cur(order))}`,
    `${sum(l("tax"), 8)} ${formatAmount(order.taxCents, cur(order))}`,
    `${sum(l("total"), 8)} ${formatAmount(order.totalCents, cur(order))} ${cur(order)}`,
    ``,
    t("shipToText", { address: addressLines(order.ship).filter(Boolean).join(", ") }),
    ``,
    t("viewOrderText", { link: `${SITE_URL}/orders/${order.id}` }),
  ].join("\n");

  await sendMailSafe({ to: order.buyerEmail, subject: t("buyerSubject", ref), html, text });
}

/** To the team, always in English: somebody has to make the promised call. */
export async function sendOrderAlertToOps(order: OrderForEmail) {
  const to = opsAddress();
  if (!to) {
    // Checkout has just promised this buyer a phone call. If nobody is
    // configured to receive the alert, that promise is already broken and the
    // order will sit untouched — so say so loudly rather than returning
    // quietly. Verified live on 20 Oct: with OPS_EMAIL unset, the buyer and
    // both suppliers were emailed and the team was not.
    console.error(
      `[email] OPS_EMAIL and EMAIL_FROM are both unset — nobody was told about order ${order.reference} ` +
        `(${order.buyerName} <${order.buyerEmail}>, ${formatAmount(order.totalCents, cur(order))}). ` +
        `The buyer was promised a follow-up call.`
    );
    return;
  }

  const html = layout({
    preheader: `${order.buyerName} placed order ${order.reference} for ${formatAmount(order.totalCents, cur(order))} — needs a follow-up call.`,
    heading: `Action: call ${order.reference}`,
    body: `
      ${notice(
        order.paymentMethod === "net30" ? "Net 30 requested — payment not collected" : "Payment not collected",
        order.paymentMethod === "net30"
          ? "The buyer asked to be invoiced on Net 30 terms. Approve the account or call them back with an alternative, then confirm the order."
          : "The buyer was told the gateway is down and that we would contact them to arrange payment. This order needs a follow-up."
      )}
      ${P(`<strong style="color:#16181D;">${escapeHtml(order.buyerName)}</strong><br>
           <a href="mailto:${escapeHtml(order.buyerEmail)}" style="color:#C22127;">${escapeHtml(order.buyerEmail)}</a>
           ${order.ship.phone ? `<br>${escapeHtml(order.ship.phone)}` : ""}`)}
      ${itemsTable(order.items, {
        subtotalCents: order.subtotalCents,
        shippingCents: order.shippingCents,
        taxCents: order.taxCents,
        totalCents: order.totalCents,
      })}
      ${addressBlock(addressLines(order.ship))}
      ${order.notes ? P(`<strong style="color:#16181D;">Buyer notes:</strong> ${escapeHtml(order.notes)}`) : ""}
      ${button(`${SITE_URL}/admin/orders`, "Open in admin")}
    `,
  });

  const text = [
    `ACTION: call ${order.reference}`,
    ``,
    order.paymentMethod === "net30"
      ? `NET 30 REQUESTED — buyer asked to be invoiced on 30-day terms.`
      : `Payment was not collected — the buyer expects a call to arrange it.`,
    ``,
    `${order.buyerName} <${order.buyerEmail}>${order.ship.phone ? ` — ${order.ship.phone}` : ""}`,
    ``,
    ...itemLines(order.items, order, "en"),
    ``,
    `Total ${formatAmount(order.totalCents, cur(order))} ${cur(order)}`,
    `Ship to: ${addressLines(order.ship).filter(Boolean).join(", ")}`,
    ``,
    `${SITE_URL}/admin/orders`,
  ].join("\n");

  await sendMailSafe({
    to,
    replyTo: order.buyerEmail,
    subject: `[Action] Order ${order.reference} — ${formatAmount(order.totalCents, cur(order))} — ${
      order.paymentMethod === "net30" ? "Net 30 requested" : "payment to arrange"
    }`,
    html,
    text,
  });
}

/** To each supplier, in the recipient's language: only their own line items. */
export async function sendOrderAlertToSupplier(
  order: OrderForEmail,
  supplier: { email: string; name: string; items: LineItem[]; locale?: Locale }
) {
  if (!supplier.email) return;
  const locale = supplier.locale ?? DEFAULT_LOCALE;
  const t = textT(orderEmails, locale);
  const h = htmlT(orderEmails, locale);
  const ref = { ref: order.reference };

  const html = layout({
    locale,
    preheader: t("supplierPreheader", { ...ref, n: supplier.items.length }),
    heading: t("supplierHeading", ref),
    body: `
      ${P(h("supplierLead", { name: supplier.name }))}
      ${notice(t("doNotShipTitle"), t("doNotShipBody"), locale)}
      ${itemsTable(supplier.items, undefined, locale)}
      ${addressBlock(addressLines(order.ship), locale)}
      ${button(`${SITE_URL}/dashboard/supplier/orders/${order.id}`, t("openOrder"), locale)}
    `,
  });

  const text = [
    t("supplierHeading", ref),
    ``,
    t("supplierLead", { name: supplier.name }),
    ``,
    t("doNotShipText"),
    ``,
    ...itemLines(supplier.items, order, locale),
    ``,
    t("shipToText", { address: addressLines(order.ship).filter(Boolean).join(", ") }),
    ``,
    `${SITE_URL}/dashboard/supplier/orders/${order.id}`,
  ].join("\n");

  await sendMailSafe({ to: supplier.email, subject: t("supplierSubject", ref), html, text });
}
