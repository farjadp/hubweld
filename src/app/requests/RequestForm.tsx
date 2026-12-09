"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { mutate, errorMessage } from "@/lib/api";
import { CONDITIONS, INCOTERMS, MAX_ITEMS, MAX_PHOTOS, type Condition } from "@/lib/requests";
import { useLocale, useT } from "@/lib/i18n/client";
import { common } from "@/lib/i18n/messages/common";
import { requestForm } from "@/lib/i18n/messages/requests-form";
import { enumLabel } from "./format";
import { emptyItem, type FormItem as Item, type RequestFormValues } from "./form-values";
import { localizeError } from "@/lib/i18n/errors";

export type { RequestFormValues } from "./form-values";

/** Post or edit a request. Closing is at 5 pm on the chosen day, the buyer's local time. */
export default function RequestForm({ initial, requestId, maxItems = MAX_ITEMS }: { initial: RequestFormValues; requestId?: string; maxItems?: number }) {
  const router = useRouter();
  const locale = useLocale();
  const t = useT(requestForm);
  const tc = useT(common);
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");

  const set = <K extends keyof RequestFormValues>(k: K, val: RequestFormValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const setItem = (i: number, patch: Partial<Item>) =>
    setV((s) => ({ ...s, items: s.items.map((it, n) => (n === i ? { ...it, ...patch } : it)) }));
  const toggleCondition = (i: number, c: Condition) => {
    const cur = v.items[i].conditions;
    setItem(i, { conditions: cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c] });
  };

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setErr("");
    try {
      const urls: string[] = [];
      for (const file of Array.from(files).slice(0, MAX_PHOTOS - v.photos.length)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("kind", "image");
        const res = await fetch("/api/profile/upload", { method: "POST", body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ? localizeError(data.error, locale) : t("uploadFailed"));
        urls.push(data.url);
      }
      set("photos", [...v.photos, ...urls]);
    } catch (e) {
      setErr(errorMessage(e, t("uploadError")));
    } finally {
      setUploading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const body = {
      title: v.title,
      description: v.description,
      neededBy: v.neededBy ? `${v.neededBy}T12:00:00Z` : null,
      shipCity: v.shipCity,
      shipRegion: v.shipRegion,
      shipCountry: v.shipCountry,
      targetPriceDollars: v.targetPrice ? Math.round(Number(v.targetPrice)) : null,
      targetPricePublic: v.targetPricePublic,
      acceptSubstitute: v.acceptSubstitute,
      incoterm: v.incoterm,
      photos: v.photos,
      closesAt: new Date(`${v.closesOn}T17:00`).toISOString(),
      items: v.items.map((i) => ({
        description: i.description,
        brand: i.brand,
        partNumber: i.partNumber,
        quantity: Number(i.quantity),
        conditions: i.conditions,
        productId: i.productId ?? null,
      })),
    };
    try {
      const res = await mutate<{ id?: string }>(requestId ? `/api/requests/${requestId}` : "/api/requests", {
        method: requestId ? "PATCH" : "POST",
        body,
      });
      router.push(`/requests/${requestId ?? res.id}`);
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("saveError")));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <section className="card space-y-4">
        <div>
          <label className="label" htmlFor="title">{t("title")}</label>
          <input id="title" className="input" required minLength={4} value={v.title} onChange={(e) => set("title", e.target.value)} placeholder={t("titlePlaceholder")} />
        </div>
        <div>
          <label className="label" htmlFor="description">{t("details")}</label>
          <textarea id="description" className="input min-h-24" value={v.description} onChange={(e) => set("description", e.target.value)} placeholder={t("detailsPlaceholder")} />
        </div>
      </section>

      <section className="card space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-bold text-slate-900">{t("items")}</h2>
          <span className="text-xs text-slate-500">{t("itemsOf", { n: v.items.length, max: maxItems })}</span>
        </div>
        {v.items.map((it, i) => (
          <fieldset key={i} className="rounded-sm border border-slate-200 p-4">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{t("itemN", { n: i + 1 })}</legend>
            <div className="grid gap-3 md:grid-cols-[1fr_120px]">
              <div>
                <label className="label" htmlFor={`desc-${i}`}>{t("whatYouNeed")}</label>
                <input id={`desc-${i}`} className="input" required value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder={t("whatPlaceholder")} />
              </div>
              <div>
                <label className="label" htmlFor={`qty-${i}`}>{tc("quantity")}</label>
                <input id={`qty-${i}`} dir="ltr" className="input" type="number" min={1} required value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor={`brand-${i}`}>{t("brandOpt")}</label>
                <input id={`brand-${i}`} className="input" value={it.brand} onChange={(e) => setItem(i, { brand: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor={`pn-${i}`}>{t("partNoOpt")}</label>
                <input id={`pn-${i}`} dir="ltr" className="input" value={it.partNumber} onChange={(e) => setItem(i, { partNumber: e.target.value })} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <span className="label mb-0">{t("accept")}</span>
              {CONDITIONS.map((c) => (
                <label key={c} className="flex items-center gap-1.5 text-sm text-slate-700">
                  <input type="checkbox" checked={it.conditions.includes(c)} onChange={() => toggleCondition(i, c)} /> {enumLabel("cond", c, locale)}
                </label>
              ))}
              {v.items.length > 1 && (
                <button type="button" onClick={() => set("items", v.items.filter((_, n) => n !== i))} className="ms-auto inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand">
                  <Trash2 size={14} /> {tc("remove")}
                </button>
              )}
            </div>
          </fieldset>
        ))}
        {v.items.length < maxItems && (
          <button type="button" onClick={() => set("items", [...v.items, emptyItem()])} className="btn-secondary text-sm">
            <Plus size={16} /> {t("addItem")}
          </button>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={v.acceptSubstitute} onChange={(e) => set("acceptSubstitute", e.target.checked)} />
          {t("acceptSubstitute")}
        </label>
      </section>

      <section className="card space-y-4">
        <h2 className="font-bold text-slate-900">{t("delivery")}</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <label className="label" htmlFor="city">{t("shipsToCity")}</label>
            <input id="city" className="input" required value={v.shipCity} onChange={(e) => set("shipCity", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="region">{t("province")}</label>
            <input id="region" className="input" value={v.shipRegion} onChange={(e) => set("shipRegion", e.target.value)} placeholder="ON" />
          </div>
          <div>
            <label className="label" htmlFor="country">{t("country")}</label>
            <input id="country" dir="ltr" className="input" required value={v.shipCountry} onChange={(e) => set("shipCountry", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="needed">{t("neededByOpt")}</label>
            <input id="needed" className="input" type="date" value={v.neededBy} onChange={(e) => set("neededBy", e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <label className="label" htmlFor="incoterm">{t("shippingTerms")}</label>
            <select id="incoterm" className="input" value={v.incoterm} onChange={(e) => set("incoterm", e.target.value as RequestFormValues["incoterm"])}>
              {INCOTERMS.map((term) => (
                <option key={term} value={term}>{enumLabel("incoterm", term, locale)}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="font-bold text-slate-900">{t("quotes")}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="closes">{t("stopQuotes")}</label>
            <input id="closes" className="input" type="date" required value={v.closesOn} onChange={(e) => set("closesOn", e.target.value)} />
            <p className="mt-1 text-xs text-slate-500">{t("stopQuotesHint")}</p>
          </div>
          <div>
            <label className="label" htmlFor="target">{t("targetPrice")}</label>
            <input id="target" dir="ltr" className="input" type="number" min={1} value={v.targetPrice} onChange={(e) => set("targetPrice", e.target.value)} />
            <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={v.targetPricePublic} onChange={(e) => set("targetPricePublic", e.target.checked)} disabled={!v.targetPrice} />
              {t("showToSuppliers")}
            </label>
          </div>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="font-bold text-slate-900">{t("photosOpt")}</h2>
        {v.photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {v.photos.map((url) => (
              <li key={url} className="relative aspect-square overflow-hidden rounded-sm border border-slate-200 bg-slate-100">
                <img src={url} alt="" className="h-full w-full object-cover" />
                <button type="button" aria-label={t("removePhoto")} onClick={() => set("photos", v.photos.filter((p) => p !== url))} className="absolute end-1 top-1 rounded-sm bg-white/90 p-0.5 text-slate-700 hover:text-brand">
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {v.photos.length < MAX_PHOTOS && (
          <label className="btn-secondary w-fit cursor-pointer text-sm">
            <ImagePlus size={16} /> {uploading ? t("uploading") : t("addPhotos")}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={uploading} onChange={(e) => addPhotos(e.target.files)} />
          </label>
        )}
      </section>

      {err && <p className="text-sm text-brand" role="alert">{err}</p>}
      <button className="btn-primary w-full" disabled={busy || uploading}>
        {busy ? tc("saving") : requestId ? t("saveChanges") : t("postRequest")}
      </button>
    </form>
  );
}
