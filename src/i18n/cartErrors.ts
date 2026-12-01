/**
 * The cart's refusals in the request's language. Pure.
 *
 * src/app/actions/cart.ts decides in English, in one place, why an item cannot be added. This
 * module turns that sentence into the one the customer reads: the same sentence in English,
 * its Vietnamese wording on a Vietnamese page. A sentence it does not know (a pricing check's
 * own message) is shown as it is in English and as the general "could not add" in Vietnamese,
 * so a Vietnamese page never shows an English sentence it has no wording for.
 */
import { getDictionary, type Dictionary } from "./dictionaries";
import type { Locale } from "./locale";

type CartErrorKey = keyof Dictionary["cartErrors"];

const KEYS = Object.keys(getDictionary("en").cartErrors) as CartErrorKey[];

/** The key of an English refusal, or null when it is not one of the cart's fixed sentences. */
export function cartErrorKey(english: string): CartErrorKey | null {
  const sentences = getDictionary("en").cartErrors;
  return KEYS.find((key) => sentences[key] === english) ?? null;
}

export function cartErrorText(english: string, locale: Locale): string {
  if (locale === "en") return english;
  const t = getDictionary(locale).cartErrors;
  const key = cartErrorKey(english);
  return key ? t[key] : t.addFailed;
}
