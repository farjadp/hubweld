"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { supplier } from "@/lib/i18n/messages/supplier";

export default function FulfillButton({ itemId, status }: { itemId: string; status: string }) {
  const router = useRouter();
  const t = useT(supplier);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (status === "FULFILLED") return <span className="badge border border-emerald-600/30 bg-emerald-600/10 text-emerald-700">{t("itemStatus_FULFILLED")}</span>;
  if (status === "CANCELLED") return <span className="badge bg-slate-100">{t("itemStatus_CANCELLED")}</span>;

  async function mark() {
    setBusy(true);
    setErr("");
    try {
      await mutate(`/api/supplier/order-items/${itemId}`, { body: { status: "FULFILLED" } });
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("fulfillError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="text-end">
      <button onClick={mark} disabled={busy} className="btn-primary text-xs">
        {busy ? "…" : t("markFulfilled")}
      </button>
      {err && <p className="mt-1 text-xs text-brand">{err}</p>}
    </div>
  );
}
