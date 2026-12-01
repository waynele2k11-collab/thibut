/**
 * Checkout and order words in the page's language. Pure.
 *
 * src/app/checkout/checkoutLoader.ts decides in English, in one place, why checkout cannot
 * start and how a line is labelled; nothing there changes for a language. This module turns
 * those words into the ones the customer reads, the way src/i18n/cartErrors.ts does for the
 * cart. A refusal it has no wording for is shown as it is in English and as the general
 * "checkout is not available" in Vietnamese, so a Vietnamese page never shows an English
 * sentence it cannot stand behind.
 */
import { localizedSizeName } from "@/lib/catalog/sizeNames";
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
  if (locale === "en") return english;
  const en = getDictionary("en").sizes;
  // Longest first, so "Extra Large" is not read as "Large".
  const names = [en.extraLarge, en.small, en.medium, en.large, en.oneSize];
  const name = names.find(
    (candidate) => english === candidate || english.startsWith(`${candidate} `)
  );
  return name ? `${localizedSizeName(name, locale)}${english.slice(name.length)}` : english;
}

/** An order's or a shipment's state from the code the database stores. */
export function orderStateText(
  code: string,
  kind: "status" | "fulfilment",
  locale: Locale
): string {
  const words: Record<string, string> = getDictionary(locale).orders[kind];
  return words[code] ?? code.replace(/_/g, " ");
}
