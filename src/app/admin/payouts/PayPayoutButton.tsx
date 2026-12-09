"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote } from "lucide-react";
import { mutate, errorMessage } from "@/lib/api";
import { formatCents } from "@/lib/money";

const METHODS = [
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "EXCHANGE", label: "Exchange house" },
  { value: "OTHER", label: "Other" },
] as const;

/** Record that HubWeld sent a supplier its money. */
export default function PayPayoutButton({
  payoutId, netCents, supplierName, onHold,
}: {
  payoutId: string;
  netCents: number;
  supplierName: string;
  onHold: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<(typeof METHODS)[number]["value"]>("BANK_TRANSFER");
  const [reference, setReference] = useState("");
  // Today in the admin's own time zone; toISOString would give UTC's date.
  const [paidAt, setPaidAt] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      // A bare date parses as midnight UTC, which is the previous evening in
      // Canada and showed as the wrong day. Noon UTC is the same date in every
      // Canadian zone.
      await mutate(`/api/admin/payouts/${payoutId}/pay`, { body: { method, reference, paidAt: `${paidAt}T12:00:00Z`, notes } });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, "Could not record this payout"));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className={onHold ? "btn-secondary text-sm" : "btn-primary text-sm"} onClick={() => setOpen(true)}>
        <Banknote size={16} /> {onHold ? "Pay early" : "Mark paid"}
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 grid w-full gap-3 rounded-sm border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
      <p className="text-sm text-slate-700 sm:col-span-2">
        Sending <strong>{formatCents(netCents)}</strong> to {supplierName}.
        {onHold && " This payout is still on hold: the buyer has not paid, or the goods have not arrived."}
      </p>
      <label className="block">
        <span className="label">Method</span>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
          {METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">Paid on</span>
        <input className="input" type="date" required value={paidAt} onChange={(e) => setPaidAt(e.target.value)} />
      </label>
      <label className="block sm:col-span-2">
        <span className="label">Transfer reference</span>
        <input className="input" required value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Bank or havaleh reference" />
      </label>
      <label className="block sm:col-span-2">
        <span className="label">{onHold ? "Why pay early (required)" : "Notes"}</span>
        <input className="input" required={onHold} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      {err && <p className="text-sm text-brand sm:col-span-2">{err}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Record payout"}</button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
