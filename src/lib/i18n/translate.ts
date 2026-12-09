import { DEFAULT_LOCALE, INTL_TAG, type Locale } from "./config";

/**
 * A message module: one flat set of English strings, and a Persian set that
 * must carry exactly the same keys (the type enforces it; tests/i18n.test.ts
 * also checks placeholders match).
 */
export type Messages<K extends string = string> = { en: Record<K, string>; fa: Record<K, string> };

export function defineMessages<K extends string>(m: { en: Record<K, string>; fa: Record<NoInfer<K>, string> }): Messages<K> {
  return m;
}

export type Vars = Record<string, string | number>;
export type T<K extends string> = (key: K, vars?: Vars) => string;

/** Replaces `{name}` placeholders. Unknown placeholders are left as they are. */
export function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole,
  );
}

/**
 * Builds a translate function. Falls back to English, then to the key.
 * Number variables are formatted for the locale, so Persian text gets
 * Persian digits (۱۲) without every caller remembering to do it.
 */
export function makeT<K extends string>(messages: Messages<K>, locale: Locale): T<K> {
  const primary = messages[locale] ?? messages[DEFAULT_LOCALE];
  return (key, vars) => {
    const template = primary[key] || messages.en[key] || key;
    if (!vars) return template;
    const local: Vars = {};
    for (const [k, v] of Object.entries(vars)) local[k] = typeof v === "number" ? formatNumber(v, locale) : v;
    return interpolate(template, local);
  };
}

export function formatDate(d: Date | string | number, locale: Locale, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  return new Intl.DateTimeFormat(INTL_TAG[locale], opts).format(new Date(d));
}

export function formatNumber(n: number, locale: Locale, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(INTL_TAG[locale], opts).format(n);
}
