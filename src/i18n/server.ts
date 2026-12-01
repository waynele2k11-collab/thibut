import "server-only";
import { headers } from "next/headers";
import { getDictionary, type Dictionary } from "./dictionaries";
import { LOCALE_HEADER, SUGGEST_HEADER, type Locale } from "./locale";

/**
 * The language of the request, as marked by src/proxy.ts. The proxy overwrites the header on
 * every request it handles, and it handles every request that arrives carrying the header,
 * so a copy sent by a browser is never what a page reads. A request the proxy does not handle
 * (a prefetch of an English address) carries no mark and is English.
 */
export async function getLocale(): Promise<Locale> {
  return (await headers()).get(LOCALE_HEADER) === "vi" ? "vi" : "en";
}

/** The language of the request with its sentences. */
export async function getLocaleDictionary(): Promise<{ locale: Locale; t: Dictionary }> {
  const locale = await getLocale();
  return { locale, t: getDictionary(locale) };
}

/** True when the proxy asked for the one-time "view in Vietnamese" line. */
export async function suggestVietnamese(): Promise<boolean> {
  return (await headers()).get(SUGGEST_HEADER) === "1";
}
