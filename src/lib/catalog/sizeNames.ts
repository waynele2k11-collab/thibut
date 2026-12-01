/**
 * The shop's fixed size words in the page's language. Pure.
 *
 * A size is stored once, by its English name ("Small"); orders, the cart and admin keep that
 * name. Only what a customer reads is translated, and only for the standard names: a size an
 * administrator named something else is shown as typed.
 */
import { getDictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locale";

const KEYS = {
  small: "small",
  medium: "medium",
  large: "large",
  "extra large": "extraLarge",
  "one size": "oneSize",
} as const;

/** "Small" -> "Nhỏ" on a Vietnamese page; any other name is returned untouched. */
export function localizedSizeName(name: string, locale: Locale): string {
  if (locale === "en") return name;
  const key = KEYS[name.trim().toLowerCase().replace(/[\s-]+/g, " ") as keyof typeof KEYS];
  return key ? getDictionary(locale).sizes[key] : name;
}

/** "Single-sided" or "Double-sided" in the page's language. */
export function sidesLabel(sides: "single" | "double", locale: Locale): string {
  const t = getDictionary(locale).sizes;
  return sides === "double" ? t.doubleSided : t.singleSided;
}

/**
 * "Medium · 4 × 6 in (10 × 15 cm)" with the size's name in the page's language; the
 * measurements stay as they are. A label that does not start with a standard size name is
 * returned untouched.
 */
export function localizedSizeLabel(english: string, locale: Locale): string {
  if (locale === "en") return english;
  const en = getDictionary("en").sizes;
  // Longest first, so "Extra Large" is not read as "Large".
  const names = [en.extraLarge, en.small, en.medium, en.large, en.oneSize];
  const name = names.find((candidate) => english === candidate || english.startsWith(`${candidate} `));
  return name ? `${localizedSizeName(name, locale)}${english.slice(name.length)}` : english;
}
