/**
 * Fee arithmetic: seller commission and buyer's premium.
 *
 * Rates are basis points (500 = 5%) read from the environment, so switching
 * fees on is a Railway setting, not a deploy. They default to 0. Whatever rate
 * applies is copied onto the order when it is created; nothing here is ever
 * re-read for an existing order. See docs/specs/commission.md.
 *
 * Pure functions only (no Prisma), so the arithmetic is unit-tested and usable
 * from client components that preview a payout as a supplier types.
 */

export type FeeRates = {
  /** Seller commission on orders from an awarded request. */
  requestBps: number;
  /** Seller commission on orders from a won auction. */
  auctionSellerBps: number;
  /** Buyer's premium added to auction orders. */
  auctionBuyerPremiumBps: number;
};

/** Above 50% is certainly a typo (5000 for 500), so it is refused, not applied. */
const MAX_BPS = 5_000;

function readBps(name: string, env: Record<string, string | undefined>): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > MAX_BPS) {
    console.error(`[commission] ${name}="${raw}" is not a whole number of basis points between 0 and ${MAX_BPS}; using 0.`);
    return 0;
  }
  return n;
}

export function feeRates(env: Record<string, string | undefined> = process.env): FeeRates {
  return {
    requestBps: readBps("COMMISSION_REQUEST_BPS", env),
    auctionSellerBps: readBps("COMMISSION_AUCTION_SELLER_BPS", env),
    auctionBuyerPremiumBps: readBps("BUYER_PREMIUM_AUCTION_BPS", env),
  };
}

/** A fee of `bps` on `baseCents`, rounded once, never more than the base. */
export function feeCents(baseCents: number, bps: number): number {
  if (bps <= 0 || baseCents <= 0) return 0;
  return Math.min(baseCents, Math.round((baseCents * bps) / 10_000));
}

export type PayoutAmounts = {
  goodsCents: number;
  freightCents: number;
  grossCents: number;
  commissionCents: number;
  netCents: number;
};

/**
 * What one supplier is owed on one order. Commission is charged on goods only:
 * not on freight (the supplier pays the carrier) and not on tax (never the
 * supplier's money).
 */
export function payoutAmounts(goodsCents: number, freightCents: number, commissionBps: number): PayoutAmounts {
  const commissionCents = feeCents(goodsCents, commissionBps);
  const grossCents = goodsCents + freightCents;
  return { goodsCents, freightCents, grossCents, commissionCents, netCents: grossCents - commissionCents };
}

/** "5%" or "2.5%" for labels. */
export function formatBps(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}
