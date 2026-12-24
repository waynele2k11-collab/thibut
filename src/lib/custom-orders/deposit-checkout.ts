/**
 * Pure use cases for Custom & Personalized Order deposit and change-deposit Stripe Checkout
 * (Wave 4a / TB-M05a). Zero Prisma or Stripe SDK imports: every side-effect goes through
 * injectable ports so tests verify every refusal, concurrency race, and BigInt calculation
 * without network or database I/O.
 *
 * Security invariants:
 *  - Every payment path checks `deps.paymentsOpen()` (PaymentSettings switch) FIRST.
 *  - Amounts are computed strictly server-side in BigInt minor units from stored quotes and
 *    the request's snapshotted deposit percentage (never from client input).
 *  - Stripe `success_url` / `cancel_url` NEVER contain `/r/[token]` (audit W4A-C1).
 *  - Stripe idempotency keys are deterministic per payment attempt, never timestamped, and
 *    transient Stripe inspect errors fail closed instead of creating duplicate sessions (W4A-C3).
 */
import { balanceDueMinor, changeDepositDecision, depositAmountMinor } from "./deposit";
import { manyLines } from "./request-form";
import { DEPOSIT_PAYMENT_BUILT, depositsActive, requestTerms } from "./settings";
import { canTransition } from "./status";
import {
  CHANGE_COMMENT_MAX,
  PROOF_CHANGED_MESSAGE,
  proofView,
  quoteView,
  resolveCustomerRequest,
  verifyApprovedProofBinding,
  type WorkflowDeps,
} from "./workflow";

export const CUSTOM_ORDER_DEPOSIT_FLOW = "custom_order_deposit" as const;
export type CustomOrderPaymentKind = "DEPOSIT" | "CHANGE" | "BALANCE";
export type CustomOrderDoneCode = "deposit-paid" | "change-paid" | "balance-paid";

export interface PreparedDepositPayment {
  paymentId: string;
  reusedSessionId: string | null;
  changeId: string | null;
  /** Deterministic attempt key for Stripe idempotency (unique per replacement after confirmed expiry). */
  idempotencyKey: string;
  /** Old open Stripe session that should be best-effort expired if amount changed. */
  supersededSessionId?: string | null;
}

export type AttachSessionOutcome =
  | { attached: true }
  | { attached: false; existingSessionId: string | null };

export type InspectSessionOutcome =
  | { state: "open"; url: string }
  | { state: "complete" }
  | { state: "expired" }
  | { state: "error" };

export interface CustomOrderDepositStore {
  /**
   * Reuses an open PENDING DEPOSIT payment matching (requestId, quoteId, amountMinor), or voids
   * any stale PENDING DEPOSIT rows and inserts a fresh PENDING payment. Returns null if the
   * request moved out of AWAITING_DEPOSIT, is held, or its link token changed.
   */
  prepareFirstDepositPayment(input: {
    requestId: string;
    expectTokenHash: string;
    quoteId: string;
    baseMinor: bigint;
    ratePercent: number;
    amountMinor: bigint;
    at: Date;
  }): Promise<PreparedDepositPayment | null>;

  /**
   * Atomically creates an OPEN DesignRequestChange, moves DESIGN_READY -> CHANGE_AWAITING_DEPOSIT,
   * and inserts a PENDING CHANGE payment. Returns null on race / stale proof / pending quote.
   */
  beginChangeDepositPayment(input: {
    requestId: string;
    expectTokenHash: string;
    proofId: string;
    proofVersion: number;
    comment: string;
    quoteId: string;
    baseMinor: bigint;
    ratePercent: number;
    amountMinor: bigint;
    credited: boolean;
    at: Date;
  }): Promise<PreparedDepositPayment | null>;

  /**
   * Resumes payment for an existing CHANGE_AWAITING_DEPOSIT request with an OPEN change and
   * no PAID/REFUNDED/DISPUTED payment yet (audit W4A-M1).
   */
  resumeChangeDepositPayment(input: {
    requestId: string;
    expectTokenHash: string;
    quoteId: string;
    baseMinor: bigint;
    ratePercent: number;
    amountMinor: bigint;
    at: Date;
  }): Promise<PreparedDepositPayment | null>;

  /**
   * Prepares or reuses a PENDING BALANCE payment for an APPROVED request with no linked Order
   * and no PAID BALANCE payment yet (Wave 4b / TB-M05b). Voids stale PENDING BALANCE rows if
   * the balance amount changed.
   */
  prepareBalancePayment?(input: {
    requestId: string;
    expectTokenHash: string;
    quoteId: string;
    approvedProofId: string;
    baseMinor: bigint;
    amountMinor: bigint;
    at: Date;
  }): Promise<PreparedDepositPayment | null>;

  /**
   * Replaces a PENDING payment whose Stripe session was CONFIRMED expired (`state: "expired"`):
   * - For DEPOSIT: voids the expired payment row and inserts a fresh PENDING payment row.
   * - For CHANGE: clears `stripeCheckoutSessionId` ONLY if it still equals `expiredSessionId`
   *   and returns a new deterministic idempotency key derived from `expiredSessionId`.
   */
  replaceExpiredPayment(input: {
    paymentId: string;
    requestId: string;
    expectTokenHash: string;
    kind: CustomOrderPaymentKind;
    expiredSessionId: string;
    quoteId: string;
    changeId: string | null;
    baseMinor: bigint;
    ratePercent: number;
    amountMinor: bigint;
    at: Date;
  }): Promise<PreparedDepositPayment | null>;

  /**
   * Atomically attaches `stripeCheckoutSessionId` ONLY when `status = "PENDING"` and
   * `stripeCheckoutSessionId IS NULL` (audit W4A-C3). If another concurrent tab won the race,
   * returns `{ attached: false, existingSessionId }` so the caller converges on the winning URL.
   */
  attachCheckoutSession(
    paymentId: string,
    stripeCheckoutSessionId: string
  ): Promise<AttachSessionOutcome>;

  /**
   * Cancels an unpaid pending change request: voids PENDING CHANGE payments, marks the OPEN
   * change WITHDRAWN, and moves CHANGE_AWAITING_DEPOSIT -> DESIGN_READY. Refuses if any PAID
   * payment already exists for that change. Returns any open Stripe session id to expire.
   */
  cancelPendingChange(input: {
    requestId: string;
    expectTokenHash: string;
    at: Date;
  }): Promise<{ ok: true; expiredSessionId: string | null } | { ok: false }>;
}

export interface StripeDepositSessionInput {
  paymentId: string;
  requestId: string;
  requestNumber: string;
  kind: CustomOrderPaymentKind;
  quoteId: string;
  changeId: string | null;
  amountMinor: bigint;
  currency: "USD";
  customerEmail: string;
  label: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey: string;
  /** True for final BALANCE checkout so Stripe collects the shipping address for production handoff. */
  collectShippingAddress?: boolean;
}

export interface StripeDepositCheckoutPort {
  /** Discriminated inspection of an existing Checkout session (never swallows errors as expired). */
  inspectSession(sessionId: string): Promise<InspectSessionOutcome>;
  /** Best-effort expire an open Stripe Checkout session when cancelled or superseded. */
  expireSession(sessionId: string): Promise<void>;
  /** Creates a new Stripe Checkout session (`mode: "payment"`, `payment_method_types: ["card"]`). */
  createDepositSession(input: StripeDepositSessionInput): Promise<{ id: string; url: string }>;
}

export interface DepositCheckoutDeps {
  workflow: Pick<WorkflowDeps, "store" | "now">;
  payments: CustomOrderDepositStore;
  stripe: StripeDepositCheckoutPort;
  /** Live PaymentSettings switch (`onlinePaymentsOpen()`): must be true to start checkout. */
  paymentsOpen: () => Promise<boolean>;
  /** Tokenless return URLs (`/custom/deposit-return?result=...`) — never carries `/r/[token]` (W4A-C1). */
  returnUrls: (doneCode: CustomOrderDoneCode) => {
    successUrl: string;
    cancelUrl: string;
  };
}

export type DepositCheckoutResult =
  | { ok: true; url: string; paymentId: string }
  | {
      ok: false;
      code:
        | "payments-closed"
        | "unavailable"
        | "answered"
        | "comment"
        | "quote-first"
        | "proof-changed";
      message: string;
    };

export type CancelPendingChangeResult =
  | { ok: true }
  | { ok: false; code: "unavailable" | "answered"; message: string };

const LINK_GONE = "This link is no longer valid.";
const PAYMENTS_CLOSED = "Online payment is not open right now.";
const ALREADY_ANSWERED = "This was already answered. Reload the page to see where things stand.";
const UNAVAILABLE = "That is not available right now.";

async function resolveOrCreateSession(
  deps: DepositCheckoutDeps,
  initial: PreparedDepositPayment,
  params: {
    requestId: string;
    expectTokenHash: string;
    requestNumber: string;
    kind: CustomOrderPaymentKind;
    quoteId: string;
    baseMinor: bigint;
    ratePercent: number;
    amountMinor: bigint;
    customerEmail: string;
    label: string;
    description: string;
    doneCode: CustomOrderDoneCode;
    collectShippingAddress?: boolean;
    at: Date;
  }
): Promise<DepositCheckoutResult> {
  if (initial.supersededSessionId) {
    await deps.stripe.expireSession(initial.supersededSessionId).catch(() => undefined);
  }

  let active = initial;
  if (active.reusedSessionId) {
    const inspected = await deps.stripe.inspectSession(active.reusedSessionId);
    if (inspected.state === "open") {
      return { ok: true, url: inspected.url, paymentId: active.paymentId };
    }
    if (inspected.state === "complete") {
      return { ok: false, code: "answered", message: ALREADY_ANSWERED };
    }
    if (inspected.state === "error") {
      // Fail closed: never mint a duplicate Checkout session while prior session status is unknown (W4A-C3).
      return { ok: false, code: "unavailable", message: UNAVAILABLE };
    }
    // Confirmed expired: atomically replace before creating a new Stripe session.
    const replaced = await deps.payments.replaceExpiredPayment({
      paymentId: active.paymentId,
      requestId: params.requestId,
      expectTokenHash: params.expectTokenHash,
      kind: params.kind,
      expiredSessionId: active.reusedSessionId,
      quoteId: params.quoteId,
      changeId: active.changeId,
      baseMinor: params.baseMinor,
      ratePercent: params.ratePercent,
      amountMinor: params.amountMinor,
      at: params.at,
    });
    if (!replaced) {
      return { ok: false, code: "answered", message: ALREADY_ANSWERED };
    }
    active = replaced;
  }

  const { successUrl, cancelUrl } = deps.returnUrls(params.doneCode);
  const session = await deps.stripe.createDepositSession({
    paymentId: active.paymentId,
    requestId: params.requestId,
    requestNumber: params.requestNumber,
    kind: params.kind,
    quoteId: params.quoteId,
    changeId: active.changeId,
    amountMinor: params.amountMinor,
    currency: "USD",
    customerEmail: params.customerEmail,
    label: params.label,
    description: params.description,
    successUrl,
    cancelUrl,
    idempotencyKey: active.idempotencyKey,
    ...(params.collectShippingAddress ? { collectShippingAddress: true } : {}),
  });

  const attach = await deps.payments.attachCheckoutSession(active.paymentId, session.id);
  if (attach.attached) {
    return { ok: true, url: session.url, paymentId: active.paymentId };
  }

  // Another concurrent tab attached a session first: expire the losing session if distinct and
  // converge onto the winning session's URL so Stripe can never charge an orphaned session (W4A-C3).
  if (attach.existingSessionId && attach.existingSessionId !== session.id) {
    await deps.stripe.expireSession(session.id).catch(() => undefined);
    const winning = await deps.stripe.inspectSession(attach.existingSessionId);
    if (winning.state === "open") {
      return { ok: true, url: winning.url, paymentId: active.paymentId };
    }
  }
  return { ok: false, code: "answered", message: ALREADY_ANSWERED };
}

/**
 * Starts (or resumes) Stripe Checkout for the initial deposit on a Custom or Personalized
 * request in `AWAITING_DEPOSIT`.
 */
export async function startDepositCheckout(
  deps: DepositCheckoutDeps,
  token: unknown
): Promise<DepositCheckoutResult> {
  if (!DEPOSIT_PAYMENT_BUILT || !(await deps.paymentsOpen())) {
    return { ok: false, code: "payments-closed", message: PAYMENTS_CLOSED };
  }
  const detail = await resolveCustomerRequest(deps.workflow, token);
  if (!detail || typeof token !== "string") {
    return { ok: false, code: "unavailable", message: LINK_GONE };
  }
  if (detail.heldAt) return { ok: false, code: "unavailable", message: UNAVAILABLE };
  if (detail.status !== "AWAITING_DEPOSIT") {
    return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  }

  const settings = await deps.workflow.store.getSettings();
  if (!depositsActive(settings, true)) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }
  const quotes = quoteView(detail);
  const quote = quotes.pending;
  if (!quote || quotes.accepted !== null) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }

  const terms = requestTerms(detail, settings);
  const amountMinor = depositAmountMinor(quote.totalMinor, terms.depositPercent);
  if (amountMinor <= 0n) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }

  const at = deps.workflow.now();
  const prepared = await deps.payments.prepareFirstDepositPayment({
    requestId: detail.id,
    expectTokenHash: detail.linkTokenHash,
    quoteId: quote.id,
    baseMinor: quote.totalMinor,
    ratePercent: terms.depositPercent,
    amountMinor,
    at,
  });
  if (!prepared) {
    return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  }

  return resolveOrCreateSession(deps, prepared, {
    requestId: detail.id,
    expectTokenHash: detail.linkTokenHash,
    requestNumber: detail.requestNumber,
    kind: "DEPOSIT",
    quoteId: quote.id,
    baseMinor: quote.totalMinor,
    ratePercent: terms.depositPercent,
    amountMinor,
    customerEmail: detail.email,
    label: `Thi Bút Design Deposit (${detail.requestNumber})`,
    description: `${terms.depositPercent}% design deposit toward your quoted piece`,
    doneCode: "deposit-paid",
    at,
  });
}

/**
 * Starts (from `DESIGN_READY` with a change comment) or resumes (from `CHANGE_AWAITING_DEPOSIT`)
 * Stripe Checkout for a Custom design change deposit.
 */
export async function startChangeDepositCheckout(
  deps: DepositCheckoutDeps,
  token: unknown,
  rawComment?: unknown
): Promise<DepositCheckoutResult> {
  if (!DEPOSIT_PAYMENT_BUILT || !(await deps.paymentsOpen())) {
    return { ok: false, code: "payments-closed", message: PAYMENTS_CLOSED };
  }
  const detail = await resolveCustomerRequest(deps.workflow, token);
  if (!detail || typeof token !== "string") {
    return { ok: false, code: "unavailable", message: LINK_GONE };
  }
  if (detail.heldAt || detail.tier === "PERSONALIZED") {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }

  const settings = await deps.workflow.store.getSettings();
  if (!depositsActive(settings, true)) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }
  const quotes = quoteView(detail);
  if (quotes.pending) {
    return { ok: false, code: "quote-first", message: "Please accept the revised quote first." };
  }
  if (!quotes.accepted) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }

  const terms = requestTerms(detail, settings);
  const decision = changeDepositDecision({
    quoteTotalMinor: quotes.accepted.totalMinor,
    creditedPaidMinor: detail.paidDepositsMinor,
    percent: terms.depositPercent,
  });
  if (decision.amountMinor <= 0n) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }

  const at = deps.workflow.now();
  let prepared: PreparedDepositPayment | null = null;

  if (detail.status === "DESIGN_READY") {
    const proof = proofView(detail).latestSent[0];
    if (!proof) return { ok: false, code: "unavailable", message: UNAVAILABLE };
    if (typeof rawComment !== "string" || rawComment.length > CHANGE_COMMENT_MAX * 4) {
      return { ok: false, code: "comment", message: "Tell us what to change." };
    }
    const comment = manyLines(rawComment);
    if (comment.length === 0 || comment.length > CHANGE_COMMENT_MAX) {
      return { ok: false, code: "comment", message: "Tell us what to change." };
    }
    if (!canTransition("DESIGN_READY", "CHANGE_AWAITING_DEPOSIT", "CUSTOMER", { hasChangeComment: true })) {
      return { ok: false, code: "unavailable", message: UNAVAILABLE };
    }
    prepared = await deps.payments.beginChangeDepositPayment({
      requestId: detail.id,
      expectTokenHash: detail.linkTokenHash,
      proofId: proof.id,
      proofVersion: proof.version,
      comment,
      quoteId: quotes.accepted.id,
      baseMinor: quotes.accepted.totalMinor,
      ratePercent: terms.depositPercent,
      amountMinor: decision.amountMinor,
      credited: decision.credited,
      at,
    });
  } else if (detail.status === "CHANGE_AWAITING_DEPOSIT") {
    prepared = await deps.payments.resumeChangeDepositPayment({
      requestId: detail.id,
      expectTokenHash: detail.linkTokenHash,
      quoteId: quotes.accepted.id,
      baseMinor: quotes.accepted.totalMinor,
      ratePercent: terms.depositPercent,
      amountMinor: decision.amountMinor,
      at,
    });
  } else {
    return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  }

  if (!prepared) {
    return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  }

  return resolveOrCreateSession(deps, prepared, {
    requestId: detail.id,
    expectTokenHash: detail.linkTokenHash,
    requestNumber: detail.requestNumber,
    kind: "CHANGE",
    quoteId: quotes.accepted.id,
    baseMinor: quotes.accepted.totalMinor,
    ratePercent: terms.depositPercent,
    amountMinor: decision.amountMinor,
    customerEmail: detail.email,
    label: `Thi Bút Design Change Deposit (${detail.requestNumber})`,
    description: `${terms.depositPercent}% change deposit for your design revision`,
    doneCode: "change-paid",
    at,
  });
}

/**
 * Cancels an unpaid pending change request (`CHANGE_AWAITING_DEPOSIT` -> `DESIGN_READY`)
 * and best-effort expires any open Stripe Checkout session so the customer cannot pay an
 * abandoned tab afterwards (audit W4A-C4).
 */
export async function cancelPendingChange(
  deps: Pick<DepositCheckoutDeps, "workflow" | "payments" | "stripe">,
  token: unknown
): Promise<CancelPendingChangeResult> {
  const detail = await resolveCustomerRequest(deps.workflow, token);
  if (!detail) return { ok: false, code: "unavailable", message: LINK_GONE };
  if (detail.heldAt || detail.tier === "PERSONALIZED") {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }
  if (detail.status !== "CHANGE_AWAITING_DEPOSIT") {
    return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  }
  if (!canTransition("CHANGE_AWAITING_DEPOSIT", "DESIGN_READY", "CUSTOMER", { hasPaymentForStep: false })) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }
  const outcome = await deps.payments.cancelPendingChange({
    requestId: detail.id,
    expectTokenHash: detail.linkTokenHash,
    at: deps.workflow.now(),
  });
  if (!outcome.ok) return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  if (outcome.expiredSessionId) {
    await deps.stripe.expireSession(outcome.expiredSessionId).catch(() => undefined);
  }
  return { ok: true };
}

/**
 * Starts (or resumes) Stripe Checkout for the final balance on an APPROVED Custom or
 * Personalized request (`APPROVED` -> `PAID` + frozen `Order` handoff, Wave 4b / TB-M05b).
 *
 * Strictly enforces:
 *  - Live `PaymentSettings` switch (`deps.paymentsOpen()`).
 *  - Request in `APPROVED`, not held, no existing linked `Order`, no pending revised quote.
 *  - `verifyApprovedProofBinding(detail).ok === true` (exact `(proofId, version, sha256)` match,
 *    not superseded or reopened).
 *  - Server-computed `balanceDueMinor(acceptedQuote.totalMinor, detail.paidDepositsMinor) > 0n`.
 */
export async function startBalanceCheckout(
  deps: DepositCheckoutDeps,
  token: unknown
): Promise<DepositCheckoutResult> {
  if (!DEPOSIT_PAYMENT_BUILT || !(await deps.paymentsOpen())) {
    return { ok: false, code: "payments-closed", message: PAYMENTS_CLOSED };
  }
  const detail = await resolveCustomerRequest(deps.workflow, token);
  if (!detail || typeof token !== "string") {
    return { ok: false, code: "unavailable", message: LINK_GONE };
  }
  if (detail.heldAt) return { ok: false, code: "unavailable", message: UNAVAILABLE };
  if (detail.status !== "APPROVED" || detail.orderId) {
    return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  }

  const quotes = quoteView(detail);
  if (quotes.pending) {
    return { ok: false, code: "quote-first", message: "Please accept the revised quote first." };
  }
  if (!quotes.accepted) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }

  const binding = verifyApprovedProofBinding(detail);
  if (!binding.ok) {
    return { ok: false, code: "proof-changed", message: PROOF_CHANGED_MESSAGE };
  }

  const amountMinor = balanceDueMinor(quotes.accepted.totalMinor, detail.paidDepositsMinor);
  if (amountMinor <= 0n || !deps.payments.prepareBalancePayment) {
    return { ok: false, code: "unavailable", message: UNAVAILABLE };
  }

  const at = deps.workflow.now();
  const prepared = await deps.payments.prepareBalancePayment({
    requestId: detail.id,
    expectTokenHash: detail.linkTokenHash,
    quoteId: quotes.accepted.id,
    approvedProofId: detail.approvedProofId ?? binding.proofIds[0]!,
    baseMinor: quotes.accepted.totalMinor,
    amountMinor,
    at,
  });
  if (!prepared) {
    return { ok: false, code: "answered", message: ALREADY_ANSWERED };
  }

  return resolveOrCreateSession(deps, prepared, {
    requestId: detail.id,
    expectTokenHash: detail.linkTokenHash,
    requestNumber: detail.requestNumber,
    kind: "BALANCE",
    quoteId: quotes.accepted.id,
    baseMinor: quotes.accepted.totalMinor,
    ratePercent: 100,
    amountMinor,
    customerEmail: detail.email,
    label: `Thi Bút Order Balance (${detail.requestNumber})`,
    description: `Final balance for approved design proof v${binding.proofVersion}`,
    doneCode: "balance-paid",
    collectShippingAddress: true,
    at,
  });
}
