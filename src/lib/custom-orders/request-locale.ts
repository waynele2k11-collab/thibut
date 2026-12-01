/**
 * The language a request was sent in, and the record of which wording the customer agreed
 * to. Pure. (docs/LANGUAGE_VERSIONS_PLAN.md, Batch B.)
 *
 * Two different facts:
 *  - the SITE language: the address the form was sent from ("vi" for /vi/custom/request).
 *    It is stored with the request (table DesignRequestLocale, migration 0012) and decides
 *    the language of the private page and of the emails, once the "request" section is
 *    released (src/i18n/release.ts).
 *  - the CONSENT wording: the language of the sentences the customer actually read and
 *    ticked. While the section is held back that is English even on a /vi address. It is
 *    written into the request's "submitted" event, with the date of the wording.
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

/**
 * The date of the consent, deposit and terms wording in customer-text.ts, customer-text.vi.ts
 * and the forms. Change it whenever one of those sentences changes meaning, so a request's
 * record says which wording its customer agreed to.
 */
export const CONSENT_TEXT_DATE = "2026-12-01";

/** "vi@2026-12-01": the wording a customer saw when they ticked the boxes. */
export function consentTextVersion(shown: SiteLocale): string {
  return `${shown}@${CONSENT_TEXT_DATE}`;
}

/**
 * What the "submitted" event records about language. Empty when the caller did not say (an
 * old caller, a test), so nothing is invented.
 */
export function consentRecord(
  siteLocale: SiteLocale | undefined,
  shown: SiteLocale
): { siteLocale?: SiteLocale; consentText?: string } {
  if (!siteLocale) return {};
  return { siteLocale, consentText: consentTextVersion(shown) };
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
