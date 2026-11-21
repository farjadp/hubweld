"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { mutate, errorMessage } from "@/lib/api";
import { CONDITIONS, CONDITION_LABEL, INCOTERMS, INCOTERM_LABEL, MAX_ITEMS, MAX_PHOTOS, type Condition } from "@/lib/requests";
import { dateInputValue } from "./format";

type Item = { description: string; brand: string; partNumber: string; quantity: string; conditions: Condition[] };

export type RequestFormValues = {
  title: string;
  description: string;
  neededBy: string; // yyyy-mm-dd or ""
  shipCity: string;
  shipRegion: string;
  shipCountry: string;
  targetPrice: string;
  targetPricePublic: boolean;
  acceptSubstitute: boolean;
  incoterm: (typeof INCOTERMS)[number];
  photos: string[];
  closesOn: string; // yyyy-mm-dd
  items: Item[];
};

const emptyItem = (): Item => ({ description: "", brand: "", partNumber: "", quantity: "1", conditions: ["NEW"] });

export function blankRequest(defaults: { shipCity?: string; shipRegion?: string } = {}): RequestFormValues {
  return {
    title: "",
    description: "",
    neededBy: "",
    shipCity: defaults.shipCity ?? "",
    shipRegion: defaults.shipRegion ?? "",
    shipCountry: "CA",
    targetPrice: "",
    targetPricePublic: false,
    acceptSubstitute: true,
    incoterm: "ANY",
    photos: [],
    closesOn: dateInputValue(new Date(Date.now() + 7 * 86_400_000)),
    items: [emptyItem()],
  };
}

/** Post or edit a request. Closing is at 5 pm on the chosen day, the buyer's local time. */
export default function RequestForm({ initial, requestId }: { initial: RequestFormValues; requestId?: string }) {
  const router = useRouter();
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
        if (!res.ok) throw new Error(data.error || "Upload failed");
        urls.push(data.url);
      }
      set("photos", [...v.photos, ...urls]);
    } catch (e) {
      setErr(errorMessage(e, "Could not upload that photo"));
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
      setErr(errorMessage(e, "Could not save the request"));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <section className="card space-y-4">
        <div>
          <label className="label" htmlFor="title">Title</label>
          <input id="title" className="input" required minLength={4} value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. ER70S-6 MIG wire and consumables for a pipe job" />
        </div>
        <div>
          <label className="label" htmlFor="description">Details (optional)</label>
          <textarea id="description" className="input min-h-24" value={v.description} onChange={(e) => set("description", e.target.value)} placeholder="Certifications needed, packaging, anything a supplier should know" />
        </div>
      </section>

      <section className="card space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-bold text-slate-900">Items</h2>
          <span className="text-xs text-slate-500">{v.items.length} of {MAX_ITEMS}</span>
        </div>
        {v.items.map((it, i) => (
          <fieldset key={i} className="rounded-sm border border-slate-200 p-4">
            <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Item {i + 1}</legend>
            <div className="grid gap-3 md:grid-cols-[1fr_120px]">
              <div>
                <label className="label" htmlFor={`desc-${i}`}>What you need</label>
                <input id={`desc-${i}`} className="input" required value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} placeholder="0.035 contact tips, 25 pack" />
              </div>
              <div>
                <label className="label" htmlFor={`qty-${i}`}>Quantity</label>
                <input id={`qty-${i}`} className="input" type="number" min={1} required value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor={`brand-${i}`}>Brand (optional)</label>
                <input id={`brand-${i}`} className="input" value={it.brand} onChange={(e) => setItem(i, { brand: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor={`pn-${i}`}>Part no. (optional)</label>
                <input id={`pn-${i}`} className="input" value={it.partNumber} onChange={(e) => setItem(i, { partNumber: e.target.value })} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4">
              <span className="label mb-0">Accept</span>
              {CONDITIONS.map((c) => (
                <label key={c} className="flex items-center gap-1.5 text-sm text-slate-700">
                  <input type="checkbox" checked={it.conditions.includes(c)} onChange={() => toggleCondition(i, c)} /> {CONDITION_LABEL[c]}
                </label>
              ))}
              {v.items.length > 1 && (
                <button type="button" onClick={() => set("items", v.items.filter((_, n) => n !== i))} className="ml-auto inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand">
                  <Trash2 size={14} /> Remove
                </button>
              )}
            </div>
          </fieldset>
        ))}
        {v.items.length < MAX_ITEMS && (
          <button type="button" onClick={() => set("items", [...v.items, emptyItem()])} className="btn-secondary text-sm">
            <Plus size={16} /> Add item
          </button>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={v.acceptSubstitute} onChange={(e) => set("acceptSubstitute", e.target.checked)} />
          Accept equivalent parts from another brand
        </label>
      </section>

      <section className="card space-y-4">
        <h2 className="font-bold text-slate-900">Delivery</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <div>
            <label className="label" htmlFor="city">Ships to (city)</label>
            <input id="city" className="input" required value={v.shipCity} onChange={(e) => set("shipCity", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="region">Province</label>
            <input id="region" className="input" value={v.shipRegion} onChange={(e) => set("shipRegion", e.target.value)} placeholder="ON" />
          </div>
          <div>
            <label className="label" htmlFor="country">Country</label>
            <input id="country" className="input" required value={v.shipCountry} onChange={(e) => set("shipCountry", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="needed">Needed by (optional)</label>
            <input id="needed" className="input" type="date" value={v.neededBy} onChange={(e) => set("neededBy", e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <label className="label" htmlFor="incoterm">Shipping terms</label>
            <select id="incoterm" className="input" value={v.incoterm} onChange={(e) => set("incoterm", e.target.value as RequestFormValues["incoterm"])}>
              {INCOTERMS.map((t) => (
                <option key={t} value={t}>{INCOTERM_LABEL[t]}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="font-bold text-slate-900">Quotes</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="closes">Stop taking quotes on</label>
            <input id="closes" className="input" type="date" required value={v.closesOn} onChange={(e) => set("closesOn", e.target.value)} />
            <p className="mt-1 text-xs text-slate-500">At 5 pm your time. Between 1 and 30 days from now.</p>
          </div>
          <div>
            <label className="label" htmlFor="target">Target price, CAD (optional)</label>
            <input id="target" className="input" type="number" min={1} value={v.targetPrice} onChange={(e) => set("targetPrice", e.target.value)} />
            <label className="mt-2 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={v.targetPricePublic} onChange={(e) => set("targetPricePublic", e.target.checked)} disabled={!v.targetPrice} />
              Show it to suppliers
            </label>
          </div>
        </div>
      </section>

      <section className="card space-y-3">
        <h2 className="font-bold text-slate-900">Photos (optional)</h2>
        {v.photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {v.photos.map((url) => (
              <li key={url} className="relative aspect-square overflow-hidden rounded-sm border border-slate-200 bg-slate-100">
                <img src={url} alt="" className="h-full w-full object-cover" />
                <button type="button" aria-label="Remove photo" onClick={() => set("photos", v.photos.filter((p) => p !== url))} className="absolute right-1 top-1 rounded-sm bg-white/90 p-0.5 text-slate-700 hover:text-brand">
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {v.photos.length < MAX_PHOTOS && (
          <label className="btn-secondary w-fit cursor-pointer text-sm">
            <ImagePlus size={16} /> {uploading ? "Uploading…" : "Add photos"}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={uploading} onChange={(e) => addPhotos(e.target.files)} />
          </label>
        )}
      </section>

      {err && <p className="text-sm text-brand" role="alert">{err}</p>}
      <button className="btn-primary w-full" disabled={busy || uploading}>
        {busy ? "Saving…" : requestId ? "Save changes" : "Post request"}
      </button>
    </form>
  );
}
