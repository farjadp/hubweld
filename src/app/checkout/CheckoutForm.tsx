"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatAmount } from "@/lib/money";
import { cartTotals } from "@/lib/totals";
import type { CartQuote } from "@/lib/order-pricing";
import { errorMessage } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n/client";
import { cart } from "@/lib/i18n/messages/cart";
import { common } from "@/lib/i18n/messages/common";
import { localizeError } from "@/lib/i18n/errors";

type Item = { id: string; name: string; priceCents: number; quantity: number; imageUrl: string };

export type CurrencyOption = CartQuote;

export type SavedAddress = {
  id: string; label: string; name: string; company: string; address: string; city: string;
  region: string; postal: string; country: string; phone: string; isDefault: boolean;
};

export default function CheckoutForm({
  defaultName, items: listed, options, addresses = [],
}: { defaultName: string; items: Item[]; options: CurrencyOption[]; addresses?: SavedAddress[] }) {
  const [currency, setCurrency] = useState(options[0]?.currency ?? "CAD");
  const option = options.find((o) => o.currency === currency) ?? options[0];
  // Lines in the order currency; converted lines include the FX spread.
  const items = useMemo(
    () => listed.map((i) => {
      const line = option?.ok ? option.lines.find((l) => l.id === i.id) : undefined;
      return { ...i, priceCents: line?.priceCents ?? i.priceCents, converted: line?.converted ?? false };
    }),
    [listed, option]
  );
  const money = (cents: number) => formatAmount(cents, currency);
  const router = useRouter();
  const t = useT(cart);
  const tc = useT(common);
  const locale = useLocale();
  // Start from the company's default address when it has one.
  const start = addresses.find((a) => a.isDefault) ?? addresses[0];
  const [form, setForm] = useState({
    name: start?.name ?? defaultName, company: start?.company ?? "", address: start?.address ?? "", city: start?.city ?? "",
    region: start?.region ?? "", postal: start?.postal ?? "", country: start?.country ?? "CA", phone: start?.phone ?? "",
    notes: "", paymentMethod: "contact" as "contact" | "net30",
  });
  const [addressId, setAddressId] = useState(start?.id ?? "");
  function pickAddress(id: string) {
    setAddressId(id);
    const a = addresses.find((x) => x.id === id);
    if (a) setForm((f) => ({ ...f, name: a.name, company: a.company, address: a.address, city: a.city, region: a.region, postal: a.postal, country: a.country, phone: a.phone }));
  }
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function set<K extends keyof typeof form>(k: K, v: (typeof form)[K]) { setForm((f) => ({ ...f, [k]: v })); }

  // Priced client-side from the same helper the API uses, so the figure the
  // buyer approves is the figure the order is written with.
  const totals = useMemo(
    () => cartTotals(items, { country: form.country, region: form.region }, option?.ok ? option.shipping : undefined),
    [items, form.country, form.region, option]
  );

  // lib/totals labels are English; rebuild them here. Rated labels keep their code and percentage.
  const taxLabel = !totals.tax.resolved
    ? t("taxByProvince")
    : totals.tax.rate === 0
      ? t("taxAtInvoicing")
      : totals.tax.label.replace(/^Tax/, t("tax"));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setErr(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, currency }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error ? localizeError(d.error, locale) : t("placeFailed"));
      }
      const data = await res.json();
      router.push(`/orders/${data.id}?success=1`);
    } catch (e) {
      setErr(errorMessage(e, t("placeFailed")));
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_360px]">
      <form onSubmit={submit} className="card space-y-5">
        <section>
          <h3 className="mb-3 font-bold">{t("shippingAddress")}</h3>
          {addresses.length > 0 && (
            <div className="mb-3">
              <label className="label" htmlFor="saved-address">{t("savedAddress")}</label>
              <select id="saved-address" className="input" value={addressId} onChange={(e) => pickAddress(e.target.value)}>
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>{[a.label || a.name, a.address, a.city].filter(Boolean).join(" · ")}{a.isDefault ? t("defaultSuffix") : ""}</option>
                ))}
                <option value="">{t("anotherAddress")}</option>
              </select>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <Field label={t("fullName")} required value={form.name} onChange={(v) => set("name", v)} />
            <Field label={t("company")} value={form.company} onChange={(v) => set("company", v)} />
            <div className="md:col-span-2"><Field label={t("street")} required value={form.address} onChange={(v) => set("address", v)} /></div>
            <Field label={t("city")} required value={form.city} onChange={(v) => set("city", v)} />
            <Field
              label={form.country === "CA" ? t("province") : t("stateRegion")}
              value={form.region}
              onChange={(v) => set("region", v)}
              required={form.country === "CA"}
            />
            <Field label={t("postal")} ltr value={form.postal} onChange={(v) => set("postal", v)} />
            <div>
              <label className="label">{t("country")}</label>
              <select className="input" value={form.country} onChange={(e) => set("country", e.target.value)}>
                <option value="CA">{t("countryCA")}</option>
                <option value="US">{t("countryUS")}</option>
                <option value="MX">{t("countryMX")}</option>
              </select>
            </div>
            <Field label={t("phone")} ltr value={form.phone} onChange={(v) => set("phone", v)} />
          </div>
          {form.country === "CA" && !totals.tax.resolved && (
            <p className="mt-2 font-mono text-[11px] uppercase tracking-wider text-slate-500">
              {t("enterProvince")}
            </p>
          )}
        </section>

        <section>
          <h3 className="mb-3 font-bold">{t("payment")}</h3>

          {/* No gateway is connected. Say so plainly rather than taking a
              fake card number and marking the order paid. */}
          <div className="rounded-sm border border-amber-500/40 bg-amber-50 p-4">
            <p className="font-display text-lg font-bold uppercase tracking-wide text-amber-900">
              {t("cardsUnavailable")}
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-amber-900/90">
              {t("cardsUnavailableBody")}
            </p>
            <p className="mt-2 font-mono text-[11px] uppercase tracking-wider text-amber-900/70">
              {t("nothingCharged")}
            </p>
          </div>

          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {(["contact", "net30"] as const).map((m) => (
              <button key={m} type="button" onClick={() => set("paymentMethod", m)}
                className={`rounded-sm border p-3 text-start text-sm transition ${form.paymentMethod === m ? "border-brand/60 bg-brand/5" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
                <div className="font-bold">{m === "contact" ? t("payContact") : t("payNet30")}</div>
                <div className="text-slate-600">{m === "contact" ? t("payContactDesc") : t("payNet30Desc")}</div>
              </button>
            ))}
          </div>
        </section>

        <section>
          <label className="label" htmlFor="order-notes">{t("orderNotes")}</label>
          <textarea id="order-notes" className="input min-h-20" value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder={t("orderNotesPlaceholder")} />
        </section>

        {err && <p className="text-sm text-brand">{err}</p>}
        <button className="btn-primary w-full" disabled={loading || (option && !option.ok)}>{loading ? t("submitting") : t("submitOrder")}</button>
      </form>

      <aside className="card h-fit sticky top-24">
        <h3 className="mb-3 font-bold">{t("orderSummary")}</h3>
        {options.length > 1 && (
          <label className="mb-3 grid gap-1 text-sm">
            <span className="text-slate-700">{t("payIn")}</span>
            <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value as typeof currency)}>
              {options.map((o) => <option key={o.currency} value={o.currency}>{o.currency}</option>)}
            </select>
          </label>
        )}
        {option && !option.ok && (
          <p role="alert" className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{localizeError(option.error, locale)}</p>
        )}
        <ul className="mb-3 space-y-2 text-sm">
          {items.map((i) => (
            <li key={i.id} className="flex gap-2">
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-slate-100">
                {i.imageUrl && <img src={i.imageUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
              </div>
              <div className="flex-1">
                <div className="line-clamp-2 leading-tight">{i.name}</div>
                <div className="text-xs text-slate-500">{t("qtyN", { n: i.quantity })}{i.converted && ` · ${t("includesConversion")}`}</div>
              </div>
              <div className="font-bold">{money(i.priceCents * i.quantity)}</div>
            </li>
          ))}
        </ul>
        <div className="my-3 h-px bg-slate-100" />
        <Row label={tc("subtotal")} value={money(totals.subtotalCents)} />
        <Row label={totals.shippingCents === 0 ? t("shippingFree") : t("shipping")} value={money(totals.shippingCents)} />
        <Row
          label={taxLabel}
          value={totals.tax.resolved ? money(totals.taxCents) : "—"}
        />
        <div className="my-3 h-px bg-slate-100" />
        <Row label={totals.tax.resolved ? t("total") : t("totalBeforeTax")} value={money(totals.totalCents)} bold />
        <p className="mt-3 text-xs text-slate-500">
          {t("invoicedIn", { currency })}
        </p>
      </aside>
    </div>
  );
}

function Field({ label, value, onChange, required, ltr }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; ltr?: boolean }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input className="input" dir={ltr ? "ltr" : undefined} value={value} onChange={(e) => onChange(e.target.value)} required={required} />
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between py-1 text-sm ${bold ? "text-base font-black" : "text-slate-700"}`}>
      <span>{label}</span><span className="text-slate-900">{value}</span>
    </div>
  );
}
