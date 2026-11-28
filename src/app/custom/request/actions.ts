"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  INITIAL_CUSTOM_REQUEST_FORM_STATE,
  RECEIPT_COOKIE,
  RECEIVED_PATH,
  echoValues,
  type CustomRequestFormState,
} from "@/lib/custom-orders/form-state";
import {
  honeypotTripped,
  parseCustomRequestForm,
  readCustomRequestFormData,
} from "@/lib/custom-orders/request-form";
import { occasionIndex } from "@/lib/catalog/categoryTree";
import { loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { FORM_REFUSED_FOR_NOW, FORM_TOO_MANY_TRIES } from "@/lib/custom-orders/customer-text";
import { clientHashFor, receiptKey, submitRequestDeps } from "@/lib/custom-orders/runtime";
import { submitCustomRequest } from "@/lib/custom-orders/submit-request";
import { RECEIPT_TTL_MS, sealReceipt } from "@/lib/custom-orders/upload-ticket";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

const HOUR_MS = 60 * 60_000;
const TOO_MANY = FORM_TOO_MANY_TRIES;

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
    if (error instanceof RateLimitError) return refuse(TOO_MANY);
    throw error;
  }

  // A filled honeypot means a script: answer as if it worked and store nothing.
  if (honeypotTripped(formData)) {
    redirect(RECEIVED_PATH);
  }

  const raw = readCustomRequestFormData(formData);
  // The occasions are the visible categories as they are in admin right now (the same tree
  // the form page drew). A category added in admin is accepted; a hidden or deleted one is
  // refused, whatever the browser sent. The built-in list is used only when the tree
  // cannot be read at all (the loader falls back and logs one line).
  const occasions = occasionIndex(await loadCategoryTree());
  const parsed = parseCustomRequestForm(raw, occasions);
  if (!parsed.ok) {
    return refuse("Please check the marked fields.", parsed.fieldErrors);
  }

  // The strict caps (per address, per email, site-wide hold and emergency stop) are counted
  // in the database by the use case, after the whole form has passed validation, and count
  // only requests that were really created. Without a server secret no address can be told
  // apart, so in production the form is closed instead of running without that cap.
  const clientHash = clientHashFor(clientIp);
  if (!clientHash && process.env.NODE_ENV === "production") return refuse(FORM_REFUSED_FOR_NOW);

  let result: Awaited<ReturnType<typeof submitCustomRequest>>;
  try {
    result = await submitCustomRequest(submitRequestDeps(), raw, { clientHash });
  } catch (error: unknown) {
    console.error(
      "[CustomRequest] Submission failed:",
      error instanceof Error ? error.name : "UnknownError"
    );
    return refuse("We could not save your request just now. Please try again.");
  }
  if (!result.ok) {
    return refuse(result.formError ?? "Please check the marked fields.", result.fieldErrors);
  }

  // The confirmation page reads the number and the link from a sealed, short-lived cookie,
  // so neither appears in an address, a referrer or the server log.
  const key = receiptKey();
  if (key) {
    const cookieStore = await cookies();
    cookieStore.set(
      RECEIPT_COOKIE,
      sealReceipt(
        {
          requestNumber: result.requestNumber,
          token: result.token,
          emailed: result.emailedCustomer,
          held: result.held,
          expiresAt: Date.now() + RECEIPT_TTL_MS,
        },
        key
      ),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: RECEIVED_PATH,
        maxAge: Math.floor(RECEIPT_TTL_MS / 1000),
      }
    );
  }
  redirect(RECEIVED_PATH);
}
