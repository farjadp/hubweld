"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { CURRENCIES, CURRENCY_LABEL } from "@/lib/currency";
import { useT } from "@/lib/i18n/client";
import { companySettings } from "@/lib/i18n/messages/team";
import { common } from "@/lib/i18n/messages/common";

type Address = {
  id: string; label: string; name: string; company: string; address: string; city: string;
  region: string; postal: string; country: string; phone: string; isDefault: boolean; isBilling: boolean;
};
type Company = {
  legalName: string; taxNumber: string; country: string; defaultCurrency: string; payoutCurrency: string; salesContactUserId: string | null;
};

const BLANK: Omit<Address, "id"> = { label: "", name: "", company: "", address: "", city: "", region: "", postal: "", country: "CA", phone: "", isDefault: false, isBilling: false };

/**
 * Company settings (organizations.md §8 phase 3): the billing identity that
 * goes on invoices, currencies, who receives sales, and the address book
 * checkout and awards start from.
 */
export default function CompanySettings({
  company, addresses, sellers, isSupplier, canManage, canEditAddresses,
}: {
  company: Company;
  addresses: Address[];
  /** Members with SELL, for the sales contact. */
  sellers: Array<{ userId: string; name: string }>;
  isSupplier: boolean;
  canManage: boolean;
  canEditAddresses: boolean;
}) {
  const router = useRouter();
  const t = useT(companySettings);
  const tc = useT(common);
  const [c, setC] = useState(company);
  const [editing, setEditing] = useState<(Omit<Address, "id"> & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e, t("saveError")) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof Company, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={`co-${k}`}>{label}</label>
      <input id={`co-${k}`} className="input" disabled={!canManage} value={(c[k] as string) ?? ""} onChange={(e) => setC({ ...c, [k]: e.target.value })} {...props} />
    </div>
  );
  const afield = (k: keyof Omit<Address, "id" | "isDefault" | "isBilling">, label: string, required = false, ltr = false) => (
    <div>
      <label className="label" htmlFor={`ad-${k}`}>{label}</label>
      <input id={`ad-${k}`} className="input" dir={ltr ? "ltr" : undefined} required={required} value={editing?.[k] ?? ""} onChange={(e) => setEditing((a) => (a ? { ...a, [k]: e.target.value } : a))} />
    </div>
  );

  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div>
          <h2 className="font-bold">{t("companyDetails")}</h2>
          <p className="text-sm text-slate-600">{t("companyDetailsBody")}</p>
        </div>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () => mutate("/api/org", {
                method: "PATCH",
                body: {
                  legalName: c.legalName, taxNumber: c.taxNumber, country: c.country.toUpperCase(), defaultCurrency: c.defaultCurrency,
                  ...(isSupplier ? { payoutCurrency: c.payoutCurrency, salesContactUserId: c.salesContactUserId || null } : {}),
                },
              }),
              t("detailsSaved")
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {field("legalName", t("legalName"), { maxLength: 200 })}
            {field("taxNumber", t("taxNumber"), { maxLength: 60, dir: "ltr" })}
            {field("country", t("countryCode"), { maxLength: 2, dir: "ltr" })}
            <div>
              <label className="label" htmlFor="co-defaultCurrency">{isSupplier ? t("currencyPriceIn") : t("preferredCurrency")}</label>
              <select id="co-defaultCurrency" className="input" disabled={!canManage} value={c.defaultCurrency} onChange={(e) => setC({ ...c, defaultCurrency: e.target.value })}>
                {CURRENCIES.map((x) => <option key={x} value={x}>{CURRENCY_LABEL[x]}</option>)}
              </select>
            </div>
            {isSupplier && (
              <>
                <div>
                  <label className="label" htmlFor="co-payoutCurrency">{t("payoutCurrency")}</label>
                  <select id="co-payoutCurrency" className="input" disabled={!canManage} value={c.payoutCurrency} onChange={(e) => setC({ ...c, payoutCurrency: e.target.value })}>
                    {CURRENCIES.map((x) => <option key={x} value={x}>{CURRENCY_LABEL[x]}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="co-sales">{t("salesContact")}</label>
                  <select id="co-sales" className="input" disabled={!canManage} value={c.salesContactUserId ?? ""} onChange={(e) => setC({ ...c, salesContactUserId: e.target.value || null })}>
                    <option value="">{t("notSet")}</option>
                    {sellers.map((s) => <option key={s.userId} value={s.userId}>{s.name}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-slate-500">{t("salesContactHelp")}</p>
                </div>
              </>
            )}
          </div>
          {canManage ? (
            <button className="btn-secondary text-sm" disabled={busy}>{t("saveCompanyDetails")}</button>
          ) : (
            <p className="text-xs text-slate-500">{t("onlyManagers")}</p>
          )}
        </form>
      </section>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-bold">{t("shippingAddresses")}</h2>
            <p className="text-sm text-slate-600">{t("shippingAddressesBody")}</p>
          </div>
          {canEditAddresses && !editing && (
            <button type="button" className="btn-secondary text-sm" onClick={() => setEditing({ ...BLANK, country: c.country || "CA" })}>{t("addAddress")}</button>
          )}
        </div>
        {addresses.length === 0 && !editing && <p className="text-sm text-slate-500">{t("noAddresses")}</p>}
        <ul className="grid gap-2">
          {addresses.map((a) => (
            <li key={a.id} className="grid gap-2 rounded-sm border border-slate-200 p-3 text-sm sm:grid-cols-[1fr_auto] sm:items-start">
              <div>
                <div className="font-semibold">
                  {a.label || a.name}
                  {a.isDefault && <span className="badge ms-2 bg-blue-600/15 text-blue-700">{t("default")}</span>}
                  {a.isBilling && <span className="badge ms-2 bg-slate-100 text-slate-600">{t("billing")}</span>}
                </div>
                <div className="text-slate-600">
                  {[a.name, a.company].filter(Boolean).join(", ")} · {a.address}, {[a.city, a.region, a.postal].filter(Boolean).join(" ")}, {a.country}
                  {a.phone && ` · ${a.phone}`}
                </div>
              </div>
              {canEditAddresses && (
                <div className="flex flex-wrap gap-2">
                  {!a.isDefault && (
                    <button type="button" className="text-xs font-semibold text-brand hover:underline" disabled={busy} onClick={() => run(() => mutate(`/api/org/addresses/${a.id}`, { method: "PATCH", body: { isDefault: true } }), t("defaultChanged"))}>
                      {t("makeDefault")}
                    </button>
                  )}
                  <button type="button" className="text-xs font-semibold text-slate-600 hover:underline" disabled={busy} onClick={() => setEditing(a)}>{tc("edit")}</button>
                  <button
                    type="button"
                    className="text-xs font-semibold text-slate-600 hover:underline"
                    disabled={busy}
                    onClick={() => confirm(t("confirmDelete", { name: a.label || a.address })) && run(() => mutate(`/api/org/addresses/${a.id}`, { method: "DELETE" }), t("addressDeleted"))}
                  >
                    {tc("delete")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {editing && (
          <form
            className="space-y-3 rounded-sm border border-slate-300 p-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const { id, ...body } = editing;
              const ok = await run(
                () => mutate(id ? `/api/org/addresses/${id}` : "/api/org/addresses", { method: id ? "PATCH" : "POST", body: { ...body, country: body.country.toUpperCase() } }),
                id ? t("addressSaved") : t("addressAdded")
              );
              if (ok) setEditing(null);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {afield("label", t("label"))}
              {afield("name", t("contactName"), true)}
              {afield("company", t("company"))}
              {afield("phone", t("phone"), false, true)}
              <div className="sm:col-span-2">{afield("address", t("street"), true)}</div>
              {afield("city", t("city"), true)}
              {afield("region", t("region"))}
              {afield("postal", t("postal"), false, true)}
              {afield("country", t("countryCode"), true, true)}
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={editing.isDefault} onChange={(e) => setEditing({ ...editing, isDefault: e.target.checked })} /> {t("defaultShipping")}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={editing.isBilling} onChange={(e) => setEditing({ ...editing, isBilling: e.target.checked })} /> {t("billingOnInvoices")}</label>
            </div>
            <div className="flex gap-2">
              <button className="btn-primary text-sm" disabled={busy}>{editing.id ? t("saveAddress") : t("addAddress")}</button>
              <button type="button" className="btn-secondary text-sm" onClick={() => setEditing(null)} disabled={busy}>{tc("cancel")}</button>
            </div>
          </form>
        )}
      </section>
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-green-700" : "text-brand"}`}>{msg.text}</p>}
    </div>
  );
}
