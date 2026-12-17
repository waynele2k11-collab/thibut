"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { actionLocale } from "@/i18n/actionLocale";
import { decideConsent, readShownWording, reloadAndSendMessage } from "@/lib/custom-orders/consent-text";
import { sectionLocale } from "@/i18n/release";
import {
  INITIAL_CUSTOM_REQUEST_FORM_STATE,
  RECEIPT_COOKIE,
  RECEIVED_PATH,
  echoValues,
  receivedAddress,
  type CustomRequestFormState,
} from "@/lib/custom-orders/form-state";
import {
  honeypotTripped,
  formWords,
  parseCustomRequestForm,
  readCustomRequestFormData,
} from "@/lib/custom-orders/request-form";
import { occasionIndex } from "@/lib/catalog/categoryTree";
import { loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { customerText } from "@/lib/custom-orders/customer-words";
import { clientHashFor, receiptKey, submitRequestDeps } from "@/lib/custom-orders/runtime";
import { submitCustomRequest } from "@/lib/custom-orders/submit-request";
import { RECEIPT_TTL_MS, sealReceipt } from "@/lib/custom-orders/upload-ticket";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

const HOUR_MS = 60 * 60_000;

/**
 * The public custom request form. Anyone may call this, so everything is checked here on the
 * server: the fields, the sizes against the stored limits, the upload tickets, the reference
 * designs. Nothing the customer typed is written to the log.
 */
export async function submitCustomRequestAction(
  _previous: CustomRequestFormState,
  formData: FormData
): Promise<CustomRequestFormState> {
  const refuse = (
    formError: string,
    fieldErrors: CustomRequestFormState["fieldErrors"] = {}
  ): CustomRequestFormState => ({
    ...INITIAL_CUSTOM_REQUEST_FORM_STATE,
    formError,
    fieldErrors,
    values: echoValues(formData),
  });

  // The language of the address the form was sent from (the proxy's mark on this POST), and
  // the language the server draws that address in now: the same once the "request" section
  // is released, English while it is held back.
  const siteLocale = await actionLocale();
  const locale = sectionLocale("request", siteLocale);
  const text = customerText(locale);
  const m = formWords(locale);
  // The "received" page in the visitor's language: a form sent from /vi stays under /vi.
  const received = receivedAddress(RECEIVED_PATH, siteLocale);

  const clientIp = getClientIpFromHeaders(await headers());
  try {
    // A loose limit on every try, so a script cannot hammer the validation.
    await enforceDistributedRateLimit({
      bucket: "custom-request-try-ip",
      key: clientIp,
      limit: 30,
      windowMs: HOUR_MS,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return refuse(text.FORM_TOO_MANY_TRIES);
    throw error;
  }

  // A filled honeypot means a script: answer as if it worked and store nothing.
  if (honeypotTripped(formData)) {
    redirect(received);
  }

  // Which wording was this customer shown? The form says (two hidden fields the server wrote
  // when it drew the page) and the server checks it against what it would draw now. On any
  // disagreement nothing is stored and the customer is asked to reload: the record of what
  // was agreed to is never a guess (consent-text.ts).
  const consent = decideConsent({ ...readShownWording(formData), serverLocale: locale });
  if (!consent.ok) return refuse(reloadAndSendMessage(siteLocale));

  const raw = readCustomRequestFormData(formData);
  // The occasions are the visible categories as they are in admin right now (the same tree
  // the form page drew). A category added in admin is accepted; a hidden or deleted one is
  // refused, whatever the browser sent. The built-in list is used only when the tree
  // cannot be read at all (the loader falls back and logs one line).
  const occasions = occasionIndex(await loadCategoryTree());
  const parsed = parseCustomRequestForm(raw, occasions, locale);
  if (!parsed.ok) {
    return refuse(m.checkFields, parsed.fieldErrors);
  }

  // The strict caps (per address, per email, site-wide hold and emergency stop) are counted
  // in the database by the use case, after the whole form has passed validation, and count
  // only requests that were really created. Without a server secret no address can be told
  // apart, so in production the form is closed instead of running without that cap.
  const clientHash = clientHashFor(clientIp);
  if (!clientHash && process.env.NODE_ENV === "production") return refuse(text.FORM_REFUSED_FOR_NOW);

  let result: Awaited<ReturnType<typeof submitCustomRequest>>;
  try {
    result = await submitCustomRequest(submitRequestDeps(), raw, { clientHash, locale, siteLocale, consent });
  } catch (error: unknown) {
    console.error(
      "[CustomRequest] Submission failed:",
      error instanceof Error ? error.name : "UnknownError"
    );
    return refuse(m.notSaved);
  }
  if (!result.ok) {
    return refuse(result.formError ?? m.checkFields, result.fieldErrors);
  }

  // The confirmation page reads the number and the link from a sealed, short-lived cookie,
  // so neither appears in an address, a referrer or the server log.
  const key = receiptKey();
  if (key) {
    const cookieStore = await cookies();
    const sealed = sealReceipt(
      {
        requestNumber: result.requestNumber,
        token: result.token,
        emailed: result.emailedCustomer,
        held: result.held,
        expiresAt: Date.now() + RECEIPT_TTL_MS,
      },
      key
    );
    // One cookie, for the "received" page of the address the form was sent from and no
    // other: the link is shown there only, for the next 15 minutes, and no other page is
    // ever sent it (review B-L5).
    cookieStore.set(RECEIPT_COOKIE, sealed, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: received,
      maxAge: Math.floor(RECEIPT_TTL_MS / 1000),
    });
  }
  redirect(received);
}
