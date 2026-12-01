/**
 * What the custom request form's server action hands back to the form. Pure, shared by the
 * action (server) and the form (browser).
 */
import { localePath, type Locale } from "../../i18n/locale";
import type { FieldErrors } from "./request-form";

/** The text the customer typed, echoed back after a refused submission so nothing is lost. */
export const ECHOED_FIELDS = [
  "division",
  "occasion",
  "sizeChoice",
  "otherWidth",
  "otherHeight",
  "otherUnit",
  "sides",
  "names",
  "eventDate",
  "verseChoice",
  "verseId",
  "verseText",
  "language",
  "notes",
  "customerName",
  "email",
  "phone",
] as const;
export type EchoedField = (typeof ECHOED_FIELDS)[number];

export interface CustomRequestFormState {
  formError: string | null;
  fieldErrors: FieldErrors;
  values: Partial<Record<EchoedField, string>> | null;
}

export const INITIAL_CUSTOM_REQUEST_FORM_STATE: CustomRequestFormState = {
  formError: null,
  fieldErrors: {},
  values: null,
};

export const RECEIPT_COOKIE = "tb_request_receipt";
export const RECEIVED_PATH = "/custom/request/received";
export const REQUEST_FORM_PATH = "/custom/request";
export const UPLOAD_ENDPOINT = "/api/custom-requests/uploads";

/** Picks the echoed text fields out of a submitted form, each cut to a safe length. */
export function echoValues(formData: FormData): Partial<Record<EchoedField, string>> {
  const values: Partial<Record<EchoedField, string>> = {};
  for (const field of ECHOED_FIELDS) {
    const value = formData.get(field);
    if (typeof value === "string") values[field] = value.slice(0, 4000);
  }
  return values;
}

/**
 * The addresses a "received" page has: its English one and the same one under /vi. The
 * receipt cookie is set once for each, with that exact path, so the page can read it in
 * either language and nothing else on the site is ever sent it. (A cookie's path is matched
 * against the address the browser shows, and a Vietnamese address is the English one with
 * /vi in front: one cookie on the English path alone would never reach /vi/....)
 */
export function receiptCookiePaths(receivedPath: string): string[] {
  return [localePath("en", receivedPath), localePath("vi", receivedPath)];
}

/** Where a form sent from a page in `siteLocale` lands: the "received" page in that language. */
export function receivedAddress(receivedPath: string, siteLocale: Locale): string {
  return localePath(siteLocale, receivedPath);
}
