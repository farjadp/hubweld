"use client";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n/client";
import { auth } from "@/lib/i18n/messages/auth";
import { common } from "@/lib/i18n/messages/common";

export default function LoginPage() {
  const tc = useT(common);
  return <Suspense fallback={<div className="mx-auto max-w-md py-12 text-slate-600">{tc("loading")}</div>}><LoginInner /></Suspense>;
}

function LoginInner() {
  const t = useT(auth);
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setErr(null);
    const res = await signIn("credentials", { email, password, redirect: false });
    setLoading(false);
    if (res?.error) setErr(res.error.startsWith("Too many") ? res.error : t("invalidCredentials"));
    else router.push(params.get("callbackUrl") || "/dashboard");
  }

  return (
    <div className="mx-auto max-w-md py-12">
      <h1 className="mb-2 text-3xl font-black tracking-tight">{t("loginTitle")}</h1>
      <p className="mb-6 text-slate-600">{t("loginLead")}</p>
      <form onSubmit={submit} className="card space-y-4">
        <div><label className="label">{t("email")}</label><input className="input" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><label className="label">{t("password")}</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        {err && <p className="text-sm text-brand">{err}</p>}
        <button className="btn-primary w-full" disabled={loading}>{loading ? t("signingIn") : t("signIn")}</button>
        <p className="text-center text-sm text-slate-600">{t("noAccount")} <Link href="/register" className="text-brand hover:underline">{t("createOne")}</Link></p>
      </form>
    </div>
  );
}
