/**
 * Checkout and order words in the page's language. Pure.
 *
 * src/app/shop/checkout/checkoutLoader.ts decides in English, in one place, why checkout cannot
 * start and how a line is labelled; nothing there changes for a language. This module turns
 * those words into the ones the customer reads, the way src/i18n/cartErrors.ts does for the
 * cart. A refusal it has no wording for is shown as it is in English and as the general
 * "checkout is not available" in Vietnamese, so a Vietnamese page never shows an English
 * sentence it cannot stand behind.
 */
import { localizedSizeLabel } from "@/lib/catalog/sizeNames";
import { getDictionary, type Dictionary } from "./dictionaries";
import type { Locale } from "./locale";

type EmptyKey = keyof Dictionary["checkout"]["empty"];

const EMPTY_KEYS = Object.keys(getDictionary("en").checkout.empty) as EmptyKey[];

/** The key of an English "cannot check out" title, or null when it is not a known one. */
export function checkoutEmptyKey(englishTitle: string): EmptyKey | null {
  const known = getDictionary("en").checkout.empty;
  return EMPTY_KEYS.find((key) => known[key].title === englishTitle) ?? null;
}

export function checkoutEmptyText(
  englishTitle: string,
  englishMessage: string,
  locale: Locale
): { title: string; message: string } {
  if (locale === "en") return { title: englishTitle, message: englishMessage };
  const t = getDictionary(locale).checkout;
  const key = checkoutEmptyKey(englishTitle);
  // A known title with another message (a pricing check's own sentence) gets the key's
  // standing message: the reason is the same and the customer's next step is the same.
  return key ? t.empty[key] : { title: t.emptyGenericTitle, message: t.emptyGenericBody };
}

/** "Back to Cart" or "Return to Studio"; any other label is left as it is. */
export function checkoutBackLabel(english: string, locale: Locale): string {
  const en = getDictionary("en").checkout;
  const t = getDictionary(locale).checkout;
  if (english === en.backToCart) return t.backToCart;
  if (english === en.returnToStudio) return t.returnToStudio;
  return english;
}

/** "Single-sided" / "Double-sided"; a Studio placement word is left as it is. */
export function checkoutSidesLabel(english: string, locale: Locale): string {
  const en = getDictionary("en").sizes;
  const t = getDictionary(locale).sizes;
  if (english === en.singleSided) return t.singleSided;
  if (english === en.doubleSided) return t.doubleSided;
  return english;
}

/** "Medium · 4 × 6 in (10 × 15 cm)" with the size's name in the page's language. */
export function checkoutSizeBadge(english: string, locale: Locale): string {
  return localizedSizeLabel(english, locale);
}

/** An order's or a shipment's state from the code the database stores. */
export function orderStateText(
  code: string,
  kind: "status" | "fulfilment",
  locale: Locale
): string {
  const words: Record<string, string> = getDictionary(locale).orders[kind];
  // Own entries only: a code such as "constructor" must not find something on the prototype.
  return Object.prototype.hasOwnProperty.call(words, code) ? words[code]! : code.replace(/_/g, " ");
}

/**
 * The business's time zone. An order's date is shown as the date it was placed there, the
 * same for every visitor and in both languages, not as the server's date (which is UTC).
 */
export const ORDER_TIME_ZONE = "America/Chicago";

/** "Dec 1, 2026" in English, "1 tháng 12, 2026" in Vietnamese. */
export function orderDateText(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
    dateStyle: locale === "vi" ? "long" : "medium",
    timeZone: ORDER_TIME_ZONE,
  }).format(date);
}

/**
 * What the Pay button says when the payment route (/api/checkout) refuses.
 *
 * English page: the route's own sentence, as before, or the general one when it sent none.
 * Vietnamese page: the route answers in English only, so the sentence is chosen from what
 * the route did say: its two fixed "cannot be bought" sentences by exact match, then the
 * answer's status. 429 is the route's rate limit; 503 is "payment is not set up", where
 * trying again cannot help, so that sentence says how to reach us instead.
 */
export function payRefusalText(
  status: number,
  serverSentence: string | null,
  locale: Locale
): string {
  const t = getDictionary(locale);
  if (locale === "en") return serverSentence ?? t.checkout.payFailed;
  const en = getDictionary("en");
  if (serverSentence === en.checkout.refusals.itemUnavailable) return t.checkout.refusals.itemUnavailable;
  if (serverSentence === en.cartErrors.templateRefused) return t.cartErrors.templateRefused;
  if (serverSentence === en.cartErrors.artistLiveBlocked) return t.cartErrors.artistLiveBlocked;
  if (serverSentence === en.checkout.refusals.sizeNotOffered) return t.checkout.refusals.sizeNotOffered;
  // Before the status: this 503 is "try again", not "payment is not set up".
  if (serverSentence === en.checkout.refusals.sizeCheckFailed) return t.checkout.refusals.sizeCheckFailed;
  if (status === 429) return t.checkout.refusals.tooMany;
  if (status === 503) return t.checkout.refusals.notOpen;
  return t.checkout.payFailed;
}
