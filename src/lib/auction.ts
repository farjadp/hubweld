import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { restoreStockFor, StockError, takeStock } from "@/lib/orders";
import { createPayouts } from "@/lib/payouts";
import { feeCents, feeRates, payoutAmounts } from "@/lib/commission";
import { taxQuoteFor } from "@/lib/totals";
import type { RateTable } from "@/lib/currency";

/**
 * Surplus auction: sealed-bid stock lots (docs/specs/surplus-auction.md).
 * Pure rules and the transactional steps; routes stay thin. Every response
 * that carries a lot goes through auctionForViewer(), so the sealed-bid rule
 * lives in one place.
 */

type Tx = Prisma.TransactionClient;

const MIN = 60_000;
const DAY = 86_400_000;
export const AWARD_WINDOW_DAYS = 5;
export const SOFT_CLOSE_MS = 10 * MIN;
export const MAX_SOFT_CLOSES = 6;
export const MAX_LOT_ITEMS = 200;
export const MAX_EXTENSION_DAYS = 7;
export const STATUSES = ["LIVE", "CLOSED", "AWARDED", "UNSOLD", "CANCELLED"] as const;
export type AuctionStatus = (typeof STATUSES)[number];
export const SHIPPING_TERMS = ["PICKUP", "SELLER_SHIPS", "BUYER_ARRANGES"] as const;
export const SHIPPING_LABEL: Record<string, string> = {
  PICKUP: "Pickup only",
  SELLER_SHIPS: "Seller ships (freight added on the invoice)",
  BUYER_ARRANGES: "Buyer arranges freight",
};
export const LOT_CONDITIONS = ["NEW_SEALED", "NEW_SURPLUS", "NEW_OPEN_BOX", "REFURBISHED", "USED_TESTED", "USED", "FOR_PARTS"] as const;
export const LOT_CONDITION_LABEL: Record<string, string> = {
  NEW_SEALED: "New, sealed",
  NEW_SURPLUS: "New surplus",
  NEW_OPEN_BOX: "New, open box",
  REFURBISHED: "Refurbished",
  USED_TESTED: "Used, tested",
  USED: "Used",
  FOR_PARTS: "For parts",
};
export const STATUS_LABEL: Record<string, string> = {
  LIVE: "Taking bids",
  CLOSED: "Bidding closed",
  AWARDED: "Sold",
  UNSOLD: "Not sold",
  CANCELLED: "Cancelled",
};

export class AuctionError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "AuctionError";
  }
}

// ─── Inputs ─────────────────────────────────────────────────────────────

const dollars = (max = 10_000_000) => z.coerce.number().positive().max(max).transform((d) => Math.round(d * 100));

export const lotItemInput = z.object({
  description: z.string().trim().min(2, "Describe each item").max(300),
  manufacturer: z.string().trim().max(120).default(""),
  partNumber: z.string().trim().max(120).default(""),
  quantity: z.coerce.number().int().min(1).max(1_000_000),
  condition: z.enum(LOT_CONDITIONS).default("NEW_SURPLUS"),
  productionYear: z.coerce.number().int().min(1950).max(2100).nullable().optional(),
  estMarketValueDollars: dollars().nullable().optional(),
  productId: z.string().min(1).nullable().optional(),
});

export const auctionInput = z
  .object({
    title: z.string().trim().min(4, "Give the lot a title").max(160),
    description: z.string().trim().max(5000).default(""),
    location: z.string().trim().min(2, "Where is the lot?").max(120),
    shipRegion: z.string().trim().max(60).default(""),
    shippingTerms: z.enum(SHIPPING_TERMS).default("PICKUP"),
    openingBidDollars: dollars(),
    reserveDollars: dollars().nullable().optional(),
    closesAt: z.coerce.date(),
    items: z.array(lotItemInput).min(1, "Add at least one item").max(MAX_LOT_ITEMS),
  })
  .refine((d) => d.reserveDollars == null || d.reserveDollars >= d.openingBidDollars, {
    message: "The reserve cannot be below the opening bid",
    path: ["reserveDollars"],
  });
export type AuctionInput = z.infer<typeof auctionInput>;

export const bidInput = z.object({ amountDollars: dollars(), note: z.string().trim().max(500).default("") });
export const awardInput = z.object({ bidId: z.string().min(1) });
export const cancelInput = z.object({ reason: z.string().trim().max(500).default("") });
export const extendInput = z.object({ days: z.coerce.number().int().min(1).max(MAX_EXTENSION_DAYS) });

/** Lots run 1 to 21 days. */
export function closingProblem(closesAt: Date, now: Date): string | null {
  const ms = closesAt.getTime() - now.getTime();
  if (ms < DAY - 5 * MIN) return "A lot takes bids for at least one day.";
  if (ms > 21 * DAY) return "A lot takes bids for at most 21 days.";
  return null;
}

// ─── Time rules ─────────────────────────────────────────────────────────

type Timed = { status: string; closesAt: Date; awardDeadline: Date };

/** The status as of `now`: a lot past its close is CLOSED before the cron says so. */
export function effectiveStatus(a: Timed, now: Date = new Date()): AuctionStatus {
  if (a.status === "LIVE" && a.closesAt.getTime() <= now.getTime()) {
    return a.awardDeadline.getTime() <= now.getTime() ? "UNSOLD" : "CLOSED";
  }
  if (a.status === "CLOSED" && a.awardDeadline.getTime() <= now.getTime()) return "UNSOLD";
  return a.status as AuctionStatus;
}

/**
 * A bid in the last 10 minutes pushes the close 10 minutes past the bid, at
 * most six times. Returns the new close and count, or null to leave it.
 */
export function softClose(closesAt: Date, softCloseCount: number, now: Date): { closesAt: Date; softCloseCount: number } | null {
  if (softCloseCount >= MAX_SOFT_CLOSES) return null;
  if (closesAt.getTime() - now.getTime() > SOFT_CLOSE_MS) return null;
  return { closesAt: new Date(closesAt.getTime() + SOFT_CLOSE_MS), softCloseCount: softCloseCount + 1 };
}

export function awardDeadlineFor(closesAt: Date): Date {
  return new Date(closesAt.getTime() + AWARD_WINDOW_DAYS * DAY);
}

/** Bid + buyer's premium + tax at the given rate: what a winner pays, before freight. */
export function winnerTotal(bidCents: number, premiumBps: number, taxRate: number) {
  const premiumCents = feeCents(bidCents, premiumBps);
  const taxCents = Math.round((bidCents + premiumCents) * taxRate);
  return { premiumCents, taxCents, totalCents: bidCents + premiumCents + taxCents };
}

// ─── Viewer DTO ─────────────────────────────────────────────────────────

export const auctionInclude = {
  items: { orderBy: { sortOrder: "asc" } },
  bids: { include: { bidder: { select: { name: true, city: true } }, bidderOrg: { select: { name: true } } } },
  sellerOrg: { select: { name: true, supplierApprovedAt: true } },
} satisfies Prisma.AuctionInclude;
export type AuctionRow = Prisma.AuctionGetPayload<{ include: typeof auctionInclude }>;

export type Viewer = { userId: string | null; orgId: string | null; role: string };

export type BidView = {
  id: string;
  amountCents: number;
  note: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  bidder?: { name: string; company: string; city: string | null; orders: number };
};

export type AuctionView = {
  id: string;
  title: string;
  description: string;
  location: string;
  shipRegion: string;
  shippingTerms: string;
  photos: string[];
  currency: string;
  openingBidCents: number;
  /** Seller and admin only. */
  reserveCents?: number | null;
  closesAt: string;
  awardDeadline: string;
  status: AuctionStatus;
  seller: { name: string; verified: boolean };
  items: Array<{
    id: string; description: string; manufacturer: string; partNumber: string; quantity: number;
    condition: string; productionYear: number | null; estMarketValueCents: number | null; linked: boolean;
  }>;
  premiumBps: number;
  viewer: { isSeller: boolean; isAdmin: boolean; canBid: boolean };
  /** The viewer's own bid, if any. */
  myBid: BidView | null;
  /** Seller and admin: the count while live; every bid after the close. */
  bidCount?: number;
  bids?: BidView[];
  cancelReason?: string;
  orderId?: string | null;
  canExtend?: boolean;
};

const bidView = (b: AuctionRow["bids"][number], withBidder: boolean, orders = 0): BidView => ({
  id: b.id,
  amountCents: b.amountCents,
  note: b.note,
  status: b.status,
  createdAt: b.createdAt.toISOString(),
  updatedAt: b.updatedAt.toISOString(),
  ...(withBidder ? { bidder: { name: b.bidder.name, company: b.bidderOrg.name, city: b.bidder.city, orders } } : {}),
});

/**
 * The lot as one viewer may see it. Sealed: before the close nobody but the
 * seller and admin learns that another bid exists, and only the seller and
 * admin ever see the reserve. The seller sees the count while live (open
 * question 2 answered conservatively: count, never amounts) and every bid
 * after the close.
 */
export function auctionForViewer(a: AuctionRow, viewer: Viewer, now: Date = new Date(), orderCounts: Record<string, number> = {}): AuctionView {
  const status = effectiveStatus(a, now);
  const isAdmin = viewer.role === "ADMIN";
  const isSeller = !!viewer.orgId && viewer.orgId === a.sellerOrgId;
  const privileged = isSeller || isAdmin;
  const mine = viewer.userId ? a.bids.find((b) => b.bidderId === viewer.userId) ?? null : null;
  const active = a.bids.filter((b) => b.status !== "WITHDRAWN");
  const view: AuctionView = {
    id: a.id,
    title: a.title,
    description: a.description,
    location: a.location,
    shipRegion: a.shipRegion,
    shippingTerms: a.shippingTerms,
    photos: parsePhotos(a.photosJson),
    currency: a.currency,
    openingBidCents: a.openingBidCents,
    closesAt: a.closesAt.toISOString(),
    awardDeadline: a.awardDeadline.toISOString(),
    status,
    seller: { name: a.sellerOrg.name, verified: !!a.sellerOrg.supplierApprovedAt },
    items: a.items.map((i) => ({
      id: i.id, description: i.description, manufacturer: i.manufacturer, partNumber: i.partNumber, quantity: i.quantity,
      condition: i.condition, productionYear: i.productionYear, estMarketValueCents: i.estMarketValueCents, linked: !!i.productId,
    })),
    premiumBps: feeRates().auctionBuyerPremiumBps,
    viewer: { isSeller, isAdmin, canBid: status === "LIVE" && !isSeller && !isAdmin && !!viewer.userId },
    myBid: mine ? bidView(mine, false) : null,
  };
  if (privileged) {
    view.reserveCents = a.reserveCents;
    view.bidCount = active.length;
    view.cancelReason = a.cancelReason;
    view.orderId = a.orderId;
    view.canExtend = isSeller && status === "LIVE" && !a.extendedAt;
    if (status !== "LIVE") {
      view.bids = [...a.bids]
        .sort((x, y) => Number(x.status === "WITHDRAWN") - Number(y.status === "WITHDRAWN") || y.amountCents - x.amountCents)
        .map((b) => bidView(b, true, orderCounts[b.bidderOrgId] ?? 0));
    }
  }
  return view;
}

export function parsePhotos(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// ─── Create ─────────────────────────────────────────────────────────────

/**
 * Create a LIVE lot. Items linked to the seller's catalogue take their units
 * out of stock now (guarded), so the shop cannot sell them twice.
 */
export async function createAuction(
  tx: Tx,
  args: { sellerId: string; sellerOrgId: string; input: AuctionInput; now: Date }
) {
  const { input, now } = args;
  const problem = closingProblem(input.closesAt, now);
  if (problem) throw new AuctionError(400, problem);
  const linked = input.items.filter((i) => i.productId);
  if (linked.length) {
    const ids = [...new Set(linked.map((i) => i.productId!))];
    if (ids.length !== linked.length) throw new AuctionError(400, "Link each catalogue product to one item only.");
    const products = await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, organizationId: true, name: true } });
    if (products.length !== ids.length || products.some((p) => p.organizationId !== args.sellerOrgId)) {
      throw new AuctionError(400, "Only your own catalogue products can be linked.");
    }
    try {
      await takeStock(tx, linked.map((i) => ({ productId: i.productId!, quantity: i.quantity, name: products.find((p) => p.id === i.productId)!.name })));
    } catch (e) {
      if (e instanceof StockError) throw new AuctionError(400, `${e.message}. Lower the quantity or unlink it.`);
      throw e;
    }
  }
  return tx.auction.create({
    data: {
      sellerId: args.sellerId,
      sellerOrgId: args.sellerOrgId,
      title: input.title,
      description: input.description,
      location: input.location,
      shipRegion: input.shipRegion,
      shippingTerms: input.shippingTerms,
      openingBidCents: input.openingBidDollars,
      reserveCents: input.reserveDollars ?? null,
      opensAt: now,
      closesAt: input.closesAt,
      awardDeadline: awardDeadlineFor(input.closesAt),
      items: {
        create: input.items.map((i, n) => ({
          description: i.description,
          manufacturer: i.manufacturer,
          partNumber: i.partNumber,
          quantity: i.quantity,
          condition: i.condition,
          productionYear: i.productionYear ?? null,
          estMarketValueCents: i.estMarketValueDollars ?? null,
          productId: i.productId ?? null,
          sortOrder: n,
        })),
      },
    },
  });
}

// ─── Bids ───────────────────────────────────────────────────────────────

/**
 * Place or raise a bid. Lowering is refused (withdraw and bid again). A bid
 * inside the last ten minutes extends the close. Returns whether it was new.
 */
export async function placeBid(
  tx: Tx,
  args: { auctionId: string; bidderId: string; bidderOrgId: string; amountCents: number; note: string; now: Date }
): Promise<{ created: boolean; closesAt: Date; sellerOrgId: string; sellerId: string; title: string; lastBidNoticeAt: Date | null }> {
  const { now } = args;
  const a = await tx.auction.findUnique({ where: { id: args.auctionId } });
  if (!a) throw new AuctionError(404, "Lot not found");
  if (a.sellerOrgId === args.bidderOrgId) throw new AuctionError(403, "You cannot bid on your own lot.");
  if (effectiveStatus(a, now) !== "LIVE") throw new AuctionError(400, "Bidding on this lot has closed.");
  if (args.amountCents < a.openingBidCents) throw new AuctionError(400, `The opening bid is $${(a.openingBidCents / 100).toFixed(2)}.`);

  const existing = await tx.auctionBid.findUnique({ where: { auctionId_bidderId: { auctionId: a.id, bidderId: args.bidderId } } });
  let created = false;
  if (existing && existing.status === "ACTIVE") {
    if (args.amountCents < existing.amountCents) throw new AuctionError(400, "A bid can only be raised. Withdraw it to bid lower.");
    await tx.auctionBid.update({ where: { id: existing.id }, data: { amountCents: args.amountCents, note: args.note, bidderOrgId: args.bidderOrgId } });
  } else if (existing) {
    await tx.auctionBid.update({ where: { id: existing.id }, data: { amountCents: args.amountCents, note: args.note, status: "ACTIVE", bidderOrgId: args.bidderOrgId } });
    created = true;
  } else {
    await tx.auctionBid.create({ data: { auctionId: a.id, bidderId: args.bidderId, bidderOrgId: args.bidderOrgId, amountCents: args.amountCents, note: args.note } });
    created = true;
  }

  let closesAt = a.closesAt;
  const ext = softClose(a.closesAt, a.softCloseCount, now);
  if (ext) {
    // Conditional on the close we read, so two late bids extend once each, not twice for one.
    const { count } = await tx.auction.updateMany({
      where: { id: a.id, closesAt: a.closesAt, softCloseCount: a.softCloseCount },
      data: { closesAt: ext.closesAt, softCloseCount: ext.softCloseCount, awardDeadline: awardDeadlineFor(ext.closesAt) },
    });
    if (count === 1) closesAt = ext.closesAt;
  }
  return { created, closesAt, sellerOrgId: a.sellerOrgId, sellerId: a.sellerId, title: a.title, lastBidNoticeAt: a.lastBidNoticeAt };
}

export async function withdrawBid(tx: Tx, args: { auctionId: string; bidderId: string; now: Date }): Promise<void> {
  const a = await tx.auction.findUnique({ where: { id: args.auctionId } });
  if (!a) throw new AuctionError(404, "Lot not found");
  if (effectiveStatus(a, args.now) !== "LIVE") throw new AuctionError(400, "Bidding has closed; your bid is binding until the award deadline.");
  const { count } = await tx.auctionBid.updateMany({
    where: { auctionId: a.id, bidderId: args.bidderId, status: "ACTIVE" },
    data: { status: "WITHDRAWN" },
  });
  if (count === 0) throw new AuctionError(404, "You have no bid on this lot.");
}

// ─── End: unsold or cancelled ───────────────────────────────────────────

/**
 * End a lot without a sale. Reserved stock goes back exactly once, guarded
 * by stockRestoredAt, so a cron running twice cannot add it twice.
 * Returns the bidders to tell, or null when nothing changed.
 */
export async function endWithoutSale(
  tx: Tx,
  args: { auctionId: string; to: "UNSOLD" | "CANCELLED"; reason?: string; from: AuctionStatus[] }
): Promise<{ bidderIds: string[] } | null> {
  const { count } = await tx.auction.updateMany({
    where: { id: args.auctionId, status: { in: args.from } },
    data: { status: args.to, ...(args.reason !== undefined ? { cancelReason: args.reason } : {}) },
  });
  if (count === 0) return null;
  const claimed = await tx.auction.updateMany({ where: { id: args.auctionId, stockRestoredAt: null }, data: { stockRestoredAt: new Date() } });
  if (claimed.count === 1) {
    const items = await tx.auctionItem.findMany({ where: { auctionId: args.auctionId, productId: { not: null } }, select: { productId: true, quantity: true } });
    await restoreStockFor(tx, items);
  }
  const bids = await tx.auctionBid.findMany({ where: { auctionId: args.auctionId, status: "ACTIVE" }, select: { bidderId: true } });
  await tx.auctionBid.updateMany({ where: { auctionId: args.auctionId, status: "ACTIVE" }, data: { status: "LOST" } });
  return { bidderIds: bids.map((b) => b.bidderId) };
}

// ─── Award ──────────────────────────────────────────────────────────────

export type AwardResult = { orderId: string; winnerId: string; winnerOrgId: string; loserIds: string[]; title: string };

/**
 * Award one bid. The lot becomes one PENDING order line for the whole lot
 * (a bid prices the lot, not its items), with the buyer's premium and
 * seller commission rates copied on, and the seller's payout row. Linked
 * stock was reserved at listing, so the line carries no product.
 */
export async function awardAuction(
  tx: Tx,
  args: { auctionId: string; actor: { id: string; role: string; orgId: string | null }; bidId: string; now: Date; rates?: Partial<RateTable> }
): Promise<AwardResult> {
  const { now } = args;
  const a = await tx.auction.findUnique({ where: { id: args.auctionId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  const owns = !!a && !!args.actor.orgId && a.sellerOrgId === args.actor.orgId;
  if (!a || (!owns && args.actor.role !== "ADMIN")) throw new AuctionError(404, "Lot not found");
  if (a.closesAt.getTime() > now.getTime()) throw new AuctionError(409, "Bids are sealed until the lot closes.");
  if (a.awardDeadline.getTime() <= now.getTime()) throw new AuctionError(409, "The award deadline has passed.");

  const bid = await tx.auctionBid.findUnique({ where: { id: args.bidId }, include: { bidder: { select: { id: true, name: true, city: true, phone: true } } } });
  if (!bid || bid.auctionId !== a.id) throw new AuctionError(404, "Bid not found");
  if (bid.status !== "ACTIVE") throw new AuctionError(409, "That bid was withdrawn.");

  const { count } = await tx.auction.updateMany({
    where: { id: a.id, status: { in: ["LIVE", "CLOSED"] }, closesAt: { lte: now }, winningBidId: null },
    data: { status: "AWARDED", winningBidId: bid.id },
  });
  if (count === 0) throw new AuctionError(409, "This lot was already awarded or ended.");

  const { auctionBuyerPremiumBps: premiumBps, auctionSellerBps: sellerBps } = feeRates();
  // Ship-to starts from where the buyer's company last shipped; the winner confirms it.
  const last = await tx.order.findFirst({ where: { buyerOrgId: bid.bidderOrgId }, orderBy: { createdAt: "desc" } });
  const ship = {
    shipName: last?.shipName || bid.bidder.name,
    shipCompany: last?.shipCompany ?? "",
    shipAddress: last?.shipAddress || "To be confirmed",
    shipCity: last?.shipCity || bid.bidder.city || a.location,
    shipRegion: last?.shipRegion ?? "",
    shipPostal: last?.shipPostal ?? "",
    shipCountry: last?.shipCountry || "CA",
    shipPhone: last?.shipPhone || bid.bidder.phone || "",
  };
  // Pickup is taxed where the lot is; a shipped lot where it goes.
  const taxAt = a.shippingTerms === "PICKUP" ? { country: "CA", region: a.shipRegion } : { country: ship.shipCountry, region: ship.shipRegion };
  const { premiumCents, taxCents, totalCents } = winnerTotal(bid.amountCents, premiumBps, taxQuoteFor(taxAt).rate);
  const units = a.items.reduce((s, i) => s + i.quantity, 0);
  const manifest = a.items.map((i) => `${i.quantity} × ${[i.manufacturer, i.partNumber, i.description].filter(Boolean).join(" ")}`).join("; ");

  const order = await tx.order.create({
    data: {
      buyerId: bid.bidderId,
      buyerOrgId: bid.bidderOrgId,
      status: "PENDING",
      source: "AUCTION",
      sourceId: a.id,
      subtotalCents: bid.amountCents,
      shippingCents: 0,
      taxCents,
      totalCents,
      totalCadCents: totalCents,
      buyerPremiumBps: premiumBps,
      buyerPremiumCents: premiumCents,
      commissionBps: sellerBps,
      commissionCents: payoutAmounts(bid.amountCents, 0, sellerBps).commissionCents,
      commissionCadCents: payoutAmounts(bid.amountCents, 0, sellerBps).commissionCents,
      ...ship,
      notes: `Lot "${a.title}" (${a.items.length} items, ${units} units). ${SHIPPING_LABEL[a.shippingTerms] ?? a.shippingTerms}. Manifest: ${manifest}`.slice(0, 5000),
      items: {
        create: {
          supplierId: a.sellerId,
          supplierOrgId: a.sellerOrgId,
          productId: null,
          nameSnapshot: `Lot: ${a.title} (${a.items.length} item${a.items.length === 1 ? "" : "s"})`,
          quantity: 1,
          priceCents: bid.amountCents,
          listCurrency: "CAD",
          listPriceCents: bid.amountCents,
        },
      },
    },
  });
  // The seller may be paid in its own currency; the rates come from pricingFor().
  await createPayouts(tx, order.id, {}, args.rates ?? { CAD: 1 });
  await tx.auction.update({ where: { id: a.id }, data: { orderId: order.id } });
  await tx.auctionBid.update({ where: { id: bid.id }, data: { status: "WON" } });
  const losers = await tx.auctionBid.findMany({ where: { auctionId: a.id, status: "ACTIVE" }, select: { bidderId: true } });
  await tx.auctionBid.updateMany({ where: { auctionId: a.id, status: "ACTIVE" }, data: { status: "LOST" } });
  return { orderId: order.id, winnerId: bid.bidderId, winnerOrgId: bid.bidderOrgId, loserIds: losers.map((l) => l.bidderId), title: a.title };
}
