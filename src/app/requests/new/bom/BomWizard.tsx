"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { errorMessage, mutate } from "@/lib/api";
import { formatCents } from "@/lib/money";
import { asCurrency, type Currency } from "@/lib/currency";
import { useLocale, useT } from "@/lib/i18n/client";
import { common } from "@/lib/i18n/messages/common";
import { bomWizard } from "@/lib/i18n/messages/requests-form";
import { enumLabel } from "../../format";
import type { BomMatch } from "@/lib/sourcing";
import { localizeError } from "@/lib/i18n/errors";

type Line = {
  row: number;
  partNumber: string;
  partKey: string;
  quantity: number;
  brand: string;
  description: string;
  error?: string;
  matches: BomMatch[];
};

/** "BUY:<productId>" | "ASK_MATCHED" | "ASK_ALL" | "SKIP" */
type Choice = string;

function defaultChoice(l: Line): Choice {
  if (l.error) return "SKIP";
  return l.matches.length > 0 ? "ASK_MATCHED" : "ASK_ALL";
}

export default function BomWizard({
  currency, canOrder, defaults,
}: {
  currency: Currency;
  canOrder: boolean;
  defaults: { shipCity: string; shipRegion: string };
}) {
  const router = useRouter();
  const locale = useLocale();
  const t = useT(bomWizard);
  const tc = useT(common);
  const [text, setText] = useState("");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState(() => t("defaultTitle"));
  const [shipCity, setShipCity] = useState(defaults.shipCity);
  const [shipRegion, setShipRegion] = useState(defaults.shipRegion);
  const [days, setDays] = useState("7");
  const [usedOk, setUsedOk] = useState(false);
  const [openToAll, setOpenToAll] = useState<"NOW" | "24H" | "NEVER">("24H");

  function loaded(d: { lines: Line[]; warning: string | null }) {
    setLines(d.lines);
    setChoices(d.lines.map(defaultChoice));
    setWarning(d.warning);
  }

  async function matchText(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      loaded(await mutate("/api/requests/bom/parse", { body: { text } }));
    } catch (e) {
      setErr(errorMessage(e, t("readError")));
    } finally {
      setBusy(false);
    }
  }

  async function matchFile(file: File) {
    setBusy(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/requests/bom/parse", { method: "POST", body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ? localizeError(d.error, locale) : t("fileError"));
      loaded(d);
    } catch (e) {
      setErr(errorMessage(e, t("fileError")));
    } finally {
      setBusy(false);
    }
  }

  const summary = useMemo(() => {
    const c = { buy: 0, matched: 0, all: 0, skip: 0 };
    choices.forEach((ch) => {
      if (ch.startsWith("BUY:")) c.buy++;
      else if (ch === "ASK_MATCHED") c.matched++;
      else if (ch === "ASK_ALL") c.all++;
      else c.skip++;
    });
    const suppliers = new Set(
      (lines ?? []).flatMap((l, i) => (choices[i] === "ASK_MATCHED" ? l.matches.map((m) => m.orgId) : []))
    ).size;
    return { ...c, suppliers };
  }, [choices, lines]);
  const asking = summary.matched + summary.all > 0;

  function setAll(pick: (l: Line) => Choice) {
    if (lines) setChoices(lines.map((l, i) => (l.error ? "SKIP" : pick(l) || choices[i])));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!lines) return;
    setBusy(true);
    setErr("");
    try {
      const r = await mutate<{ cartLines: number; request: { id: string } | null }>("/api/requests/bom", {
        body: {
          title,
          shipCity,
          shipRegion,
          closesAt: new Date(Date.now() + Number(days) * 86_400_000).toISOString(),
          conditions: usedOk ? ["NEW", "REFURBISHED", "USED"] : ["NEW"],
          openToAll,
          lines: lines
            .map((l, i) => {
              const ch = choices[i];
              const action = ch.startsWith("BUY:") ? "BUY" : ch;
              return {
                partNumber: l.partNumber,
                quantity: l.quantity,
                brand: l.brand,
                description: l.description,
                action,
                productId: ch.startsWith("BUY:") ? ch.slice(4) : null,
              };
            })
            .filter((l) => l.action !== "SKIP"),
        },
      });
      router.push(r.request ? `/requests/${r.request.id}` : "/cart");
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("sendError")));
      setBusy(false);
    }
  }

  if (!lines) {
    return (
      <div className="mt-6 grid max-w-3xl gap-4">
        <form onSubmit={matchText} className="card space-y-3">
          <label className="block">
            <span className="label">{t("pasteLines")}</span>
            <textarea
              dir="ltr"
              className="input font-mono text-sm"
              rows={10}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"4,075,177\t10\tLincoln\tContact tip 0.035\n169-728\t4\tMiller\tNozzle"}
            />
          </label>
          <p className="text-xs text-slate-500">{t("pasteHint")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={busy || !text.trim()}>{busy ? t("checking") : t("check")}</button>
            <label className="btn-secondary cursor-pointer">
              {t("upload")}
              <input type="file" accept=".xlsx,.csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && matchFile(e.target.files[0])} />
            </label>
          </div>
          {err && <p role="alert" className="text-sm text-brand">{err}</p>}
        </form>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-6">
      {warning && <p role="status" className="rounded border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">{warning}</p>}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className="btn-secondary text-sm" onClick={() => setAll((l) => {
          const m = l.matches.find((x) => x.stock >= l.quantity);
          return m ? `BUY:${m.productId}` : "";
        })}>{t("buyAllInStock")}</button>
        <button type="button" className="btn-secondary text-sm" onClick={() => setAll(() => "ASK_ALL")}>{t("askAll")}</button>
        <button type="button" className="text-slate-600 underline" onClick={() => { setLines(null); setChoices([]); }}>{t("startOver")}</button>
      </div>

      <div className="overflow-x-auto rounded-sm border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-start text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2">{t("colLine")}</th>
              <th className="px-3 py-2">{t("colPart")}</th>
              <th className="px-3 py-2 text-end">{t("colQty")}</th>
              <th className="px-3 py-2">{t("colOnHubweld")}</th>
              <th className="px-3 py-2">{t("colDo")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <tr key={i} className={l.error ? "bg-amber-50/60" : ""}>
                <td className="px-3 py-2 font-mono text-xs text-slate-500">{l.row}</td>
                <td className="px-3 py-2">
                  <div className="font-mono font-semibold">{l.partNumber || "—"}</div>
                  <div className="text-xs text-slate-500">{[l.brand, l.description].filter(Boolean).join(" · ")}</div>
                  {l.error && <div className="text-xs font-semibold text-amber-800">{localizeError(l.error, locale)}</div>}
                </td>
                <td className="px-3 py-2 text-end font-mono">{l.quantity || "—"}</td>
                <td className="px-3 py-2">
                  {l.matches.length === 0 ? (
                    <span className="text-slate-400">{l.error ? "" : t("noMatch")}</span>
                  ) : (
                    <ul className="space-y-1">
                      {l.matches.slice(0, 4).map((m) => (
                        <li key={m.productId} className="text-xs">
                          <Link href={`/shop/p/${m.slug}`} target="_blank" className="font-semibold text-slate-900 hover:underline">{m.supplier}</Link>
                          {" · "}{enumLabel("cond", m.condition, locale)}
                          {" · "}<span className={m.stock >= l.quantity ? "text-green-700" : "text-slate-500"}>{t("inStock", { n: m.stock })}</span>
                          {" · "}{formatCents(m.priceCents, currency, asCurrency(m.currency))}
                        </li>
                      ))}
                      {l.matches.length > 4 && <li className="text-xs text-slate-400">{t("more", { n: l.matches.length - 4 })}</li>}
                    </ul>
                  )}
                </td>
                <td className="px-3 py-2">
                  <select
                    aria-label={t("actionFor", { row: l.row })}
                    className="input min-w-[14rem] py-1 text-sm"
                    value={choices[i]}
                    disabled={!!l.error}
                    onChange={(e) => setChoices((c) => c.map((x, n) => (n === i ? e.target.value : x)))}
                  >
                    {l.matches.filter((m) => m.stock >= l.quantity).map((m) => (
                      <option key={m.productId} value={`BUY:${m.productId}`}>
                        {t("buyNowFrom", { supplier: m.supplier, price: formatCents(m.priceCents * l.quantity, currency, asCurrency(m.currency)) })}
                      </option>
                    ))}
                    {l.matches.length > 0 && <option value="ASK_MATCHED">{l.matches.length === 1 ? t("askMatchedOne") : t("askMatchedMany", { n: new Set(l.matches.map((m) => m.orgId)).size })}</option>}
                    <option value="ASK_ALL">{t("askEvery")}</option>
                    <option value="SKIP">{t("skip")}</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">{t("pricesIndicative", { currency })}</p>

      {asking && (
        <fieldset className="card grid gap-4 sm:grid-cols-2">
          <legend className="px-1 font-bold">{t("rfqLegend")}</legend>
          <label className="sm:col-span-2">
            <span className="label">{t("title")}</span>
            <input className="input" required minLength={4} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            <span className="label">{t("shipCity")}</span>
            <input className="input" required maxLength={120} value={shipCity} onChange={(e) => setShipCity(e.target.value)} />
          </label>
          <label>
            <span className="label">{t("region")}</span>
            <input className="input" maxLength={60} value={shipRegion} onChange={(e) => setShipRegion(e.target.value)} placeholder="ON" />
          </label>
          <label>
            <span className="label">{t("takeQuotesFor")}</span>
            <select className="input" value={days} onChange={(e) => setDays(e.target.value)}>
              {[2, 3, 7, 14].map((d) => (
                <option key={d} value={d}>{t("daysN", { n: d })}</option>
              ))}
            </select>
          </label>
          {summary.matched > 0 && (
            <label>
              <span className="label">{t("othersMayQuote")}</span>
              <select className="input" value={openToAll} onChange={(e) => setOpenToAll(e.target.value as typeof openToAll)}>
                <option value="24H">{t("after24")}</option>
                <option value="NOW">{t("rightAway")}</option>
                {summary.all === 0 && <option value="NEVER">{t("never")}</option>}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={usedOk} onChange={(e) => setUsedOk(e.target.checked)} /> {t("usedOk")}
          </label>
        </fieldset>
      )}

      <div className="card flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-700">
          {summary.buy > 0 && <>{t("toCart", { n: summary.buy })} </>}
          {asking && (
            <>
              {summary.matched > 0
                ? t("inRequestMatched", { n: summary.matched + summary.all, s: summary.suppliers })
                : t("inRequestAll", { n: summary.matched + summary.all })}{" "}
            </>
          )}
          {summary.skip > 0 && <span className="text-slate-500">{t("skipped", { n: summary.skip })}</span>}
        </p>
        <button className="btn-primary" disabled={busy || !canOrder || summary.buy + summary.matched + summary.all === 0}>
          {busy ? tc("sending") : asking ? t("sendRequest") : t("addToCart")}
        </button>
      </div>
      {err && <p role="alert" className="text-sm text-brand">{err}</p>}
    </form>
  );
}
