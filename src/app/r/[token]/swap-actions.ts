"use server";

import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { customOrderPaymentsOpen, workflowDeps } from "@/lib/custom-orders/runtime";
import { isWellFormedLinkToken } from "@/lib/custom-orders/token";
import { PHOTO_SWAP_CAP_REACHED } from "@/lib/custom-orders/customer-text";
import {
  PAYMENT_PENDING_MESSAGE,
  PHOTO_SWAP_NEEDS_PHOTO,
  PHOTO_SWAP_PHOTO_EXPIRED,
  requestPhotoSwap,
  resolveCustomerRequest,
  type CustomerActionResult,
} from "@/lib/custom-orders/workflow";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";
import {
  privatePageAddress,
  type CustomerProblemCode,
  type PersonalizedDoneCode,
  type PersonalizedProblemCode,
} from "./result-codes";

/**
 * Personalized: "Use a different photo" on the private link (docs/CUSTOM_ORDER_PLAN.md,
 * CO-12). Like every action on the link there is no sign-in: the token in the form is the
 * only proof, so it is checked again here (shape, then the limiter, then the database), and
 * the use case repeats the status, the link, the preview and the free-swap count inside one
 * conditional write. Nothing here is written to the log.
 */

const HOUR_MS = 60 * 60_000;

function back(
  token: string,
  kind: "done" | "problem",
  code: PersonalizedDoneCode | PersonalizedProblemCode | CustomerProblemCode,
  /** The language the page was being read in; only "en" or "vi" is ever written. */
  lang: unknown
): never {
  redirect(privatePageAddress(token, { [kind]: code, lang }));
}

function problemCode(
  result: Extract<CustomerActionResult, { ok: false }>
): PersonalizedProblemCode | CustomerProblemCode {
  if (result.message === PAYMENT_PENDING_MESSAGE) return "payment";
  if (result.message === PHOTO_SWAP_CAP_REACHED) return "swap-limit";
  if (result.message === PHOTO_SWAP_NEEDS_PHOTO) return "photo-needed";
  if (result.message === PHOTO_SWAP_PHOTO_EXPIRED) return "photo-expired";
  if (result.message.startsWith("This was already answered")) return "answered";
  return "unavailable";
}

/**
 * The replacement was uploaded ahead of this form; here come its sealed tickets with the
 * page's upload session and the link token. Nothing is taken on trust from the browser.
 */
export async function swapPhotoAction(formData: FormData) {
  const token = formData.get("token");
  if (!isWellFormedLinkToken(token)) notFound();
  const lang = formData.get("lang");
  try {
    // The same bucket as the other actions on the link: a script cannot double its tries.
    await enforceDistributedRateLimit({
      bucket: "custom-request-link-action-ip",
      key: getClientIpFromHeaders(await headers()),
      limit: 20,
      windowMs: HOUR_MS,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) back(token, "problem", "busy", lang);
    throw error;
  }
  const deps = workflowDeps(await customOrderPaymentsOpen());
  const detail = await resolveCustomerRequest(deps, token);
  if (!detail) notFound();

  const tickets = formData
    .getAll("photoTicket")
    .filter((value): value is string => typeof value === "string" && value !== "");
  let result: CustomerActionResult;
  try {
    result = await requestPhotoSwap(deps, token, formData.get("uploadSession"), tickets);
  } catch {
    // For example a photo that another request claimed in the same instant.
    back(token, "problem", "unavailable", lang);
  }
  if (!result.ok) back(token, "problem", problemCode(result), lang);
  back(token, "done", "photo-swapped", lang);
}
