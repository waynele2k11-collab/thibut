/**
 * The customer's sentences about a request in one language. Pure.
 *
 * English is customer-text.ts, unchanged; Vietnamese is customer-text.vi.ts. `customerText`
 * hands back one of the two under the same names, so a page, a form or an email asks for a
 * language once and then reads `text.depositRuleSentences(10)` as before. The type below
 * makes the type check fail when a name exists in English and not in Vietnamese, or when a
 * function's parameters differ.
 *
 * Which language a request is shown in is decided elsewhere (request-locale.ts and
 * src/i18n/release.ts): while the "request" section is held back, everything is English.
 */
import * as english from "./customer-text";
import * as vietnamese from "./customer-text.vi";
import { DESIGN_STATUS_LABEL, ORDER_STATUS_LABEL } from "./status";

export type SiteLocale = "en" | "vi";

/** The same names with every literal sentence widened to `string`. */
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends (...args: infer A) => infer R
      ? (...args: A) => Widen<R>
      : T extends readonly (infer U)[]
        ? Widen<U>[]
        : T extends object
          ? { [K in keyof T]: Widen<T[K]> }
          : T;

type EnglishText = typeof english & {
  DESIGN_STATUS_LABEL: typeof DESIGN_STATUS_LABEL;
  ORDER_STATUS_LABEL: typeof ORDER_STATUS_LABEL;
};
export type CustomerText = Widen<EnglishText>;

const ENGLISH: CustomerText = { ...english, DESIGN_STATUS_LABEL, ORDER_STATUS_LABEL };
// Fails to compile if customer-text.vi.ts lacks a name or changes a shape.
const VIETNAMESE: CustomerText = vietnamese;

export function customerText(locale: SiteLocale = "en"): CustomerText {
  return locale === "vi" ? VIETNAMESE : ENGLISH;
}

/** Every name the two modules carry, for the test that they match exactly. */
export function customerTextNames(locale: SiteLocale): string[] {
  return Object.keys(locale === "vi" ? vietnamese : { ...english, DESIGN_STATUS_LABEL, ORDER_STATUS_LABEL }).sort();
}
