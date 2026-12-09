"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import type { QueueRow } from "@/lib/org-approval";

type Action = "approveBuy" | "approveSell" | "revokeBuy" | "revokeSell" | "refuse";

const date = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });

export default function OrgDecision({ org }: { org: QueueRow }) {
  const router = useRouter();
  const [note, setNote] = useState(org.approvalNote);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function act(action: Action) {
    if ((action === "revokeBuy" || action === "revokeSell") && !confirm(`Take this approval away from ${org.name}? Their members are blocked at once.`)) return;
    setBusy(true);
    setErr("");
    try {
      await mutate(`/api/admin/organizations/${org.id}`, { method: "POST", body: { action, note } });
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const pendingBuy = !org.buyerApproved && !org.refused;
  const pendingSell = org.isSupplier && !org.supplierApproved && !org.refused;

  return (
    <li className={`rounded-xl border px-5 py-4 ${pendingBuy || pendingSell ? "border-amber-600/25 bg-amber-600/5" : "border-slate-200 bg-white"}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-slate-900">{org.name}</span>
            <span className="badge bg-slate-100">{org.kind === "COMPANY" ? `Company · ${org.members} members` : "Personal"}</span>
            {org.refused && <span className="badge border border-red-600/30 bg-red-600/10 text-red-700">Refused</span>}
            <span className={`badge ${org.buyerApproved ? "border border-emerald-600/30 bg-emerald-600/10 text-emerald-700" : "bg-slate-100"}`}>
              Buy {org.buyerApproved ? "approved" : "pending"}
            </span>
            {org.isSupplier && (
              <span className={`badge ${org.supplierApproved ? "border border-emerald-600/30 bg-emerald-600/10 text-emerald-700" : "bg-slate-100"}`}>
                Sell {org.supplierApproved ? "approved" : "pending"}
              </span>
            )}
          </div>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm text-slate-600 sm:grid-cols-2">
            <div>Owner: {org.owners.map((o) => `${o.name} <${o.email}>`).join(", ") || "—"}</div>
            <div>Applied {date(org.createdAt)}</div>
            <div>Legal name: {org.legalName || "—"}</div>
            <div>Country: {org.country || "—"} · Tax no.: {org.taxNumber || "—"}</div>
          </dl>
        </div>
      </div>
      <div className="mt-3 grid gap-2">
        <label className="sr-only" htmlFor={`note-${org.id}`}>Note for {org.name}</label>
        <input
          id={`note-${org.id}`}
          className="input py-1 text-sm"
          placeholder="Note (sent with the decision; required to refuse)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
        <div className="flex flex-wrap gap-2">
          {!org.buyerApproved && <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => act("approveBuy")}>Approve to buy</button>}
          {org.isSupplier && !org.supplierApproved && <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => act("approveSell")}>Approve to sell</button>}
          {!org.refused && (pendingBuy || pendingSell) && <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => act("refuse")}>Refuse</button>}
          {org.buyerApproved && <button type="button" className="text-sm font-semibold text-red-700 hover:underline disabled:opacity-50" disabled={busy} onClick={() => act("revokeBuy")}>Revoke buying</button>}
          {org.supplierApproved && <button type="button" className="text-sm font-semibold text-red-700 hover:underline disabled:opacity-50" disabled={busy} onClick={() => act("revokeSell")}>Revoke selling</button>}
        </div>
      </div>
    </li>
  );
}
