"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { mutate, errorMessage } from "@/lib/api";
import { MAX_EXTENSION_DAYS } from "@/lib/requests";
import { useT } from "@/lib/i18n/client";
import { requestDetail } from "@/lib/i18n/messages/requests-detail";

/** The buyer's (or an admin's) controls: edit before any quote, extend once, cancel. */
export default function RequestActions({
  requestId, canEdit, canExtend, canCancel,
}: {
  requestId: string;
  canEdit: boolean;
  canExtend: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const t = useT(requestDetail);
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit && !canExtend && !canCancel) return null;
  return (
    <div className="card space-y-3">
      {canEdit && <Link href={`/requests/${requestId}/edit`} className="btn-secondary w-full text-sm">{t("editRequest")}</Link>}
      {canExtend && (
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="label" htmlFor="extend">{t("extendLabel")}</label>
            <select id="extend" className="input" value={days} onChange={(e) => setDays(e.target.value)}>
              {[3, 7, MAX_EXTENSION_DAYS].map((d) => (
                <option key={d} value={d}>{t("plusDays", { n: d })}</option>
              ))}
            </select>
          </div>
          <button className="btn-secondary text-sm" disabled={busy} onClick={() => run(() => mutate(`/api/requests/${requestId}`, { method: "PATCH", body: { extendDays: Number(days) } }))}>
            {t("extend")}
          </button>
        </div>
      )}
      {canExtend && <p className="text-xs text-slate-500">{t("extendOnce")}</p>}
      {canCancel && (
        <button
          className="btn-secondary w-full text-sm"
          disabled={busy}
          onClick={() => confirm(t("cancelConfirm")) && run(() => mutate(`/api/requests/${requestId}/cancel`))}
        >
          {t("cancelRequest")}
        </button>
      )}
      {err && <p className="text-sm text-brand" role="alert">{err}</p>}
    </div>
  );
}
