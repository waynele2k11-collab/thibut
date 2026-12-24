"use server";

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { depositCheckoutDeps } from "@/lib/payments/customOrderDepositRuntime";
import {
  cancelPendingChange,
  startBalanceCheckout,
  startChangeDepositCheckout,
  startDepositCheckout,
} from "@/lib/custom-orders/deposit-checkout";
import { langParam } from "@/lib/custom-orders/request-locale";
import {
  customOrderPaymentsOpen,
  depositReturnKey,
  workflowDeps,
} from "@/lib/custom-orders/runtime";
import { isWellFormedLinkToken } from "@/lib/custom-orders/token";
import {
  DEPOSIT_RETURN_COOKIE,
  DEPOSIT_RETURN_PATH,
  DEPOSIT_RETURN_TTL_MS,
  sealDepositReturn,
} from "@/lib/custom-orders/upload-ticket";
import {
  PAYMENT_PENDING_MESSAGE,
  PROOF_CHANGED_MESSAGE,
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
 * What a customer can do from the private link (docs/CUSTOM_ORDER_PLAN.md, section 7, and
 * Wave 4a / TB-M05a deposit checkout & proof checksum binding). There is no sign-in: the
 * token in the form is the only proof, so every action checks it again on the server
 * (`resolveCustomerRequest`), and the use case re-checks the status inside one conditional
 * write, so two tabs cannot both win. Nothing here is written to the log.
 */

const HOUR_MS = 60 * 60_000;
const SHA256_HEX = /^[a-f0-9]{64}$/i;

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

/** Seals `/r/[token]` into an HttpOnly cookie scoped to `/custom/deposit-return` (audit W4A-C1). */
async function setDepositReturnCookie(token: string, lang: unknown): Promise<void> {
  const key = depositReturnKey();
  if (!key) return;
  const sealed = sealDepositReturn(
    {
      token,
      lang: langParam(lang),
      expiresAt: Date.now() + DEPOSIT_RETURN_TTL_MS,
    },
    key
  );
  const cookieStore = await cookies();
  cookieStore.set(DEPOSIT_RETURN_COOKIE, sealed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: DEPOSIT_RETURN_PATH,
    maxAge: Math.floor(DEPOSIT_RETURN_TTL_MS / 1000),
  });
}

function problemCode(result: Extract<CustomerActionResult, { ok: false }>): CustomerProblemCode {
  if (result.message === PAYMENT_PENDING_MESSAGE) return "payment";
  if (result.message === PROOF_CHANGED_MESSAGE) return "proof-changed";
  if (result.message.startsWith("This was already answered")) return "answered";
  if (result.message.startsWith("Please accept the revised quote")) return "quote-first";
  if (result.message.startsWith("Tell us what to change") || result.message.startsWith("Your message")) {
    return "comment";
  }
  return "unavailable";
}

export async function acceptQuoteAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  const deps = workflowDeps(await customOrderPaymentsOpen());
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
  // Audit W4A-H1: fail closed whenever proofFingerprint is omitted, empty, or malformed.
  const rawFingerprint = formData.get("proofFingerprint");
  if (typeof rawFingerprint !== "string" || !SHA256_HEX.test(rawFingerprint.trim())) {
    back(token, "problem", "proof-changed", lang);
  }
  const deps = workflowDeps(await customOrderPaymentsOpen());
  const result = await approveDesign(deps, token, rawFingerprint);
  if (!result.ok) back(token, "problem", problemCode(result), lang);
  back(token, "done", "approved", lang);
}

export async function requestChangeAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  const deps = workflowDeps(await customOrderPaymentsOpen());
  const result = await requestChange(deps, token, formData.get("comment"));
  if (!result.ok) back(token, "problem", problemCode(result), lang);
  back(token, "done", "change", lang);
}

/** Wave 4a: Starts or resumes Stripe Checkout for the initial deposit (`kind: "DEPOSIT"`). */
export async function payDepositAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  let result: Awaited<ReturnType<typeof startDepositCheckout>>;
  try {
    result = await startDepositCheckout(depositCheckoutDeps(), token);
  } catch {
    back(token, "problem", "unavailable", lang);
  }
  if (!result.ok) back(token, "problem", result.code, lang);
  await setDepositReturnCookie(token, lang);
  redirect(result.url);
}

/** Wave 4a: Starts (with change comment) or resumes Stripe Checkout for a change deposit (`kind: "CHANGE"`). */
export async function payChangeDepositAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  let result: Awaited<ReturnType<typeof startChangeDepositCheckout>>;
  try {
    result = await startChangeDepositCheckout(depositCheckoutDeps(), token, formData.get("comment"));
  } catch {
    back(token, "problem", "unavailable", lang);
  }
  if (!result.ok) back(token, "problem", result.code, lang);
  await setDepositReturnCookie(token, lang);
  redirect(result.url);
}

/** Wave 4a: Cancels an unpaid pending change request (`CHANGE_AWAITING_DEPOSIT` -> `DESIGN_READY`). */
export async function cancelPendingChangeAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  const result = await cancelPendingChange(depositCheckoutDeps(), token);
  if (!result.ok) back(token, "problem", result.code, lang);
  back(token, "done", "change-cancelled", lang);
}

/** Wave 4b: Starts or resumes Stripe Checkout for the final balance (`APPROVED` -> `PAID` + `Order`). */
export async function payBalanceAction(formData: FormData) {
  const { token, lang } = await validToken(formData);
  let result: Awaited<ReturnType<typeof startBalanceCheckout>>;
  try {
    result = await startBalanceCheckout(depositCheckoutDeps(), token);
  } catch {
    back(token, "problem", "unavailable", lang);
  }
  if (!result.ok) back(token, "problem", result.code, lang);
  await setDepositReturnCookie(token, lang);
  redirect(result.url);
}
