"use server";

import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { workflowDeps } from "@/lib/custom-orders/runtime";
import { isWellFormedLinkToken } from "@/lib/custom-orders/token";
import {
  PAYMENT_PENDING_MESSAGE,
  acceptQuote,
  approveDesign,
  quoteView,
  requestChange,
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
  type CustomerDoneCode,
  type CustomerProblemCode,
  type PersonalizedDoneCode,
} from "./result-codes";

/**
 * What a customer can do from the private link (docs/CUSTOM_ORDER_PLAN.md, section 7). There
 * is no sign-in: the token in the form is the only proof, so every action checks it again on
 * the server (`resolveCustomerRequest`), and the use case re-checks the status inside one
 * conditional write, so two tabs cannot both win. Nothing here is written to the log.
 */

const HOUR_MS = 60 * 60_000;

/**
 * The token from the form, re-validated. Any failure is the same not-found page. The shape is
 * checked first (no database), then the limiter runs, and only then is the database asked:
 * a script guessing tokens is slowed before it costs a query.
 */
async function validToken(formData: FormData): Promise<{ token: string; lang: unknown }> {
  const token = formData.get("token");
  if (!isWellFormedLinkToken(token)) notFound();
  // The language the page was being read in: read here once, for every answer below. Only
  // "en" or "vi" is ever written to an address (privatePageAddress).
  const lang = formData.get("lang");
  await limited(token, lang);
  const detail = await resolveCustomerRequest(workflowDeps(), token);
  if (!detail) notFound();
  return { token, lang };
}

/**
 * Back to the page with a short code. `lang` is the language the page was being read in (the
 * form carries it); only "en" or "vi" is ever written to the address, and the request's
 * stored language is not changed.
 */
function back(
  token: string,
  kind: "done" | "problem",
  code: CustomerDoneCode | CustomerProblemCode | PersonalizedDoneCode,
  lang: unknown
): never {
  redirect(privatePageAddress(token, { [kind]: code, lang }));
}

async function limited(token: string, lang: unknown): Promise<void> {
  try {
    await enforceDistributedRateLimit({
      bucket: "custom-request-link-action-ip",
      key: getClientIpFromHeaders(await headers()),
      limit: 20,
      windowMs: HOUR_MS,
    });
  } catch (error: unknown) {
    // Back to the page with a fixed sentence. This action asks the database nothing for a
    // limited connection (the page has its own limiter in front of its own lookup).
    // The language being read is kept, like every other answer (review B-L3).
    if (error instanceof RateLimitError) back(token, "problem", "busy", lang);
    throw error;
  }
}

function problemCode(result: Extract<CustomerActionResult, { ok: false }>): CustomerProblemCode {
  if (result.message === PAYMENT_PENDING_MESSAGE) return "payment";
  if (result.message.startsWith("This was already answered")) return "answered";
  if (result.message.startsWith("Please accept the revised quote")) return "quote-first";
  if (result.message.startsWith("Tell us what to change") || result.message.startsWith("Your message")) {
    return "comment";
  }
  return "unavailable";
}

export async function acceptQuoteAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  const deps = workflowDeps();
  const before = await resolveCustomerRequest(deps, token);
  if (!before) notFound();
  const revised = quoteView(before).accepted !== null;
  const result = await acceptQuote(deps, token);
  if (!result.ok) back(token, "problem", problemCode(result), lang);
  if (before.tier === "PERSONALIZED") back(token, "done", "price-accepted", lang);
  back(token, "done", revised ? "accepted-revised" : "accepted", lang);
}

export async function approveDesignAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  const result = await approveDesign(workflowDeps(), token);
  if (!result.ok) back(token, "problem", problemCode(result), lang);
  back(token, "done", "approved", lang);
}

export async function requestChangeAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  const result = await requestChange(workflowDeps(), token, formData.get("comment"));
  if (!result.ok) back(token, "problem", problemCode(result), lang);
  back(token, "done", "change", lang);
}
