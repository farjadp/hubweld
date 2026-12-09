"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage, mutate } from "@/lib/api";

type Details = { name: string; company: string; address: string; city: string; region: string; postal: string; country: string; phone: string };

/** The auction winner confirms where the lot goes before HubWeld invoices it. */
export default function ConfirmDetailsForm({ orderId, initial }: { orderId: string; initial: Details }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof Details) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await mutate(`/api/orders/${orderId}/confirm-details`, { body: v });
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, "Could not save"));
      setBusy(false);
    }
  }

  const field = (k: keyof Details, label: string, required = false) => (
    <label>
      <span className="label">{label}</span>
      <input className="input" value={v[k]} onChange={set(k)} required={required} />
    </label>
  );

  return (
    <form onSubmit={submit} className="card mt-6 grid gap-3 border-amber-400/50 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <h2 className="font-bold">You won this lot. Confirm the delivery details</h2>
        <p className="text-sm text-slate-600">HubWeld invoices the order once you confirm. Please do it within 3 days.</p>
      </div>
      {field("name", "Contact name", true)}
      {field("company", "Company")}
      <div className="sm:col-span-2">{field("address", "Street address", true)}</div>
      {field("city", "City", true)}
      {field("region", "Province or state")}
      {field("postal", "Postal code")}
      {field("country", "Country", true)}
      {field("phone", "Phone")}
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Confirm details"}</button>
        {err && <p role="alert" className="text-sm text-brand">{err}</p>}
      </div>
    </form>
  );
}
