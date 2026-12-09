import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { takeStock } from "@/lib/orders";
import { createPayouts } from "@/lib/payouts";
import { CAD_ONLY, lineFields, toCad, unitPrice, type OrderPricing } from "@/lib/order-money";
import { CURRENCIES } from "@/lib/currency";
import { feeRates, payoutAmounts } from "@/lib/commission";
import { taxQuoteFor } from "@/lib/totals";

/**
 * Request Board rules: a buyer posts what it needs, approved suppliers quote,
 * the buyer awards one quote and the award becomes a normal Order.
 * See docs/specs/request-board.md. Every route and page goes through here so
 * the rules — and above all who may see what — live in one place.
 */

type Tx = Prisma.TransactionClient;

export const REQUEST_STATUSES = ["OPEN", "CLOSED", "AWARDED", "CANCELLED"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const QUOTE_STATUSES = ["SUBMITTED", "WITHDRAWN", "ACCEPTED", "REJECTED"] as const;
export const CONDITIONS = ["NEW", "REFURBISHED", "USED"] as const;
export type Condition = (typeof CONDITIONS)[number];
export const INCOTERMS = ["ANY", "EXW", "FCA", "DAP", "DDP"] as const;

export const VISIBILITIES = ["OPEN", "INVITED"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const ORIGINS = ["FORM", "PRODUCT", "CART", "BOM"] as const;
export const INVITE_STATUSES = ["INVITED", "VIEWED", "QUOTED", "DECLINED"] as const;
export const DECLINE_REASONS = ["NO_STOCK", "PRICE", "LEAD_TIME", "NOT_OUR_LINE", "OTHER"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];
export const DECLINE_REASON_LABEL: Record<DeclineReason, string> = {
  NO_STOCK: "No stock",
  PRICE: "Can't meet the price",
  LEAD_TIME: "Can't meet the date",
  NOT_OUR_LINE: "Not a product we carry",
  OTHER: "Other",
};
export const INVITE_STATUS_LABEL: Record<(typeof INVITE_STATUSES)[number], string> = {
  INVITED: "Not viewed yet",
  VIEWED: "Viewed",
  QUOTED: "Quoted",
  DECLINED: "Declined",
};
/** At most this many organizations on one invited request. */
export const MAX_INVITES = 20;

export const CONDITION_LABEL: Record<Condition, string> = { NEW: "New", REFURBISHED: "Refurbished", USED: "Used" };
export const INCOTERM_LABEL: Record<(typeof INCOTERMS)[number], string> = {
  ANY: "Any terms",
  EXW: "EXW — buyer collects",
  FCA: "FCA — handed to buyer's carrier",
  DAP: "DAP — delivered, buyer pays duties",
  DDP: "DDP — delivered, duties paid",
};

const DAY_MS = 86_400_000;
export const MIN_OPEN_HOURS = 24;
export const MAX_OPEN_DAYS = 30;
export const MAX_EXTENSION_DAYS = 14;
/** A CLOSED request with no award is cancelled after this many days. */
export const AWARD_WINDOW_DAYS = 14;
/** A quote must stay valid at least this long after the request closes. */
export const QUOTE_VALID_AFTER_CLOSE_DAYS = 7;
export const MAX_ITEMS = 50;
export const MAX_PHOTOS = 6;

/**
 * Hide supplier names from the buyer until the award, showing "Supplier A, B…"
 * with their verified badge and order count instead. Names in the comparison
 * invite "call me and skip the fee". Open question for Farjad
 * (request-board.md §13 q3); flip this to show names.
 */
export const ANONYMISE_SUPPLIERS = true;

// ─── Status ─────────────────────────────────────────────────────────────

/**
 * The status a request really has right now. Nothing runs at the closing
 * moment, so a stored OPEN past its close is CLOSED, and a CLOSED past the
 * award window is CANCELLED. The cron persists this; reads never wait for it.
 */
export function effectiveStatus(r: { status: string; closesAt: Date }, now: Date = new Date()): RequestStatus {
  const status = r.status as RequestStatus;
  if (status === "AWARDED" || status === "CANCELLED") return status;
  if (now.getTime() < r.closesAt.getTime()) return status; // OPEN (or a CLOSED that was re-opened by an extension)
  if (now.getTime() >= r.closesAt.getTime() + AWARD_WINDOW_DAYS * DAY_MS) return "CANCELLED";
  return "CLOSED";
}

export function canQuote(r: { status: string; closesAt: Date }, now: Date = new Date()): boolean {
  return effectiveStatus(r, now) === "OPEN";
}

export function canAward(r: { status: string; closesAt: Date }, now: Date = new Date()): boolean {
  const s = effectiveStatus(r, now);
  return s === "OPEN" || s === "CLOSED";
}

/** Full edits only before anyone has quoted; afterwards only extend or cancel. */
export function canEdit(r: { status: string; closesAt: Date }, quoteCount: number, now: Date = new Date()): boolean {
  return effectiveStatus(r, now) === "OPEN" && quoteCount === 0;
}

/**
 * Is the request on the open board? OPEN requests always are; an INVITED one
 * joins the board at openToAllAfter, if the buyer set one.
 */
export function openToAll(r: { visibility: string; openToAllAfter: Date | null }, now: Date = new Date()): boolean {
  return r.visibility !== "INVITED" || (!!r.openToAllAfter && r.openToAllAfter.getTime() <= now.getTime());
}

/**
 * The Prisma filter for "requests this supplier organization may see on the
 * board": open to all, or it was invited. Combine with AND, never spread,
 * so it does not collide with a search OR.
 */
export function visibleToSupplier(orgId: string, now: Date = new Date()) {
  return {
    OR: [
      { visibility: "OPEN" },
      { openToAllAfter: { lte: now } },
      { invites: { some: { supplierOrgId: orgId } } },
    ],
  };
}

// ─── Who may do what ────────────────────────────────────────────────────

/**
 * Who is looking. `sellerOrgId` is the acting organization when it may sell
 * (a supplier organization and a member with SELL), else null: quotes belong
 * to the organization, so every seller on the team sees and revises the same one.
 * `buyerOrgId` is the acting organization when the member holds BUY: requests
 * belong to the buying organization, so its buyers share them.
 */
export type Viewer = { id: string; role: string; sellerOrgId: string | null; buyerOrgId: string | null } | null;

/** The viewer for a signed-in user acting for an organization. */
export function viewerFor(
  me: { id: string; role: string },
  org: { orgId: string; isSupplier: boolean; scopes: Set<string> }
): NonNullable<Viewer> {
  return {
    id: me.id,
    role: me.role,
    sellerOrgId: org.isSupplier && org.scopes.has("SELL") ? org.orgId : null,
    buyerOrgId: org.scopes.has("BUY") ? org.orgId : null,
  };
}

export function canPostRequest(role: string): boolean {
  return role === "CUSTOMER" || role === "SUPPLIER" || role === "ADMIN";
}

/** Approval is enforced here, not just shown as a badge. */
export function supplierMayQuote(org: { isSupplier: boolean; supplierApproved: boolean; scopes: Set<string> }): boolean {
  return org.isSupplier && org.supplierApproved && org.scopes.has("SELL");
}

// ─── Input ──────────────────────────────────────────────────────────────

/** Uploaded images only: what /api/profile/upload hands back. Never an outside URL. */
const uploadUrl = z.string().regex(/^\/(uploads|api\/files)\/[\w.-]+$/, "Photos must be uploaded through HubWeld");

const conditionsCsv = z
  .array(z.enum(CONDITIONS))
  .min(1, "Pick at least one accepted condition")
  .transform((a) => [...new Set(a)].join(","));

export const itemInput = z.object({
  description: z.string().trim().min(2, "Describe each item").max(300),
  brand: z.string().trim().max(120).default(""),
  partNumber: z.string().trim().max(120).default(""),
  quantity: z.number().int().min(1).max(1_000_000),
  conditions: conditionsCsv.default(["NEW"]),
  /** A listed product this line asks about; checked by the server. */
  productId: z.string().min(1).nullable().optional(),
});

export const requestInput = z.object({
  title: z.string().trim().min(4, "Give the request a title").max(160),
  description: z.string().trim().max(5000).default(""),
  neededBy: z.coerce.date().nullable().optional(),
  shipCity: z.string().trim().min(1, "Where does it ship to?").max(120),
  shipRegion: z.string().trim().max(60).default(""),
  shipCountry: z.string().trim().min(2).max(60).default("CA"),
  targetPriceDollars: z.number().int().positive().max(100_000_000).nullable().optional(),
  targetPricePublic: z.boolean().default(false),
  acceptSubstitute: z.boolean().default(true),
  incoterm: z.enum(INCOTERMS).default("ANY"),
  photos: z.array(uploadUrl).max(MAX_PHOTOS).default([]),
  closesAt: z.coerce.date(),
  items: z.array(itemInput).min(1, "Add at least one item").max(MAX_ITEMS),
  /** OPEN: every approved supplier. INVITED: only `invites`, until `openToAllAfter`. */
  visibility: z.enum(VISIBILITIES).default("OPEN"),
  /** Supplier organization ids. */
  invites: z.array(z.string().min(1)).max(MAX_INVITES).default([]),
  /** When an INVITED request joins the open board; null or absent keeps it invited only. */
  openToAllAfter: z.coerce.date().nullable().optional(),
});
export type RequestInput = z.infer<typeof requestInput>;

/** Rules on visibility and invites that zod cannot express alone. null if fine. */
export function visibilityProblem(d: { visibility: string; invites: string[]; openToAllAfter?: Date | null; closesAt: Date }): string | null {
  if (d.visibility === "INVITED" && d.invites.length === 0) return "Invite at least one supplier, or post the request to everyone.";
  if (d.visibility === "OPEN" && d.invites.length > 0) return "Invites only apply to an invited request.";
  if (d.openToAllAfter && d.openToAllAfter.getTime() >= d.closesAt.getTime()) return "Open the request to everyone before it closes.";
  return null;
}

export const declineInput = z.object({
  reason: z.enum(DECLINE_REASONS),
  note: z.string().trim().max(500).default(""),
});

/** Quote-from-a-product-page form. */
export const productQuoteInput = z.object({
  quantity: z.number().int().min(1).max(1_000_000),
  neededBy: z.coerce.date().nullable().optional(),
  note: z.string().trim().max(2000).default(""),
  shipCity: z.string().trim().min(1, "Where does it ship to?").max(120),
  shipRegion: z.string().trim().max(60).default(""),
  shipCountry: z.string().trim().min(2).max(60).default("CA"),
  /** Hours after which other suppliers may quote too; null keeps it with this seller. */
  openToAllAfterHours: z.number().int().min(0).max(24 * 14).nullable().default(null),
});

/** Cart → "Ask for quotes instead". */
export const cartQuoteInput = productQuoteInput.omit({ quantity: true });

/** Default time a product or cart request stays open. */
export const QUICK_REQUEST_DAYS = 3;

/** null if fine, otherwise the message to show. */
export function closingTimeProblem(closesAt: Date, now: Date = new Date()): string | null {
  const ms = closesAt.getTime() - now.getTime();
  if (ms < MIN_OPEN_HOURS * 3_600_000) return `Leave suppliers at least ${MIN_OPEN_HOURS} hours to quote.`;
  if (ms > MAX_OPEN_DAYS * DAY_MS) return `A request can stay open for at most ${MAX_OPEN_DAYS} days.`;
  return null;
}

export const quoteLineInput = z.object({
  requestItemId: z.string().min(1),
  quantity: z.number().int().min(1),
  unitPriceCents: z.number().int().min(1).max(1_000_000_000),
  condition: z.enum(CONDITIONS).default("NEW"),
  brand: z.string().trim().max(120).default(""),
  partNumber: z.string().trim().max(120).default(""),
  isSubstitute: z.boolean().default(false),
  productId: z.string().min(1).nullable().optional(),
});

export const quoteInput = z.object({
  /** The quote currency; the organization's default currency when absent. */
  currency: z.enum(CURRENCIES).optional(),
  shippingCents: z.number().int().min(0).max(100_000_000).default(0),
  leadTimeDays: z.number().int().min(0).max(365),
  validUntil: z.coerce.date(),
  note: z.string().trim().max(2000).default(""),
  // Total is never accepted from the client; any field named so is ignored.
  // Up to the largest request (a BOM may carry 200 lines); quoteProblem checks each line belongs.
  lines: z.array(quoteLineInput).min(1, "Price at least one item").max(200),
});
export type QuoteInput = z.infer<typeof quoteInput>;

export const shipInput = z.object({
  name: z.string().trim().min(2).max(120),
  company: z.string().trim().max(160).default(""),
  address: z.string().trim().min(3).max(300),
  city: z.string().trim().min(1).max(120),
  region: z.string().trim().max(60).default(""),
  postal: z.string().trim().max(20).default(""),
  country: z.string().trim().min(2).max(60).default("CA"),
  phone: z.string().trim().max(40).default(""),
});

export const awardInput = z.object({
  quoteId: z.string().min(1),
  ship: shipInput,
  paymentMethod: z.enum(["contact", "net30"]).default("contact"),
  notes: z.string().trim().max(2000).default(""),
  /** The order currency; must be enabled in /admin/settings. */
  currency: z.string().default("CAD"),
});
export type AwardInput = z.infer<typeof awardInput>;

export function quoteSubtotal(lines: Array<{ quantity: number; unitPriceCents: number }>): number {
  return lines.reduce((a, l) => a + l.quantity * l.unitPriceCents, 0);
}

type ItemForCheck = { id: string; quantity: number; conditions: string };

/**
 * Check a quote against the request it answers. Returns the first problem in
 * words the supplier can act on, or null.
 */
export function quoteProblem(
  request: { acceptSubstitute: boolean; closesAt: Date; items: ItemForCheck[] },
  q: QuoteInput,
  ownProductIds: Set<string>
): string | null {
  const items = new Map(request.items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  for (const l of q.lines) {
    const item = items.get(l.requestItemId);
    if (!item) return "One of the lines does not belong to this request.";
    if (seen.has(l.requestItemId)) return "Each item can be priced once.";
    seen.add(l.requestItemId);
    if (l.quantity > item.quantity) return `You offered more than the ${item.quantity} asked for.`;
    if (!item.conditions.split(",").includes(l.condition)) return `The buyer does not accept ${l.condition.toLowerCase()} for one of the items.`;
    if (l.isSubstitute && !request.acceptSubstitute) return "The buyer asked for the exact parts, without substitutes.";
    if (l.productId && !ownProductIds.has(l.productId)) return "A linked product must be one of your own listings.";
  }
  const minValid = request.closesAt.getTime() + QUOTE_VALID_AFTER_CLOSE_DAYS * DAY_MS;
  if (q.validUntil.getTime() < minValid) {
    return `Keep the quote valid until at least ${new Date(minValid).toLocaleDateString("en-CA")}, a week after the request closes, so the buyer has time to decide.`;
  }
  return null;
}

// ─── Award ──────────────────────────────────────────────────────────────

export class RequestError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "RequestError";
  }
}

export type AwardResult = {
  orderId: string;
  supplierId: string;
  supplierOrgId: string;
  losers: string[];
  title: string;
};

/**
 * Award a quote: one transaction that cannot be raced.
 *
 * The first write is a conditional update that only matches an awardable
 * request; a second concurrent award matches nothing and gets a 409. (The
 * job-bid accept route checks first and writes later, which is the race this
 * avoids.) The order then goes through the same invoice, payment and payout
 * flow as a cart order.
 */
export async function awardQuote(
  tx: Tx,
  args: { requestId: string; actor: { id: string; role: string; buyerOrgId: string | null }; input: AwardInput; now?: Date; pricing?: OrderPricing }
): Promise<AwardResult> {
  const pricing = args.pricing ?? CAD_ONLY;
  const now = args.now ?? new Date();
  const { input } = args;
  const request = await tx.request.findUnique({ where: { id: args.requestId }, select: { id: true, buyerId: true, buyerOrgId: true, title: true, status: true, closesAt: true } });
  const owns = !!args.actor.buyerOrgId && request?.buyerOrgId === args.actor.buyerOrgId;
  if (!request || (!owns && args.actor.role !== "ADMIN")) throw new RequestError(404, "Request not found");
  if (!canAward(request, now)) throw new RequestError(409, "This request can no longer be awarded.");

  const { count } = await tx.request.updateMany({
    where: { id: request.id, status: { in: ["OPEN", "CLOSED"] }, awardedQuoteId: null },
    data: { status: "AWARDED", awardedQuoteId: input.quoteId },
  });
  if (count === 0) throw new RequestError(409, "This request was already awarded or closed.");

  const quote = await tx.quote.findUnique({
    where: { id: input.quoteId },
    include: { lines: { include: { requestItem: true } } },
  });
  if (!quote || quote.requestId !== request.id) throw new RequestError(404, "Quote not found");
  if (quote.status !== "SUBMITTED") throw new RequestError(409, "That quote was withdrawn.");
  if (quote.validUntil.getTime() < now.getTime()) throw new RequestError(409, "That quote has expired. Ask the supplier to renew it.");

  // The quote is in its own currency; the order is in the order currency,
  // converted with the spread and the rates frozen on the order.
  if (!(quote.currency in pricing.rates)) throw new RequestError(503, "Rates are being updated, please try again shortly.");
  const priced = quote.lines.map((l) => ({ line: l, ...lineFields(pricing, l.unitPriceCents, quote.currency) }));
  const goods = priced.reduce((a, p) => a + p.priceCents * p.line.quantity, 0);
  const freight = unitPrice(pricing, quote.shippingCents, quote.currency);
  const tax = Math.round((goods + freight) * taxQuoteFor({ country: input.ship.country, region: input.ship.region }).rate);
  const { requestBps } = feeRates();

  const order = await tx.order.create({
    data: {
      buyerId: request.buyerId,
      buyerOrgId: request.buyerOrgId,
      status: "PENDING",
      source: "REQUEST",
      sourceId: request.id,
      paymentMethod: input.paymentMethod,
      subtotalCents: goods,
      // The supplier priced the freight; the shop's flat rate does not apply.
      shippingCents: freight,
      taxCents: tax,
      totalCents: goods + freight + tax,
      currency: pricing.orderCurrency,
      fxRateMicros: pricing.fxRateMicros,
      fxSpreadBps: pricing.spreadBps,
      totalCadCents: toCad(pricing, goods + freight + tax),
      commissionBps: requestBps,
      commissionCents: payoutAmounts(goods, freight, requestBps).commissionCents,
      shipName: input.ship.name,
      shipCompany: input.ship.company,
      shipAddress: input.ship.address,
      shipCity: input.ship.city,
      shipRegion: input.ship.region,
      shipPostal: input.ship.postal,
      shipCountry: input.ship.country,
      shipPhone: input.ship.phone,
      notes: [`Request "${request.title}"`, input.notes].filter(Boolean).join(" — "),
      items: {
        create: priced.map(({ line: l, ...money }) => ({
          supplierId: quote.supplierId,
          supplierOrgId: quote.supplierOrgId,
          productId: l.productId ?? null,
          nameSnapshot: lineName(l),
          quantity: l.quantity,
          ...money,
        })),
      },
    },
  });

  // A line quoted from the supplier's catalogue takes real stock, guarded.
  await takeStock(tx, quote.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, name: lineName(l) })));
  await createPayouts(tx, order.id, { [quote.supplierOrgId]: { cents: quote.shippingCents, currency: quote.currency } }, pricing.rates);

  await tx.quote.update({ where: { id: quote.id }, data: { status: "ACCEPTED" } });
  const losers = await tx.quote.findMany({
    where: { requestId: request.id, status: "SUBMITTED", NOT: { id: quote.id } },
    select: { supplierId: true },
  });
  await tx.quote.updateMany({ where: { requestId: request.id, status: "SUBMITTED", NOT: { id: quote.id } }, data: { status: "REJECTED" } });
  await tx.request.update({ where: { id: request.id }, data: { orderId: order.id } });

  return { orderId: order.id, supplierId: quote.supplierId, supplierOrgId: quote.supplierOrgId, losers: losers.map((l) => l.supplierId), title: request.title };
}

function lineName(l: { brand: string; partNumber: string; isSubstitute: boolean; requestItem: { description: string } }): string {
  const offered = [l.brand, l.partNumber].filter(Boolean).join(" ");
  return [offered, l.requestItem.description].filter(Boolean).join(" — ") + (l.isSubstitute ? " (substitute)" : "");
}

/** Cancel a request and close every open quote on it. Returns the suppliers to tell. */
export async function cancelRequest(tx: Tx, requestId: string): Promise<string[]> {
  const open = await tx.quote.findMany({ where: { requestId, status: "SUBMITTED" }, select: { supplierId: true } });
  await tx.quote.updateMany({ where: { requestId, status: "SUBMITTED" }, data: { status: "REJECTED" } });
  await tx.request.update({ where: { id: requestId }, data: { status: "CANCELLED" } });
  return open.map((q) => q.supplierId);
}

// ─── What each viewer sees ──────────────────────────────────────────────

export const requestInclude = {
  items: { orderBy: { sortOrder: "asc" } },
  invites: { orderBy: { createdAt: "asc" }, include: { supplierOrg: { select: { name: true } } } },
  buyer: { select: { id: true, name: true, supplierProfile: { select: { businessName: true } } } },
  quotes: {
    orderBy: { createdAt: "asc" },
    include: {
      lines: true,
      supplier: { select: { id: true, name: true, city: true, supplierProfile: { select: { businessName: true, approved: true } } } },
    },
  },
} satisfies Prisma.RequestInclude;

export type RequestWithAll = Prisma.RequestGetPayload<{ include: typeof requestInclude }>;

export type QuoteView = {
  id: string;
  label: string; // "Supplier A" or the business name
  supplierId: string | null; // null while anonymised
  verified: boolean;
  completedOrders: number;
  status: string;
  /** The quote currency; every amount on the quote is in it. */
  currency: string;
  shippingCents: number;
  leadTimeDays: number;
  validUntil: string;
  note: string;
  subtotalCents: number;
  totalCents: number;
  lines: Array<{
    requestItemId: string;
    quantity: number;
    unitPriceCents: number;
    condition: string;
    brand: string;
    partNumber: string;
    isSubstitute: boolean;
  }>;
};

export type InviteView = { orgId: string; name: string; status: string; declineReason: string; declineNote: string };

export type RequestView = {
  id: string;
  /** RQ-2026-0001; the id's tail for rows from before numbers. */
  number: string;
  visibility: string;
  /** On the open board now (always true for OPEN requests). */
  openToAll: boolean;
  openToAllAfter: string | null;
  origin: string;
  /** The buyer and admins: every invite. An invited supplier: its own. Others: none. */
  invites: InviteView[];
  title: string;
  description: string;
  buyerName: string;
  neededBy: string | null;
  shipCity: string;
  shipRegion: string;
  shipCountry: string;
  targetPriceDollars: number | null;
  acceptSubstitute: boolean;
  incoterm: string;
  photos: string[];
  closesAt: string;
  extended: boolean;
  status: RequestStatus;
  createdAt: string;
  orderId: string | null;
  items: Array<{ id: string; description: string; brand: string; partNumber: string; quantity: number; conditions: Condition[]; productId: string | null }>;
  quoteCount: number;
  quotes: QuoteView[]; // the buyer and admin: all; a supplier: only its own
  viewer: { isBuyer: boolean; isAdmin: boolean; isSupplier: boolean; myQuoteId: string | null; invited: boolean };
};

/** A display number for any request, including ones from before numbering. */
export function requestNumber(r: { id: string; number: string | null }): string {
  return r.number ?? `RQ-${r.id.slice(-6).toUpperCase()}`;
}

function parsePhotos(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((u): u is string => typeof u === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The one place that decides what a viewer may see of a request. Returns null
 * when the viewer may not see it at all; callers answer 404 so ids do not leak.
 *
 * - The buyer and admins see every quote; supplier names are hidden from the
 *   buyer until the award when ANONYMISE_SUPPLIERS is on.
 * - A supplier sees an OPEN request, or any request it has quoted, and only
 *   ever its own quote.
 * - The target price shows to suppliers only if the buyer made it public.
 */
export function requestForViewer(
  r: RequestWithAll,
  viewer: Viewer,
  opts: { now?: Date; blocked?: boolean; completedOrders?: Record<string, number> } = {}
): RequestView | null {
  if (!viewer) return null;
  const now = opts.now ?? new Date();
  const status = effectiveStatus(r, now);
  const isBuyer = !!viewer.buyerOrgId && r.buyerOrgId === viewer.buyerOrgId;
  const isAdmin = viewer.role === "ADMIN";
  const mine = (q: { supplierOrgId: string }) => !!viewer.sellerOrgId && q.supplierOrgId === viewer.sellerOrgId;
  const myQuote = r.quotes.find(mine) ?? null;
  const isSupplier = !!viewer.sellerOrgId && !isBuyer;

  const myInvite = viewer.sellerOrgId ? r.invites.find((i) => i.supplierOrgId === viewer.sellerOrgId) ?? null : null;
  const onBoard = openToAll(r, now);
  if (!isBuyer && !isAdmin) {
    if (!isSupplier || opts.blocked) return null;
    if (status !== "OPEN" && !myQuote) return null;
    // An invited request is private to the invited until it opens to all.
    if (!onBoard && !myInvite && !myQuote) return null;
  }

  const live = r.quotes.filter((q) => q.status !== "WITHDRAWN");
  const visible = isBuyer || isAdmin ? live : myQuote ? [myQuote] : [];
  const awardedId = r.awardedQuoteId;

  const quotes: QuoteView[] = visible.map((q) => {
    const index = live.findIndex((x) => x.id === q.id);
    const reveal = isAdmin || !ANONYMISE_SUPPLIERS || q.id === awardedId || mine(q);
    const name = q.supplier.supplierProfile?.businessName || q.supplier.name;
    return {
      id: q.id,
      label: reveal ? name : `Supplier ${String.fromCharCode(65 + (index % 26))}${index >= 26 ? Math.floor(index / 26) : ""}`,
      supplierId: reveal ? q.supplierId : null,
      verified: !!q.supplier.supplierProfile?.approved,
      completedOrders: opts.completedOrders?.[q.supplierId] ?? 0,
      status: q.status,
      currency: q.currency,
      shippingCents: q.shippingCents,
      leadTimeDays: q.leadTimeDays,
      validUntil: q.validUntil.toISOString(),
      note: q.note,
      subtotalCents: q.subtotalCents,
      totalCents: q.subtotalCents + q.shippingCents,
      lines: q.lines.map((l) => ({
        requestItemId: l.requestItemId,
        quantity: l.quantity,
        unitPriceCents: l.unitPriceCents,
        condition: l.condition,
        brand: l.brand,
        partNumber: l.partNumber,
        isSubstitute: l.isSubstitute,
      })),
    };
  });

  const inviteView = (i: (typeof r.invites)[number]): InviteView => ({
    orgId: i.supplierOrgId,
    name: i.supplierOrg.name,
    status: i.status,
    declineReason: i.declineReason,
    declineNote: i.declineNote,
  });

  return {
    id: r.id,
    number: requestNumber(r),
    visibility: r.visibility,
    openToAll: onBoard,
    openToAllAfter: r.openToAllAfter?.toISOString() ?? null,
    origin: r.origin,
    invites: isBuyer || isAdmin ? r.invites.map(inviteView) : myInvite ? [inviteView(myInvite)] : [],
    title: r.title,
    description: r.description,
    buyerName: isBuyer || isAdmin ? r.buyer.supplierProfile?.businessName || r.buyer.name : "HubWeld buyer",
    neededBy: r.neededBy?.toISOString() ?? null,
    shipCity: r.shipCity,
    shipRegion: r.shipRegion,
    shipCountry: r.shipCountry,
    targetPriceDollars: isBuyer || isAdmin || r.targetPricePublic ? r.targetPriceDollars : null,
    acceptSubstitute: r.acceptSubstitute,
    incoterm: r.incoterm,
    photos: parsePhotos(r.photosJson),
    closesAt: r.closesAt.toISOString(),
    extended: r.extended,
    status,
    createdAt: r.createdAt.toISOString(),
    orderId: isBuyer || isAdmin || (myQuote && myQuote.id === awardedId) ? r.orderId : null,
    items: r.items.map((i) => ({
      id: i.id,
      description: i.description,
      brand: i.brand,
      partNumber: i.partNumber,
      quantity: i.quantity,
      conditions: i.conditions.split(",").filter(Boolean) as Condition[],
      productId: i.productId,
    })),
    quoteCount: live.length,
    quotes,
    viewer: { isBuyer, isAdmin, isSupplier, myQuoteId: myQuote?.id ?? null, invited: !!myInvite },
  };
}

/** Completed (or at least paid) orders per supplier, as a trust signal next to an anonymous quote. */
export async function completedOrderCounts(tx: Tx, supplierIds: string[]): Promise<Record<string, number>> {
  if (supplierIds.length === 0) return {};
  const rows = await tx.orderItem.findMany({
    where: { supplierId: { in: supplierIds }, status: "FULFILLED", order: { status: { in: ["SHIPPED", "COMPLETED", "PAID"] } } },
    select: { supplierId: true, orderId: true },
    distinct: ["supplierId", "orderId"],
  });
  const out: Record<string, number> = {};
  for (const r of rows) out[r.supplierId] = (out[r.supplierId] ?? 0) + 1;
  return out;
}

// ─── BOM submit (sourcing-v2 §4) ────────────────────────────────────────

export const bomSubmitInput = z.object({
  lines: z
    .array(
      z.object({
        partNumber: z.string().trim().max(120).default(""),
        quantity: z.number().int().min(1).max(1_000_000),
        brand: z.string().trim().max(120).default(""),
        description: z.string().trim().max(300).default(""),
        action: z.enum(["BUY", "ASK_MATCHED", "ASK_ALL", "SKIP"]),
        /** For BUY: the matched listing to add to the cart. */
        productId: z.string().min(1).nullable().optional(),
      })
    )
    .min(1)
    .max(200),
  title: z.string().trim().min(4, "Give the request a title").max(160).default("Parts list"),
  description: z.string().trim().max(5000).default(""),
  shipCity: z.string().trim().max(120).default(""),
  shipRegion: z.string().trim().max(60).default(""),
  shipCountry: z.string().trim().min(2).max(60).default("CA"),
  neededBy: z.coerce.date().nullable().optional(),
  closesAt: z.coerce.date().optional(),
  conditions: conditionsCsv.default(["NEW"]),
  acceptSubstitute: z.boolean().default(true),
  /** For lines asked of matched suppliers: when everyone else may quote too. */
  openToAll: z.enum(["NOW", "24H", "NEVER"]).default("24H"),
});
export type BomSubmitInput = z.infer<typeof bomSubmitInput>;

/** BOM-created requests may carry up to this many lines (v1 forms: MAX_ITEMS). */
export const MAX_BOM_REQUEST_ITEMS = 200;

/** Editing a BOM request keeps its larger line limit. */
export const bomRequestEditInput = requestInput.extend({
  items: z.array(itemInput).min(1, "Add at least one item").max(MAX_BOM_REQUEST_ITEMS),
});
