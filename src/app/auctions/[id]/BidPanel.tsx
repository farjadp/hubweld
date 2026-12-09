"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage, mutate } from "@/lib/api";
import { formatCents } from "@/lib/money";
import type { AuctionView } from "@/lib/auction";
import { useLocale, useT } from "@/lib/i18n/client";
import { formatDate, formatNumber } from "@/lib/i18n/translate";
import { bidPanel } from "@/lib/i18n/messages/auctions";

/** Place, raise or withdraw a sealed bid, with what the winner would pay. */
export default function BidPanel({ lot, taxRate }: { lot: AuctionView; taxRate: number }) {
  const router = useRouter();
  const locale = useLocale();
  const t = useT(bidPanel);
  const when = (iso: string) => formatDate(iso, locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const mine = lot.myBid && lot.myBid.status === "ACTIVE" ? lot.myBid : null;
  const [amount, setAmount] = useState(String(((mine?.amountCents ?? lot.openingBidCents) / 100).toFixed(2)));
  const [note, setNote] = useState(mine?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const cents = Math.round(Number(amount) * 100) || 0;
  const premium = Math.round((cents * lot.premiumBps) / 10_000);
  const tax = Math.round((cents + premium) * taxRate);

  async function act(path: string, method: "PUT" | "POST", body?: unknown) {
    setBusy(true);
    setErr("");
    try {
      await mutate(path, { method, body });
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("error")));
    } finally {
      setBusy(false);
    }
  }

  if (lot.status !== "LIVE") {
    return (
      <div className="card text-sm">
        {lot.myBid ? (
          <p>
            <strong>{t("yourBidIs", { amount: formatCents(lot.myBid.amountCents) })}</strong>{" "}
            {lot.myBid.status === "WON" ? t("won") : lot.myBid.status === "ACTIVE" ? t("deciding", { date: when(lot.awardDeadline) }) : lot.myBid.status === "WITHDRAWN" ? t("withdrew") : t("lost")}
          </p>
        ) : (
          <p className="text-slate-600">{t("biddingClosed")}</p>
        )}
      </div>
    );
  }

  return (
    <form
      className="card space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        act(`/api/auctions/${lot.id}/bid`, "PUT", { amountDollars: Number(amount), note });
      }}
    >
      <h2 className="font-bold">{mine ? t("yourBid") : t("placeSealed")}</h2>
      {mine && <p className="text-sm">{t("current", { amount: formatCents(mine.amountCents) })}</p>}
      <label className="block">
        <span className="label">{t("amount")}</span>
        <input className="input" dir="ltr" type="number" min={(mine?.amountCents ?? lot.openingBidCents) / 100} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">{t("note")}</span>
        <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} />
      </label>
      <dl className="space-y-0.5 rounded-sm bg-slate-50 p-2.5 text-xs text-slate-700">
        <div className="flex justify-between"><dt>{t("yourBid")}</dt><dd>{formatCents(cents)}</dd></div>
        {lot.premiumBps > 0 && <div className="flex justify-between"><dt>{t("premium", { pct: formatNumber(lot.premiumBps / 10_000, locale, { style: "percent", maximumFractionDigits: 2 }) })}</dt><dd>{formatCents(premium)}</dd></div>}
        <div className="flex justify-between"><dt>{t("tax")}</dt><dd>{formatCents(tax)}</dd></div>
        <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold"><dt>{t("totalIfWin")}</dt><dd>{formatCents(cents + premium + tax)}</dd></div>
      </dl>
      <p className="text-xs text-slate-500">{t("binding", { date: when(lot.awardDeadline) })}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? t("saving") : mine ? t("raise") : t("place")}</button>
        {mine && (
          <button type="button" className="text-sm text-slate-600 underline" disabled={busy} onClick={() => confirm(t("confirmWithdraw")) && act(`/api/auctions/${lot.id}/bid/withdraw`, "POST")}>
            {t("withdraw")}
          </button>
        )}
      </div>
      {err && <p role="alert" className="text-sm text-brand">{err}</p>}
    </form>
  );
}
