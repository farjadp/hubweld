"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { formatAmount } from "@/lib/money";
import { asCurrency } from "@/lib/currency";
import { taxQuoteFor } from "@/lib/totals";
import { useT } from "@/lib/i18n/client";
import { common } from "@/lib/i18n/messages/common";
import { awardDialog } from "@/lib/i18n/messages/requests-quotes";

type Ship = { name: string; company: string; address: string; city: string; region: string; postal: string; country: string; phone: string };

/**
 * Accept one quote. Collects the delivery details the order needs, shows the
 * total the buyer will be invoiced, and creates the order.
 */
export default function AwardButton({
  requestId, quoteId, lineIds, label, goodsCents, freightCents, currency = "CAD", defaults, buttonLabel, disabled = false,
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
  const t = useT(awardDialog);
  const tc = useT(common);
  const [open, setOpen] = useState(false);
  const [ship, setShip] = useState<Ship>(defaults);
  const [paymentMethod, setPaymentMethod] = useState<"contact" | "net30">("contact");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const tax = taxQuoteFor({ country: ship.country, region: ship.region });
  const taxCents = Math.round((goodsCents + freightCents) * tax.rate);
  // lib/totals labels are English; rebuild them from the same facts.
  const taxLabel = !tax.resolved
    ? t("taxByProvince")
    : tax.rate === 0
      ? t("taxAtInvoice")
      : t("taxNamed", { detail: tax.label.replace(/^Tax \(|\)$/g, "") });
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
      setErr(errorMessage(e, t("acceptError")));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn-primary w-full text-sm" onClick={() => setOpen(true)} disabled={disabled}>
        {buttonLabel ?? t("accept")}
      </button>
    );
  }

  const field = (k: keyof Ship, title: string, required = false, ltr = false) => (
    <div>
      <label className="label" htmlFor={`${quoteId ?? "lines"}-${k}`}>{title}</label>
      <input id={`${quoteId ?? "lines"}-${k}`} dir={ltr ? "ltr" : undefined} className="input" required={required} value={ship[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={t("acceptAria", { label })}>
      <form onSubmit={submit} className="card max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto">
        <div>
          <h2 className="text-lg font-bold">{lineIds?.length ? t("awardTitle", { label }) : t("acceptTitle", { label })}</h2>
          <p className="text-sm text-slate-600">
            {t("placesOrder")} {lineIds?.length ? t("linesStayOpen") : t("othersClosed")}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("name", t("contactName"), true)}
          {field("company", t("company"))}
          <div className="sm:col-span-2">{field("address", t("street"), true)}</div>
          {field("city", t("city"), true)}
          {field("region", t("province"))}
          {field("postal", t("postal"), false, true)}
          {field("country", t("country"), true)}
          {field("phone", t("phone"), false, true)}
        </div>
        <fieldset className="space-y-1 text-sm">
          <legend className="label">{t("payment")}</legend>
          <label className="flex items-center gap-2"><input type="radio" name="pm" checked={paymentMethod === "contact"} onChange={() => setPaymentMethod("contact")} /> {t("payContact")}</label>
          <label className="flex items-center gap-2"><input type="radio" name="pm" checked={paymentMethod === "net30"} onChange={() => setPaymentMethod("net30")} /> {t("payNet30")}</label>
        </fieldset>
        <div>
          <label className="label" htmlFor={`${quoteId ?? "lines"}-notes`}>{t("notesOpt")}</label>
          <input id={`${quoteId ?? "lines"}-notes`} className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <dl className="space-y-1 rounded-sm bg-slate-50 p-4 text-sm">
          <div className="flex justify-between"><dt className="text-slate-600">{t("goods")}</dt><dd className="font-mono">{formatCents(goodsCents)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">{t("freight")}</dt><dd className="font-mono">{formatCents(freightCents)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">{taxLabel}</dt><dd className="font-mono">{tax.resolved ? formatCents(taxCents) : "—"}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-1 font-bold"><dt>{t("totalEstimate")}</dt><dd className="font-mono">{formatCents(goodsCents + freightCents + taxCents)}</dd></div>
        </dl>
        {currency !== "CAD" && !lineIds?.length && <p className="text-xs text-slate-600">{t("foreignCurrency", { currency })}</p>}
        {err && <p className="text-sm text-brand" role="alert">{err}</p>}
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>{busy ? t("placing") : t("placeOrder")}</button>
          <button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>{tc("back")}</button>
        </div>
      </form>
    </div>
  );
}
