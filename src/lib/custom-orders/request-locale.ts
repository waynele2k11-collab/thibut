/**
 * The language a request was sent in, and the record of which wording the customer agreed
 * to. Pure. (docs/LANGUAGE_VERSIONS_PLAN.md, Batch B.)
 *
 * Two different facts:
 *  - the address the form was sent from ("vi" for /vi/custom/request). It is written into
 *    the request's "submitted" event and decides nothing afterwards.
 *  - the REQUEST'S LANGUAGE: the language of the sentences the customer was actually shown
 *    and ticked (consent-text.ts decides it). While the "request" section is held back that
 *    is English even on a /vi address, and it stays English after the release. It is stored
 *    with the request (table DesignRequestLocale, migration 0012) and decides the language
 *    of the private page and of the emails once the section is released.
 */
import type { SiteLocale } from "./customer-words";

export type { SiteLocale };

export function isSiteLocale(value: unknown): value is SiteLocale {
  return value === "en" || value === "vi";
}

/** Anything that is not exactly "vi" is English: a missing row, an old request, a bad value. */
export function siteLocaleOr(value: unknown): SiteLocale {
  return value === "vi" ? "vi" : "en";
}

/** The `lang` value of the private page's address, or null when absent or not a language. */
export function langParam(value: unknown): SiteLocale | null {
  const one = Array.isArray(value) ? value[0] : value;
  return isSiteLocale(one) ? one : null;
}

/**
 * The private page has one address. This decides whether it must send the browser to the
 * same address with `?lang=` so the whole document (the header and <html lang> too) is drawn
 * in the request's language.
 *
 *  - `stored`: the request's site language.
 *  - `asked`: the `lang` value in the address, if any. It never changes what is stored.
 *  - `drawn`: the language this document is being drawn in (the proxy's mark).
 *  - `released`: whether the "request" section is released. While it is held, nothing moves
 *    and everything is English.
 *
 * It redirects only when the address carries no `lang` yet, so it can never loop.
 */
export function privatePageRedirect(input: {
  stored: SiteLocale;
  asked: SiteLocale | null;
  drawn: SiteLocale;
  released: boolean;
}): SiteLocale | null {
  if (!input.released) return null;
  if (input.asked !== null) return null;
  return input.stored !== input.drawn ? input.stored : null;
}

/**
 * Everything the private page decides about language, in one place so the released path can
 * be run by a test while the section is still held (review B-L9).
 *
 *  - `locale`: the language the page's sentences are in.
 *  - `move`: the language to redirect to (same address plus `?lang=`), or null.
 *  - `keptLang`: what the page's forms carry so an answer comes back in the language read.
 *
 * The stored language is read only when the section is released, and never written here.
 */
export async function privatePageLanguage(input: {
  released: boolean;
  /** The language the document is being drawn in (the proxy's mark, from `?lang=`). */
  drawn: SiteLocale;
  /** The raw `lang` value of the address. */
  lang: unknown;
  loadStored: () => Promise<SiteLocale>;
}): Promise<{ locale: SiteLocale; move: SiteLocale | null; keptLang: SiteLocale | "" }> {
  const { released, drawn } = input;
  const asked = langParam(input.lang);
  const move = privatePageRedirect({
    stored: released ? await input.loadStored() : "en",
    asked,
    drawn,
    released,
  });
  return { locale: released ? drawn : "en", move, keptLang: released && asked ? asked : "" };
}

/**
 * What the admin is shown (the admin is in English): the language of the wording the
 * customer ticked, read from the stored record, or that none is recorded.
 */
export function customerLanguageLabel(locale: SiteLocale | null): "Vietnamese" | "English" | "Not recorded" {
  if (locale === "vi") return "Vietnamese";
  return locale === "en" ? "English" : "Not recorded";
}

/** Above the quote editor and beside a tool's request panel, for a Vietnamese request only. */
export const VIETNAMESE_CUSTOMER_NOTE =
  "This customer reads Vietnamese: type quote lines and messages in Vietnamese.";
