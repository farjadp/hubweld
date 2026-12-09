import { DEFAULT_LOCALE, isLocale, type Locale } from "./config";
import { errorPatterns, errorText } from "./messages/errors";

/**
 * API routes answer in English: the mobile app and scripts read the same
 * text, and a stable English message is easier to log and search. The web
 * client translates the message just before showing it. Exact messages come
 * from `errorText`; messages with variable parts from `errorPatterns`.
 * Anything unknown is shown as it is. tests/i18n-errors.test.ts checks that
 * every error literal in the web-facing routes has a translation.
 */
export function localizeError(message: string, locale: Locale): string {
  if (locale === "en" || !message) return message;
  const exact = errorText[message];
  if (exact) return exact;
  for (const { re, fa } of errorPatterns) {
    const m = message.match(re);
    if (m) return fa(m);
  }
  return message;
}

/**
 * The page's language, for client code outside React (fetch helpers).
 * Admin pages stay English even when the site is in Persian.
 */
export function documentLocale(): Locale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  if (location.pathname.startsWith("/admin")) return "en";
  const lang = document.documentElement.lang;
  return isLocale(lang) ? lang : DEFAULT_LOCALE;
}
