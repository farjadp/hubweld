/**
 * Locale settings shared by server and client code. The locale lives in a
 * preference cookie (like the display currency), not in the URL, so routes
 * and links stay the same in every language.
 */
export const LOCALES = ["en", "fa"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "hw_locale";

export const LOCALE_LABEL: Record<Locale, string> = { en: "English", fa: "فارسی" };

/** Tag used for Intl formatting (dates, numbers). */
export const INTL_TAG: Record<Locale, string> = { en: "en-CA", fa: "fa-IR" };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

export function dirOf(locale: Locale): "ltr" | "rtl" {
  return locale === "fa" ? "rtl" : "ltr";
}

/**
 * Picks a supported locale from an Accept-Language header, honouring q-values.
 * Only used when the viewer has not chosen a language yet.
 */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { base: tag.toLowerCase().split("-")[0], q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter((x) => x.base && x.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { base } of ranked) if (isLocale(base)) return base;
  return DEFAULT_LOCALE;
}
