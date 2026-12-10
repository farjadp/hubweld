"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { cart } from "@/lib/i18n/messages/cart";
import { common } from "@/lib/i18n/messages/common";

/**
 * Cart → "Ask for quotes instead": one invited request per seller, for
 * volume prices or terms. The lines leave the cart once the requests exist.
 */
export default function AskForQuotes({ sellerCount, defaultCity }: { sellerCount: number; defaultCity: string }) {
  const router = useRouter();
  const t = useT(cart);
  const tc = useT(common);
  const [open, setOpen] = useState(false);
  const [shipCity, setShipCity] = useState(defaultCity);
  const [shipRegion, setShipRegion] = useState("");
  const [note, setNote] = useState("");
  const [openLater, setOpenLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await mutate<{ requests: Array<{ id: string }> }>("/api/cart/to-request", {
        body: { shipCity, shipRegion, note, openToAllAfterHours: openLater ? 24 : null },
      });
      router.push(r.requests.length === 1 ? `/requests/${r.requests[0].id}` : "/dashboard/requests");
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("sendFailed")));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary mt-2 w-full" onClick={() => setOpen(true)}>
        {t("askInstead")}
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
      <p className="text-slate-700">
        {sellerCount === 1 ? t("askOneSeller") : t("askManySellers", { n: sellerCount })}
      </p>
      <label className="block">
        <span className="label">{t("shipToCity")}</span>
        <input className="input" required maxLength={120} value={shipCity} onChange={(e) => setShipCity(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">{t("region")}</span>
        <input className="input" maxLength={60} value={shipRegion} onChange={(e) => setShipRegion(e.target.value)} placeholder="ON" />
      </label>
      <label className="block">
        <span className="label">{t("note")}</span>
        <textarea className="input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="flex items-start gap-2 text-slate-700">
        <input type="checkbox" className="mt-1" checked={openLater} onChange={(e) => setOpenLater(e.target.checked)} />
        {t("openLater")}
      </label>
      {err && <p role="alert" className="text-brand">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? tc("sending") : t("sendRequests")}</button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>{tc("cancel")}</button>
      </div>
    </form>
  );
}
