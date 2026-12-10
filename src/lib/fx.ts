/**
 * Stored exchange rates (docs/specs/multi-currency.md §4). Server only.
 *
 * A daily cron fetches units of each currency per 1 CAD and stores them in
 * FxRate. Orders use only stored rates, and refuse a currency whose newest
 * rate is older than STALE_HOURS: TRY moves fast, and a stale rate sells at a
 * loss. Display surfaces may fall back to the built-in table in currency.ts.
 */
import { prisma } from "@/lib/prisma";
import { BASE_CURRENCY, CURRENCIES, MICROS, type Currency, type RateTable } from "@/lib/currency";
import { opsAddress, sendMail } from "@/lib/email";
import { consume } from "@/lib/rate-limit";

export const STALE_HOURS = 72;
const HOUR_MS = 3_600_000;
const AED_PER_USD = 3.6725;
const FOREIGN = CURRENCIES.filter((c) => c !== BASE_CURRENCY);

export type StoredRate = { currency: Currency; rate: number; asOf: Date; source: string };

/** The newest stored rate per currency (CAD is always 1). */
export async function latestRates(): Promise<Partial<Record<Currency, StoredRate>>> {
  const out: Partial<Record<Currency, StoredRate>> = {};
  const rows = await Promise.all(
    FOREIGN.map((c) => prisma.fxRate.findFirst({ where: { currency: c }, orderBy: { asOf: "desc" } }))
  );
  for (const r of rows) if (r) out[r.currency as Currency] = { currency: r.currency as Currency, rate: r.rateMicros / MICROS, asOf: r.asOf, source: r.source };
  return out;
}

export function isStale(r: StoredRate | undefined, now = new Date()): boolean {
  return !r || now.getTime() - r.asOf.getTime() > STALE_HOURS * HOUR_MS;
}

export class FxError extends Error {
  constructor(message: string, readonly currencies: Currency[]) {
    super(message);
  }
}

/**
 * Fresh rates for every currency an order touches. Throws FxError when any is
 * missing or stale, and tells ops (at most once per currency per 6 hours).
 */
export async function orderRates(needed: Currency[], now = new Date()): Promise<RateTable> {
  const latest = await latestRates();
  // Only the currencies asked for, so no path can price with a display fallback.
  const table = { CAD: 1 } as RateTable;
  const stale: Currency[] = [];
  for (const c of new Set(needed)) {
    if (c === BASE_CURRENCY) continue;
    const r = latest[c];
    if (isStale(r, now)) stale.push(c);
    else table[c] = r!.rate;
  }
  if (stale.length) {
    await alertStale(stale, latest);
    throw new FxError("Rates are being updated, please try again shortly.", stale);
  }
  return table;
}

async function alertStale(stale: Currency[], latest: Partial<Record<Currency, StoredRate>>): Promise<void> {
  const fresh: Currency[] = [];
  for (const c of stale) if ((await consume(`fx-stale:${c}`, { limit: 1, windowMs: 6 * HOUR_MS })).ok) fresh.push(c);
  if (!fresh.length) return;
  const lines = fresh.map((c) => `${c}: ${latest[c] ? `last rate ${latest[c]!.asOf.toISOString()}` : "no rate stored"}`);
  await sendMail({
    to: opsAddress(),
    subject: `Exchange rates stale: ${fresh.join(", ")}`,
    text: `Orders in or converted from these currencies are refused until the rates are refreshed:\n\n${lines.join("\n")}\n\nRefresh in /admin/settings.`,
    html: `<p>Orders in or converted from these currencies are refused until the rates are refreshed:</p><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul><p>Refresh in /admin/settings.</p>`,
  }).catch((e) => console.error("[fx] stale-rate alert failed", e));
}

/**
 * Validate one provider response: every currency present and positive, and
 * AED within 1% of its USD peg (otherwise the feed is wrong that day).
 */
export function checkProviderRates(rates: Record<string, number>): { ok: true; rates: Record<Currency, number> } | { ok: false; reason: string } {
  const out = {} as Record<Currency, number>;
  for (const c of FOREIGN) {
    const v = Number(rates[c]);
    if (!Number.isFinite(v) || v <= 0) return { ok: false, reason: `${c} missing or invalid` };
    out[c] = v;
  }
  const cross = out.AED / out.USD;
  if (Math.abs(cross / AED_PER_USD - 1) > 0.01) return { ok: false, reason: `AED/USD is ${cross.toFixed(4)}, more than 1% off the ${AED_PER_USD} peg` };
  return { ok: true, rates: out };
}

const PROVIDER_URL = () => process.env.FX_PROVIDER_URL || "https://open.er-api.com/v6/latest/CAD";

/**
 * Fetch today's rates and store them. Skips when every currency already has a
 * rate from the last 20 hours, unless forced. Returns what it did.
 */
export async function refreshRates(opts: { force?: boolean; now?: Date; fetcher?: typeof fetch } = {}): Promise<{ stored: number; skipped?: string; error?: string }> {
  const now = opts.now ?? new Date();
  if (!opts.force) {
    const latest = await latestRates();
    if (FOREIGN.every((c) => latest[c] && now.getTime() - latest[c]!.asOf.getTime() < 20 * HOUR_MS)) return { stored: 0, skipped: "fresh" };
  }
  let body: { result?: string; rates?: Record<string, number>; time_last_update_unix?: number };
  try {
    const res = await (opts.fetcher ?? fetch)(PROVIDER_URL(), { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = await res.json();
  } catch (e) {
    return { stored: 0, error: `Rate provider unreachable: ${e instanceof Error ? e.message : e}` };
  }
  const checked = checkProviderRates(body.rates ?? {});
  if (!checked.ok) {
    await sendMail({ to: opsAddress(), subject: "Exchange rates rejected", text: `Today's rates were not stored: ${checked.reason}.`, html: `<p>Today's rates were not stored: ${checked.reason}.</p>` }).catch(() => {});
    return { stored: 0, error: checked.reason };
  }
  // The provider's own timestamp, so a second fetch of the same data is a no-op.
  const asOf = body.time_last_update_unix ? new Date(body.time_last_update_unix * 1000) : now;
  const source = new URL(PROVIDER_URL()).hostname;
  for (const c of FOREIGN) {
    const rateMicros = Math.round(checked.rates[c] * MICROS);
    await prisma.fxRate.upsert({ where: { currency_asOf: { currency: c, asOf } }, create: { currency: c, rateMicros, source, asOf }, update: { rateMicros, source } });
  }
  return { stored: FOREIGN.length };
}
