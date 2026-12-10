"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Languages } from "lucide-react";
import { LOCALE_COOKIE, LOCALE_LABEL, type Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/client";

/**
 * Two languages, so one button that switches to the other. Writes the
 * preference cookie and refreshes so server components re-render.
 */
export function LanguageSwitcher() {
  const current = useLocale();
  const next: Locale = current === "fa" ? "en" : "fa";
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function choose() {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    // Flip direction at once so the page does not sit mirrored the wrong way while it refreshes.
    document.documentElement.lang = next;
    document.documentElement.dir = next === "fa" ? "rtl" : "ltr";
    // Remember it on the account too (for emails); signed-out visitors just get a 401.
    fetch("/api/me/locale", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale: next }) }).catch(() => {});
    startTransition(() => router.refresh());
  }

  return (
    <button
      onClick={choose}
      disabled={pending}
      lang={next}
      aria-label={next === "fa" ? "تغییر زبان به فارسی" : "Switch language to English"}
      className="flex items-center gap-1 rounded-sm px-2 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
    >
      <Languages size={13} aria-hidden />
      {LOCALE_LABEL[next]}
    </button>
  );
}
