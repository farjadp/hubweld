"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { mutate, errorMessage } from "@/lib/api";
import { MAX_EXTENSION_DAYS } from "@/lib/requests";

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
      {canEdit && <Link href={`/requests/${requestId}/edit`} className="btn-secondary w-full text-sm">Edit request</Link>}
      {canExtend && (
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="label" htmlFor="extend">Take quotes for longer</label>
            <select id="extend" className="input" value={days} onChange={(e) => setDays(e.target.value)}>
              {[3, 7, MAX_EXTENSION_DAYS].map((d) => (
                <option key={d} value={d}>+{d} days</option>
              ))}
            </select>
          </div>
          <button className="btn-secondary text-sm" disabled={busy} onClick={() => run(() => mutate(`/api/requests/${requestId}`, { method: "PATCH", body: { extendDays: Number(days) } }))}>
            Extend
          </button>
        </div>
      )}
      {canExtend && <p className="text-xs text-slate-500">You can extend once.</p>}
      {canCancel && (
        <button
          className="btn-secondary w-full text-sm"
          disabled={busy}
          onClick={() => confirm("Cancel this request? Every supplier who quoted is told it is closed.") && run(() => mutate(`/api/requests/${requestId}/cancel`))}
        >
          Cancel request
        </button>
      )}
      {err && <p className="text-sm text-brand" role="alert">{err}</p>}
    </div>
  );
}
