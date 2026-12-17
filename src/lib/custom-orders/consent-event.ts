/**
 * Reading the language out of a request's "submitted" event. Pure, no imports beyond types.
 * (What is written there: `consentRecord` in consent-text.ts.)
 */
import type { SiteLocale } from "./customer-words";

/** The language a "submitted" event recorded, or null: for a request whose own row is missing. */
export function consentLocaleFromEvent(detail: unknown): SiteLocale | null {
  if (typeof detail !== "object" || detail === null) return null;
  const record = detail as { consentLocale?: unknown; consentText?: unknown };
  if (record.consentLocale === "en" || record.consentLocale === "vi") return record.consentLocale;
  // The first form of the record (before the review fixes) carried only "vi@<date>".
  if (typeof record.consentText === "string") {
    if (record.consentText.startsWith("vi@")) return "vi";
    if (record.consentText.startsWith("en@")) return "en";
  }
  return null;
}
