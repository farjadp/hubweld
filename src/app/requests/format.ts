import type { Locale } from "@/lib/i18n/config";
import { makeT } from "@/lib/i18n/translate";
import { requestsShared } from "@/lib/i18n/messages/requests-shared";

type SharedKey = keyof typeof requestsShared.en;

/**
 * "closes in 3 days", "closes in 5 h", "closed" — shared by the board and
 * detail pages. English unless a locale is given.
 */
export function closesIn(closesAt: Date | string, now: Date = new Date(), locale: Locale = "en"): string {
  const t = makeT(requestsShared, locale);
  const ms = new Date(closesAt).getTime() - now.getTime();
  if (ms <= 0) return t("closed");
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return t("closesUnderHour");
  if (hours < 48) return t("closesInHours", { n: hours });
  return t("closesInDays", { n: Math.floor(hours / 24) });
}

/**
 * A translated enum label: `label("status", "OPEN", "fa")`. Prefixes:
 * status, quoteStatus, invite, decline, cond, incoterm. Unknown values come
 * back as they are.
 */
export function enumLabel(prefix: "status" | "quoteStatus" | "invite" | "decline" | "cond" | "incoterm", value: string, locale: Locale): string {
  const key = `${prefix}_${value}`;
  if (!(key in requestsShared.en)) return value;
  return makeT(requestsShared, locale)(key as SharedKey);
}

/** English labels, kept for the admin pages, which stay in English. */
export const STATUS_LABEL: Record<string, string> = {
  OPEN: "Open",
  PARTIALLY_AWARDED: "Partly awarded",
  CLOSED: "Closed, awaiting decision",
  AWARDED: "Awarded",
  CANCELLED: "Cancelled",
};

export const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-blue-600/15 text-blue-700",
  PARTIALLY_AWARDED: "bg-teal-600/15 text-teal-700",
  CLOSED: "bg-amber-600/15 text-amber-700",
  AWARDED: "bg-green-600/15 text-green-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

export const QUOTE_STATUS_LABEL: Record<string, string> = {
  SUBMITTED: "Submitted",
  WITHDRAWN: "Withdrawn",
  ACCEPTED: "Accepted",
  REJECTED: "Not selected",
};

/** Dollars typed by a person → integer cents, or null if it is not a price. */
export function toCents(v: string): number | null {
  const n = Number(v.replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

/** A date input's value for `d` in the viewer's own time zone. */
export function dateInputValue(d: Date): string {
  return d.toLocaleDateString("en-CA");
}
