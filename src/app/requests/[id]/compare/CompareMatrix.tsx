"use client";
import { useMemo, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { formatAmount, formatCents } from "@/lib/money";
import { asCurrency, convert, RATES, type Currency } from "@/lib/currency";
import type { RequestView } from "@/lib/requests";
import AwardButton from "../AwardButton";
import { useT } from "@/lib/i18n/client";
import { compareQuotes } from "@/lib/i18n/messages/requests-quotes";

type Quote = RequestView["quotes"][number];
type Item = RequestView["items"][number];
type Ship = { name: string; company: string; address: string; city: string; region: string; postal: string; country: string; phone: string };

/** Indicative CAD, only to rank quotes in different currencies against each other. */
const cad = (cents: number, from: string) => convert(cents, asCurrency(from), "CAD", RATES);

export default function CompareMatrix({
  requestId, items, quotes, awardable, blockedReason, shipDefaults,
}: {
  requestId: string;
  items: Item[];
  quotes: Quote[];
  awardable: boolean;
  blockedReason: string;
  shipDefaults: Ship;
}) {
  const t = useT(compareQuotes);
  const now = Date.now();
  const live = (q: Quote) => new Date(q.validUntil).getTime() > now;
  // Which quote lines can still be chosen, per request line.
  const options = useMemo(() => {
    const m: Record<string, Array<{ q: Quote; l: Quote["lines"][number] }>> = {};
    for (const it of items) {
      m[it.id] = it.awarded
        ? []
        : quotes.flatMap((q) => q.lines.filter((l) => l.requestItemId === it.id && !l.awarded && live(q)).map((l) => ({ q, l })));
    }
    return m;
  }, [items, quotes]);
  const [chosen, setChosen] = useState<Record<string, string>>({});

  const best = (score: (o: { q: Quote; l: Quote["lines"][number] }) => number) => {
    const next: Record<string, string> = {};
    for (const it of items) {
      const opts = [...(options[it.id] ?? [])].sort((a, b) => score(a) - score(b));
      if (opts[0]) next[it.id] = opts[0].l.id;
    }
    setChosen(next);
  };
  const cheapest = (it: Item) => {
    const o = options[it.id] ?? [];
    return o.length > 1 ? Math.min(...o.map(({ q, l }) => cad(l.unitPriceCents * l.quantity, q.currency))) : null;
  };
  const fastest = (it: Item) => {
    const o = options[it.id] ?? [];
    return o.length > 1 ? Math.min(...o.map(({ l }) => l.leadTimeDays)) : null;
  };

  const picks = Object.entries(chosen)
    .map(([itemId, lineId]) => (options[itemId] ?? []).find((o) => o.l.id === lineId))
    .filter((o): o is { q: Quote; l: Quote["lines"][number] } => !!o);
  const pickedQuotes = [...new Map(picks.map((p) => [p.q.id, p.q])).values()];
  const currencies = [...new Set(pickedQuotes.map((q) => q.currency))];
  const one: Currency = currencies.length === 1 ? asCurrency(currencies[0]) : "CAD";
  const inOne = (cents: number, from: string) => (currencies.length === 1 ? cents : cad(cents, from));
  const goods = picks.reduce((a, { q, l }) => a + inOne(l.unitPriceCents * l.quantity, q.currency), 0);
  // Freight once per supplier, and not again if it was charged on an earlier award.
  const freight = pickedQuotes.filter((q) => !q.lines.some((l) => l.awarded)).reduce((a, q) => a + inOne(q.shippingCents, q.currency), 0);
  const split = pickedQuotes.filter((q) => !q.allowPartial && picks.filter((p) => p.q.id === q.id).length !== q.lines.filter((l) => !l.awarded).length);

  if (quotes.length === 0) return <p className="card text-sm text-slate-500">{t("noQuotes")}</p>;

  return (
    <div className="space-y-4">
      {awardable && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-sm" onClick={() => best(({ q, l }) => cad(l.unitPriceCents * l.quantity, q.currency))}>{t("cheapestPerLine")}</button>
          <button type="button" className="btn-secondary text-sm" onClick={() => best(({ q, l }) => l.leadTimeDays * 1e9 + cad(l.unitPriceCents * l.quantity, q.currency))}>{t("fastestPerLine")}</button>
          <button type="button" className="btn-secondary text-sm" onClick={() => setChosen({})}>{t("clear")}</button>
        </div>
      )}
      <div className="card -mx-4 overflow-x-auto sm:mx-0">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-start align-bottom">
              <th className="py-2 pe-3 font-semibold text-slate-500">{t("colLine")}</th>
              {quotes.map((q) => (
                <th key={q.id} className="px-3 py-2">
                  <div className="font-bold text-slate-900"><bdi>{q.label}</bdi></div>
                  <div className="flex items-center gap-1 text-xs font-normal text-slate-500">
                    {q.verified && <BadgeCheck size={12} className="text-green-700" />}
                    {q.verified ? t("verified") : t("unverified")} · {q.currency}
                    {q.revision > 1 && ` · ${t("rev", { n: q.revision })}`}
                  </div>
                  {!q.allowPartial && <div className="text-xs font-semibold text-amber-700">{t("allOrNothing")}</div>}
                  {!live(q) && <div className="text-xs font-semibold text-slate-500">{t("expired")}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const low = cheapest(it);
              const fast = fastest(it);
              return (
                <tr key={it.id} className="border-b border-slate-100 align-top">
                  <td className="py-2 pe-3 text-slate-700">
                    {it.quantity} × {it.description}
                    {it.awarded && <div className="text-xs font-semibold text-green-700">{t("awarded")}</div>}
                  </td>
                  {quotes.map((q) => {
                    const l = q.lines.find((x) => x.requestItemId === it.id);
                    if (!l) return <td key={q.id} className="px-3 py-2 text-slate-400">—</td>;
                    const pickable = awardable && (options[it.id] ?? []).some((o) => o.l.id === l.id);
                    const total = l.unitPriceCents * l.quantity;
                    const on = chosen[it.id] === l.id;
                    return (
                      <td key={q.id} className={`px-3 py-2 ${on || l.awarded ? "bg-green-600/10" : ""}`}>
                        <label className={`flex gap-2 ${pickable ? "cursor-pointer" : ""}`}>
                          {pickable && (
                            <input
                              type="radio"
                              name={`line-${it.id}`}
                              checked={on}
                              onChange={() => setChosen((c) => ({ ...c, [it.id]: l.id }))}
                              aria-label={t("forItem", { label: q.label, item: it.description })}
                            />
                          )}
                          <span>
                            <span className="font-mono">{formatAmount(total, asCurrency(q.currency))}</span>
                            {q.currency !== "CAD" && <span className="block text-xs text-slate-500">≈ {formatCents(total, "CAD", asCurrency(q.currency))}</span>}
                            <span className="block text-xs text-slate-500">
                              {l.quantity < it.quantity && <span className="font-semibold text-amber-700">{t("partialQty", { q: l.quantity, total: it.quantity })} · </span>}
                              {t("days", { n: l.leadTimeDays })}{l.countryOfOrigin && ` · ${l.countryOfOrigin}`}
                            </span>
                            {l.isSubstitute && <span className="block text-xs font-semibold text-amber-700">{t("substitute")}</span>}
                            <span className="mt-0.5 flex flex-wrap gap-1">
                              {low !== null && cad(total, q.currency) === low && <span className="badge bg-green-600/15 text-green-700">{t("cheapest")}</span>}
                              {fast !== null && l.leadTimeDays === fast && <span className="badge bg-blue-600/15 text-blue-700">{t("fastest")}</span>}
                              {l.awarded && <span className="badge bg-green-600/15 text-green-700">{t("awarded")}</span>}
                            </span>
                          </span>
                        </label>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="border-b border-slate-100">
              <td className="py-2 pe-3 text-slate-500">{t("freight")}</td>
              {quotes.map((q) => (
                <td key={q.id} className="px-3 py-2 font-mono">
                  {formatAmount(q.shippingCents, asCurrency(q.currency))}
                  {q.lines.some((l) => l.awarded) && <span className="block font-sans text-xs text-slate-500">{t("alreadyCharged")}</span>}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-2 pe-3 font-bold text-slate-900">{t("totalInclFreight")}</td>
              {quotes.map((q) => (
                <td key={q.id} className="px-3 py-2 font-mono font-bold">
                  {formatAmount(q.totalCents, asCurrency(q.currency))}
                  {q.currency !== "CAD" && <span className="block font-sans text-xs font-normal text-slate-500">≈ {formatCents(q.totalCents, "CAD", asCurrency(q.currency))}</span>}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="card flex flex-wrap items-center justify-between gap-4">
        <div className="text-sm">
          <div className="font-bold">
            {t("summary", { lines: picks.length, suppliers: pickedQuotes.length })}
          </div>
          <div className="text-slate-600">
            {t("goodsFreight", { goods: formatAmount(goods, one), freight: formatAmount(freight, one) })}{currencies.length > 1 && ` ${t("indicative")}`}
          </div>
          {split.length > 0 && (
            <p className="mt-1 font-semibold text-amber-700">{t("allOrNothingWarn", { labels: split.map((q) => q.label).join(", ") })}</p>
          )}
          {blockedReason && <p className="mt-1 text-slate-500">{blockedReason}</p>}
        </div>
        {awardable && (
          <div className="w-48">
            <AwardButton
              requestId={requestId}
              lineIds={picks.map((p) => p.l.id)}
              label={t("selectedLines", { n: picks.length })}
              goodsCents={goods}
              freightCents={freight}
              currency={one}
              defaults={shipDefaults}
              buttonLabel={t("awardSelected")}
              disabled={picks.length === 0 || split.length > 0}
            />
          </div>
        )}
      </div>
    </div>
  );
}
