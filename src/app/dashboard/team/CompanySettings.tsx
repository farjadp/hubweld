"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { CURRENCIES, CURRENCY_LABEL } from "@/lib/currency";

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
      setMsg({ ok: false, text: errorMessage(e, "Could not save") });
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
  const afield = (k: keyof Omit<Address, "id" | "isDefault" | "isBilling">, label: string, required = false) => (
    <div>
      <label className="label" htmlFor={`ad-${k}`}>{label}</label>
      <input id={`ad-${k}`} className="input" required={required} value={editing?.[k] ?? ""} onChange={(e) => setEditing((a) => (a ? { ...a, [k]: e.target.value } : a))} />
    </div>
  );

  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div>
          <h2 className="font-bold">Company details</h2>
          <p className="text-sm text-slate-600">Printed on the invoices HubWeld issues to you. An invoice keeps the details it was issued with.</p>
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
              "Company details saved."
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {field("legalName", "Legal name", { maxLength: 200 })}
            {field("taxNumber", "Tax number (GST/HST, VAT, TRN)", { maxLength: 60 })}
            {field("country", "Country (two letters)", { maxLength: 2 })}
            <div>
              <label className="label" htmlFor="co-defaultCurrency">{isSupplier ? "Currency you price in" : "Preferred currency"}</label>
              <select id="co-defaultCurrency" className="input" disabled={!canManage} value={c.defaultCurrency} onChange={(e) => setC({ ...c, defaultCurrency: e.target.value })}>
                {CURRENCIES.map((x) => <option key={x} value={x}>{CURRENCY_LABEL[x]}</option>)}
              </select>
            </div>
            {isSupplier && (
              <>
                <div>
                  <label className="label" htmlFor="co-payoutCurrency">Payout currency</label>
                  <select id="co-payoutCurrency" className="input" disabled={!canManage} value={c.payoutCurrency} onChange={(e) => setC({ ...c, payoutCurrency: e.target.value })}>
                    {CURRENCIES.map((x) => <option key={x} value={x}>{CURRENCY_LABEL[x]}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="co-sales">Sales contact</label>
                  <select id="co-sales" className="input" disabled={!canManage} value={c.salesContactUserId ?? ""} onChange={(e) => setC({ ...c, salesContactUserId: e.target.value || null })}>
                    <option value="">Not set</option>
                    {sellers.map((s) => <option key={s.userId} value={s.userId}>{s.name}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-slate-500">Receives new orders and payouts first; everyone who sells is still notified.</p>
                </div>
              </>
            )}
          </div>
          {canManage ? (
            <button className="btn-secondary text-sm" disabled={busy}>Save company details</button>
          ) : (
            <p className="text-xs text-slate-500">Only owners and admins can change these.</p>
          )}
        </form>
      </section>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-bold">Shipping addresses</h2>
            <p className="text-sm text-slate-600">Checkout and quote awards start from the default one.</p>
          </div>
          {canEditAddresses && !editing && (
            <button type="button" className="btn-secondary text-sm" onClick={() => setEditing({ ...BLANK, country: c.country || "CA" })}>Add address</button>
          )}
        </div>
        {addresses.length === 0 && !editing && <p className="text-sm text-slate-500">No saved addresses yet.</p>}
        <ul className="grid gap-2">
          {addresses.map((a) => (
            <li key={a.id} className="grid gap-2 rounded-sm border border-slate-200 p-3 text-sm sm:grid-cols-[1fr_auto] sm:items-start">
              <div>
                <div className="font-semibold">
                  {a.label || a.name}
                  {a.isDefault && <span className="badge ml-2 bg-blue-600/15 text-blue-700">Default</span>}
                  {a.isBilling && <span className="badge ml-2 bg-slate-100 text-slate-600">Billing</span>}
                </div>
                <div className="text-slate-600">
                  {[a.name, a.company].filter(Boolean).join(", ")} · {a.address}, {[a.city, a.region, a.postal].filter(Boolean).join(" ")}, {a.country}
                  {a.phone && ` · ${a.phone}`}
                </div>
              </div>
              {canEditAddresses && (
                <div className="flex flex-wrap gap-2">
                  {!a.isDefault && (
                    <button type="button" className="text-xs font-semibold text-brand hover:underline" disabled={busy} onClick={() => run(() => mutate(`/api/org/addresses/${a.id}`, { method: "PATCH", body: { isDefault: true } }), "Default address changed.")}>
                      Make default
                    </button>
                  )}
                  <button type="button" className="text-xs font-semibold text-slate-600 hover:underline" disabled={busy} onClick={() => setEditing(a)}>Edit</button>
                  <button
                    type="button"
                    className="text-xs font-semibold text-slate-600 hover:underline"
                    disabled={busy}
                    onClick={() => confirm(`Delete "${a.label || a.address}"?`) && run(() => mutate(`/api/org/addresses/${a.id}`, { method: "DELETE" }), "Address deleted.")}
                  >
                    Delete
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
                id ? "Address saved." : "Address added."
              );
              if (ok) setEditing(null);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {afield("label", "Label (e.g. Hamilton plant)")}
              {afield("name", "Contact name", true)}
              {afield("company", "Company")}
              {afield("phone", "Phone")}
              <div className="sm:col-span-2">{afield("address", "Street address", true)}</div>
              {afield("city", "City", true)}
              {afield("region", "Province / state")}
              {afield("postal", "Postal code")}
              {afield("country", "Country (two letters)", true)}
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={editing.isDefault} onChange={(e) => setEditing({ ...editing, isDefault: e.target.checked })} /> Default shipping address</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={editing.isBilling} onChange={(e) => setEditing({ ...editing, isBilling: e.target.checked })} /> Billing address on invoices</label>
            </div>
            <div className="flex gap-2">
              <button className="btn-primary text-sm" disabled={busy}>{editing.id ? "Save address" : "Add address"}</button>
              <button type="button" className="btn-secondary text-sm" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
            </div>
          </form>
        )}
      </section>
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-green-700" : "text-brand"}`}>{msg.text}</p>}
    </div>
  );
}
