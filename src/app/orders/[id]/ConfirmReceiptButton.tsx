"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PackageCheck } from "lucide-react";
import { mutate, errorMessage } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { orders } from "@/lib/i18n/messages/orders";

export default function ConfirmReceiptButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const t = useT(orders);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function confirmReceipt() {
    if (!confirm(t("receiptConfirm"))) return;
    setBusy(true);
    setErr("");
    try {
      await mutate(`/api/orders/${orderId}/receive`);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("receiptFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button onClick={confirmReceipt} disabled={busy} className="btn-primary w-full">
        <PackageCheck size={16} /> {busy ? t("confirming") : t("confirmReceipt")}
      </button>
      {err && <p className="text-xs text-brand">{err}</p>}
    </div>
  );
}
