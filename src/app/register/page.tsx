"use client";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useLocale, useT } from "@/lib/i18n/client";
import { auth } from "@/lib/i18n/messages/auth";
import { common } from "@/lib/i18n/messages/common";
import { localizeError } from "@/lib/i18n/errors";

export default function RegisterPage() {
  const tc = useT(common);
  return <Suspense fallback={<div className="mx-auto max-w-md py-12 text-slate-600">{tc("loading")}</div>}><RegisterInner /></Suspense>;
}

function RegisterInner() {
  const t = useT(auth);
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const initialRole = (() => { const r = params.get("role"); return r === "WELDER" || r === "SUPPLIER" ? r : "CUSTOMER"; })();
  const [form, setForm] = useState({ name: "", email: "", password: "", city: "", role: initialRole, businessName: "", country: "CA", taxNumber: "", acceptTerms: false });
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setErr(null);
    const res = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    if (!res.ok) { const data = await res.json().catch(() => ({})); setErr(data.error ? localizeError(data.error, locale) : t("registerFailed")); setLoading(false); return; }
    const signInRes = await signIn("credentials", { email: form.email, password: form.password, redirect: false });
    setLoading(false);
    if (signInRes?.error) { setErr(t("signInAfterRegisterFailed")); return; }
    // Only same-site paths, e.g. back to a team invitation.
    const next = params.get("callbackUrl");
    router.push(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
  }

  function set<K extends keyof typeof form>(k: K, v: (typeof form)[K]) { setForm((f) => ({ ...f, [k]: v })); }

  return (
    <div className="mx-auto max-w-md py-12">
      <h1 className="mb-2 text-3xl font-black tracking-tight">{t("registerTitle")}</h1>
      <p className="mb-6 text-slate-600">{t("registerLead")}</p>
      <form onSubmit={submit} className="card space-y-4">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          {(["CUSTOMER", "WELDER", "SUPPLIER"] as const).map((r) => (
            <button key={r} type="button" onClick={() => set("role", r)}
              className={`rounded-xl border p-3 text-start text-sm transition ${form.role === r ? "border-brand/60 bg-brand/5" : "border-slate-200 bg-slate-100 hover:bg-slate-100"}`}>
              <div className="font-bold">{r === "CUSTOMER" ? t("roleCustomerTitle") : r === "WELDER" ? t("roleWelderTitle") : t("roleSupplierTitle")}</div>
              <div className="text-slate-600">{r === "CUSTOMER" ? t("roleCustomerDesc") : r === "WELDER" ? t("roleWelderDesc") : t("roleSupplierDesc")}</div>
            </button>
          ))}
        </div>
        <div><label className="label">{form.role === "SUPPLIER" ? t("contactName") : t("fullName")}</label><input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} required /></div>
        {form.role === "SUPPLIER" && (
          <div><label className="label">{t("businessName")}</label><input className="input" value={form.businessName} onChange={(e) => set("businessName", e.target.value)} required={form.role === "SUPPLIER"} placeholder={t("businessNamePlaceholder")} /></div>
        )}
        <div><label className="label">{t("email")}</label><input className="input" type="email" dir="ltr" value={form.email} onChange={(e) => set("email", e.target.value)} required /></div>
        <div><label className="label">{t("password")}</label><input className="input" type="password" minLength={10} maxLength={128} value={form.password} onChange={(e) => set("password", e.target.value)} required /></div>
        <div><label className="label">{t("city")}</label><input className="input" value={form.city} onChange={(e) => set("city", e.target.value)} placeholder={t("cityPlaceholder")} /></div>
        {form.role !== "WELDER" && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="reg-country">{t("country")}</label>
              <select id="reg-country" className="input" value={form.country} onChange={(e) => set("country", e.target.value)}>
                <option value="CA">{t("countryCA")}</option>
                <option value="US">{t("countryUS")}</option>
                <option value="AE">{t("countryAE")}</option>
                <option value="TR">{t("countryTR")}</option>
                <option value="DE">{t("countryDE")}</option>
                <option value="">{t("countryOther")}</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="reg-tax">{t("taxNumber")} <span className="font-normal text-slate-500">{t("optional")}</span></label>
              <input id="reg-tax" className="input" dir="ltr" value={form.taxNumber} onChange={(e) => set("taxNumber", e.target.value)} placeholder="GST/HST, VAT, TRN" />
            </div>
          </div>
        )}
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-1" checked={form.acceptTerms} onChange={(e) => set("acceptTerms", e.target.checked)} required />
          <span>
            {t("termsAgreeBefore")} <Link href="/terms" target="_blank" className="text-brand hover:underline">{t("termsOfService")}</Link> {t("termsAgreeMiddle")}{" "}
            <Link href="/privacy" target="_blank" className="text-brand hover:underline">{t("privacyPolicy")}</Link>{t("termsAgreeAfter")}
          </span>
        </label>
        {err && <p className="text-sm text-brand">{err}</p>}
        <button className="btn-primary w-full" disabled={loading}>{loading ? t("creatingAccount") : t("createAccount")}</button>
        <p className="text-center text-sm text-slate-600">{t("haveAccount")} <Link href="/login" className="text-brand hover:underline">{t("signIn")}</Link></p>
      </form>
    </div>
  );
}
