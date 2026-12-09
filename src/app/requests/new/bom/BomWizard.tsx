"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { errorMessage, mutate } from "@/lib/api";
import { formatCents } from "@/lib/money";
import { asCurrency, type Currency } from "@/lib/currency";
import { conditionLabel } from "@/lib/parts";
import type { BomMatch } from "@/lib/sourcing";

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
  const [text, setText] = useState("");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("Parts list");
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
      setErr(errorMessage(e, "Could not read the list"));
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
      if (!res.ok) throw new Error(d.error || "Could not read the file");
      loaded(d);
    } catch (e) {
      setErr(errorMessage(e, "Could not read the file"));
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
      setErr(errorMessage(e, "Could not send"));
      setBusy(false);
    }
  }

  if (!lines) {
    return (
      <div className="mt-6 grid max-w-3xl gap-4">
        <form onSubmit={matchText} className="card space-y-3">
          <label className="block">
            <span className="label">Paste lines</span>
            <textarea
              className="input font-mono text-sm"
              rows={10}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"4,075,177\t10\tLincoln\tContact tip 0.035\n169-728\t4\tMiller\tNozzle"}
            />
          </label>
          <p className="text-xs text-slate-500">Part number, quantity, brand, description. Tabs (from Excel), commas or semicolons. Up to 200 lines.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={busy || !text.trim()}>{busy ? "Checking…" : "Check against stock"}</button>
            <label className="btn-secondary cursor-pointer">
              Upload .xlsx or .csv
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
        })}>Buy everything in stock</button>
        <button type="button" className="btn-secondary text-sm" onClick={() => setAll(() => "ASK_ALL")}>Ask everyone for all</button>
        <button type="button" className="text-slate-600 underline" onClick={() => { setLines(null); setChoices([]); }}>Start over</button>
      </div>

      <div className="overflow-x-auto rounded-sm border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2">Line</th>
              <th className="px-3 py-2">Part</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2">On HubWeld</th>
              <th className="px-3 py-2">Do</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <tr key={i} className={l.error ? "bg-amber-50/60" : ""}>
                <td className="px-3 py-2 font-mono text-xs text-slate-500">{l.row}</td>
                <td className="px-3 py-2">
                  <div className="font-mono font-semibold">{l.partNumber || "—"}</div>
                  <div className="text-xs text-slate-500">{[l.brand, l.description].filter(Boolean).join(" · ")}</div>
                  {l.error && <div className="text-xs font-semibold text-amber-800">{l.error}</div>}
                </td>
                <td className="px-3 py-2 text-right font-mono">{l.quantity || "—"}</td>
                <td className="px-3 py-2">
                  {l.matches.length === 0 ? (
                    <span className="text-slate-400">{l.error ? "" : "No match"}</span>
                  ) : (
                    <ul className="space-y-1">
                      {l.matches.slice(0, 4).map((m) => (
                        <li key={m.productId} className="text-xs">
                          <Link href={`/shop/p/${m.slug}`} target="_blank" className="font-semibold text-slate-900 hover:underline">{m.supplier}</Link>
                          {" · "}{conditionLabel(m.condition)}
                          {" · "}<span className={m.stock >= l.quantity ? "text-green-700" : "text-slate-500"}>{m.stock} in stock</span>
                          {" · "}{formatCents(m.priceCents, currency, asCurrency(m.currency))}
                        </li>
                      ))}
                      {l.matches.length > 4 && <li className="text-xs text-slate-400">+ {l.matches.length - 4} more</li>}
                    </ul>
                  )}
                </td>
                <td className="px-3 py-2">
                  <select
                    aria-label={`Action for line ${l.row}`}
                    className="input min-w-[14rem] py-1 text-sm"
                    value={choices[i]}
                    disabled={!!l.error}
                    onChange={(e) => setChoices((c) => c.map((x, n) => (n === i ? e.target.value : x)))}
                  >
                    {l.matches.filter((m) => m.stock >= l.quantity).map((m) => (
                      <option key={m.productId} value={`BUY:${m.productId}`}>
                        Buy now from {m.supplier} · {formatCents(m.priceCents * l.quantity, currency, asCurrency(m.currency))}
                      </option>
                    ))}
                    {l.matches.length > 0 && <option value="ASK_MATCHED">Ask the {l.matches.length === 1 ? "matched supplier" : `${new Set(l.matches.map((m) => m.orgId)).size} matched suppliers`}</option>}
                    <option value="ASK_ALL">Ask every supplier</option>
                    <option value="SKIP">Skip</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Prices in {currency} are indicative; the cart and checkout show what you pay.</p>

      {asking && (
        <fieldset className="card grid gap-4 sm:grid-cols-2">
          <legend className="px-1 font-bold">The request for quotes</legend>
          <label className="sm:col-span-2">
            <span className="label">Title</span>
            <input className="input" required minLength={4} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            <span className="label">Ship to city</span>
            <input className="input" required maxLength={120} value={shipCity} onChange={(e) => setShipCity(e.target.value)} />
          </label>
          <label>
            <span className="label">Province or state</span>
            <input className="input" maxLength={60} value={shipRegion} onChange={(e) => setShipRegion(e.target.value)} placeholder="ON" />
          </label>
          <label>
            <span className="label">Take quotes for</span>
            <select className="input" value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="2">2 days</option>
              <option value="3">3 days</option>
              <option value="7">7 days</option>
              <option value="14">14 days</option>
            </select>
          </label>
          {summary.matched > 0 && (
            <label>
              <span className="label">Other suppliers may quote</span>
              <select className="input" value={openToAll} onChange={(e) => setOpenToAll(e.target.value as typeof openToAll)}>
                <option value="24H">After 24 hours</option>
                <option value="NOW">Right away</option>
                {summary.all === 0 && <option value="NEVER">Never: only the matched suppliers</option>}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={usedOk} onChange={(e) => setUsedOk(e.target.checked)} /> Refurbished or used parts are acceptable
          </label>
        </fieldset>
      )}

      <div className="card flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-700">
          {summary.buy > 0 && <><strong>{summary.buy}</strong> to the cart. </>}
          {asking && (
            <>
              <strong>{summary.matched + summary.all}</strong> in one request
              {summary.matched > 0 ? `, sent first to ${summary.suppliers} matched supplier${summary.suppliers === 1 ? "" : "s"}` : ", open to every verified supplier"}.{" "}
            </>
          )}
          {summary.skip > 0 && <span className="text-slate-500">{summary.skip} skipped.</span>}
        </p>
        <button className="btn-primary" disabled={busy || !canOrder || summary.buy + summary.matched + summary.all === 0}>
          {busy ? "Sending…" : asking ? "Send request" : "Add to cart"}
        </button>
      </div>
      {err && <p role="alert" className="text-sm text-brand">{err}</p>}
    </form>
  );
}
