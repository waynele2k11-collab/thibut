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
import { receiptKey, submitRequestDeps } from "@/lib/custom-orders/runtime";
import { submitCustomRequest } from "@/lib/custom-orders/submit-request";
import { RECEIPT_TTL_MS, sealReceipt } from "@/lib/custom-orders/upload-ticket";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

const HOUR_MS = 60 * 60_000;
const TOO_MANY = "Too many requests from this connection. Please try again in a little while.";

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
  const parsed = parseCustomRequestForm(raw);
  if (!parsed.ok) {
    return refuse("Please check the marked fields.", parsed.fieldErrors);
  }

  try {
    // The strict limits count only complete forms: 3 an hour per connection, 20 a day in all.
    await enforceDistributedRateLimit({
      bucket: "custom-request-submit-ip",
      key: clientIp,
      limit: 3,
      windowMs: HOUR_MS,
    });
    await enforceDistributedRateLimit({
      bucket: "custom-request-submit-all",
      key: "all",
      limit: 20,
      windowMs: 24 * HOUR_MS,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return refuse(TOO_MANY);
    throw error;
  }

  let result: Awaited<ReturnType<typeof submitCustomRequest>>;
  try {
    result = await submitCustomRequest(submitRequestDeps(), raw);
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
