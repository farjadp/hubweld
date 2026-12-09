import { prisma } from "@/lib/prisma";

/**
 * Fixed-window rate limiting, stored in the database so the limit holds
 * across instances and restarts (Railway can run more than one).
 *
 * Keys are namespaced strings: "login:<email>", "register:<ip>", later
 * "quote:<userId>". Precision is deliberately modest: two requests racing on
 * the window boundary can each start a fresh window. That costs one extra
 * attempt, not a bypass.
 */

export type Limit = { limit: number; windowMs: number };

export const LIMITS = {
  /** Failed sign-ins per email. Counted only on failure, so a user typing correctly is never slowed. */
  login: { limit: 10, windowMs: 15 * 60_000 },
  /**
   * Sign-in attempts per IP address, every attempt counted. Stops one address
   * spraying passwords across many emails, which the per-email limit can't see.
   */
  loginIp: { limit: 30, windowMs: 15 * 60_000 },
  /** Accounts created per IP address. */
  register: { limit: 5, windowMs: 60 * 60_000 },
  /** Request Board posts per buyer. */
  requestCreate: { limit: 10, windowMs: 24 * 60 * 60_000 },
  /** Quote submissions and revisions per supplier. */
  quote: { limit: 30, windowMs: 60 * 60_000 },
  /** Team invitations per organization. */
  invite: { limit: 20, windowMs: 24 * 60 * 60_000 },
  /** Inventory file uploads per organization (catalogue-parts §3). */
  inventoryImport: { limit: 10, windowMs: 60 * 60_000 },
  /** Quote messages per user (sourcing-v2 §6). */
  quoteMessage: { limit: 60, windowMs: 60 * 60_000 },
  /** Auction bid placements, raises and withdrawals per user (surplus-auction §6). */
  auctionBid: { limit: 60, windowMs: 60 * 60_000 },
  /** Lots listed per seller organization. */
  auctionCreate: { limit: 20, windowMs: 24 * 60 * 60_000 },
} satisfies Record<string, Limit>;

export type LimitResult = { ok: boolean; retryAfterSec: number };

function retryAfter(windowStart: Date, windowMs: number, now: Date): number {
  return Math.max(1, Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000));
}

/**
 * Local load scripts (prisma/seed-personas.mjs signs up 50 users from one
 * address) can switch limits off. Never in production.
 */
function disabled(): boolean {
  return process.env.RATE_LIMIT_DISABLED === "true" && process.env.NODE_ENV !== "production";
}

/** Is `key` over its limit right now? Does not count anything. */
export async function checkLimit(key: string, { limit, windowMs }: Limit, now = new Date()): Promise<LimitResult> {
  if (disabled()) return { ok: true, retryAfterSec: 0 };
  const row = await prisma.rateLimit.findUnique({ where: { key } });
  if (!row || now.getTime() - row.windowStart.getTime() >= windowMs || row.count < limit) {
    return { ok: true, retryAfterSec: 0 };
  }
  return { ok: false, retryAfterSec: retryAfter(row.windowStart, windowMs, now) };
}

/** Count one attempt against `key`, starting a new window if the old one ran out. */
export async function recordHit(key: string, { windowMs }: Limit, now = new Date()): Promise<void> {
  if (disabled()) return;
  const row = await prisma.rateLimit.findUnique({ where: { key } });
  if (!row || now.getTime() - row.windowStart.getTime() >= windowMs) {
    await prisma.rateLimit.upsert({
      where: { key },
      create: { key, windowStart: now, count: 1 },
      update: { windowStart: now, count: 1 },
    });
    return;
  }
  await prisma.rateLimit.update({ where: { key }, data: { count: { increment: 1 } } });
}

/** Check and count in one step, for actions where every attempt counts (sign-up, quotes, bids). */
export async function consume(key: string, l: Limit, now = new Date()): Promise<LimitResult> {
  const r = await checkLimit(key, l, now);
  if (r.ok) await recordHit(key, l, now);
  return r;
}

/**
 * Best-effort client IP behind Railway's proxy, only ever used as a limit key.
 * The rightmost X-Forwarded-For entry is the one the proxy added; the leftmost
 * is whatever the client claimed, so keying on it would let anyone reset
 * their own limit by sending a new header.
 */
export function clientIp(req: Request): string {
  return clientIpFromHeaders((name) => req.headers.get(name));
}

/**
 * Same as clientIp() for callers that only have a header lookup — NextAuth's
 * authorize() gets a plain object, not a Request.
 */
export function clientIpFromHeaders(get: (name: string) => string | null | undefined): string {
  const hops = get("x-forwarded-for")?.split(",").map((h) => h.trim()).filter(Boolean) ?? [];
  return hops[hops.length - 1] ?? get("x-real-ip")?.trim() ?? "unknown";
}

export function tooManyMessage(retryAfterSec: number): string {
  const mins = Math.ceil(retryAfterSec / 60);
  return `Too many attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}
