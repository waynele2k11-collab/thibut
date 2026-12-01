import { en, type Dictionary } from "./en";
import { vi } from "./vi";
import type { Locale } from "./locale";

export type { Dictionary };

const DICTIONARIES: Record<Locale, Dictionary> = { en, vi };

/** The sentences of one language. */
export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}

/** Fills "{name}" marks in a sentence. A mark with no value is left as it is. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (mark, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : mark
  );
}
