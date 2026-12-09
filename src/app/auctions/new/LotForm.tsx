"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { errorMessage, mutate } from "@/lib/api";

const CONDITIONS: Array<[string, string]> = [
  ["NEW_SEALED", "New, sealed"], ["NEW_SURPLUS", "New surplus"], ["NEW_OPEN_BOX", "New, open box"], ["REFURBISHED", "Refurbished"],
  ["USED_TESTED", "Used, tested"], ["USED", "Used"], ["FOR_PARTS", "For parts"],
];

type Product = { id: string; name: string; partNumber: string; stock: number };
type Item = { description: string; manufacturer: string; partNumber: string; quantity: string; condition: string; estMarketValueDollars: string; productId: string };
const blank = (): Item => ({ description: "", manufacturer: "", partNumber: "", quantity: "1", condition: "NEW_SURPLUS", estMarketValueDollars: "", productId: "" });

export default function LotForm({ products }: { products: Product[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [shipRegion, setShipRegion] = useState("ON");
  const [shippingTerms, setShippingTerms] = useState("PICKUP");
  const [opening, setOpening] = useState("");
  const [reserve, setReserve] = useState("");
  const [days, setDays] = useState("7");
  const [items, setItems] = useState<Item[]>([blank()]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const setItem = (i: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  function link(i: number, productId: string) {
    const p = products.find((x) => x.id === productId);
    setItem(i, p ? { productId, description: items[i].description || p.name, partNumber: items[i].partNumber || p.partNumber } : { productId: "" });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await mutate<{ id: string }>("/api/auctions", {
        body: {
          title, description, location, shipRegion, shippingTerms,
          openingBidDollars: Number(opening),
          reserveDollars: reserve ? Number(reserve) : null,
          closesAt: new Date(Date.now() + Number(days) * 86_400_000).toISOString(),
          items: items.map((x) => ({
            description: x.description, manufacturer: x.manufacturer, partNumber: x.partNumber, quantity: Number(x.quantity),
            condition: x.condition, estMarketValueDollars: x.estMarketValueDollars ? Number(x.estMarketValueDollars) : null, productId: x.productId || null,
          })),
        },
      });
      router.push(`/auctions/${r.id}`);
    } catch (e) {
      setErr(errorMessage(e, "Could not list the lot"));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-6">
      <fieldset className="card grid gap-4 sm:grid-cols-2">
        <legend className="px-1 font-bold">The lot</legend>
        <label className="sm:col-span-2"><span className="label">Title</span><input className="input" required minLength={4} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="40 spools ER70S-6, factory sealed" /></label>
        <label className="sm:col-span-2"><span className="label">Description</span><textarea className="input" rows={4} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Why it is surplus, storage, what is included" /></label>
        <label><span className="label">Where the lot is</span><input className="input" required value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Hamilton, ON" /></label>
        <label><span className="label">Province</span><input className="input" maxLength={60} value={shipRegion} onChange={(e) => setShipRegion(e.target.value.toUpperCase())} /></label>
        <label><span className="label">Shipping</span>
          <select className="input" value={shippingTerms} onChange={(e) => setShippingTerms(e.target.value)}>
            <option value="PICKUP">Pickup only</option>
            <option value="SELLER_SHIPS">I ship (freight added on the invoice)</option>
            <option value="BUYER_ARRANGES">Buyer arranges freight</option>
          </select>
        </label>
        <label><span className="label">Takes bids for</span>
          <select className="input" value={days} onChange={(e) => setDays(e.target.value)}>
            {[1, 3, 5, 7, 10, 14, 21].map((d) => <option key={d} value={d}>{d} day{d === 1 ? "" : "s"}</option>)}
          </select>
        </label>
        <label><span className="label">Opening bid, CAD</span><input className="input" type="number" min="1" step="0.01" required value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
        <label><span className="label">Reserve, CAD (optional, hidden)</span><input className="input" type="number" min="1" step="0.01" value={reserve} onChange={(e) => setReserve(e.target.value)} /></label>
      </fieldset>

      <fieldset className="card space-y-4">
        <legend className="px-1 font-bold">Items ({items.length})</legend>
        {items.map((x, i) => (
          <div key={i} className="grid gap-3 border-b border-slate-100 pb-4 sm:grid-cols-6">
            <label className="sm:col-span-3"><span className="label">Description</span><input className="input" required minLength={2} value={x.description} onChange={(e) => setItem(i, { description: e.target.value })} /></label>
            <label className="sm:col-span-2"><span className="label">Brand</span><input className="input" value={x.manufacturer} onChange={(e) => setItem(i, { manufacturer: e.target.value })} /></label>
            <label><span className="label">Qty</span><input className="input" type="number" min="1" required value={x.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} /></label>
            <label className="sm:col-span-2"><span className="label">Part number</span><input className="input font-mono" value={x.partNumber} onChange={(e) => setItem(i, { partNumber: e.target.value })} /></label>
            <label className="sm:col-span-2"><span className="label">Condition</span>
              <select className="input" value={x.condition} onChange={(e) => setItem(i, { condition: e.target.value })}>
                {CONDITIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="sm:col-span-2"><span className="label">Your value estimate, CAD</span><input className="input" type="number" min="1" step="0.01" value={x.estMarketValueDollars} onChange={(e) => setItem(i, { estMarketValueDollars: e.target.value })} /></label>
            {products.length > 0 && (
              <label className="sm:col-span-5"><span className="label">From your catalogue (reserves the stock)</span>
                <select className="input" value={x.productId} onChange={(e) => link(i, e.target.value)}>
                  <option value="">Not linked</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.partNumber ? ` · ${p.partNumber}` : ""} · {p.stock} in stock</option>)}
                </select>
              </label>
            )}
            {items.length > 1 && <button type="button" className="self-end text-xs text-slate-600 underline" onClick={() => setItems((xs) => xs.filter((_, n) => n !== i))}>Remove</button>}
          </div>
        ))}
        {items.length < 200 && <button type="button" className="btn-secondary text-sm" onClick={() => setItems((xs) => [...xs, blank()])}>Add an item</button>}
      </fieldset>

      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? "Listing…" : "List the lot"}</button>
        {err && <p role="alert" className="text-sm text-brand">{err}</p>}
      </div>
    </form>
  );
}
