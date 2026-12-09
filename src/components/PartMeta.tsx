import { conditionLabel, leadTimeLabel } from "@/lib/parts";

type Part = { partNumber: string; condition: string; leadTimeDays: number; stock: number };

/** Part number and condition under a product name on a card; nothing for a plain new item without one. */
export function CardPartLine({ p }: { p: Part }) {
  const bits = [p.partNumber && `PN ${p.partNumber}`, p.condition !== "NEW" && conditionLabel(p.condition)].filter(Boolean);
  if (!bits.length) return null;
  return <div className="truncate font-mono text-[11px] text-slate-500">{bits.join(" · ")}</div>;
}

/** "In stock", "Ships in 3 weeks" or "Backorder" for a card. */
export function cardAvailability(p: Part): string {
  if (p.stock > 0) return p.leadTimeDays > 0 ? leadTimeLabel(p.leadTimeDays) : "In stock";
  return "Backorder";
}
