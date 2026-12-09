import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalisePart } from "@/lib/parts";
import { memberIdsWithScope } from "@/lib/org";
import { notifyUsers } from "@/lib/push";
import { sendMailSafe } from "@/lib/email";
import { asLocale, button, htmlT, layout, strong, textT } from "@/lib/email-templates";
import type { Locale } from "@/lib/i18n/config";
import { formatDate } from "@/lib/i18n/translate";
import { sourcingEmails } from "@/lib/i18n/messages/emails";
import { SITE_URL } from "@/lib/site";
import { ANONYMISE_SUPPLIERS, RequestError, type RequestInput } from "@/lib/requests";

/**
 * Sourcing v2.1 (docs/specs/sourcing-v2.md §3, §5, §6): numbers, invited
 * requests and the product-page and cart entry points. Server only.
 */

type Tx = Prisma.TransactionClient;

/** RQ-2026-0001: a per-year counter, taken inside the creating transaction. */
export async function nextRequestNumber(tx: Tx, now: Date = new Date()): Promise<string> {
  const year = now.getUTCFullYear();
  const key = `RQ-${year}`;
  const row = await tx.sequence.upsert({ where: { key }, create: { key, value: 1 }, update: { value: { increment: 1 } } });
  return `RQ-${year}-${String(row.value).padStart(4, "0")}`;
}

/**
 * Check the organizations a buyer invites: approved supplier organizations,
 * never the buyer's own. Returns them de-duplicated, or throws a 400.
 */
export async function checkInvites(tx: Tx, orgIds: string[], buyerOrgId: string): Promise<string[]> {
  const ids = [...new Set(orgIds)];
  if (ids.includes(buyerOrgId)) throw new RequestError(400, "You cannot invite your own company.");
  if (ids.length === 0) return ids;
  const found = await tx.organization.findMany({
    where: { id: { in: ids }, isSupplier: true, supplierApprovedAt: { not: null } },
    select: { id: true },
  });
  if (found.length !== ids.length) throw new RequestError(400, "Only verified suppliers can be invited.");
  return ids;
}

type NewRequest = Omit<RequestInput, "invites" | "openToAllAfter" | "visibility" | "items"> & {
  items: Array<RequestInput["items"][number]>;
};

/**
 * Create a request from any entry point. Lines linked to a product must point
 * at an ACTIVE listing; their part key is taken from the line's part number,
 * or the product's when the line has none.
 */
export async function createSourcingRequest(
  tx: Tx,
  args: {
    buyerId: string;
    buyerOrgId: string;
    data: NewRequest;
    visibility: "OPEN" | "INVITED";
    invites: string[];
    openToAllAfter: Date | null;
    origin: "FORM" | "PRODUCT" | "CART" | "BOM";
    now?: Date;
  }
) {
  const { data } = args;
  const invites = await checkInvites(tx, args.invites, args.buyerOrgId);
  if (args.visibility === "INVITED" && invites.length === 0) throw new RequestError(400, "Invite at least one supplier.");

  const productIds = [...new Set(data.items.map((i) => i.productId).filter((id): id is string => !!id))];
  const products = new Map(
    (
      await tx.product.findMany({
        where: { id: { in: productIds }, status: "ACTIVE" },
        select: { id: true, partKey: true },
      })
    ).map((p) => [p.id, p])
  );
  if (products.size !== productIds.length) throw new RequestError(400, "One of the products is no longer listed.");

  return tx.request.create({
    data: {
      number: await nextRequestNumber(tx, args.now),
      buyerId: args.buyerId,
      buyerOrgId: args.buyerOrgId,
      visibility: args.visibility,
      openToAllAfter: args.visibility === "INVITED" ? args.openToAllAfter : null,
      origin: args.origin,
      title: data.title,
      description: data.description,
      neededBy: data.neededBy ?? null,
      shipCity: data.shipCity,
      shipRegion: data.shipRegion,
      shipCountry: data.shipCountry,
      targetPriceDollars: data.targetPriceDollars ?? null,
      targetPricePublic: data.targetPricePublic,
      acceptSubstitute: data.acceptSubstitute,
      incoterm: data.incoterm,
      photosJson: JSON.stringify(data.photos),
      closesAt: data.closesAt,
      items: {
        create: data.items.map((i, n) => ({
          description: i.description,
          brand: i.brand,
          partNumber: i.partNumber,
          quantity: i.quantity,
          conditions: i.conditions,
          sortOrder: n,
          productId: i.productId ?? null,
          partKey: normalisePart(i.partNumber) || (i.productId ? products.get(i.productId)?.partKey ?? "" : ""),
        })),
      },
      invites: { create: invites.map((supplierOrgId) => ({ supplierOrgId })) },
    },
    select: { id: true, number: true, title: true, closesAt: true },
  });
}

/** An invited supplier opened the request: INVITED → VIEWED, once. */
export async function markInviteViewed(requestId: string, supplierOrgId: string | null): Promise<void> {
  if (!supplierOrgId) return;
  await prisma.requestInvite.updateMany({ where: { requestId, supplierOrgId, status: "INVITED" }, data: { status: "VIEWED" } });
}

/** Tell every seller of each invited organization: push, and an email with the link. */
export async function notifyInvited(request: { id: string; number: string | null; title: string; closesAt: Date }, orgIds: string[]): Promise<void> {
  if (orgIds.length === 0) return;
  const sellers = [...new Set((await Promise.all(orgIds.map((o) => memberIdsWithScope(o, "SELL")))).flat())];
  if (sellers.length === 0) return;
  const label = request.number ?? request.title;
  notifyUsers(sellers, {
    title: `You're invited to quote on ${label}`,
    body: request.title,
    data: { type: "request", requestId: request.id },
  });
  const users = await prisma.user.findMany({ where: { id: { in: sellers } }, select: { email: true, locale: true } });
  const link = `${SITE_URL}/requests/${request.id}`;
  // Built once per language, then sent to each seller separately (addresses stay private).
  const byLocale = new Map<Locale, { subject: string; html: string; text: string }>();
  const render = (locale: Locale) => {
    const cached = byLocale.get(locale);
    if (cached) return cached;
    const t = textT(sourcingEmails, locale);
    const h = htmlT(sourcingEmails, locale);
    const closes = formatDate(request.closesAt, locale, { month: "long", day: "numeric" });
    const mail = {
      subject: t("inviteSubject", { label }),
      html: layout({
        locale,
        preheader: request.title,
        heading: t("inviteHeading"),
        body: `<p style="margin:0 0 12px 0;">${h("inviteLead", { label }, { title: strong(request.title, locale) })}</p>
            <p style="margin:0;">${h("inviteCloses", { date: closes })}</p>
            ${button(link, t("openRequest"), locale)}`,
      }),
      text: `${t("inviteLead", { title: request.title, label })} ${t("inviteClosesShort", { date: closes })}\n\n${link}`,
    };
    byLocale.set(locale, mail);
    return mail;
  };
  await Promise.all(users.map((u) => sendMailSafe({ to: u.email, ...render(asLocale(u.locale)) })));
}

/** The request condition a listing's condition falls under. */
export function requestConditionFor(productCondition: string): "NEW" | "REFURBISHED" | "USED" {
  if (productCondition.startsWith("NEW")) return "NEW";
  if (productCondition === "REFURBISHED") return "REFURBISHED";
  return "USED";
}

/** One request line asking about a listed product. */
export function productLine(
  p: { id: string; name: string; brand: string; partNumber: string; condition: string },
  quantity: number
) {
  return {
    description: p.name.slice(0, 300),
    brand: p.brand.slice(0, 120),
    partNumber: p.partNumber.slice(0, 120),
    quantity,
    conditions: requestConditionFor(p.condition),
    productId: p.id,
  };
}

// ─── BOM matching (sourcing-v2 §4) ──────────────────────────────────────

export type BomMatch = {
  productId: string;
  slug: string;
  name: string;
  orgId: string;
  /** "Supplier A" while ANONYMISE_SUPPLIERS is on, else the business name. */
  supplier: string;
  verified: boolean;
  condition: string;
  stock: number;
  priceCents: number;
  currency: string;
  leadTimeDays: number;
};

/**
 * Listed products for each part key: ACTIVE, from approved supplier
 * organizations, never the buyer's own, minus anyone blocked either way.
 * Matches on the main part number and the alternatives, exact keys only.
 * Each key's matches come cheapest-in-stock first.
 */
export async function matchPartKeys(
  keys: string[],
  viewer: { userId: string; orgId: string | null; hiddenUserIds: string[] }
): Promise<Record<string, BomMatch[]>> {
  const wanted = [...new Set(keys.filter((k) => k.length >= 2))];
  const out: Record<string, BomMatch[]> = Object.fromEntries(wanted.map((k) => [k, []]));
  if (wanted.length === 0) return out;
  const rows = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
      organization: { isSupplier: true, supplierApprovedAt: { not: null } },
      ...(viewer.orgId ? { NOT: { organizationId: viewer.orgId } } : {}),
      supplierId: { notIn: [viewer.userId, ...viewer.hiddenUserIds] },
      OR: [{ partKey: { in: wanted } }, ...wanted.map((k) => ({ altPartKeys: { contains: `,${k},` } }))],
    },
    select: {
      id: true, slug: true, name: true, organizationId: true, condition: true, stock: true, priceCents: true, currency: true,
      leadTimeDays: true, partKey: true, altPartKeys: true,
      organization: { select: { name: true, supplierApprovedAt: true } },
    },
    take: 2000,
  });
  const labels = new Map<string, string>();
  const label = (orgId: string, name: string) => {
    if (!ANONYMISE_SUPPLIERS) return name;
    if (!labels.has(orgId)) {
      const i = labels.size;
      labels.set(orgId, `Supplier ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ""}`);
    }
    return labels.get(orgId)!;
  };
  for (const p of rows) {
    const hit = wanted.filter((k) => p.partKey === k || p.altPartKeys.includes(`,${k},`));
    for (const k of hit) {
      out[k].push({
        productId: p.id, slug: p.slug, name: p.name, orgId: p.organizationId, supplier: label(p.organizationId, p.organization.name),
        verified: !!p.organization.supplierApprovedAt, condition: p.condition, stock: p.stock, priceCents: p.priceCents,
        currency: p.currency, leadTimeDays: p.leadTimeDays,
      });
    }
  }
  for (const k of wanted) out[k].sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.priceCents - b.priceCents);
  return out;
}
