/**
 * Which wording a customer agreed to, and the decision about what a request's record may
 * say of it. Pure, server side (it hashes with node:crypto, so no browser file imports it:
 * the pages work the version out and hand it to the forms as text).
 * (docs/LANGUAGE_VERSIONS_PLAN.md, "As built: Batch B", "Fixes after review", B-M2 and B-M3.)
 *
 * The rule: a request's customer language is the language of the wording the customer was
 * actually shown and ticked, never the address alone. The form carries two hidden fields,
 * written by the server when it drew the page: the language of the wording and its version.
 * On sending, the server checks them against what it would draw now (`decideConsent`).
 */
import crypto from "node:crypto";
import { getDictionary } from "../../i18n/dictionaries";
import { customerText, type SiteLocale } from "./customer-words";
import { CONSENT_VERSION_FIELD, SHOWN_LOCALE_FIELD } from "./form-state";


// Stand-ins for the two values a sentence can carry, so the hash is of the wording and not
// of one day's settings.
const PERCENT = 7;
const AMOUNT = "{amount}";

/**
 * Every sentence a customer agrees to or is told about paying on the two request forms, in
 * one language: the tick boxes, the terms sentence and its link, the deposit rule in each
 * of its states, and the sentences about paying. A sentence added to a form's consent area
 * belongs in this list.
 */
export function consentSentences(locale: SiteLocale): string[] {
  const text = customerText(locale);
  const dictionary = getDictionary(locale);
  const form = dictionary.requestForm;
  return [
    form.consentRights,
    form.consentPhoto,
    form.termsSentence,
    form.termsLink,
    // Shown only on a form that is not in English (the Terms page is English only).
    ...(locale === "en" ? [] : [form.termsLanguageNote]),
    text.formTermsEnding(true),
    text.formTermsEnding(false),
    ...text.depositRuleSentences(PERCENT),
    text.FORM_NO_DEPOSIT_NOTE,
    text.PERSONALIZE_CONSENT_RIGHTS,
    text.PERSONALIZE_CONSENT_PHOTO,
    dictionary.personalizeForm.termsSentence,
    text.personalizedTermsText(true),
    text.personalizedTermsText(false),
    ...text.personalizedFormPaymentSentences(true, PERCENT, AMOUNT, true),
    ...text.personalizedFormPaymentSentences(true, PERCENT, AMOUNT, false),
    ...text.personalizedFormPaymentSentences(false, PERCENT, AMOUNT, false),
    text.NO_PAYMENT_NOW,
    text.PAYMENT_PENDING_MESSAGE,
    text.DEPOSIT_REFUND_POLICY,
  ];
}

/** The fingerprint of those sentences as they are in the code right now. */
export function consentTextHash(locale: SiteLocale): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(consentSentences(locale)), "utf8")
    .digest("hex")
    .slice(0, 16);
}

/**
 * The recorded version of each language's wording: the fingerprint, and the day it was
 * written down (for a person reading a record; the fingerprint is what identifies the text).
 *
 * WHEN A CONSENT SENTENCE CHANGES, tests/language-versions-b3.test.ts fails until the hash
 * here is the new one. Change the date with it. A version is never reused: to know what an
 * old version said, read the repository at the commit that recorded it.
 */
export const CONSENT_TEXT_RECORD: Record<SiteLocale, { date: string; hash: string }> = {
  en: { date: "2026-12-01", hash: "b3032bd13fa3fe3a" },
  // 18 Dec 2026: the customer is addressed as "bạn" (was "quý khách"). The meaning of every
  // sentence is unchanged; the wording is not, so it is a new version. Requests made under
  // "vi@2026-12-01#f691da0fe540ec49" keep that version in their record.
  vi: { date: "2026-12-18", hash: "e800499205ec4963" },
};

/** "vi@2026-12-01#3fa9…": the wording of one language, as recorded above. */
export function consentTextVersion(locale: SiteLocale): string {
  const record = CONSENT_TEXT_RECORD[locale];
  return `${locale}@${record.date}#${record.hash}`;
}

/**
 * Where the recorded language came from.
 *  - "form": the form itself said which wording it carried, and the server agreed.
 *  - "server": the form said nothing (a caller older than the fields); English is recorded
 *    because English is the only wording the server could have drawn for that address.
 */
export type ConsentBasis = "form" | "server";

export interface ConsentChoice {
  /** The language of the wording the customer ticked. This is the request's language. */
  locale: SiteLocale;
  /** That wording's version. */
  version: string;
  basis: ConsentBasis;
}

export type ConsentDecision = ({ ok: true } & ConsentChoice) | { ok: false };

function blank(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * Decides what may be recorded.
 *
 *  - `shownLocale`, `shownVersion`: the two hidden fields, as sent (anything at all).
 *  - `serverLocale`: the wording the server draws now for the address the form came from:
 *    Vietnamese only on a /vi address with the "request" section released.
 *
 * Accepted:
 *  - the fields name a language and that language's current version, and the server could
 *    have drawn that wording for this address: English always (an English address; a /vi
 *    address while held; a /vi page opened before the release), Vietnamese only when the
 *    server draws Vietnamese now. The language of the FIELDS is recorded, so a /vi page that
 *    showed English records English, before and after the release.
 *  - both fields absent and the server draws English: English, basis "server".
 *
 * Refused (the customer is asked to reload and send again, and nothing is stored): a
 * version that is not the current one (the wording changed since the page was drawn), a
 * value that is not a language, Vietnamese fields where the server would not draw
 * Vietnamese, one field without the other, and absent fields where the server draws
 * Vietnamese. Never a guess.
 */
export function decideConsent(
  input: { shownLocale: unknown; shownVersion: unknown; serverLocale: SiteLocale },
  versionOf: (locale: SiteLocale) => string = consentTextVersion
): ConsentDecision {
  const { shownLocale, shownVersion, serverLocale } = input;
  if (blank(shownLocale) && blank(shownVersion)) {
    return serverLocale === "en"
      ? { ok: true, locale: "en", version: versionOf("en"), basis: "server" }
      : { ok: false };
  }
  if (shownLocale !== "en" && shownLocale !== "vi") return { ok: false };
  if (shownVersion !== versionOf(shownLocale)) return { ok: false };
  if (shownLocale === "vi" && serverLocale !== "vi") return { ok: false };
  return { ok: true, locale: shownLocale, version: versionOf(shownLocale), basis: "form" };
}

/**
 * The refusal. English always; Vietnamese after it when the form came from a /vi address,
 * because at that point the server cannot know which of the two the customer was reading.
 */
export function reloadAndSendMessage(formAddressLocale: SiteLocale): string {
  const english = getDictionary("en").formErrors.reloadAndSend;
  return formAddressLocale === "vi" ? `${english} ${getDictionary("vi").formErrors.reloadAndSend}` : english;
}

/** Reads the two hidden fields out of a submitted form, cut short; never throws. */
export function readShownWording(formData: FormData): { shownLocale: string; shownVersion: string } {
  const one = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.slice(0, 64) : "";
  };
  return { shownLocale: one(SHOWN_LOCALE_FIELD), shownVersion: one(CONSENT_VERSION_FIELD) };
}

/**
 * What the "submitted" event records about language. Empty when the caller gave no consent
 * decision (an old caller, a test), so nothing is invented.
 *
 *  - formAddressLocale: the address the form was sent from ("vi" for /vi/...). A fact about
 *    the address only.
 *  - consentLocale: the language of the wording the customer ticked.
 *  - consentText: that wording's version, "<language>@<date>#<fingerprint>".
 *  - consentBasis: "form" or "server" (see ConsentBasis).
 */
export function consentRecord(
  formAddressLocale: SiteLocale | undefined,
  consent: ConsentChoice | undefined
): {
  formAddressLocale?: SiteLocale;
  consentLocale?: SiteLocale;
  consentText?: string;
  consentBasis?: ConsentBasis;
} {
  if (!consent) return {};
  return {
    ...(formAddressLocale ? { formAddressLocale } : {}),
    consentLocale: consent.locale,
    consentText: consent.version,
    consentBasis: consent.basis,
  };
}
