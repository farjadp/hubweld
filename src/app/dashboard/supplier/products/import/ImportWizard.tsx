"use client";

import { useState } from "react";
import Link from "next/link";
import type { ImportBatchDto, ImportPreviewDto } from "@/lib/import-view";
import { useLocale, useT } from "@/lib/i18n/client";
import { supplierImport } from "@/lib/i18n/messages/supplier";
import { common } from "@/lib/i18n/messages/common";
import { formatDate } from "@/lib/i18n/translate";
import { localizeError } from "@/lib/i18n/errors";

type ImportKey = keyof typeof supplierImport.en;

type Step = "upload" | "preview" | "done";
type Done = { batch: ImportBatchDto; errors: Array<{ row: number; column: string; message: string }>; drafts: boolean };

const ACTION_STYLE: Record<string, string> = {
  create: "bg-emerald-600/10 text-emerald-800",
  update: "bg-sky-600/10 text-sky-800",
  unchanged: "bg-slate-100 text-slate-600",
  error: "bg-red-600/10 text-red-800",
};

/** The API's error text, or null so the caller can show a translated fallback. */
async function readError(res: Response): Promise<string | null> {
  const body = await res.json().catch(() => null);
  return typeof body?.error === "string" ? body.error : null;
}

export default function ImportWizard({ history }: { history: ImportBatchDto[] }) {
  const t = useT(supplierImport);
  const tc = useT(common);
  const locale = useLocale();
  /** Translates a dynamic key when it exists, otherwise shows the raw value. */
  const tk = (key: string, raw: string) => (key in supplierImport.en ? t(key as ImportKey) : raw);
  const fail = async (res: Response) => {
    const msg = await readError(res);
    setError(msg ? localizeError(msg, locale) : t("genericError", { status: res.status }));
  };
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
    if (!res.ok) return fail(res);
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
    if (!res.ok) return fail(res);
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
    if (!res.ok) return fail(res);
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
      <ol className="flex gap-2 text-sm" aria-label={t("steps")}>
        {(["upload", "preview", "done"] as const).map((s, i) => (
          <li key={s} className={`rounded-full px-3 py-1 ${step === s ? "bg-brand text-white" : "bg-slate-100 text-slate-600"}`} aria-current={step === s ? "step" : undefined}>
            {t("stepN", { n: i + 1, label: t(`step_${s}`) })}
          </li>
        ))}
      </ol>

      {error && <p role="alert" className="rounded-lg border border-red-600/30 bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {step === "upload" && (
        <div className="card grid gap-4">
          <label className="grid gap-2">
            <span className="font-bold">{t("yourFile")}</span>
            <input
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={busy}
              onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
              className="text-sm"
            />
          </label>
          <p className="text-sm text-slate-600">
            {t("uploadHelp")}
          </p>
          <a href="/api/supplier/imports/template.xlsx" className="btn-secondary w-fit">{t("downloadTemplate")}</a>
          {busy && <p className="text-sm text-slate-600">{t("reading")}</p>}
        </div>
      )}

      {step === "preview" && preview && (
        <>
          <section className="card">
            <h2 className="font-bold">{t("columns")}</h2>
            <p className="text-sm text-slate-600">{t("columnsHelp", { file: preview.batch.originalName })}</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {preview.fields.map((f) => (
                <label key={f.key} className="grid gap-1 text-sm">
                  <span className="text-slate-700">{tk(`field_${f.key}`, f.label)}</span>
                  <select
                    className="input"
                    value={preview.mapping[f.key as keyof typeof preview.mapping] ?? ""}
                    disabled={busy}
                    onChange={(e) => remap(f.key, e.target.value)}
                  >
                    <option value="">{t("notInFile")}</option>
                    {preview.headers.filter(Boolean).map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {preview.mappingProblems.length > 0 && (
              <ul className="mt-3 list-disc ps-5 text-sm text-red-800">{preview.mappingProblems.map((m) => <li key={m}>{localizeError(m, locale)}</li>)}</ul>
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
                    {t(`filter_${k}`, { n: k === "all" ? preview.counts.total : preview.counts[k] })}
                  </button>
                ))}
                {preview.counts.error > 0 && (
                  <a href={`/api/supplier/imports/${preview.batch.id}/errors.csv`} className="ms-auto text-sm text-brand underline">{t("downloadErrors")}</a>
                )}
              </div>
              <div className="mt-3 max-h-[28rem] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white text-start text-slate-600">
                    <tr><th className="py-1 pe-2">{t("colRow")}</th><th className="pe-2">{t("colResult")}</th><th className="pe-2">{t("colPart")}</th><th className="pe-2">{t("colName")}</th><th>{t("colDetails")}</th></tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 500).map((r) => (
                      <tr key={r.row} className="border-t border-slate-100 align-top">
                        <td className="py-1 pe-2 tabular-nums text-slate-500">{r.row}</td>
                        <td className="pe-2"><span className={`badge ${ACTION_STYLE[r.action]}`}>{tk(`action_${r.action}`, r.action)}</span></td>
                        <td className="pe-2" dir="ltr">{r.partNumber || r.sku}</td>
                        <td className="pe-2">{r.name}</td>
                        <td className="text-slate-600">
                          {r.errors.map((e, i) => <div key={i} className="text-red-800">{e.column}: {localizeError(e.message, locale)}</div>)}
                          {r.changed && <div>{t("changes", { list: r.changed.map((c) => tk(`field_${c}`, c)).join(locale === "fa" ? "، " : ", ") })}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 500 && <p className="mt-2 text-sm text-slate-600">{t("showingFirst", { shown: 500, n: rows.length })}</p>}
              </div>
            </section>
          )}

          <section className="card grid gap-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={zeroMissing} onChange={(e) => { setZeroMissing(e.target.checked); setConfirmZero(false); }} className="mt-1" />
              <span>{t("zeroMissing")}</span>
            </label>
            {zeroMissing && (
              <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
                <input type="checkbox" checked={confirmZero} onChange={(e) => setConfirmZero(e.target.checked)} className="mt-1" />
                <span>{t("confirmZero")}</span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                disabled={busy || preview.mappingProblems.length > 0 || (writes === 0 && !zeroMissing) || (zeroMissing && !confirmZero)}
                onClick={apply}
              >
                {busy ? tc("saving") : t("apply", { created: preview.counts.create, updated: preview.counts.update })}
              </button>
              <button type="button" className="btn-secondary" disabled={busy} onClick={discard}>{t("discard")}</button>
            </div>
            {preview.counts.error > 0 && <p className="text-sm text-slate-600">{t("errorsSkipped")}</p>}
          </section>
        </>
      )}

      {step === "done" && done && (
        <section className="card grid gap-2">
          <h2 className="text-xl font-black">{t("finished")}</h2>
          <p>
            {t("doneSummary", {
              created: done.batch.createdCount,
              updated: done.batch.updatedCount,
              unchanged: done.batch.unchangedCount,
              failed: done.batch.failedCount,
            })}
            {done.batch.zeroMissing ? t("doneZeroed", { n: done.batch.zeroedCount }) : ""}.
          </p>
          {done.drafts && done.batch.createdCount > 0 && <p className="text-sm text-amber-900">{t("draftsNote")}</p>}
          {done.errors.length > 0 && <a href={`/api/supplier/imports/${done.batch.id}/errors.csv`} className="text-sm text-brand underline">{t("downloadNotSaved")}</a>}
          <div className="flex gap-2">
            <Link href="/dashboard/supplier/products" className="btn-primary">{t("seeProducts")}</Link>
            <button type="button" className="btn-secondary" onClick={() => { setDone(null); setPreview(null); setStep("upload"); }}>{t("importAnother")}</button>
          </div>
        </section>
      )}

      {history.length > 0 && step === "upload" && (
        <section>
          <h2 className="font-bold">{t("recentImports")}</h2>
          <ul className="mt-2 grid gap-1 text-sm">
            {history.map((b) => (
              <li key={b.id} className="flex flex-wrap gap-x-3 border-b border-slate-100 py-1">
                <span className="font-medium">{b.originalName || t("file")}</span>
                <span className="text-slate-500">{formatDate(b.createdAt, locale, { dateStyle: "medium", timeStyle: "short" })}</span>
                <span className="badge bg-slate-100">{tk(`batch_${b.status}`, b.status)}</span>
                {b.status === "APPLIED" && <span>{t("historyCounts", { created: b.createdCount, updated: b.updatedCount, failed: b.failedCount })}</span>}
                {b.failedCount > 0 && <a href={`/api/supplier/imports/${b.id}/errors.csv`} className="text-brand underline">{t("errorsLink")}</a>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
