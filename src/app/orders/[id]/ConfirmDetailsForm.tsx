"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage, mutate } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { orders } from "@/lib/i18n/messages/orders";
import { common } from "@/lib/i18n/messages/common";

type Details = { name: string; company: string; address: string; city: string; region: string; postal: string; country: string; phone: string };

/** The auction winner confirms where the lot goes before HubWeld invoices it. */
export default function ConfirmDetailsForm({ orderId, initial }: { orderId: string; initial: Details }) {
  const router = useRouter();
  const t = useT(orders);
  const tc = useT(common);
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
      setErr(errorMessage(e, t("saveFailed")));
      setBusy(false);
    }
  }

  const field = (k: keyof Details, label: string, required = false) => (
    <label>
      <span className="label">{label}</span>
      <input className="input" dir={k === "phone" || k === "postal" ? "ltr" : undefined} value={v[k]} onChange={set(k)} required={required} />
    </label>
  );

  return (
    <form onSubmit={submit} className="card mt-6 grid gap-3 border-amber-400/50 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <h2 className="font-bold">{t("wonTitle")}</h2>
        <p className="text-sm text-slate-600">{t("wonLead")}</p>
      </div>
      {field("name", t("contactName"), true)}
      {field("company", t("company"))}
      <div className="sm:col-span-2">{field("address", t("street"), true)}</div>
      {field("city", t("city"), true)}
      {field("region", t("region"))}
      {field("postal", t("postal"))}
      {field("country", t("country"), true)}
      {field("phone", t("phone"))}
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>{busy ? tc("saving") : t("confirmDetails")}</button>
        {err && <p role="alert" className="text-sm text-brand">{err}</p>}
      </div>
    </form>
  );
}
