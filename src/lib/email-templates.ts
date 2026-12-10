import { SITE_URL } from "@/lib/site";
import { formatAmount } from "@/lib/money";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/lib/i18n/config";
import { formatNumber, makeT, type Messages, type T, type Vars } from "@/lib/i18n/translate";
import { emailLayout } from "@/lib/i18n/messages/emails";

/**
 * Email templates in the "Forged Industrial · Daylight" identity.
 *
 * Built as nested tables with inline styles because that is what email
 * clients actually render — no flex, no grid, no external stylesheet. Webfonts
 * are unreliable in mail, so the condensed display voice is approximated with
 * a heavy system stack plus the wide tracking the brand uses; the weld-seam
 * rule and the red action colour carry the identity instead.
 *
 * Every helper takes an optional locale (default English). Persian output sets
 * dir="rtl" on the structural tables and cells (clients drop <style>), aligns
 * text right, mirrors the one physical padding that matters, and drops the
 * tracking and uppercase that only make sense for Latin type.
 */

const BRAND = "#C22127";
const INK = "#16181D";
const BODY = "#2C3037";
const MUTED = "#6B7280";
const LINE = "#E2E6EB";
const GROUND = "#F6F7F9";

const DISPLAY = "'Barlow Condensed','Arial Narrow',Arial,Helvetica,sans-serif";
const SANS = "Barlow,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,'SFMono-Regular',Menlo,Consolas,monospace";
/** Webfonts rarely load in mail; Tahoma is the Persian-safe fallback almost everywhere. */
const PERSIAN = "Vazirmatn,Tahoma,Arial,sans-serif";

/** Per-locale style fragments. English values reproduce the original markup exactly. */
function themeOf(locale: Locale = DEFAULT_LOCALE) {
  const rtl = locale === "fa";
  return {
    rtl,
    /** Attribute for structural tables and cells. */
    dir: rtl ? ' dir="rtl"' : "",
    /** Inline alignment for text cells. */
    align: rtl ? "text-align:right;" : "",
    /** The trailing (amount) column. */
    end: rtl ? "left" : "right",
    display: rtl ? PERSIAN : DISPLAY,
    sans: rtl ? PERSIAN : SANS,
    label: rtl ? PERSIAN : MONO,
    /** Tracking and capitals suit Latin labels only. */
    caps: (spacing: string) => (rtl ? "" : `letter-spacing:${spacing};text-transform:uppercase;`),
  };
}

/** Escapes text content only (quotes are fine outside attributes). */
function escapeText(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );
}

/** Dashed weld-seam rule, the same motif the site uses between sections. */
function seam(color = LINE): string {
  return `<tr><td style="padding:0;line-height:0;font-size:0;height:1px;background-image:repeating-linear-gradient(90deg,${color} 0 6px,transparent 6px 11px);background-color:transparent;">&nbsp;</td></tr>`;
}

export function layout(opts: { preheader: string; heading: string; body: string; locale?: Locale }): string {
  const locale = opts.locale ?? DEFAULT_LOCALE;
  const th = themeOf(locale);
  const t = makeT(emailLayout, locale);
  const brand = th.rtl ? "<bdi>HubWeld</bdi>" : "HubWeld";
  return `<!doctype html>
<html lang="${locale}"${th.dir}><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${escapeHtml(opts.heading)}</title>
</head>
<body${th.dir} style="margin:0;padding:0;background:${GROUND};color:${BODY};font-family:${th.sans};${th.rtl ? "direction:rtl;" : ""}-webkit-font-smoothing:antialiased;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"${th.dir} style="background:${GROUND};padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0"${th.dir} style="width:600px;max-width:100%;background:#FFFFFF;border:1px solid ${LINE};">

  <!-- red top edge, as on the site header -->
  <tr><td style="height:3px;line-height:0;font-size:0;background:${BRAND};">&nbsp;</td></tr>

  <!-- masthead -->
  <tr><td style="padding:26px 32px 18px 32px;">
    <table role="presentation" cellpadding="0" cellspacing="0"${th.dir}><tr>
      <td style="${th.rtl ? "padding-left" : "padding-right"}:10px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="26" style="width:26px;height:26px;background:${BRAND};">
          <tr><td align="center" style="color:#FFFFFF;font-family:${DISPLAY};font-size:17px;font-weight:700;line-height:26px;">H</td></tr>
        </table>
      </td>
      <td style="font-family:${DISPLAY};font-size:21px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${INK};">HubWeld</td>
    </tr></table>
  </td></tr>

  ${seam()}

  <!-- heading + body -->
  <tr><td${th.dir} style="padding:26px 32px 8px 32px;${th.align}">
    <h1 style="margin:0;font-family:${th.display};font-size:30px;line-height:1.1;font-weight:700;${th.caps("-.01em")}color:${INK};">${escapeHtml(opts.heading)}</h1>
  </td></tr>
  <tr><td${th.dir} style="padding:0 32px 28px 32px;font-size:15px;line-height:1.65;color:${BODY};${th.align}">
    ${opts.body}
  </td></tr>

  ${seam()}

  <!-- footer -->
  <tr><td${th.dir} style="padding:18px 32px 24px 32px;background:#F6F7F9;${th.align}">
    <p style="margin:0 0 6px 0;font-family:${th.label};font-size:11px;${th.caps(".08em")}color:${MUTED};">
      ${brand} &middot; ${escapeText(t("tagline"))}
    </p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:${MUTED};">
      <a href="${SITE_URL}/shop" style="color:${MUTED};text-decoration:underline;">${escapeText(t("shop"))}</a> &nbsp;·&nbsp;
      <a href="${SITE_URL}/jobs" style="color:${MUTED};text-decoration:underline;">${escapeText(t("jobs"))}</a> &nbsp;·&nbsp;
      <a href="${SITE_URL}/directory" style="color:${MUTED};text-decoration:underline;">${escapeText(t("welders"))}</a>
    </p>
  </td></tr>

</table>
</td></tr></table>
</body></html>`;
}

export function button(href: string, label: string, locale?: Locale): string {
  const th = themeOf(locale);
  return `<table role="presentation" cellpadding="0" cellspacing="0"${th.dir} style="margin:22px 0 6px 0;"><tr>
    <td style="background:${BRAND};">
      <a href="${href}" style="display:inline-block;padding:13px 26px;font-family:${th.display};font-size:15px;font-weight:700;${th.caps(".14em")}color:#FFFFFF;text-decoration:none;">${escapeHtml(label)}</a>
    </td>
  </tr></table>`;
}

/** Amber notice block — used for the payment-gateway message. */
export function notice(title: string, text: string, locale?: Locale): string {
  const th = themeOf(locale);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"${th.dir} style="margin:4px 0 20px 0;border:1px solid #F0C36D;background:#FEF8E7;">
    <tr><td${th.dir} style="padding:14px 16px;${th.align}">
      <p style="margin:0 0 4px 0;font-family:${th.display};font-size:16px;font-weight:700;${th.caps(".06em")}color:#8A6100;">${escapeHtml(title)}</p>
      <p style="margin:0;font-size:14px;line-height:1.6;color:#6B4E00;">${escapeHtml(text)}</p>
    </td></tr>
  </table>`;
}

export type LineItem = {
  name: string;
  quantity: number;
  priceCents: number;
  supplier?: string;
  /** Used to split an order into per-supplier emails; never rendered. */
  supplierId?: string;
};

export function itemsTable(
  items: LineItem[],
  totals?: { subtotalCents: number; shippingCents: number; taxCents: number; totalCents: number },
  locale?: Locale
): string {
  const th = themeOf(locale);
  const t = makeT(emailLayout, locale ?? DEFAULT_LOCALE);
  const rows = items
    .map(
      (i) => `<tr>
      <td${th.dir} style="padding:11px 0;border-bottom:1px solid ${LINE};font-size:14px;color:${INK};${th.align}">
        <strong style="font-weight:600;">${th.rtl ? `<bdi>${escapeHtml(i.name)}</bdi>` : escapeHtml(i.name)}</strong>
        <span style="display:block;font-family:${th.label};font-size:11px;${th.caps(".06em")}color:${MUTED};padding-top:3px;">
          ${escapeText(t("qty", { n: i.quantity }))}${i.supplier ? ` &middot; ${th.rtl ? `<bdi>${escapeHtml(i.supplier)}</bdi>` : escapeHtml(i.supplier)}` : ""}
        </span>
      </td>
      <td align="${th.end}" style="padding:11px 0;border-bottom:1px solid ${LINE};font-size:14px;font-weight:700;color:${INK};white-space:nowrap;">
        ${formatAmount(i.priceCents * i.quantity)}
      </td>
    </tr>`
    )
    .join("");

  const totalRow = (label: string, value: string, bold = false) =>
    `<tr>
      <td${th.dir} style="padding:${bold ? "11px 0 0 0" : "6px 0 0 0"};font-size:${bold ? "15px" : "13px"};color:${bold ? INK : MUTED};${bold ? "font-weight:700;" : ""}${th.align}">${escapeHtml(label)}</td>
      <td align="${th.end}" style="padding:${bold ? "11px 0 0 0" : "6px 0 0 0"};font-size:${bold ? "17px" : "13px"};color:${bold ? BRAND : BODY};font-weight:700;white-space:nowrap;">${value}</td>
    </tr>`;

  const sums = totals
    ? `<tr><td colspan="2" style="padding-top:10px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"${th.dir}>
          ${totalRow(t("subtotal"), formatAmount(totals.subtotalCents))}
          ${totalRow(t("shipping"), formatAmount(totals.shippingCents))}
          ${totalRow(t("tax"), formatAmount(totals.taxCents))}
          ${totalRow(t("totalCad"), formatAmount(totals.totalCents), true)}
        </table>
      </td></tr>`
    : "";

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"${th.dir} style="margin:6px 0 4px 0;">
    <tr><td colspan="2"${th.dir} style="padding-bottom:4px;font-family:${th.label};font-size:11px;${th.caps(".1em")}color:${MUTED};border-bottom:1px solid ${LINE};${th.align}">${escapeText(t("items"))}</td></tr>
    ${rows}
    ${sums}
  </table>`;
}

export function addressBlock(lines: string[], locale?: Locale): string {
  const th = themeOf(locale);
  const t = makeT(emailLayout, locale ?? DEFAULT_LOCALE);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"${th.dir} style="margin:20px 0 4px 0;background:${GROUND};border:1px solid ${LINE};">
    <tr><td${th.dir} style="padding:14px 16px;${th.align}">
      <p style="margin:0 0 6px 0;font-family:${th.label};font-size:11px;${th.caps(".1em")}color:${MUTED};">${escapeText(t("shipTo"))}</p>
      <p style="margin:0;font-size:14px;line-height:1.6;color:${BODY};">${lines.filter(Boolean).map(escapeHtml).join("<br>")}</p>
    </td></tr>
  </table>`;
}

/** A stored locale string, narrowed; anything unknown reads as English. */
export function asLocale(v: unknown): Locale {
  return isLocale(v) ? v : DEFAULT_LOCALE;
}

/**
 * Translate for an HTML body: the template is escaped, string variables are
 * escaped (and isolated with <bdi> in Persian, since names and titles are
 * usually Latin), numbers are written for the locale, and `html` variables are
 * inserted as given (already-built markup such as <strong>…</strong>).
 */
export function htmlT<K extends string>(messages: Messages<K>, locale: Locale) {
  const t = makeT(messages, locale);
  return (key: K, vars: Vars = {}, html: Record<string, string> = {}): string => {
    const slots: string[] = [];
    const slot = (s: string) => `\u0000${slots.push(s) - 1}\u0000`;
    const tokens: Vars = {};
    for (const [k, v] of Object.entries(vars)) tokens[k] = slot(typeof v === "number" ? formatNumber(v, locale) : isolate(escapeHtml(v), locale));
    for (const [k, v] of Object.entries(html)) tokens[k] = slot(v);
    return escapeText(t(key, tokens)).replace(/\u0000(\d+)\u0000/g, (_, i: string) => slots[Number(i)]);
  };
}

/** Wraps already-escaped Latin-prone text so it doesn't reorder Persian around it. */
export function isolate(escaped: string, locale: Locale): string {
  return locale === "fa" ? `<bdi>${escaped}</bdi>` : escaped;
}

/** `<strong>` around an escaped value, isolated in Persian. */
export function strong(value: string, locale: Locale): string {
  return `<strong>${isolate(escapeHtml(value), locale)}</strong>`;
}

export { escapeHtml };

/**
 * Plain-text translate for subjects, headings, preheaders and text bodies.
 * In Persian, string variables (order refs like "#ABCD1234", names, part
 * numbers) are wrapped in Unicode isolates (FSI…PDI) so their punctuation
 * doesn't jump to the wrong side; HTML can't be used in these places.
 */
export function textT<K extends string>(messages: Messages<K>, locale: Locale): T<K> {
  const t = makeT(messages, locale);
  if (locale !== "fa") return t;
  return (key, vars) => {
    if (!vars) return t(key);
    const wrapped: Vars = {};
    for (const [k, v] of Object.entries(vars)) wrapped[k] = typeof v === "string" ? `⁨${v}⁩` : v;
    return t(key, wrapped);
  };
}
