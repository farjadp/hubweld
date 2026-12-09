import { CONDITION_LABELS } from "@/lib/parts";
import type { T } from "@/lib/i18n/translate";
import type { ShopKey } from "@/lib/i18n/messages/shop";

type Part = { partNumber: string; condition: string; leadTimeDays: number; stock: number };

/** Condition in the viewer's language; unknown values pass through. */
export function conditionText(c: string, t: T<ShopKey>): string {
  return c in CONDITION_LABELS ? t(`cond_${c}` as ShopKey) : c;
}

/** "Ships from stock" or "Ships in N days/weeks", translated (mirrors leadTimeLabel). */
export function leadTimeText(days: number, t: T<ShopKey>): string {
  if (days <= 0) return t("shipsFromStock");
  if (days === 1) return t("shipsInOneDay");
  if (days % 7 === 0 && days >= 14) return t("shipsInWeeks", { n: days / 7 });
  return t("shipsInDays", { n: days });
}

/** Part number and condition under a product name on a card; nothing for a plain new item without one. */
export function CardPartLine({ p, t }: { p: Part; t: T<ShopKey> }) {
  const bits = [p.partNumber && t("pn", { pn: p.partNumber }), p.condition !== "NEW" && conditionText(p.condition, t)].filter(Boolean);
  if (!bits.length) return null;
  return <div className="truncate font-mono text-[11px] text-slate-500">{bits.join(" · ")}</div>;
}

/** "In stock", "Ships in 3 weeks" or "Backorder" for a card. */
export function cardAvailability(p: Part, t: T<ShopKey>): string {
  if (p.stock > 0) return p.leadTimeDays > 0 ? leadTimeText(p.leadTimeDays, t) : t("inStock");
  return t("backorder");
}
