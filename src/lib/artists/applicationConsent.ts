/**
 * Which wording an applicant agreed to on the artist application form. Pure, server side (it
 * hashes with node:crypto, so no browser file imports it: the page works the version out
 * and hands it to the form as text). The same rule as the custom request form
 * (src/lib/custom-orders/consent-text.ts): the record of what was agreed to is never a
 * guess. The form carries the language of the wording the server drew and its version; on
 * sending, the server checks them against what it would draw now (decideConsent).
 */
import crypto from "node:crypto";
import { getDictionary } from "../../i18n/dictionaries";

export type ApplicationLocale = "en" | "vi";

/**
 * Every sentence an applicant agrees to or is told about what an application is, in one
 * language: the three tick boxes and the sentence that says an application is not an account
 * and promises no sales. A sentence added to the form's confirmation area belongs here.
 */
export function applicationConsentSentences(locale: ApplicationLocale): string[] {
  const form = getDictionary(locale).artistApply;
  return [form.consentHand, form.consentRights, form.consentTranslate, form.notAccount];
}

/** The fingerprint of those sentences as they are in the code right now. */
export function applicationConsentHash(locale: ApplicationLocale): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(applicationConsentSentences(locale)), "utf8")
    .digest("hex")
    .slice(0, 16);
}

/**
 * The recorded version of each language's wording: the fingerprint, and the day it was
 * written down. WHEN A SENTENCE ABOVE CHANGES, tests/artist-applications.test.ts fails until
 * the hash here is the new one; change the date with it. A version is never reused: to know
 * what an old version said, read the application's own record (the sentences are stored
 * with it) or the repository at the commit that recorded it.
 */
export const APPLICATION_CONSENT_RECORD: Record<ApplicationLocale, { date: string; hash: string }> = {
  // 20 December 2026, after the review of stage A1 (L7): the rights sentence is the same
  // conditional grant in both languages ("I will license" / "tôi sẽ cấp phép"). The first
  // wording of that day (en …05fc0816f0c850a8, vi …9b6c270ffcd57d6a) was never shown to anyone.
  en: { date: "2026-12-20", hash: "94da7fdd6830914e" },
  vi: { date: "2026-12-20", hash: "8035379cf16b9bbd" },
};

/** "vi@2026-12-20#3fa9…": the wording of one language, as recorded above. */
export function applicationConsentVersion(locale: ApplicationLocale): string {
  const record = APPLICATION_CONSENT_RECORD[locale];
  return `${locale}@${record.date}#${record.hash}`;
}
