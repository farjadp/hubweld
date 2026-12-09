import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, localeFromAcceptLanguage, type Locale } from "./config";
import { makeT, type Messages, type T } from "./translate";

/**
 * The viewer's language: the cookie set by the language switcher, otherwise
 * the browser's Accept-Language. Server components and route handlers only.
 */
export function getLocale(): Locale {
  try {
    const v = cookies().get(LOCALE_COOKIE)?.value;
    if (isLocale(v)) return v;
    return localeFromAcceptLanguage(headers().get("accept-language"));
  } catch {
    // Outside a request (build-time static generation, scripts).
    return DEFAULT_LOCALE;
  }
}

export function getT<K extends string>(messages: Messages<K>, locale: Locale = getLocale()): T<K> {
  return makeT(messages, locale);
}
