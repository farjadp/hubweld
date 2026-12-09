"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { errorMessage, mutate } from "@/lib/api";
import { formatCents } from "@/lib/money";
import type { AuctionView } from "@/lib/auction";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The seller's (and admin's) side: bid count, then the ranked bids and the award. */
export default function SellerPanel({ lot }: { lot: AuctionView }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [days, setDays] = useState("3");

  async function act(path: string, body: unknown, ok?: (r: { orderId?: string }) => void) {
    setBusy(true);
    setErr("");
    try {
      const r = await mutate<{ orderId?: string }>(path, { body });
      ok?.(r);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    const reason = (lot.bidCount ?? 0) > 0 ? prompt("This lot has bids. Why are you cancelling? Bidders are told.") : "";
    if (reason === null) return;
    if ((lot.bidCount ?? 0) === 0 && !confirm("Cancel this lot?")) return;
    act(`/api/auctions/${lot.id}/cancel`, { reason });
  }

  const ended = ["AWARDED", "UNSOLD", "CANCELLED"].includes(lot.status);
  return (
    <div className="card space-y-3 text-sm">
      <h2 className="font-bold">{lot.viewer.isSeller ? "Your lot" : "Admin"}</h2>
      {lot.reserveCents != null && <p className="text-slate-600">Reserve (hidden from bidders): {formatCents(lot.reserveCents)}</p>}
      {lot.status === "LIVE" && (
        <>
          <p><strong>{lot.bidCount ?? 0}</strong> bid{lot.bidCount === 1 ? "" : "s"} so far. Amounts open when the lot closes.</p>
          {lot.canExtend && (
            <div className="flex items-center gap-2">
              <select className="input w-28 py-1" value={days} onChange={(e) => setDays(e.target.value)}>
                {[1, 2, 3, 5, 7].map((d) => <option key={d} value={d}>+{d} day{d === 1 ? "" : "s"}</option>)}
              </select>
              <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => act(`/api/auctions/${lot.id}/extend`, { days: Number(days) })}>Extend once</button>
            </div>
          )}
        </>
      )}
      {lot.status === "CLOSED" && <p>Choose a winner by <strong>{when(lot.awardDeadline)}</strong>, or the lot ends unsold.</p>}
      {lot.bids && lot.bids.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200">
          {lot.bids.map((b) => (
            <li key={b.id} className={`space-y-1 p-2.5 ${b.status === "WITHDRAWN" ? "opacity-50" : ""}`}>
              <div className="flex items-center justify-between">
                <strong>{formatCents(b.amountCents)}</strong>
                <span className="text-xs text-slate-500">{b.status === "ACTIVE" ? "" : b.status.toLowerCase()}</span>
              </div>
              <div className="text-xs text-slate-600">
                {b.bidder?.company}{b.bidder?.city ? ` · ${b.bidder.city}` : ""} · {b.bidder?.orders ?? 0} past order{b.bidder?.orders === 1 ? "" : "s"}
              </div>
              {b.note && <div className="text-xs text-slate-500">&ldquo;{b.note}&rdquo;</div>}
              {lot.reserveCents != null && b.amountCents < lot.reserveCents && b.status === "ACTIVE" && <div className="text-xs font-semibold text-amber-800">Below your reserve</div>}
              {lot.status === "CLOSED" && b.status === "ACTIVE" && (
                <button
                  type="button"
                  className="btn-primary mt-1 py-1 text-xs"
                  disabled={busy}
                  onClick={() => confirm(`Sell the lot for ${formatCents(b.amountCents)}? This creates the order.`) && act(`/api/auctions/${lot.id}/award`, { bidId: b.id })}
                >
                  Accept this bid
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {lot.status === "CLOSED" && (!lot.bids || lot.bids.every((b) => b.status !== "ACTIVE")) && <p className="text-slate-600">No bids to accept.</p>}
      {lot.status === "AWARDED" && lot.orderId && (lot.viewer.isAdmin ? <Link href={`/admin/orders/${lot.orderId}`} className="text-brand underline">Open the order</Link> : <p>Sold. HubWeld invoices the buyer; your payout follows delivery.</p>)}
      {lot.status === "CANCELLED" && <p className="text-slate-600">Cancelled{lot.cancelReason ? `: ${lot.cancelReason}` : ""}.</p>}
      {!ended && <button type="button" className="text-xs text-slate-600 underline" disabled={busy} onClick={cancel}>Cancel the lot</button>}
      {err && <p role="alert" className="text-brand">{err}</p>}
    </div>
  );
}
