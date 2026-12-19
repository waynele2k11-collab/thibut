/**
 * Which parts of the shop are shown in Vietnamese. Pure, and one line to change.
 *
 * A Vietnamese sentence goes live only after the founder has read it (decision D3 in
 * docs/LANGUAGE_VERSIONS_PLAN.md). Each phase of the translation is a "section". While a
 * section is not in RELEASED_VI_SECTIONS its pages behave under /vi exactly as an untranslated
 * page does: English text, links that stay in /vi, the English address as canonical, and no
 * /vi entry in the sitemap. Nothing is deleted or redirected, so releasing it later is adding
 * its name back to the list.
 *
 *  - "foundation" (phase L1): header, footer, home page, not-found and error pages.
 *  - "shopping"   (phase L2): collection, category and design pages, the Verse Library,
 *    How It Works, the Custom Design page, the cart and its answers, and the Vietnamese
 *    names of collections, categories, designs and products wherever they show.
 *  - "info"       (Batch A of docs/LANGUAGE_VERSIONS_CHECKLIST.md): Support, About,
 *    Business Partners, Orders, checkout and its result page, the site's default title and
 *    shared-link card, and the Vietnamese note on Terms and Legal.
 *  - "request"    (Batch B): the custom request form, the Personalize form, their "received"
 *    pages, every refusal and upload message, the customer's private order page with its
 *    status, quote, deposit and consent sentences, and the emails to the customer.
 *    RELEASED 17 Dec 2026 on the founder's instruction. These are promises (deposit, refund,
 *    approval, photo use); the Vietnamese is in docs/LANGUAGE_VERSIONS_B_TEXT.md. A request
 *    made before the release stays in English: a request keeps the wording its customer saw.
 *
 * TO HOLD THE REQUEST PATH BACK AGAIN: remove "request" from RELEASED_VI_SECTIONS below. That
 * is the whole change; its pages and emails then read in English again, on /vi too.
 * TO RELEASE THE REQUEST PATH: add "request" to RELEASED_VI_SECTIONS below. That is the whole
 * change. (tests/language-versions-b.test.ts checks both settings.)
 * TO HOLD THE INFORMATION PAGES BACK: remove "info" from the list below.
 * TO HOLD THE SHOPPING PAGES BACK: remove "shopping" from the list below. That is the whole
 * change. (tests/language-versions-l2.test.ts checks both settings.)
 */
import { localePath, pageAlternates, pageCard, type Locale } from "./locale";

export const VI_SECTIONS = ["foundation", "shopping", "info", "request"] as const;
export type ViSection = (typeof VI_SECTIONS)[number];

export const RELEASED_VI_SECTIONS: readonly ViSection[] = ["foundation", "shopping", "info", "request"];

export function isReleased(
  section: ViSection,
  released: readonly ViSection[] = RELEASED_VI_SECTIONS
): boolean {
  return released.includes(section);
}

/**
 * The language a section's text is written in for a request: the request's language when
 * the section is released, English otherwise. Links are a separate matter: they always keep
 * the request's language (src/i18n/Link.tsx).
 */
export function sectionLocale(
  section: ViSection,
  requestLocale: Locale,
  released: readonly ViSection[] = RELEASED_VI_SECTIONS
): Locale {
  return requestLocale === "vi" && isReleased(section, released) ? "vi" : "en";
}

/**
 * What a page of this section tells search engines. Released: its own address as canonical
 * and both languages as alternates. Held back: the English address as canonical and no
 * alternates, in both languages, as for any page that has no Vietnamese version.
 */
export function sectionAlternates(
  section: ViSection,
  requestLocale: Locale,
  path: string,
  released: readonly ViSection[] = RELEASED_VI_SECTIONS
): { canonical: string; languages?: { en: string; vi: string; "x-default": string } } {
  if (!isReleased(section, released)) return { canonical: localePath("en", path) };
  return pageAlternates(requestLocale, path);
}

/**
 * The shared-link card of a page of this section, built from the title and description the
 * page already shows. Released: the card of the request's language, naming its twin. Held
 * back: the English card at the English address, as for any page with no Vietnamese version.
 */
export function sectionCard(
  section: ViSection,
  requestLocale: Locale,
  path: string,
  title: string,
  description?: string | null,
  released: readonly ViSection[] = RELEASED_VI_SECTIONS
): ReturnType<typeof pageCard> {
  if (!isReleased(section, released)) return pageCard("en", path, title, description, false);
  return pageCard(requestLocale, path, title, description);
}
