import "server-only";
import { headers } from "next/headers";
import { getDictionary, type Dictionary } from "./dictionaries";
import { LOCALE_HEADER, SUGGEST_HEADER, type Locale } from "./locale";
import { sectionLocale, type ViSection } from "./release";

/**
 * The language of the request, as marked by src/proxy.ts. The proxy overwrites the header on
 * every request it handles, and it handles every request that arrives carrying the header,
 * so a copy sent by a browser is never what a page reads. A request the proxy does not handle
 * (a prefetch of an English address) carries no mark and is English.
 */
export async function getLocale(): Promise<Locale> {
  return (await headers()).get(LOCALE_HEADER) === "vi" ? "vi" : "en";
}

/**
 * The language and sentences of the foundation (header, footer, home page, error pages): the
 * request's language while that section is released (src/i18n/release.ts).
 */
export async function getLocaleDictionary(): Promise<{ locale: Locale; t: Dictionary }> {
  const locale = sectionLocale("foundation", await getLocale());
  return { locale, t: getDictionary(locale) };
}

/**
 * The language and sentences of one section's pages. `locale` is the language the page's
 * text is written in: the request's language when the section is released, English while it
 * is held back. `requestLocale` is the address's language, for anything that must keep the
 * visitor under /vi (a redirect) or describe the address itself (canonical, alternates).
 */
export async function getSectionDictionary(
  section: ViSection
): Promise<{ requestLocale: Locale; locale: Locale; t: Dictionary }> {
  const requestLocale = await getLocale();
  const locale = sectionLocale(section, requestLocale);
  return { requestLocale, locale, t: getDictionary(locale) };
}

/** True when the proxy asked for the one-time "view in Vietnamese" line. */
export async function suggestVietnamese(): Promise<boolean> {
  return (await headers()).get(SUGGEST_HEADER) === "1";
}
