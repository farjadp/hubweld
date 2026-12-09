"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { mutate, errorMessage } from "@/lib/api";
import { COMPANY_TYPES, COMPANY_TYPE_LABEL, EMPLOYEE_BUCKETS } from "@/lib/supplier-profile";

export type RichProfile = {
  companyType: string; brands: string; markets: string; certifications: string;
  yearFounded: number | null; employees: string; linkedinUrl: string; youtubeUrl: string;
};

type Props = {
  role: string;
  email: string;
  name: string;
  city: string;
  phone: string;
  supplier?: ({ businessName: string; description: string; website: string; id?: string } & Partial<RichProfile>) | null;
};

export default function AccountForm({ role, email, name, city, phone, supplier }: Props) {
  const router = useRouter();
  const [form, setForm] = useState({
    name,
    city,
    phone,
    businessName: supplier?.businessName ?? "",
    description: supplier?.description ?? "",
    website: supplier?.website ?? "",
    companyType: supplier?.companyType ?? "",
    brands: supplier?.brands ?? "",
    markets: supplier?.markets ?? "",
    certifications: supplier?.certifications ?? "",
    yearFounded: supplier?.yearFounded ? String(supplier.yearFounded) : "",
    employees: supplier?.employees ?? "",
    linkedinUrl: supplier?.linkedinUrl ?? "",
    youtubeUrl: supplier?.youtubeUrl ?? "",
  });
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setDone("");

    if (pw.newPassword && pw.newPassword !== pw.confirm) {
      setErr("The two new passwords do not match");
      return;
    }

    setBusy(true);
    try {
      await mutate("/api/account", {
        method: "PATCH",
        body: {
          name: form.name,
          city: form.city,
          phone: form.phone,
          ...(role === "SUPPLIER"
            ? {
                businessName: form.businessName,
                description: form.description,
                website: form.website,
                profile: {
                  companyType: form.companyType,
                  brands: form.brands,
                  markets: form.markets,
                  certifications: form.certifications,
                  yearFounded: form.yearFounded ? Number(form.yearFounded) : null,
                  employees: form.employees,
                  linkedinUrl: form.linkedinUrl,
                  youtubeUrl: form.youtubeUrl,
                },
              }
            : {}),
          ...(pw.newPassword
            ? { currentPassword: pw.currentPassword, newPassword: pw.newPassword }
            : {}),
        },
      });
      setPw({ currentPassword: "", newPassword: "", confirm: "" });
      setDone(pw.newPassword ? "Saved. Your password has been changed." : "Saved.");
      router.refresh();
    } catch (e2) {
      setErr(errorMessage(e2, "Could not save your changes"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-6">
      <div>
        <label className="label">Email</label>
        <input className="input bg-slate-50 text-slate-500" value={email} disabled />
        <p className="mt-1 text-xs text-slate-500">Contact an admin to change the email on your account.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label">Full name</label>
          <input className="input" required value={form.name} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div>
          <label className="label">Phone</label>
          <input className="input" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
        </div>
      </div>

      <div>
        <label className="label">City</label>
        <input className="input" value={form.city} onChange={(e) => set("city", e.target.value)} />
      </div>

      {role === "SUPPLIER" && (
        <div className="space-y-4 border-t border-slate-200 pt-6">
          <h2 className="font-display text-xl font-bold uppercase tracking-wide">Storefront</h2>
          <div>
            <label className="label">Business name</label>
            <input className="input" value={form.businessName} onChange={(e) => set("businessName", e.target.value)} />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea
              className="input min-h-[100px]"
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="What you supply, which brands you carry, who you serve."
            />
          </div>
          <div>
            <label className="label">Website</label>
            <input className="input" value={form.website} onChange={(e) => set("website", e.target.value)} placeholder="https://" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="sp-type">Company type</label>
              <select id="sp-type" className="input" value={form.companyType} onChange={(e) => set("companyType", e.target.value)}>
                <option value="">Not set</option>
                {COMPANY_TYPES.map((t) => <option key={t} value={t}>{COMPANY_TYPE_LABEL[t]}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="sp-emp">Employees</label>
              <select id="sp-emp" className="input" value={form.employees} onChange={(e) => set("employees", e.target.value)}>
                <option value="">Not set</option>
                {EMPLOYEE_BUCKETS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="sp-brands">Brands you carry (comma-separated)</label>
              <input id="sp-brands" className="input" value={form.brands} onChange={(e) => set("brands", e.target.value)} placeholder="Lincoln Electric, Miller, ESAB" />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="sp-markets">Markets you ship to</label>
              <input id="sp-markets" className="input" value={form.markets} onChange={(e) => set("markets", e.target.value)} placeholder="Ontario, Quebec, US Midwest" />
            </div>
            <div>
              <label className="label" htmlFor="sp-certs">Certifications</label>
              <input id="sp-certs" className="input" value={form.certifications} onChange={(e) => set("certifications", e.target.value)} placeholder="ISO 9001, CWB" />
            </div>
            <div>
              <label className="label" htmlFor="sp-year">Year founded</label>
              <input id="sp-year" className="input" type="number" min={1800} max={new Date().getFullYear()} value={form.yearFounded} onChange={(e) => set("yearFounded", e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="sp-li">LinkedIn page</label>
              <input id="sp-li" className="input" value={form.linkedinUrl} onChange={(e) => set("linkedinUrl", e.target.value)} placeholder="https://www.linkedin.com/company/…" />
            </div>
            <div>
              <label className="label" htmlFor="sp-yt">YouTube channel</label>
              <input id="sp-yt" className="input" value={form.youtubeUrl} onChange={(e) => set("youtubeUrl", e.target.value)} placeholder="https://www.youtube.com/@…" />
            </div>
          </div>
          <p className="text-xs text-slate-500">
            The Verified badge is granted by an admin and is not changed here.
            {supplier?.id && (
              <> <a className="font-semibold text-brand hover:underline" href={`/suppliers/${supplier.id}`}>See your public profile →</a></>
            )}
          </p>
        </div>
      )}

      <div className="space-y-4 border-t border-slate-200 pt-6">
        <h2 className="font-display text-xl font-bold uppercase tracking-wide">Change password</h2>
        <p className="text-xs text-slate-500">Leave these blank to keep your current password.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label">Current</label>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={pw.currentPassword}
              onChange={(e) => setPw((p) => ({ ...p, currentPassword: e.target.value }))}
            />
          </div>
          <div>
            <label className="label">New</label>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={pw.newPassword}
              onChange={(e) => setPw((p) => ({ ...p, newPassword: e.target.value }))}
            />
          </div>
          <div>
            <label className="label">Confirm new</label>
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              value={pw.confirm}
              onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))}
            />
          </div>
        </div>
      </div>

      {err && <p className="rounded-sm border border-brand/30 bg-brand/5 px-3 py-2 text-sm text-brand">{err}</p>}
      {done && <p className="rounded-sm border border-green-600/30 bg-green-50 px-3 py-2 text-sm text-green-700">{done}</p>}

      <button className="btn-primary w-full" disabled={busy}>
        {busy ? "Saving…" : "Save changes"}
      </button>
    </form>
  );
}
