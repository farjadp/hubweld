"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatAmount } from "@/lib/money";
import { mutate, errorMessage } from "@/lib/api";
import { useT } from "@/lib/i18n/client";
import { cart } from "@/lib/i18n/messages/cart";
import { common } from "@/lib/i18n/messages/common";

type Item = { id: string; productId: string; slug: string; name: string; imageUrl: string; priceCents: number; quantity: number; stock: number; converted?: boolean };

export default function CartItems({ initial, currency = "CAD" }: { initial: Item[]; currency?: string }) {
  const formatCents = (c: number) => formatAmount(c, currency as Parameters<typeof formatAmount>[1]);
  const router = useRouter();
  const t = useT(cart);
  const tc = useT(common);
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  async function update(id: string, quantity: number) {
    setBusy(id);
    setErr("");
    try {
      // Only reflect the new quantity once the server has accepted it.
      await mutate(`/api/cart/${id}`, { method: "PATCH", body: { quantity } });
      setItems((arr) => arr.map((i) => (i.id === id ? { ...i, quantity } : i)));
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("updateFailed")));
    } finally {
      setBusy(null);
    }
  }
  async function remove(id: string) {
    setBusy(id);
    setErr("");
    try {
      await mutate(`/api/cart/${id}`, { method: "DELETE" });
      setItems((arr) => arr.filter((i) => i.id !== id));
      router.refresh();
    } catch (e) {
      setErr(errorMessage(e, t("removeFailed")));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {err && <p className="mb-3 rounded-sm border border-brand/30 bg-brand/5 px-3 py-2 text-sm text-brand">{err}</p>}
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.id} className="card flex gap-4 p-3">
          <Link href={`/shop/p/${i.slug}`} className="block h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-100">
            {i.imageUrl && <img loading="lazy" decoding="async" src={i.imageUrl} alt={i.name} className="h-full w-full object-cover" />}
          </Link>
          <div className="flex flex-1 flex-col">
            <Link href={`/shop/p/${i.slug}`} className="font-bold hover:text-brand line-clamp-2">{i.name}</Link>
            <div className="text-sm text-slate-600">{t("each", { price: formatCents(i.priceCents) })}{i.converted && ` · ${t("includesConversion")}`}</div>
            <div className="mt-auto flex items-center justify-between">
              <div className="flex items-center rounded-xl border border-slate-200 bg-slate-100 text-sm">
                <button disabled={!!busy} onClick={() => update(i.id, Math.max(1, i.quantity - 1))} aria-label={t("decrease")} className="px-3 py-1 hover:text-brand">−</button>
                <span className="w-10 text-center" dir="ltr">{i.quantity}</span>
                <button disabled={!!busy} onClick={() => update(i.id, i.quantity + 1)} aria-label={t("increase")} className="px-3 py-1 hover:text-brand">+</button>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-black">{formatCents(i.priceCents * i.quantity)}</span>
                <button disabled={!!busy} onClick={() => remove(i.id)} className="text-xs text-slate-500 hover:text-brand">{tc("remove")}</button>
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
    </>
  );
}
