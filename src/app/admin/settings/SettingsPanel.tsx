"use client";

import { useState } from "react";
import { CURRENCIES, CURRENCY_LABEL, type Currency } from "@/lib/currency";
import type { SettingsView } from "@/lib/settings-view";

const HOUR = 3_600_000;

function age(iso: string | null): string {
  if (!iso) return "never";
  const h = Math.round((Date.now() - new Date(iso).getTime()) / HOUR);
  return h < 1 ? "under an hour ago" : h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

export default function SettingsPanel({ initial }: { initial: SettingsView }) {
  const [view, setView] = useState(initial);
  const [spread, setSpread] = useState((initial.spreadBps / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(key: string, value: unknown, confirm?: string) {
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, value, confirm }),
    });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) {
      setMessage({ ok: false, text: body?.error ?? `Could not save (${res.status}).` });
      return false;
    }
    setView(body);
    setMessage({ ok: true, text: "Saved." });
    return true;
  }

  async function saveSpread() {
    const pct = Number(spread);
    if (!Number.isFinite(pct) || pct < 0 || pct > 5 || !/^\d+(\.\d{1,2})?$/.test(spread.trim())) {
      setMessage({ ok: false, text: "Enter a percentage from 0.00 to 5.00, two decimals at most." });
      return;
    }
    await save("fx.spreadBps", Math.round(pct * 100));
  }

  async function toggleCurrency(c: Currency, on: boolean) {
    const next = on ? [...view.orderCurrencies, c] : view.orderCurrencies.filter((x) => x !== c);
    let confirm: string | undefined;
    if (on) {
      const typed = window.prompt(`Only enable ${c} if HubWeld can receive ${c} payments. Type ${c} to confirm.`);
      if (typed === null) return;
      confirm = typed;
    }
    await save("fx.orderCurrencies", CURRENCIES.filter((x) => next.includes(x)), confirm);
  }

  async function refresh() {
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/admin/settings/fx-refresh", { method: "POST" });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (body?.view) setView(body.view);
    setMessage(res.ok ? { ok: true, text: body?.skipped ? "Rates are already fresh." : "Rates refreshed." } : { ok: false, text: body?.error ?? "Refresh failed." });
  }

  return (
    <div className="mt-6 grid gap-6">
      {message && (
        <p role="status" className={`rounded-lg border p-3 text-sm ${message.ok ? "border-emerald-600/30 bg-emerald-50 text-emerald-900" : "border-red-600/30 bg-red-50 text-red-800"}`}>
          {message.text}
        </p>
      )}

      <section className="card grid gap-4">
        <h2 className="text-xl font-black">Currency</h2>

        <div className="grid gap-2">
          <label htmlFor="spread" className="font-bold">FX spread</label>
          <div className="flex items-center gap-2">
            <input id="spread" className="input w-28" inputMode="decimal" value={spread} onChange={(e) => setSpread(e.target.value)} disabled={busy} />
            <span>%</span>
            <button type="button" className="btn-primary" onClick={saveSpread} disabled={busy}>Save</button>
          </div>
          <p className="text-sm text-slate-600">Added to a line whose listing currency differs from the order currency. Applies to new orders only; existing orders keep the spread they were created with.</p>
        </div>

        <fieldset className="grid gap-2">
          <legend className="font-bold">Order currencies</legend>
          <p className="text-sm text-slate-600">Currencies buyers can be invoiced in. Turn one on only when HubWeld can receive it. Prices can be listed in all five either way.</p>
          <div className="flex flex-wrap gap-4">
            {CURRENCIES.map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={view.orderCurrencies.includes(c)}
                  disabled={busy || c === "CAD"}
                  onChange={(e) => toggleCurrency(c, e.target.checked)}
                />
                {CURRENCY_LABEL[c]}{c === "CAD" && <span className="text-slate-500">(always on)</span>}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">Exchange rates (per 1 CAD)</h3>
            <button type="button" className="btn-secondary text-sm" onClick={refresh} disabled={busy}>Refresh now</button>
          </div>
          <table className="w-full text-sm">
            <thead className="text-start text-slate-600"><tr><th className="py-1">Currency</th><th>Rate</th><th>As of</th><th>Source</th></tr></thead>
            <tbody>
              {view.rates.map((r) => (
                <tr key={r.currency} className="border-t border-slate-100">
                  <td className="py-1 font-medium">{r.currency}</td>
                  <td className="tabular-nums">{r.rate?.toFixed(4) ?? "—"}</td>
                  <td>
                    {age(r.asOf)}{" "}
                    {r.stale && <span className="badge ms-1 border border-red-600/30 bg-red-600/10 text-red-800">over 72 h: orders blocked</span>}
                  </td>
                  <td className="text-slate-500">{r.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-sm text-slate-600">A line or order in a currency whose rate is over 72 hours old is refused until the rates are refreshed.</p>
        </div>
      </section>

      <section className="card">
        <h2 className="font-bold">Change history</h2>
        {view.history.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">No changes yet.</p>
        ) : (
          <ul className="mt-2 grid gap-1 text-sm">
            {view.history.map((h, i) => (
              <li key={i} className="border-b border-slate-100 py-1">
                <span className="font-medium">{h.key}</span>: {h.before} → {h.after}
                <span className="text-slate-500"> · {h.by} · {new Date(h.at).toLocaleString("en-CA")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
