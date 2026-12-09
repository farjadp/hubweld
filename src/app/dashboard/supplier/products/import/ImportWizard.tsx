"use client";

import { useState } from "react";
import Link from "next/link";
import type { ImportBatchDto, ImportPreviewDto } from "@/lib/import-view";

type Step = "upload" | "preview" | "done";
type Done = { batch: ImportBatchDto; errors: Array<{ row: number; column: string; message: string }>; drafts: boolean };

const ACTION_STYLE: Record<string, string> = {
  create: "bg-emerald-600/10 text-emerald-800",
  update: "bg-sky-600/10 text-sky-800",
  unchanged: "bg-slate-100 text-slate-600",
  error: "bg-red-600/10 text-red-800",
};

async function readError(res: Response): Promise<string> {
  const body = await res.json().catch(() => null);
  return body?.error ?? `Something went wrong (${res.status}).`;
}

export default function ImportWizard({ history }: { history: ImportBatchDto[] }) {
  const [step, setStep] = useState<Step>("upload");
  const [preview, setPreview] = useState<ImportPreviewDto | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [zeroMissing, setZeroMissing] = useState(false);
  const [confirmZero, setConfirmZero] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/supplier/imports", { method: "POST", body: fd });
    setBusy(false);
    if (!res.ok) return setError(await readError(res));
    setPreview(await res.json());
    setStep("preview");
  }

  async function remap(field: string, header: string) {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const mapping = { ...preview.mapping, [field]: header };
    const res = await fetch(`/api/supplier/imports/${preview.batch.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mapping }),
    });
    setBusy(false);
    if (!res.ok) return setError(await readError(res));
    setPreview(await res.json());
  }

  async function apply() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/supplier/imports/${preview.batch.id}/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ zeroMissing, confirmZeroMissing: confirmZero }),
    });
    setBusy(false);
    if (!res.ok) return setError(await readError(res));
    setDone(await res.json());
    setStep("done");
  }

  async function discard() {
    if (preview) {
      await fetch(`/api/supplier/imports/${preview.batch.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "DISCARDED" }),
      });
    }
    setPreview(null);
    setStep("upload");
  }

  const rows = preview?.rows.filter((r) => filter === "all" || r.action === filter) ?? [];
  const writes = preview ? preview.counts.create + preview.counts.update : 0;

  return (
    <div className="mt-6 grid gap-6">
      <ol className="flex gap-2 text-sm" aria-label="Steps">
        {(["upload", "preview", "done"] as const).map((s, i) => (
          <li key={s} className={`rounded-full px-3 py-1 ${step === s ? "bg-brand text-white" : "bg-slate-100 text-slate-600"}`} aria-current={step === s ? "step" : undefined}>
            {i + 1}. {s === "upload" ? "Upload" : s === "preview" ? "Check and map" : "Result"}
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="rounded-lg border border-red-600/30 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {step === "upload" && (
        <div className="card grid gap-4">
          <label className="grid gap-2">
            <span className="font-bold">Your inventory file</span>
            <input
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy}
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              className="text-sm"
            />
          </label>
          <p className="text-sm text-slate-600">
            Columns can have your own names; we match them and you can fix the match. Needed: a part number or SKU, a name,
            brand, price (CAD), stock and category. Rows match your existing products by SKU, otherwise by part number and condition.
          </p>
          <a href="/api/supplier/imports/template.xlsx" className="btn-secondary w-fit">Download the template</a>
          {busy && <p className="text-sm text-slate-600">Reading the file…</p>}
        </div>
      )}

      {step === "preview" && preview && (
        <>
          <section className="card">
            <h2 className="font-bold">Columns</h2>
            <p className="text-sm text-slate-600">Which column in “{preview.batch.originalName}” holds each field. We remember this for your next file.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {preview.fields.map((f) => (
                <label key={f.key} className="grid gap-1 text-sm">
                  <span className="text-slate-700">{f.label}</span>
                  <select
                    className="input"
                    value={preview.mapping[f.key as keyof typeof preview.mapping] ?? ""}
                    disabled={busy}
                    onChange={(e) => remap(f.key, e.target.value)}
                  >
                    <option value="">— not in file —</option>
                    {preview.headers.filter(Boolean).map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {preview.mappingProblems.length > 0 && (
              <ul className="mt-3 list-disc ps-5 text-sm text-red-800">{preview.mappingProblems.map((m) => <li key={m}>{m}</li>)}</ul>
            )}
          </section>

          {preview.mappingProblems.length === 0 && (
            <section className="card">
              <div className="flex flex-wrap items-center gap-2">
                {(["all", "create", "update", "unchanged", "error"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilter(k)}
                    className={`rounded-full px-3 py-1 text-sm ${filter === k ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}
                  >
                    {k === "all" ? `All ${preview.counts.total}` : `${k[0].toUpperCase()}${k.slice(1)} ${preview.counts[k]}`}
                  </button>
                ))}
                {preview.counts.error > 0 && (
                  <a href={`/api/supplier/imports/${preview.batch.id}/errors.csv`} className="ms-auto text-sm text-brand underline">Download errors (CSV)</a>
                )}
              </div>
              <div className="mt-3 max-h-[28rem] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white text-start text-slate-600">
                    <tr><th className="py-1 pe-2">Row</th><th className="pe-2">Result</th><th className="pe-2">Part / SKU</th><th className="pe-2">Name</th><th>Details</th></tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 500).map((r) => (
                      <tr key={r.row} className="border-t border-slate-100 align-top">
                        <td className="py-1 pe-2 tabular-nums text-slate-500">{r.row}</td>
                        <td className="pe-2"><span className={`badge ${ACTION_STYLE[r.action]}`}>{r.action}</span></td>
                        <td className="pe-2">{r.partNumber || r.sku}</td>
                        <td className="pe-2">{r.name}</td>
                        <td className="text-slate-600">
                          {r.errors.map((e, i) => <div key={i} className="text-red-800">{e.column}: {e.message}</div>)}
                          {r.changed && <div>Changes: {r.changed.join(", ")}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 500 && <p className="mt-2 text-sm text-slate-600">Showing the first 500 of {rows.length} rows.</p>}
              </div>
            </section>
          )}

          <section className="card grid gap-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={zeroMissing} onChange={(e) => { setZeroMissing(e.target.checked); setConfirmZero(false); }} className="mt-1" />
              <span>Set stock to 0 for my products that are not in this file (only your company’s products; skipped if any row fails to save).</span>
            </label>
            {zeroMissing && (
              <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
                <input type="checkbox" checked={confirmZero} onChange={(e) => setConfirmZero(e.target.checked)} className="mt-1" />
                <span>Yes, this file is my full stock list.</span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                disabled={busy || preview.mappingProblems.length > 0 || (writes === 0 && !zeroMissing) || (zeroMissing && !confirmZero)}
                onClick={apply}
              >
                {busy ? "Saving…" : `Apply: ${preview.counts.create} new, ${preview.counts.update} updated`}
              </button>
              <button type="button" className="btn-secondary" disabled={busy} onClick={discard}>Discard</button>
            </div>
            {preview.counts.error > 0 && <p className="text-sm text-slate-600">Rows with errors are skipped. Fix them in your file and upload it again.</p>}
          </section>
        </>
      )}

      {step === "done" && done && (
        <section className="card grid gap-2">
          <h2 className="text-xl font-black">Import finished</h2>
          <p>
            {done.batch.createdCount} new, {done.batch.updatedCount} updated, {done.batch.unchangedCount} unchanged,
            {" "}{done.batch.failedCount} not saved{done.batch.zeroMissing ? `, ${done.batch.zeroedCount} set to stock 0` : ""}.
          </p>
          {done.drafts && done.batch.createdCount > 0 && <p className="text-sm text-amber-900">New products were saved as drafts until your company is approved.</p>}
          {done.errors.length > 0 && <a href={`/api/supplier/imports/${done.batch.id}/errors.csv`} className="text-sm text-brand underline">Download the rows that were not saved (CSV)</a>}
          <div className="flex gap-2">
            <Link href="/dashboard/supplier/products" className="btn-primary">See my products</Link>
            <button type="button" className="btn-secondary" onClick={() => { setDone(null); setPreview(null); setStep("upload"); }}>Import another file</button>
          </div>
        </section>
      )}

      {history.length > 0 && step === "upload" && (
        <section>
          <h2 className="font-bold">Recent imports</h2>
          <ul className="mt-2 grid gap-1 text-sm">
            {history.map((b) => (
              <li key={b.id} className="flex flex-wrap gap-x-3 border-b border-slate-100 py-1">
                <span className="font-medium">{b.originalName || "file"}</span>
                <span className="text-slate-500">{new Date(b.createdAt).toLocaleString("en-CA")}</span>
                <span className="badge bg-slate-100">{b.status}</span>
                {b.status === "APPLIED" && <span>{b.createdCount} new · {b.updatedCount} updated · {b.failedCount} not saved</span>}
                {b.failedCount > 0 && <a href={`/api/supplier/imports/${b.id}/errors.csv`} className="text-brand underline">errors</a>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
