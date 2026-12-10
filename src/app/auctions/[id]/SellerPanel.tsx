"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { errorMessage, mutate } from "@/lib/api";
import { formatCents } from "@/lib/money";
import type { AuctionView } from "@/lib/auction";
import { useLocale, useT } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/translate";
import { auctionLabel, auctionLabels, dayCount, sellerPanel } from "@/lib/i18n/messages/auctions";

/** The seller's (and admin's) side: bid count, then the ranked bids and the award. */
export default function SellerPanel({ lot }: { lot: AuctionView }) {
  const router = useRouter();
  const locale = useLocale();
  const t = useT(sellerPanel);
  const tl = useT(auctionLabels);
  const when = (iso: string) => formatDate(iso, locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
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
      setErr(errorMessage(e, t("error")));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    const reason = (lot.bidCount ?? 0) > 0 ? prompt(t("promptCancelReason")) : "";
    if (reason === null) return;
    if ((lot.bidCount ?? 0) === 0 && !confirm(t("confirmCancel"))) return;
    act(`/api/auctions/${lot.id}/cancel`, { reason });
  }

  const ended = ["AWARDED", "UNSOLD", "CANCELLED"].includes(lot.status);
  return (
    <div className="card space-y-3 text-sm">
      <h2 className="font-bold">{lot.viewer.isSeller ? t("yourLot") : t("admin")}</h2>
      {lot.reserveCents != null && <p className="text-slate-600">{t("reserve", { amount: formatCents(lot.reserveCents) })}</p>}
      {lot.status === "LIVE" && (
        <>
          <p>{t("bidsSoFar", { n: lot.bidCount ?? 0 })}</p>
          {lot.canExtend && (
            <div className="flex items-center gap-2">
              <select className="input w-28 py-1" aria-label={t("extendDays")} value={days} onChange={(e) => setDays(e.target.value)}>
                {[1, 2, 3, 5, 7].map((d) => <option key={d} value={d}>{dayCount(tl, d, true)}</option>)}
              </select>
              <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => act(`/api/auctions/${lot.id}/extend`, { days: Number(days) })}>{t("extendOnce")}</button>
            </div>
          )}
        </>
      )}
      {lot.status === "CLOSED" && <p>{t("chooseWinner", { date: when(lot.awardDeadline) })}</p>}
      {lot.bids && lot.bids.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-sm border border-slate-200">
          {lot.bids.map((b) => (
            <li key={b.id} className={`space-y-1 p-2.5 ${b.status === "WITHDRAWN" ? "opacity-50" : ""}`}>
              <div className="flex items-center justify-between">
                <strong>{formatCents(b.amountCents)}</strong>
                <span className="text-xs text-slate-500">{b.status === "ACTIVE" ? "" : auctionLabel(tl, "bid", b.status)}</span>
              </div>
              <div className="text-xs text-slate-600">
                {b.bidder?.company}{b.bidder?.city ? ` · ${b.bidder.city}` : ""} · {t("pastOrders", { n: b.bidder?.orders ?? 0 })}
              </div>
              {b.note && <div className="text-xs text-slate-500">&ldquo;{b.note}&rdquo;</div>}
              {lot.reserveCents != null && b.amountCents < lot.reserveCents && b.status === "ACTIVE" && <div className="text-xs font-semibold text-amber-800">{t("belowReserve")}</div>}
              {lot.status === "CLOSED" && b.status === "ACTIVE" && (
                <button
                  type="button"
                  className="btn-primary mt-1 py-1 text-xs"
                  disabled={busy}
                  onClick={() => confirm(t("confirmAward", { amount: formatCents(b.amountCents) })) && act(`/api/auctions/${lot.id}/award`, { bidId: b.id })}
                >
                  {t("accept")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {lot.status === "CLOSED" && (!lot.bids || lot.bids.every((b) => b.status !== "ACTIVE")) && <p className="text-slate-600">{t("noBids")}</p>}
      {lot.status === "AWARDED" && lot.orderId && (lot.viewer.isAdmin ? <Link href={`/admin/orders/${lot.orderId}`} className="text-brand underline">{t("openOrder")}</Link> : <p>{t("sold")}</p>)}
      {lot.status === "CANCELLED" && <p className="text-slate-600">{lot.cancelReason ? t("cancelledReason", { reason: lot.cancelReason }) : t("cancelled")}</p>}
      {!ended && <button type="button" className="text-xs text-slate-600 underline" disabled={busy} onClick={cancel}>{t("cancelLot")}</button>}
      {err && <p role="alert" className="text-brand">{err}</p>}
    </div>
  );
}
