"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { formatAmount } from "@/lib/money";
import { asCurrency } from "@/lib/currency";
import { taxQuoteFor } from "@/lib/totals";

type Ship = { name: string; company: string; address: string; city: string; region: string; postal: string; country: string; phone: string };

/**
 * Accept one quote. Collects the delivery details the order needs, shows the
 * total the buyer will be invoiced, and creates the order.
 */
export default function AwardButton({
  requestId, quoteId, lineIds, label, goodsCents, freightCents, currency = "CAD", defaults, buttonLabel = "Accept", disabled = false,
}: {
  /** Award these quote lines (the compare matrix) instead of the whole quote. */
  lineIds?: string[];
  buttonLabel?: string;
  disabled?: boolean;
  /** The quote currency; the order is invoiced in CAD, converted at award. */
  currency?: string;
  requestId: string;
  quoteId?: string;
  label: string;
  goodsCents: number;
  freightCents: number;
  defaults: Ship;
}) {
  const formatCents = (c: number) => formatAmount(c, asCurrency(currency));
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ship, setShip] = useState<Ship>(defaults);
  const [paymentMethod, setPaymentMethod] = useState<"contact" | "net30">("contact");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const tax = taxQuoteFor({ country: ship.country, region: ship.region });
  const taxCents = Math.round((goodsCents + freightCents) * tax.rate);
  const set = (k: keyof Ship, v: string) => setShip((s) => ({ ...s, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const res = await mutate<{ orderId: string }>(`/api/requests/${requestId}/award`, {
        body: lineIds?.length ? { lines: lineIds.map((quoteLineId) => ({ quoteLineId })), ship, paymentMethod, notes } : { quoteId, ship, paymentMethod, notes },
      });
      router.push(`/orders/${res.orderId}`);
    } catch (e) {
      setErr(errorMessage(e, "Could not accept this quote"));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn-primary w-full text-sm" onClick={() => setOpen(true)} disabled={disabled}>
        {buttonLabel}
      </button>
    );
  }

  const field = (k: keyof Ship, title: string, required = false) => (
    <div>
      <label className="label" htmlFor={`${quoteId ?? "lines"}-${k}`}>{title}</label>
      <input id={`${quoteId ?? "lines"}-${k}`} className="input" required={required} value={ship[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={`Accept ${label}`}>
      <form onSubmit={submit} className="card max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto">
        <div>
          <h2 className="text-lg font-bold">{lineIds?.length ? `Award ${label}` : <>Accept {label}&rsquo;s quote</>}</h2>
          <p className="text-sm text-slate-600">
            This places an order. Nothing is charged now: HubWeld calls you, then invoices you.
            {lineIds?.length ? " Lines you leave out stay open and can be awarded later." : " The other quotes are closed."}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("name", "Contact name", true)}
          {field("company", "Company")}
          <div className="sm:col-span-2">{field("address", "Street address", true)}</div>
          {field("city", "City", true)}
          {field("region", "Province")}
          {field("postal", "Postal code")}
          {field("country", "Country", true)}
          {field("phone", "Phone")}
        </div>
        <fieldset className="space-y-1 text-sm">
          <legend className="label">Payment</legend>
          <label className="flex items-center gap-2"><input type="radio" name="pm" checked={paymentMethod === "contact"} onChange={() => setPaymentMethod("contact")} /> Call me to arrange payment</label>
          <label className="flex items-center gap-2"><input type="radio" name="pm" checked={paymentMethod === "net30"} onChange={() => setPaymentMethod("net30")} /> Invoice on Net 30 terms (approved accounts)</label>
        </fieldset>
        <div>
          <label className="label" htmlFor={`${quoteId ?? "lines"}-notes`}>Notes (optional)</label>
          <input id={`${quoteId ?? "lines"}-notes`} className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <dl className="space-y-1 rounded-sm bg-slate-50 p-4 text-sm">
          <div className="flex justify-between"><dt className="text-slate-600">Goods</dt><dd className="font-mono">{formatCents(goodsCents)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">Freight</dt><dd className="font-mono">{formatCents(freightCents)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">{tax.label}</dt><dd className="font-mono">{tax.resolved ? formatCents(taxCents) : "—"}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-1 font-bold"><dt>Total, estimate</dt><dd className="font-mono">{formatCents(goodsCents + freightCents + taxCents)}</dd></div>
        </dl>
        {currency !== "CAD" && !lineIds?.length && <p className="text-xs text-slate-600">This quote is in {currency}. The order is invoiced in CAD, converted when you place it, including a currency conversion fee.</p>}
        {err && <p className="text-sm text-brand" role="alert">{err}</p>}
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>{busy ? "Placing order…" : "Place order"}</button>
          <button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>Back</button>
        </div>
      </form>
    </div>
  );
}
