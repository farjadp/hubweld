"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CONDITIONS, CONDITION_LABELS } from "@/lib/parts";
import { CURRENCIES, CURRENCY_LABEL } from "@/lib/currency";

type Initial = {
  name: string; brand: string; sku: string; slug: string; categoryId: string;
  priceCents: number; currency?: string; stock: number; imageUrl: string; description: string;
  status: string; featured: boolean;
  partNumber: string; altPartNumbers: string; condition: string; leadTimeDays: number;
  warrantyMonths: number; datasheetUrl: string; gtin: string; weightGrams: number | null; countryOfOrigin: string;
};
const blank: Initial = {
  name: "", brand: "", sku: "", slug: "", categoryId: "",
  priceCents: 0, stock: 0, imageUrl: "", description: "",
  status: "ACTIVE", featured: false,
  partNumber: "", altPartNumbers: "", condition: "NEW", leadTimeDays: 0,
  warrantyMonths: 0, datasheetUrl: "", gtin: "", weightGrams: null, countryOfOrigin: "",
};

export default function ProductForm({
  mode, productId, categories, initial,
}: {
  mode: "create" | "edit";
  productId?: string;
  categories: { id: string; name: string }[];
  initial?: Initial;
}) {
  const router = useRouter();
  const [form, setForm] = useState<Initial>(initial ?? { ...blank, categoryId: categories[0]?.id ?? "" });
  const [priceDollars, setPriceDollars] = useState((form.priceCents / 100).toFixed(2));
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function set<K extends keyof Initial>(k: K, v: Initial[K]) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setErr(null);
    const payload = { ...form, priceCents: Math.round(parseFloat(priceDollars || "0") * 100) };
    const url = mode === "create" ? "/api/products" : `/api/products/${productId}`;
    const method = mode === "create" ? "POST" : "PATCH";
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    setLoading(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      const fields = d.details?.fieldErrors as Record<string, string[]> | undefined;
      const first = fields && Object.entries(fields).find(([, m]) => m?.length);
      setErr(first ? `${first[0]}: ${first[1][0]}` : d.error || "Failed to save");
      return;
    }
    router.push("/dashboard/supplier/products");
    router.refresh();
  }

  async function del() {
    if (!productId || !confirm("Delete this product?")) return;
    setLoading(true);
    await fetch(`/api/products/${productId}`, { method: "DELETE" });
    setLoading(false);
    router.push("/dashboard/supplier/products");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><label className="label">Product name</label>
          <input className="input" required value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. ArcStream 250 MIG Inverter Welder" />
        </div>
        <div><label className="label">Brand</label><input className="input" value={form.brand} onChange={(e) => set("brand", e.target.value)} /></div>
        <div><label className="label">SKU</label><input className="input" value={form.sku} onChange={(e) => set("sku", e.target.value)} /></div>
        <div><label className="label">URL slug</label><input className="input" required value={form.slug} onChange={(e) => set("slug", e.target.value)} placeholder="arcstream-250-mig" /></div>
        <div><label className="label">Category</label>
          <select className="input" required value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
            <option value="">Select...</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="price">Price</label>
          <div className="flex gap-2">
            <input id="price" className="input" required type="number" step="0.01" min="0" value={priceDollars} onChange={(e) => setPriceDollars(e.target.value)} />
            {/* Empty means the company's default currency. */}
            <select aria-label="Currency" className="input w-32" value={form.currency ?? ""} onChange={(e) => set("currency", e.target.value || undefined)}>
              {mode === "create" && <option value="">Company default</option>}
              {CURRENCIES.map((c) => <option key={c} value={c}>{CURRENCY_LABEL[c]}</option>)}
            </select>
          </div>
          <p className="mt-1 text-xs text-slate-500">Buyers outside this currency see a converted price. Orders are invoiced in CAD for now.</p>
        </div>
        <div><label className="label">Stock</label><input className="input" required type="number" min="0" value={form.stock} onChange={(e) => set("stock", Number(e.target.value) || 0)} /></div>
      </div>

      <fieldset className="grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
        <legend className="mb-1 text-sm font-bold text-slate-900">Part details</legend>
        <p className="text-xs text-slate-500 md:col-span-2">Buyers search by part number. Write it as the manufacturer prints it; &quot;4,075,177&quot;, &quot;4 075 177&quot; and &quot;4075177&quot; all find it.</p>
        <div><label className="label">Manufacturer part number</label>
          <input className="input" value={form.partNumber} maxLength={80} onChange={(e) => set("partNumber", e.target.value)} placeholder="e.g. 4,075,177" />
        </div>
        <div><label className="label">Condition</label>
          <select className="input" value={form.condition} onChange={(e) => set("condition", e.target.value)}>
            {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABELS[c]}</option>)}
          </select>
        </div>
        <div className="md:col-span-2"><label className="label">Alternative part numbers</label>
          <input className="input" value={form.altPartNumbers} onChange={(e) => set("altPartNumbers", e.target.value)} placeholder="Separate with semicolons, e.g. 42,0001,1234; FR-4075177" />
        </div>
        <div><label className="label">Lead time (days)</label>
          <input className="input" type="number" min="0" max="365" value={form.leadTimeDays} onChange={(e) => set("leadTimeDays", Number(e.target.value) || 0)} />
          <p className="mt-1 text-xs text-slate-500">0 means it ships from stock.</p>
        </div>
        <div><label className="label">Warranty (months)</label>
          <input className="input" type="number" min="0" max="120" value={form.warrantyMonths} onChange={(e) => set("warrantyMonths", Number(e.target.value) || 0)} />
        </div>
        <div><label className="label">GTIN / barcode</label>
          <input className="input" inputMode="numeric" value={form.gtin} onChange={(e) => set("gtin", e.target.value.trim())} placeholder="8, 12, 13 or 14 digits" />
        </div>
        <div><label className="label">Weight (grams)</label>
          <input className="input" type="number" min="1" value={form.weightGrams ?? ""} onChange={(e) => set("weightGrams", e.target.value ? Number(e.target.value) : null)} />
        </div>
        <div><label className="label">Country of origin</label>
          <input className="input uppercase" maxLength={2} value={form.countryOfOrigin} onChange={(e) => set("countryOfOrigin", e.target.value.toUpperCase())} placeholder="e.g. AT" />
        </div>
        <div><label className="label">Datasheet link</label>
          <input className="input" type="url" value={form.datasheetUrl} onChange={(e) => set("datasheetUrl", e.target.value.trim())} placeholder="https://..." />
        </div>
      </fieldset>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><label className="label">Image URL</label><input className="input" value={form.imageUrl} onChange={(e) => set("imageUrl", e.target.value)} placeholder="https://..." /></div>
        <div className="md:col-span-2"><label className="label">Description</label>
          <textarea className="input min-h-32" value={form.description} onChange={(e) => set("description", e.target.value)} />
        </div>
        <div><label className="label">Status</label>
          <select className="input" value={form.status} onChange={(e) => set("status", e.target.value)}>
            <option value="DRAFT">Draft</option>
            <option value="ACTIVE">Active</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </div>
        <div className="flex items-end"><label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.featured} onChange={(e) => set("featured", e.target.checked)} /> Featured product
        </label></div>
      </div>
      {form.imageUrl && (
        <div className="aspect-[4/3] max-w-xs overflow-hidden rounded-xl bg-slate-100">
          <img loading="lazy" decoding="async" src={form.imageUrl} alt="" className="h-full w-full object-cover" />
        </div>
      )}
      {err && <p className="text-sm text-brand">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={loading} className="btn-primary flex-1">{loading ? "Saving..." : mode === "create" ? "Create product" : "Save changes"}</button>
        {mode === "edit" && <button type="button" onClick={del} disabled={loading} className="btn-secondary">Delete</button>}
      </div>
    </form>
  );
}
