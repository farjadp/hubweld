/** "closes in 3 days", "closes in 5 h", "closed" — shared by the board and detail pages. */
export function closesIn(closesAt: Date | string, now: Date = new Date()): string {
  const ms = new Date(closesAt).getTime() - now.getTime();
  if (ms <= 0) return "Closed";
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return "Closes in under an hour";
  if (hours < 48) return `Closes in ${hours} h`;
  return `Closes in ${Math.floor(hours / 24)} days`;
}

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
