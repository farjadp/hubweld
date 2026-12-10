"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { XCircle } from "lucide-react";
import { mutate, errorMessage } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { orders } from "@/lib/i18n/messages/orders";

export default function CancelOrderButton({ orderId, label }: { orderId: string; label?: string }) {
  const router = useRouter();
  const t = useT(orders);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function cancel() {
    if (!confirm(t("cancelConfirm"))) return;
    setBusy(true);
    setErr("");
    try {
      await mutate(`/api/orders/${orderId}/cancel`);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("cancelFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button onClick={cancel} disabled={busy} className="btn-secondary w-full">
        <XCircle size={16} /> {busy ? t("cancelling") : label ?? t("cancelOrder")}
      </button>
      {err && <p className="text-xs text-brand">{err}</p>}
    </div>
  );
}
