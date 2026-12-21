/**
 * The agreement an artist reads and accepts in the studio (stage A2 of the artist area,
 * docs/PHASE2_PLAN.md). Pure, server side (it hashes with node:crypto).
 *
 * What is recorded is exactly what was shown: the three statements, the plain summary and
 * the sentence that says the summary does not replace the written agreement, in the language
 * the artist read them in, with a version made of the day the wording was written down and a
 * fingerprint of the sentences. The same rule as the application form's wording
 * (applicationConsent.ts): the record of what was agreed to is never a guess.
 *
 * The summary names no commission, no date and no payment method: those are confirmed in
 * writing by the founder before any work is sold.
 */
import crypto from "node:crypto";
import { getDictionary } from "../../i18n/dictionaries";
import type { StudioLocale } from "./studio";

/** Every sentence the artist accepts or is told on the agreement, in one language, in order. */
export function agreementSentences(locale: StudioLocale): string[] {
  const t = getDictionary(locale).studio;
  return [...t.agreementStatements, ...t.agreementSummary, t.agreementNotReplace];
}

/** The fingerprint of those sentences as they are in the code right now. */
export function agreementHash(locale: StudioLocale): string {
  return crypto.createHash("sha256").update(JSON.stringify(agreementSentences(locale)), "utf8").digest("hex").slice(0, 16);
}

/**
 * The recorded version of each language's wording: the fingerprint, and the day it was
 * written down. WHEN A SENTENCE OF THE AGREEMENT CHANGES, tests/artist-studio.test.ts fails
 * until the hash here is the new one; change the date with it. A version is never reused:
 * what an old version said is stored with each acceptance (its sentences).
 */
export const AGREEMENT_RECORD: Record<StudioLocale, { date: string; hash: string }> = {
  en: { date: "2026-12-20", hash: "9c93e58c930ba4fb" },
  vi: { date: "2026-12-20", hash: "826327987e37a508" },
};

/** "studio:vi@2026-12-20#3fa9…": the wording of one language, as recorded above. */
export function agreementVersion(locale: StudioLocale): string {
  const record = AGREEMENT_RECORD[locale];
  return `studio:${locale}@${record.date}#${record.hash}`;
}

const VERSION_SHAPE = /^studio:(en|vi)@\d{4}-\d{2}-\d{2}#[0-9a-f]{16}$/;

/**
 * What the accept form says it showed, checked against what the server would show now. Only
 * the current wording of the language the page is drawn in can be accepted: anything else
 * (an old page, a changed sentence, a made-up value) records nothing.
 */
export function agreementShown(version: unknown, locale: StudioLocale): boolean {
  return typeof version === "string" && VERSION_SHAPE.test(version) && version === agreementVersion(locale);
}
