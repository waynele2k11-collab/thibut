"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { FORM_REFUSED_FOR_NOW, FORM_TOO_MANY_TRIES, PERSONALIZE_NOT_AVAILABLE } from "@/lib/custom-orders/customer-text";
import {
  INITIAL_PERSONALIZE_FORM_STATE,
  PERSONALIZE_RECEIPT_COOKIE,
  echoPersonalizeValues,
  parsePersonalizeForm,
  readPersonalizeFormData,
  type PersonalizeFormState,
} from "@/lib/custom-orders/personalize-form";
import { honeypotTripped } from "@/lib/custom-orders/request-form";
import { clientHashFor, receiptKey, submitPersonalizedDeps } from "@/lib/custom-orders/runtime";
import { submitPersonalizedRequest } from "@/lib/custom-orders/submit-personalized";
import { personalizeReceivedPath } from "@/lib/custom-orders/template-rules";
import { RECEIPT_TTL_MS, sealReceipt } from "@/lib/custom-orders/upload-ticket";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

const HOUR_MS = 60 * 60_000;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The public Personalized form (docs/CUSTOM_ORDER_PLAN.md, CO-11). Anyone may call this, so
 * everything is decided here on the server: the design and its template are looked up again,
 * the price is read from the chosen size, the photos are sealed upload tickets. The same
 * limiter, honeypot and database caps as the custom form apply. Nothing the customer typed
 * is written to the log.
 */
export async function submitPersonalizedAction(
  designSlug: string,
  _previous: PersonalizeFormState,
  formData: FormData
): Promise<PersonalizeFormState> {
  const refuse = (formError: string, fieldErrors: PersonalizeFormState["fieldErrors"] = {}): PersonalizeFormState => ({
    ...INITIAL_PERSONALIZE_FORM_STATE,
    formError,
    fieldErrors,
    values: echoPersonalizeValues(formData),
  });
  // The slug is bound by the page, but a bound value is still input: it is checked like any other.
  if (typeof designSlug !== "string" || designSlug.length > 120 || !SLUG.test(designSlug)) {
    return refuse(PERSONALIZE_NOT_AVAILABLE);
  }
  const receivedPath = personalizeReceivedPath(designSlug);

  const clientIp = getClientIpFromHeaders(await headers());
  try {
    // The same bucket as the custom form: a script cannot double its tries by switching forms.
    await enforceDistributedRateLimit({
      bucket: "custom-request-try-ip",
      key: clientIp,
      limit: 30,
      windowMs: HOUR_MS,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return refuse(FORM_TOO_MANY_TRIES);
    throw error;
  }

  // A filled honeypot means a script: answer as if it worked and store nothing.
  if (honeypotTripped(formData)) {
    redirect(receivedPath);
  }

  const raw = readPersonalizeFormData(formData, designSlug);
  const parsed = parsePersonalizeForm(raw);
  if (!parsed.ok) return refuse("Please check the marked fields.", parsed.fieldErrors);

  // Without a server secret no address can be told apart, so in production the form is
  // closed instead of running without the per-address cap.
  const clientHash = clientHashFor(clientIp);
  if (!clientHash && process.env.NODE_ENV === "production") return refuse(FORM_REFUSED_FOR_NOW);

  let result: Awaited<ReturnType<typeof submitPersonalizedRequest>>;
  try {
    result = await submitPersonalizedRequest(submitPersonalizedDeps(), raw, { clientHash });
  } catch (error: unknown) {
    console.error("[Personalize] Submission failed:", error instanceof Error ? error.name : "UnknownError");
    return refuse("We could not save your request just now. Please try again.");
  }
  if (!result.ok) return refuse(result.formError ?? "Please check the marked fields.", result.fieldErrors);

  // The confirmation page reads the number and the link from a sealed, short-lived cookie,
  // so neither appears in an address, a referrer or the server log.
  const key = receiptKey();
  if (key) {
    const cookieStore = await cookies();
    cookieStore.set(
      PERSONALIZE_RECEIPT_COOKIE,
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
        path: receivedPath,
        maxAge: Math.floor(RECEIPT_TTL_MS / 1000),
      }
    );
  }
  redirect(receivedPath);
}
