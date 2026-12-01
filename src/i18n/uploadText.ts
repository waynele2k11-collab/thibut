/**
 * What a customer reads when a photo cannot be sent, in the page's language. Pure.
 *
 * The upload route (/api/custom-requests/uploads) has one address for both languages and
 * decides in English, in one place, why an image is refused. It now also answers with a short
 * code. The browser, which knows the page's language, shows the sentence for that code. This
 * module holds both halves: the code of each English sentence (for the route) and the
 * sentences by code (for the browser).
 */
import { MAX_UPLOAD_FILE_LABEL } from "@/lib/custom-orders/upload-rules";
import { fill, getDictionary, type Dictionary } from "./dictionaries";
import type { Locale } from "./locale";

export type UploadCode = keyof Dictionary["uploads"]["codes"];

const CODES = Object.keys(getDictionary("en").uploads.codes) as UploadCode[];

/** One refusal by its code, with the size limit filled in. */
export function uploadCodeText(code: UploadCode, locale: Locale): string {
  return fill(getDictionary(locale).uploads.codes[code], { size: MAX_UPLOAD_FILE_LABEL });
}

/** The code of one of the route's English sentences, or null when it is not a known one. */
export function uploadCode(english: string): UploadCode | null {
  return CODES.find((code) => uploadCodeText(code, "en") === english) ?? null;
}

export interface UploadWords {
  locale: Locale;
  sending: string;
  tooLargeToShrink: string;
  failed: string;
  connection: string;
  codes: Record<UploadCode, string>;
}

/** Everything the photo pickers say, for one language. Plain data: safe to hand to a browser. */
export function uploadWords(locale: Locale): UploadWords {
  const t = getDictionary(locale).uploads;
  return {
    locale,
    sending: t.sending,
    tooLargeToShrink: fill(t.tooLargeToShrink, { size: MAX_UPLOAD_FILE_LABEL }),
    failed: t.failed,
    connection: t.connection,
    codes: Object.fromEntries(CODES.map((code) => [code, uploadCodeText(code, locale)])) as Record<
      UploadCode,
      string
    >,
  };
}

/**
 * The sentence for a refused upload. The code decides when the route sent one this page
 * knows. Otherwise an English page shows the route's own sentence, as it always has, and a
 * Vietnamese page shows the general one: it never shows an English sentence.
 */
export function uploadRefusalText(answer: { code?: unknown; error?: unknown }, words: UploadWords): string {
  if (typeof answer.code === "string" && Object.prototype.hasOwnProperty.call(words.codes, answer.code)) {
    return words.codes[answer.code as UploadCode];
  }
  if (words.locale === "en" && typeof answer.error === "string") return answer.error;
  return words.failed;
}
