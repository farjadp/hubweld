"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";

/**
 * "Request a quote" on a product page: asks this seller for a price on a
 * quantity, as an invited request. Signed-out visitors are sent to sign in.
 */
export default function RequestQuoteForm({
  productId, signedIn, defaultCity, defaultRegion,
}: {
  productId: string;
  signedIn: boolean;
  defaultCity: string;
  defaultRegion: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("10");
  const [shipCity, setShipCity] = useState(defaultCity);
  const [shipRegion, setShipRegion] = useState(defaultRegion);
  const [neededBy, setNeededBy] = useState("");
  const [note, setNote] = useState("");
  const [openLater, setOpenLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  function start() {
    if (!signedIn) {
      router.push(`/login?callbackUrl=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await mutate<{ id: string }>(`/api/products/${productId}/request-quote`, {
        body: {
          quantity: Number(quantity),
          shipCity,
          shipRegion,
          neededBy: neededBy || null,
          note,
          openToAllAfterHours: openLater ? 24 : null,
        },
      });
      router.push(`/requests/${r.id}`);
    } catch (e) {
      setErr(errorMessage(e, "Could not send the request"));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={start} className="btn-secondary w-full">
        Request a quote
      </button>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-sm border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm text-slate-700">Ask this seller for a price on a larger quantity or different terms. The seller is notified now.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Quantity</span>
          <input className="input" type="number" min="1" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </label>
        <label>
          <span className="label">Needed by (optional)</span>
          <input className="input" type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
        </label>
        <label>
          <span className="label">Ship to city</span>
          <input className="input" required maxLength={120} value={shipCity} onChange={(e) => setShipCity(e.target.value)} />
        </label>
        <label>
          <span className="label">Province or state</span>
          <input className="input" maxLength={60} value={shipRegion} onChange={(e) => setShipRegion(e.target.value)} placeholder="ON" />
        </label>
      </div>
      <label className="block">
        <span className="label">Note (optional)</span>
        <textarea className="input" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-1" checked={openLater} onChange={(e) => setOpenLater(e.target.checked)} />
        If this seller hasn&rsquo;t quoted in 24 hours, let other verified suppliers quote too
      </label>
      {err && <p role="alert" className="text-sm text-brand">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? "Sending…" : "Send request"}</button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
