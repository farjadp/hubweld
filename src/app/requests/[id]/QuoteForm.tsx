"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { formatAmount } from "@/lib/money";
import { CURRENCIES, CURRENCY_LABEL, asCurrency } from "@/lib/currency";
import { feeCents, formatBps } from "@/lib/commission";
import { QUOTE_VALID_AFTER_CLOSE_DAYS, type Condition } from "@/lib/requests";
import { dateInputValue, enumLabel, toCents } from "../format";
import { useLocale, useT } from "@/lib/i18n/client";
import { common } from "@/lib/i18n/messages/common";
import { quoteForm } from "@/lib/i18n/messages/requests-quotes";

type Item = { id: string; description: string; brand: string; partNumber: string; quantity: number; conditions: Condition[] };
type ExistingLine = {
  requestItemId: string; quantity: number; unitPriceCents: number; condition: string; brand: string; partNumber: string; isSubstitute: boolean;
  leadTimeDays?: number | null; countryOfOrigin?: string;
};
type Line = { include: boolean; quantity: string; price: string; condition: Condition; brand: string; partNumber: string; isSubstitute: boolean; lead: string; origin: string };

/**
 * A supplier's quote: price what you can of each item, add freight and lead
 * time. The total shown is a preview; the server computes the real one.
 */
export default function QuoteForm({
  requestId, items, acceptSubstitute, closesAt, commissionBps, existing,
}: {
  requestId: string;
  items: Item[];
  acceptSubstitute: boolean;
  closesAt: string;
  commissionBps: number;
  existing: null | { currency?: string; shippingCents: number; leadTimeDays: number; validUntil: string; note: string; status: string; allowPartial?: boolean; lines: ExistingLine[] };
}) {
  const router = useRouter();
  const locale = useLocale();
  const t = useT(quoteForm);
  const tc = useT(common);
  const minValid = new Date(new Date(closesAt).getTime() + QUOTE_VALID_AFTER_CLOSE_DAYS * 86_400_000);
  const [lines, setLines] = useState<Line[]>(() =>
    items.map((it) => {
      const e = existing?.lines.find((l) => l.requestItemId === it.id);
      return {
        include: existing ? !!e : true,
        quantity: String(e?.quantity ?? it.quantity),
        price: e ? (e.unitPriceCents / 100).toFixed(2) : "",
        condition: (e?.condition as Condition) ?? it.conditions[0] ?? "NEW",
        brand: e?.brand ?? it.brand,
        partNumber: e?.partNumber ?? it.partNumber,
        isSubstitute: e?.isSubstitute ?? false,
        // Blank: the quote's lead time.
        lead: e?.leadTimeDays != null && e.leadTimeDays !== existing?.leadTimeDays ? String(e.leadTimeDays) : "",
        origin: e?.countryOfOrigin ?? "",
      };
    })
  );
  const [freight, setFreight] = useState(existing ? (existing.shippingCents / 100).toFixed(2) : "0");
  // Empty: the company's default currency, set by the server.
  const [currency, setCurrency] = useState(existing?.currency ?? "");
  const formatCents = (c: number) => formatAmount(c, asCurrency(currency || "CAD"));
  const curLabel = currency || t("companyCurrency");
  const [lead, setLead] = useState(String(existing?.leadTimeDays ?? 5));
  const [validOn, setValidOn] = useState(
    existing ? dateInputValue(new Date(existing.validUntil)) : dateInputValue(new Date(minValid.getTime() + 7 * 86_400_000))
  );
  const [note, setNote] = useState(existing?.note ?? "");
  const [allowPartial, setAllowPartial] = useState(existing?.allowPartial ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l)));

  const goods = useMemo(
    () => lines.reduce((a, l) => (l.include ? a + (toCents(l.price) ?? 0) * (Number(l.quantity) || 0) : a), 0),
    [lines]
  );
  const freightCents = Math.max(0, Math.round(Number(freight || 0) * 100));
  const fee = feeCents(goods, commissionBps);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setSaved(false);
    const chosen = lines
      .map((l, i) => ({ l, item: items[i] }))
      .filter(({ l }) => l.include);
    if (chosen.length === 0) return setErr(t("includeOne"));
    const bad = chosen.find(({ l }) => toCents(l.price) === null);
    if (bad) return setErr(t("enterPrice", { item: bad.item.description }));
    setBusy(true);
    try {
      await mutate(`/api/requests/${requestId}/quote`, {
        method: "PUT",
        body: {
          ...(currency ? { currency } : {}),
          shippingCents: freightCents,
          leadTimeDays: Number(lead),
          // End of the chosen day, the supplier's own time.
          validUntil: new Date(`${validOn}T23:59`).toISOString(),
          note,
          allowPartial,
          lines: chosen.map(({ l, item }) => ({
            leadTimeDays: l.lead.trim() === "" ? null : Number(l.lead),
            countryOfOrigin: l.origin.trim(),
            requestItemId: item.id,
            quantity: Number(l.quantity),
            unitPriceCents: toCents(l.price)!,
            condition: l.condition,
            brand: l.brand,
            partNumber: l.partNumber,
            isSubstitute: l.isSubstitute,
          })),
        },
      });
      setSaved(true);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("sendError")));
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (!confirm(t("withdrawConfirm"))) return;
    setBusy(true);
    try {
      await mutate(`/api/requests/${requestId}/quote/withdraw`);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("withdrawError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{existing && existing.status === "SUBMITTED" ? t("revise") : t("sendTitle")}</h2>
        <span className="text-xs text-slate-500">{t("onlyBuyer")}</span>
      </div>

      <ul className="space-y-3">
        {items.map((it, i) => {
          const l = lines[i];
          return (
            <li key={it.id} className={`rounded-sm border p-4 ${l.include ? "border-slate-300 bg-white" : "border-slate-200 bg-slate-50"}`}>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={l.include} onChange={(e) => setLine(i, { include: e.target.checked })} />
                <span>
                  <span className="font-semibold text-slate-900">{it.quantity} × {it.description}</span>
                  {(it.brand || it.partNumber) && <span className="block text-xs text-slate-500">{[it.brand, it.partNumber].filter(Boolean).join(" · ")}</span>}
                </span>
              </label>
              {l.include && (
                <div className="mt-3 grid gap-3 sm:grid-cols-4">
                  <div>
                    <label className="label" htmlFor={`q-${i}`}>{t("qty")}</label>
                    <input id={`q-${i}`} dir="ltr" className="input" type="number" min={1} max={it.quantity} required value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                  </div>
                  <div>
                    <label className="label" htmlFor={`p-${i}`}>{t("unitPrice", { cur: curLabel })}</label>
                    <input id={`p-${i}`} dir="ltr" className="input" inputMode="decimal" required value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} placeholder="0.00" />
                  </div>
                  <div>
                    <label className="label" htmlFor={`c-${i}`}>{t("condition")}</label>
                    <select id={`c-${i}`} className="input" value={l.condition} onChange={(e) => setLine(i, { condition: e.target.value as Condition })}>
                      {it.conditions.map((c) => (
                        <option key={c} value={c}>{enumLabel("cond", c, locale)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end text-sm text-slate-600">
                    {formatCents((toCents(l.price) ?? 0) * (Number(l.quantity) || 0))}
                  </div>
                  <div>
                    <label className="label" htmlFor={`lt-${i}`}>{t("leadDays")}</label>
                    <input id={`lt-${i}`} dir="ltr" className="input" type="number" min={0} max={365} value={l.lead} onChange={(e) => setLine(i, { lead: e.target.value })} placeholder={t("leadPlaceholder", { n: Number(lead) || 0 })} />
                  </div>
                  <div>
                    <label className="label" htmlFor={`o-${i}`}>{t("origin")}</label>
                    <input id={`o-${i}`} className="input" maxLength={60} value={l.origin} onChange={(e) => setLine(i, { origin: e.target.value })} placeholder={t("optional")} />
                  </div>
                  {acceptSubstitute && (
                    <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-4">
                      <input type="checkbox" checked={l.isSubstitute} onChange={(e) => setLine(i, { isSubstitute: e.target.checked })} />
                      {t("offeringSub")}
                    </label>
                  )}
                  {l.isSubstitute && (
                    <>
                      <div className="sm:col-span-2">
                        <label className="label" htmlFor={`b-${i}`}>{t("brandOffered")}</label>
                        <input id={`b-${i}`} className="input" value={l.brand} onChange={(e) => setLine(i, { brand: e.target.value })} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="label" htmlFor={`n-${i}`}>{t("partOffered")}</label>
                        <input id={`n-${i}`} dir="ltr" className="input" value={l.partNumber} onChange={(e) => setLine(i, { partNumber: e.target.value })} />
                      </div>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div>
        <label className="label" htmlFor="quote-currency">{t("currency")}</label>
        <select id="quote-currency" className="input w-56" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          <option value="">{t("companyDefault")}</option>
          {CURRENCIES.map((c) => <option key={c} value={c}>{CURRENCY_LABEL[c]}</option>)}
        </select>
        <p className="mt-1 text-xs text-slate-500">{t("currencyHint")}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="freight">{t("freightCur", { cur: curLabel })}</label>
          <input id="freight" dir="ltr" className="input" inputMode="decimal" value={freight} onChange={(e) => setFreight(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="lead">{t("leadDefault")}</label>
          <input id="lead" dir="ltr" className="input" type="number" min={0} max={365} required value={lead} onChange={(e) => setLead(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="valid">{t("validUntil")}</label>
          <input id="valid" className="input" type="date" required min={dateInputValue(minValid)} value={validOn} onChange={(e) => setValidOn(e.target.value)} />
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-1" checked={allowPartial} onChange={(e) => setAllowPartial(e.target.checked)} />
        <span>
          {t("allowPartial")}
          <span className="block text-xs text-slate-500">{t("allowPartialHint")}</span>
        </span>
      </label>
      <div>
        <label className="label" htmlFor="note">{t("noteToBuyer")}</label>
        <textarea id="note" className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} />
      </div>

      <dl className="space-y-1 rounded-sm bg-slate-50 p-4 text-sm">
        <div className="flex justify-between"><dt className="text-slate-600">{t("goods")}</dt><dd className="font-mono">{formatCents(goods)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-600">{t("freight")}</dt><dd className="font-mono">{formatCents(freightCents)}</dd></div>
        <div className="flex justify-between border-t border-slate-200 pt-1 font-bold"><dt>{t("buyerSees")}</dt><dd className="font-mono">{formatCents(goods + freightCents)}</dd></div>
        {commissionBps > 0 && (
          <div className="flex justify-between pt-1 text-slate-600">
            <dt>{t("fee", { pct: formatBps(commissionBps) })}</dt>
            <dd className="font-mono">{t("youReceive", { amount: formatCents(goods + freightCents - fee) })}</dd>
          </div>
        )}
      </dl>

      {err && <p className="text-sm text-brand" role="alert">{err}</p>}
      {saved && <p className="text-sm text-green-700">{t("sent")}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? tc("sending") : existing?.status === "SUBMITTED" ? t("update") : t("send")}</button>
        {existing?.status === "SUBMITTED" && (
          <button type="button" className="btn-secondary" onClick={withdraw} disabled={busy}>{t("withdraw")}</button>
        )}
      </div>
    </form>
  );
}
