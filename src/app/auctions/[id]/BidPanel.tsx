"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage, mutate } from "@/lib/api";
import { formatCents } from "@/lib/money";
import type { AuctionView } from "@/lib/auction";

const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Place, raise or withdraw a sealed bid, with what the winner would pay. */
export default function BidPanel({ lot, taxRate }: { lot: AuctionView; taxRate: number }) {
  const router = useRouter();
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
      setErr(errorMessage(e, "Could not save the bid"));
    } finally {
      setBusy(false);
    }
  }

  if (lot.status !== "LIVE") {
    return (
      <div className="card text-sm">
        {lot.myBid ? (
          <p>
            Your bid: <strong>{formatCents(lot.myBid.amountCents)}</strong>.{" "}
            {lot.myBid.status === "WON" ? "You won this lot. Check your orders to confirm delivery." : lot.myBid.status === "ACTIVE" ? `The seller is deciding; your bid is binding until ${when(lot.awardDeadline)}.` : lot.myBid.status === "WITHDRAWN" ? "You withdrew it." : "Another bid was chosen, or the lot did not sell."}
          </p>
        ) : (
          <p className="text-slate-600">Bidding on this lot has closed.</p>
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
      <h2 className="font-bold">{mine ? "Your bid" : "Place a sealed bid"}</h2>
      {mine && <p className="text-sm">Current: <strong>{formatCents(mine.amountCents)}</strong>. You can raise it, or withdraw it before the close.</p>}
      <label className="block">
        <span className="label">Bid for the whole lot, CAD</span>
        <input className="input" type="number" min={(mine?.amountCents ?? lot.openingBidCents) / 100} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">Note to the seller (optional)</span>
        <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Pickup timing, questions" />
      </label>
      <dl className="space-y-0.5 rounded-sm bg-slate-50 p-2.5 text-xs text-slate-700">
        <div className="flex justify-between"><dt>Your bid</dt><dd>{formatCents(cents)}</dd></div>
        {lot.premiumBps > 0 && <div className="flex justify-between"><dt>Buyer&rsquo;s premium ({lot.premiumBps / 100}%)</dt><dd>{formatCents(premium)}</dd></div>}
        <div className="flex justify-between"><dt>Tax, about</dt><dd>{formatCents(tax)}</dd></div>
        <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold"><dt>Total due if you win, about</dt><dd>{formatCents(cents + premium + tax)}</dd></div>
      </dl>
      <p className="text-xs text-slate-500">Your bid is binding if the seller accepts it before {when(lot.awardDeadline)}.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : mine ? "Raise bid" : "Place bid"}</button>
        {mine && (
          <button type="button" className="text-sm text-slate-600 underline" disabled={busy} onClick={() => confirm("Withdraw your bid?") && act(`/api/auctions/${lot.id}/bid/withdraw`, "POST")}>
            Withdraw
          </button>
        )}
      </div>
      {err && <p role="alert" className="text-sm text-brand">{err}</p>}
    </form>
  );
}
