/**
 * Use cases after the form: quotes, proofs, the customer's decisions, settings and retention
 * (docs/CUSTOM_ORDER_PLAN.md, sections 3, 5, 6, 7 and 9). No database, storage or email code
 * here: see workflow-ports.ts. Every status move is checked with `canTransition` and then
 * repeated inside the write, so of two attempts only one wins.
 *
 * Nothing in this file logs what a customer typed, and no link token is ever logged.
 */
import crypto from "node:crypto";
import {
  changeDepositDecision,
  depositAmountMinor,
  balanceDueMinor,
  photoSwapIsFree,
  photoSwapsLeft,
} from "./deposit";
import { computeQuote, QUOTE_ERROR_TEXT, type QuoteLine } from "./quote";
import { EVENT_DATE_MAX, NAMES_FIELD_MAX, NOTES_MAX, VERSE_MAX, manyLines, oneLine } from "./request-form";
import {
  RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER,
  RETENTION_DAYS_AFTER_DELIVERED,
  isPastRetention,
  replacedPhotosToDelete,
  unpaidCloseDue,
  unpaidReminderDue,
} from "./retention";
import {
  DEPOSIT_PAYMENT_BUILT,
  SETTINGS_PROBLEM_TEXT,
  blockedOnUnbuiltPayment,
  depositsActive,
  requestTerms,
  settingsProblems,
  type CustomOrderSettingsValues,
} from "./settings";
import { PAYMENT_PENDING_MESSAGE, PHOTO_SWAP_CAP_REACHED } from "./customer-text";
import { customerText, type CustomerText } from "./customer-words";
import { PENDING_OBJECT_PREFIX, type NewRequestFile } from "./ports";
import { PERSONALIZED_MAX_PHOTOS } from "./template-rules";
import { openSwapUploadSession, openUploadTicket, type SwapBinding, type UploadTicketPayload } from "./upload-ticket";
import { requiredSides } from "./proof-plan";
import { SIZE_PROBLEM_TEXT, checkCustomSize, formatLimits, type SizeUnit } from "./size";
import {
  canTransition,
  customerView,
  isClosedStatus,
  type DesignRequestStatus,
} from "./status";
import {
  hashLinkToken,
  isLinkExpired,
  isWellFormedLinkToken,
  linkExpiryAfterClose,
  rotateLinkToken,
  verifyLinkToken,
  type RotatedLink,
} from "./token";
import { ORPHAN_UPLOAD_HOURS, checkUploadCandidate } from "./upload-rules";
import type { StoreImageResult } from "./ports";
import type {
  ClosedRequestFiles,
  CustomOrderWorkflowStore,
  CustomerEmailKind,
  PrivateFileStore,
  ProofRow,
  ProofSide,
  QuoteRow,
  RequestDetail,
  WorkflowNotifier,
} from "./workflow-ports";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export const INTERNAL_NOTES_MAX = 2000;
export const REASON_MAX = 300;
export const CHANGE_COMMENT_MAX = NOTES_MAX;
/** One press of "Delete expired files". */
export const RETENTION_BATCH = 200;
/** The small clean-up that runs by itself after an upload and when the admin opens the queue. */
export const OPPORTUNISTIC_BATCH = 10;
export { PAYMENT_PENDING_MESSAGE };

export interface WorkflowDeps {
  store: CustomOrderWorkflowStore;
  notifier: WorkflowNotifier;
  files: PrivateFileStore;
  now: () => Date;
  /** True when the payment provider's keys are present on this deployment. */
  paymentsConfigured: boolean;
  /** True when a customer email with a private link can be sent (mail key AND site address). */
  emailConfigured: boolean;
  /** Why no email can go out, in one sentence for the admin; null when email is ready. */
  emailProblem?: string | null;
  /** Validates, re-encodes and stores a proof image privately. */
  storeProof: (bytes: Uint8Array) => Promise<StoreImageResult>;
  /** Looks up an offered catalog size by id. */
  findSizeOption: (variantId: string) => Promise<{ variantId: string; label: string } | null>;
  /** Key that opens upload tickets (a Personalized photo swap), or null when there is none. */
  ticketKey?: Uint8Array | null;
  /** Replaceable in tests. */
  newLink?: () => RotatedLink;
  newId?: () => string;
}

export type Refusal = { ok: false; message: string };
const refuse = (message: string): Refusal => ({ ok: false, message });

const NOT_FOUND = "That request was not found.";
const MOVED = "The request changed while you were working. Reload the page and try again.";
const PROOF_NOT_IN_DESIGN = "A design can be attached only while the request is in design.";
const PROOF_STORAGE_DOWN = "Private storage is not available right now.";

/**
 * The HTTP status that fits a refusal from addProofImage, for a caller that asked for JSON:
 * 404 no such request, 409 the request is not (or no longer) in design, 503 private storage
 * is down, 400 anything wrong with what was sent. The sentence itself is unchanged.
 */
export function proofRefusalStatus(message: string): 400 | 404 | 409 | 503 {
  if (message === NOT_FOUND) return 404;
  if (message === PROOF_NOT_IN_DESIGN || message === MOVED) return 409;
  if (message === PROOF_STORAGE_DOWN) return 503;
  return 400;
}

function newLink(deps: WorkflowDeps): RotatedLink {
  return (deps.newLink ?? rotateLinkToken)();
}

// ── Reading the quotes and proofs of a request ───────────────────────────────

export interface QuoteView {
  /** The quote the customer agreed to, if any. */
  accepted: QuoteRow | null;
  /** A sent quote waiting for the customer's answer (the first quote, or a revised one). */
  pending: QuoteRow | null;
  /** The admin's working copy, not yet sent. */
  draft: QuoteRow | null;
}

export function quoteView(detail: Pick<RequestDetail, "quotes" | "acceptedQuoteId">): QuoteView {
  const byNewest = [...detail.quotes].sort((a, b) => b.version - a.version);
  const accepted =
    byNewest.find((q) => q.id === detail.acceptedQuoteId && q.status === "ACCEPTED") ?? null;
  const pending =
    byNewest.find((q) => q.status === "SENT" && q.version > (accepted?.version ?? 0)) ?? null;
  const draft = byNewest.find((q) => q.status === "DRAFT") ?? null;
  return { accepted, pending, draft };
}

export interface ProofView {
  /** The newest version that was sent to the customer, front first. */
  latestSent: ProofRow[];
  /** A newer version uploaded by the admin and not sent yet. */
  unsent: ProofRow[];
  /** Earlier sent versions, newest first. */
  earlier: ProofRow[];
}

const sideOrder = (a: ProofRow, b: ProofRow) => (a.side === b.side ? 0 : a.side === "front" ? -1 : 1);

export function proofView(detail: Pick<RequestDetail, "proofs">): ProofView {
  const live = detail.proofs.filter((p) => !p.deletedAt);
  const sent = live.filter((p) => p.sentAt);
  const lastSentVersion = sent.reduce((max, p) => Math.max(max, p.version), 0);
  const newestVersion = live.reduce((max, p) => Math.max(max, p.version), 0);
  return {
    latestSent: sent.filter((p) => p.version === lastSentVersion).sort(sideOrder),
    // The working version only: the newest one, while nothing in it has been sent.
    unsent: live.filter((p) => !p.sentAt && p.version === newestVersion && newestVersion > lastSentVersion).sort(sideOrder),
    earlier: sent
      .filter((p) => p.version < lastSentVersion)
      .sort((a, b) => b.version - a.version || sideOrder(a, b)),
  };
}

const SAFE_IMAGE_TYPES = ["image/png", "image/webp", "image/jpeg"];
/** Only an image type the upload service writes is ever sent as a Content-Type. */
function safeImageType(mimeType: string): string {
  return SAFE_IMAGE_TYPES.includes(mimeType) ? mimeType : "application/octet-stream";
}

// ── The customer's link ───────────────────────────────────────────

/**
 * The request a link token opens, or null. A malformed token, an unknown token and an
 * expired link all give the same answer, so the page cannot be used to tell them apart.
 */
export async function resolveCustomerRequest(
  deps: Pick<WorkflowDeps, "store" | "now">,
  token: unknown
): Promise<RequestDetail | null> {
  if (!isWellFormedLinkToken(token)) return null;
  const detail = await deps.store.findRequestByTokenHash(hashLinkToken(token));
  if (!detail) return null;
  if (!verifyLinkToken(token, detail.linkTokenHash)) return null;
  if (isLinkExpired(detail.linkExpiresAt, deps.now())) return null;
  return detail;
}

const SHA256_HEX = /^[a-f0-9]{64}$/i;

/**
 * Deterministic SHA-256 fingerprint over all sent sides of one proof version (APR-004 / Wave 4a).
 * Bound into the customer's Approve form and verified inside the approval transaction so a
 * concurrent proof swap or tampering can never be approved silently.
 */
export function proofSetFingerprint(
  proofs: readonly Pick<ProofRow, "id" | "version" | "side" | "sha256">[]
): string {
  const canonical = [...proofs]
    .sort((a, b) => a.version - b.version || a.side.localeCompare(b.side) || a.id.localeCompare(b.id))
    .map((p) => `${p.id}:${p.version}:${p.side}:${p.sha256.toLowerCase()}`)
    .join("|");
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

export type ProofBindingCheck =
  | {
      ok: true;
      proofVersion: number;
      proofIds: string[];
      sha256s: string[];
      fingerprint: string;
    }
  | { ok: false; reason: string };

const APPROVED_OR_LATER_STATUSES: ReadonlySet<DesignRequestStatus> = new Set([
  "APPROVED",
  "PAID",
  "IN_PRODUCTION",
  "SHIPPED",
  "DELIVERED",
]);

/**
 * Production / balance checkout gate (TB-M05 / audit W4A-M2): verifies that the request is in
 * an approved-or-later state and that its recorded approval still matches the latest non-deleted
 * sent proof version, its exact SHA-256 checksum(s), and an un-reopened DESIGN_APPROVED event.
 * Uploading & sending any newer proof version or reopening automatically invalidates approval.
 */
export function verifyApprovedProofBinding(
  detail: Pick<RequestDetail, "status" | "approvedProofId" | "proofs" | "events">
): ProofBindingCheck {
  if (!APPROVED_OR_LATER_STATUSES.has(detail.status)) {
    return { ok: false, reason: "Request is not in an approved status." };
  }
  if (!detail.approvedProofId) {
    return { ok: false, reason: "No design proof has been approved yet." };
  }
  const latest = proofView(detail).latestSent;
  if (latest.length === 0) {
    return { ok: false, reason: "No sent proof exists for this request." };
  }
  const matched = latest.find((p) => p.id === detail.approvedProofId);
  if (!matched) {
    return { ok: false, reason: "Approval is superseded by a newer proof version." };
  }
  if (latest.some((p) => !SHA256_HEX.test(p.sha256))) {
    return { ok: false, reason: "Approved proof is missing a valid SHA-256 checksum." };
  }
  const fingerprint = proofSetFingerprint(latest);
  const byNewest = [...detail.events].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const approvalEvent = byNewest.find((e) => e.type === "DESIGN_APPROVED");
  if (!approvalEvent) {
    return { ok: false, reason: "Approval record event is missing." };
  }
  const reopenEvent = byNewest.find((e) => e.type === "REOPENED");
  if (reopenEvent && reopenEvent.createdAt.getTime() >= approvalEvent.createdAt.getTime()) {
    return { ok: false, reason: "Approval was cleared when the design was reopened." };
  }
  const recordedVersion =
    approvalEvent.detail && typeof approvalEvent.detail.proofVersion === "number"
      ? approvalEvent.detail.proofVersion
      : null;
  if (recordedVersion !== null && recordedVersion !== matched.version) {
    return { ok: false, reason: "Recorded approval version does not match the latest proof." };
  }
  const recordedFingerprint =
    approvalEvent.detail && typeof approvalEvent.detail.proofFingerprint === "string"
      ? approvalEvent.detail.proofFingerprint
      : null;
  if (!recordedFingerprint || recordedFingerprint.toLowerCase() !== fingerprint) {
    return { ok: false, reason: "Approved proof checksum does not match the recorded approval." };
  }
  return {
    ok: true,
    proofVersion: matched.version,
    proofIds: latest.map((p) => p.id),
    sha256s: latest.map((p) => p.sha256.toLowerCase()),
    fingerprint,
  };
}

export interface CustomerPageModel {
  requestNumber: string;
  headline: string;
  designStatus: string | null;
  orderStatus: string | null;
  closeReason: string | null;
  /** The quote to show: the one waiting for an answer, else the accepted one. */
  quote: QuoteRow | null;
  quoteIsRevised: boolean;
  /** Shown beside the quote when deposits are ACTIVE (switched on and payments set up). */
  depositPercent: number | null;
  depositMinor: bigint | null;
  /** Credited deposits already paid toward this request. */
  paidDepositsMinor: bigint;
  canAcceptQuote: boolean;
  /** Wave 4a: customer can accept quote & pay the first deposit via Stripe Checkout. */
  canPayDeposit: boolean;
  /** Deposits are active but paying is not available yet: the customer waits for an email. */
  paymentPending: boolean;
  /** Deposits are not active and the customer is asked to agree to a price: nothing is charged. */
  noPaymentNow: boolean;
  canApprove: boolean;
  /** Deterministic SHA-256 fingerprint of the latest sent proofs shown for approval. */
  proofFingerprint: string | null;
  canRequestChange: boolean;
  /** Wave 4a: customer can submit a change comment and pay the change deposit via Stripe. */
  canPayChangeDeposit: boolean;
  /** Wave 4a: customer is in CHANGE_AWAITING_DEPOSIT and can pay/resume Stripe Checkout. */
  canResumeChangePayment: boolean;
  /** Wave 4a: customer can cancel an unpaid pending change request and return to DESIGN_READY. */
  canCancelPendingChange: boolean;
  /** What a change would cost once payments exist, when deposits are active. */
  changeDeposit: { amountMinor: bigint; credited: boolean } | null;
  /** After approval: the quote minus deposits paid. Shipping and tax come at checkout. */
  balanceMinor: bigint | null;
  /** Wave 4b: customer can pay the final balance for an approved proof via Stripe Checkout. */
  canPayBalance: boolean;
  /** Linked Order number once the final balance has been settled (Wave 4b). */
  orderNumber: string | null;
  proofs: ProofRow[];
  earlierProofs: ProofRow[];
  /** A Personalized request: a fixed price (no quote table) and a photo swap instead of a change. */
  personalized: boolean;
  /** Personalized, at review: the photo swap rule and whether a swap can be sent now. */
  photoSwap: PhotoSwapModel | null;
  /** Held for review: the page shows one neutral sentence and offers nothing (review PT-H1). */
  held: boolean;
}

export interface PhotoSwapModel {
  /** Free swaps this order still has. */
  freeLeft: number;
  /** Free swaps this order was given when it was sent. */
  freeAllowed: number;
  /** The most photo changes this order may have: its cap plus any the admin granted. */
  maxSwaps: number;
  /** Photo changes this order still has, free or not. */
  swapsLeft: number;
  /** The order has had all its photo changes: the customer is asked to contact us. */
  capReached: boolean;
  /** What a swap beyond the free ones costs: the deposit percentage of the fixed price. */
  percent: number;
  amountMinor: bigint | null;
  /** A further change really is charged: deposits are active and paying is built. */
  charged: boolean;
  /** The form is shown: a change is left, and it is free or deposits are not active. */
  canSend: boolean;
  /** The next swap is not a free one, and nothing is charged because deposits are not active. */
  notChargedNow: boolean;
  /** The next swap must be paid first and paying is not available yet. */
  paymentPending: boolean;
}

/** Photo changes a Personalized order has already had. */
export function photoSwapsUsed(detail: Pick<RequestDetail, "changes">): number {
  return detail.changes.filter((change) => Boolean(change.newPhotoId)).length;
}

/**
 * Where a Personalized order stands on photo changes, from the terms written on it when it
 * was sent (never from today's settings, unless it has none). One rule for the customer's
 * page, the swap itself and the admin's page.
 */
export function photoSwapStanding(
  detail: Pick<
    RequestDetail,
    | "changes"
    | "freeSwapsUsed"
    | "depositPercentAtSubmit"
    | "freePhotoSwapsAtSubmit"
    | "maxPhotoSwapsAtSubmit"
    | "extraPhotoSwaps"
  >,
  settings: CustomOrderSettingsValues
): { used: number; maxSwaps: number; swapsLeft: number; freeAllowed: number; freeLeft: number; percent: number } {
  const terms = requestTerms(detail, settings);
  const used = photoSwapsUsed(detail);
  const swapsLeft = photoSwapsLeft(used, terms.maxPhotoSwaps);
  const freeLeft = Math.min(swapsLeft, Math.max(0, terms.freePhotoSwaps - detail.freeSwapsUsed));
  return {
    used,
    maxSwaps: terms.maxPhotoSwaps,
    swapsLeft,
    freeAllowed: terms.freePhotoSwaps,
    freeLeft,
    percent: terms.depositPercent,
  };
}

/** The page of a request that is still held for review: one neutral sentence, nothing to do. */
function heldPageModel(detail: RequestDetail, text: CustomerText): CustomerPageModel {
  return {
    held: true,
    personalized: detail.tier === "PERSONALIZED",
    photoSwap: null,
    requestNumber: detail.requestNumber,
    headline: text.HELD_LINK_MESSAGE,
    designStatus: null,
    orderStatus: null,
    closeReason: null,
    quote: null,
    quoteIsRevised: false,
    depositPercent: null,
    depositMinor: null,
    paidDepositsMinor: 0n,
    canAcceptQuote: false,
    canPayDeposit: false,
    paymentPending: false,
    noPaymentNow: false,
    canApprove: false,
    proofFingerprint: null,
    canRequestChange: false,
    canPayChangeDeposit: false,
    canResumeChangePayment: false,
    canCancelPendingChange: false,
    changeDeposit: null,
    balanceMinor: null,
    canPayBalance: false,
    orderNumber: null,
    proofs: [],
    earlierProofs: [],
  };
}

/**
 * Everything the customer's page shows and which buttons it offers. Pure.
 *
 * `text` is the customer's sentences in the language the page is shown in (customer-words.ts);
 * English when not given. It changes the headline and the two status words and nothing else:
 * what is offered, and every amount, are the same in both languages.
 */
export function customerPageModel(
  detail: RequestDetail,
  settings: CustomOrderSettingsValues,
  paymentsConfigured: boolean,
  text: CustomerText = customerText("en")
): CustomerPageModel {
  if (detail.heldAt) return heldPageModel(detail, text);
  const view = customerView(detail.status);
  const quotes = quoteView(detail);
  const proofs = proofView(detail);
  const active = depositsActive(settings, paymentsConfigured);
  // The percentage written on the request when it was sent, not today's setting.
  const terms = requestTerms(detail, settings);
  const quote = quotes.pending ?? quotes.accepted;
  const awaitingAnswer = quotes.pending !== null;
  const revised = awaitingAnswer && quotes.accepted !== null;
  const mayAnswerQuote =
    awaitingAnswer &&
    (detail.status === "AWAITING_DEPOSIT" ||
      (revised &&
        (detail.status === "IN_DESIGN" ||
          detail.status === "DESIGN_READY" ||
          detail.status === "CHANGE_AWAITING_DEPOSIT")));
  const atReview = detail.status === "DESIGN_READY" && proofs.latestSent.length > 0;
  const personalized = detail.tier === "PERSONALIZED";
  let photoSwap: PhotoSwapModel | null = null;
  if (personalized && atReview && !revised) {
    const standing = photoSwapStanding(detail, settings);
    const capReached = standing.swapsLeft === 0;
    const free = standing.freeLeft > 0;
    photoSwap = {
      freeLeft: standing.freeLeft,
      freeAllowed: standing.freeAllowed,
      maxSwaps: standing.maxSwaps,
      swapsLeft: standing.swapsLeft,
      capReached,
      percent: standing.percent,
      amountMinor: quotes.accepted ? depositAmountMinor(quotes.accepted.totalMinor, standing.percent) : null,
      // Paid extra photo-swap checkout is not wired yet (only first deposit & custom change deposits
      // are built in Wave 4a), so keep charged=false and paymentPending honest (PT-M5).
      charged: false,
      canSend: !capReached && (free || !active),
      notChargedNow: !capReached && !free && !active,
      paymentPending: !capReached && !free && active,
    };
  }

  return {
    held: false,
    personalized,
    photoSwap,
    requestNumber: detail.requestNumber,
    headline: personalized
      ? text.personalizedHeadline(detail.status, active)
      : text.customerHeadline(detail.status, active),
    designStatus: view.designStatus ? text.DESIGN_STATUS_LABEL[view.designStatus] : null,
    orderStatus: view.orderStatus ? text.ORDER_STATUS_LABEL[view.orderStatus] : null,
    closeReason: detail.status === "DECLINED" ? detail.closeReason : null,
    quote,
    quoteIsRevised: revised,
    depositPercent: active ? terms.depositPercent : null,
    depositMinor:
      active && quote
        ? depositAmountMinor(quote.totalMinor, terms.depositPercent)
        : null,
    paidDepositsMinor: detail.paidDepositsMinor,
    // A first quote needs the deposit when deposits are active. A revised quote is only an
    // agreement on the new price: no payment is taken for it.
    canAcceptQuote: mayAnswerQuote && (revised || !active),
    canPayDeposit:
      active &&
      DEPOSIT_PAYMENT_BUILT &&
      detail.status === "AWAITING_DEPOSIT" &&
      mayAnswerQuote &&
      !revised,
    // When DEPOSIT_PAYMENT_BUILT is true, deposit & change payments use Stripe Checkout.
    paymentPending:
      active &&
      !DEPOSIT_PAYMENT_BUILT &&
      ((mayAnswerQuote && !revised) ||
        (atReview && !revised && !personalized) ||
        detail.status === "CHANGE_AWAITING_DEPOSIT"),
    noPaymentNow: !active && mayAnswerQuote,
    canApprove: atReview && !revised,
    proofFingerprint: proofs.latestSent.length > 0 ? proofSetFingerprint(proofs.latestSent) : null,
    // A Personalized design is fixed: the customer approves it or sends a different photo.
    canRequestChange: atReview && !active && !personalized,
    canPayChangeDeposit:
      active &&
      DEPOSIT_PAYMENT_BUILT &&
      atReview &&
      !revised &&
      !personalized &&
      quotes.accepted !== null,
    canResumeChangePayment:
      active &&
      DEPOSIT_PAYMENT_BUILT &&
      detail.status === "CHANGE_AWAITING_DEPOSIT" &&
      !revised &&
      quotes.accepted !== null &&
      detail.changes.some((c) => c.status === "OPEN"),
    canCancelPendingChange:
      detail.status === "CHANGE_AWAITING_DEPOSIT" &&
      !revised &&
      !personalized &&
      detail.changes.some((c) => c.status === "OPEN"),
    changeDeposit:
      (atReview || detail.status === "CHANGE_AWAITING_DEPOSIT") && active && quotes.accepted && !personalized
        ? changeDepositDecision({
            quoteTotalMinor: quotes.accepted.totalMinor,
            creditedPaidMinor: detail.paidDepositsMinor,
            percent: terms.depositPercent,
          })
        : null,
    balanceMinor:
      detail.status === "APPROVED" && quotes.accepted
        ? balanceDueMinor(quotes.accepted.totalMinor, detail.paidDepositsMinor)
        : null,
    canPayBalance:
      paymentsConfigured &&
      DEPOSIT_PAYMENT_BUILT &&
      detail.status === "APPROVED" &&
      !detail.orderId &&
      !revised &&
      quotes.accepted !== null &&
      verifyApprovedProofBinding(detail).ok &&
      balanceDueMinor(quotes.accepted.totalMinor, detail.paidDepositsMinor) > 0n,
    orderNumber: detail.orderNumber ?? null,
    proofs: proofs.latestSent,
    earlierProofs: proofs.earlier,
  };
}

export type CustomerActionResult = { ok: true } | Refusal;

const LINK_GONE = "This link is no longer valid.";
/** A request held for review cannot be answered or changed through its link (review PT-H1). */
const HELD_FOR_NOW = "That is not available right now.";

/** "Accept quote": the first quote while deposits are off, or a revised quote at any time. */
export async function acceptQuote(deps: WorkflowDeps, token: unknown): Promise<CustomerActionResult> {
  const detail = await resolveCustomerRequest(deps, token);
  if (!detail) return refuse(LINK_GONE);
  if (detail.heldAt) return refuse(HELD_FOR_NOW);
  const settings = await deps.store.getSettings();
  const active = depositsActive(settings, deps.paymentsConfigured);
  const quotes = quoteView(detail);
  if (!quotes.pending) return refuse("There is no quote waiting for your answer.");
  const at = deps.now();
  let done: boolean;

  if (detail.status === "AWAITING_DEPOSIT") {
    // Never start design without the deposit when deposits are active.
    if (active) return refuse(PAYMENT_PENDING_MESSAGE);
    if (!canTransition("AWAITING_DEPOSIT", "IN_DESIGN", "CUSTOMER", { depositsActive: active })) {
      return refuse(PAYMENT_PENDING_MESSAGE);
    }
    done = await deps.store.moveStatus({
      requestId: detail.id,
      from: "AWAITING_DEPOSIT",
      to: "IN_DESIGN",
      at,
      acceptQuoteId: quotes.pending.id,
      expectTokenHash: detail.linkTokenHash,
      expectNotHeld: true,
      event: { actor: "CUSTOMER", type: "QUOTE_ACCEPTED", detail: { version: quotes.pending.version } },
    });
  } else if (
    quotes.accepted &&
    (detail.status === "IN_DESIGN" ||
      detail.status === "DESIGN_READY" ||
      detail.status === "CHANGE_AWAITING_DEPOSIT")
  ) {
    // Audit W4A-H3: if a CHANGE deposit was already PAID while this revised quote was pending,
    // accepting the revised quote unblocks the request into IN_DESIGN instead of deadlocking.
    const latestChange = [...detail.changes].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    const shouldResumeDesign =
      detail.status === "CHANGE_AWAITING_DEPOSIT" && latestChange?.status === "PAID";
    if (shouldResumeDesign) {
      done = await deps.store.moveStatus({
        requestId: detail.id,
        from: "CHANGE_AWAITING_DEPOSIT",
        to: "IN_DESIGN",
        at,
        acceptQuoteId: quotes.pending.id,
        expectTokenHash: detail.linkTokenHash,
        expectNotHeld: true,
        event: {
          actor: "CUSTOMER",
          type: "REVISED_QUOTE_ACCEPTED",
          detail: { version: quotes.pending.version, resumedDesign: true },
        },
      });
    } else {
      done = await deps.store.touchRequest(
        detail.id,
        detail.status,
        { acceptQuoteId: quotes.pending.id, expectTokenHash: detail.linkTokenHash, expectNotHeld: true },
        at,
        { actor: "CUSTOMER", type: "REVISED_QUOTE_ACCEPTED", detail: { version: quotes.pending.version } }
      );
    }
  } else {
    return refuse("There is no quote waiting for your answer.");
  }
  if (!done) return refuse("This was already answered. Reload the page to see where things stand.");
  if (settings.notifyFounder) await deps.notifier.founder("QUOTE_ACCEPTED", detail.requestNumber);
  return { ok: true };
}

export const PROOF_CHANGED_MESSAGE =
  "The design was updated while you were viewing it. Reload the page to review the latest version.";

/** "Approve design" (APR-004): strictly requires a valid 64-hex proofFingerprint matching the live sent proofs (W4A-H1). */
export async function approveDesign(
  deps: WorkflowDeps,
  token: unknown,
  expectedProofFingerprint?: unknown
): Promise<CustomerActionResult> {
  const detail = await resolveCustomerRequest(deps, token);
  if (!detail) return refuse(LINK_GONE);
  if (detail.heldAt) return refuse(HELD_FOR_NOW);
  if (detail.status !== "DESIGN_READY") return refuse("There is no design waiting for your approval.");
  if (quoteView(detail).pending) {
    return refuse("Please accept the revised quote first, then approve the design.");
  }
  const approvedSides = proofView(detail).latestSent;
  const proof = approvedSides[0];
  if (!proof) return refuse("There is no design waiting for your approval.");
  const fingerprint = proofSetFingerprint(approvedSides);
  // Fail closed whenever the caller omitted, emptied, or sent a non-matching fingerprint (W4A-H1).
  if (
    typeof expectedProofFingerprint !== "string" ||
    !SHA256_HEX.test(expectedProofFingerprint.trim()) ||
    expectedProofFingerprint.trim().toLowerCase() !== fingerprint
  ) {
    return refuse(PROOF_CHANGED_MESSAGE);
  }
  if (!canTransition("DESIGN_READY", "APPROVED", "CUSTOMER")) return refuse(MOVED);
  const done = await deps.store.moveStatus({
    requestId: detail.id,
    from: "DESIGN_READY",
    to: "APPROVED",
    at: deps.now(),
    approval: { proofId: proof.id, byEmail: detail.email },
    // Repeated inside the write: same link, same design version, exact canonical fingerprint, no open quote.
    expectTokenHash: detail.linkTokenHash,
    expectLatestSentProof: {
      id: proof.id,
      version: proof.version,
      fingerprint,
    },
    expectNoSentQuote: true,
    expectNotHeld: true,
    // The record of what was approved: version, ids, primary sha256, and combined proofFingerprint.
    event: {
      actor: "CUSTOMER",
      type: "DESIGN_APPROVED",
      detail: {
        proofVersion: proof.version,
        proofIds: approvedSides.map((p) => p.id).join(","),
        proofSha256: proof.sha256,
        proofFingerprint: fingerprint,
      },
    },
  });
  if (!done) return refuse("This was already answered. Reload the page to see where things stand.");
  if ((await deps.store.getSettings()).notifyFounder) {
    await deps.notifier.founder("DESIGN_APPROVED", detail.requestNumber);
  }
  return { ok: true };
}

/** "Request a change". With deposits active it waits for the paid change deposit (Phase 1b). */
export async function requestChange(
  deps: WorkflowDeps,
  token: unknown,
  rawComment: unknown
): Promise<CustomerActionResult> {
  const detail = await resolveCustomerRequest(deps, token);
  if (!detail) return refuse(LINK_GONE);
  if (detail.heldAt) return refuse(HELD_FOR_NOW);
  if (detail.status !== "DESIGN_READY") return refuse("There is no design to change right now.");
  // A Personalized design is fixed. Its only change is a different photo (requestPhotoSwap).
  if (detail.tier === "PERSONALIZED") return refuse("There is no design to change right now.");
  const proof = proofView(detail).latestSent[0];
  if (!proof) return refuse("There is no design to change right now.");
  if (typeof rawComment !== "string" || rawComment.length > CHANGE_COMMENT_MAX * 4) {
    return refuse("Tell us what to change.");
  }
  const comment = manyLines(rawComment);
  if (comment.length === 0) return refuse("Tell us what to change.");
  if (comment.length > CHANGE_COMMENT_MAX) {
    return refuse(`Your message can be at most ${CHANGE_COMMENT_MAX} characters.`);
  }
  const settings = await deps.store.getSettings();
  const active = depositsActive(settings, deps.paymentsConfigured);
  // A change needs its deposit paid first when deposits are active.
  if (active) return refuse(PAYMENT_PENDING_MESSAGE);
  const allowed = canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", {
    hasChangeComment: true,
    depositsActive: active,
    tier: detail.tier,
  });
  if (!allowed) return refuse(PAYMENT_PENDING_MESSAGE);
  const done = await deps.store.moveStatus({
    requestId: detail.id,
    from: "DESIGN_READY",
    to: "IN_DESIGN",
    at: deps.now(),
    change: { proofId: proof.id, comment },
    expectTokenHash: detail.linkTokenHash,
    expectNotHeld: true,
    expectLatestSentProof: { id: proof.id, version: proof.version },
    event: { actor: "CUSTOMER", type: "CHANGE_REQUESTED", detail: { proofVersion: proof.version } },
  });
  if (!done) return refuse("This was already answered. Reload the page to see where things stand.");
  if (settings.notifyFounder) await deps.notifier.founder("CHANGE_REQUESTED", detail.requestNumber);
  if (typeof token === "string") {
    await deps.notifier.customer("CHANGE_RECEIVED", {
      requestNumber: detail.requestNumber,
      email: detail.email,
      customerName: detail.customerName,
      token,
    });
  }
  return { ok: true };
}

export const PHOTO_SWAP_NEEDS_PHOTO = "Add the photo to use instead.";
export const PHOTO_SWAP_PHOTO_EXPIRED = "That photo could not be used. Reload the page and add it again.";
const PHOTO_SWAP_COMMENT = "Use a different photo.";

/**
 * Personalized: "Use a different photo". The replacement photos arrive as sealed upload
 * tickets from the upload session the private page issued FOR THIS REQUEST AND THIS LINK
 * (review PT-M4): a form's session, or one issued for another request or an earlier link,
 * is refused. An order has a fixed number of photo changes, the free ones included, written
 * on it when it was sent (PT-M3); past it the customer is asked to contact us, and the admin
 * can grant one more. The free ones are used first. A further one, while deposits are not
 * active, goes ahead and nothing is charged; while they are active it must be paid first,
 * and paying is not built yet, so it is refused with the payment sentence.
 */
export async function requestPhotoSwap(
  deps: WorkflowDeps,
  token: unknown,
  rawSession: unknown,
  rawTickets: unknown
): Promise<CustomerActionResult> {
  const detail = await resolveCustomerRequest(deps, token);
  if (!detail) return refuse(LINK_GONE);
  if (detail.heldAt) return refuse(HELD_FOR_NOW);
  if (detail.tier !== "PERSONALIZED" || detail.status !== "DESIGN_READY") {
    return refuse("There is no preview to change right now.");
  }
  if (quoteView(detail).pending) return refuse("There is no preview to change right now.");
  const proof = proofView(detail).latestSent[0];
  if (!proof) return refuse("There is no preview to change right now.");

  const settings = await deps.store.getSettings();
  const active = depositsActive(settings, deps.paymentsConfigured);
  const standing = photoSwapStanding(detail, settings);
  // The cap holds whether or not deposits are active.
  if (standing.swapsLeft === 0) return refuse(PHOTO_SWAP_CAP_REACHED);
  const free = standing.freeLeft > 0 && photoSwapIsFree(detail.freeSwapsUsed, standing.freeAllowed);
  // A swap beyond the free ones needs its deposit paid first when deposits are active.
  if (!free && active) return refuse(PAYMENT_PENDING_MESSAGE);
  const allowed = canTransition("DESIGN_READY", "IN_DESIGN", "CUSTOMER", {
    hasChangeComment: true,
    depositsActive: active,
    tier: detail.tier,
    freeSwapAvailable: free,
  });
  if (!allowed) return refuse(PAYMENT_PENDING_MESSAGE);

  const sent = Array.isArray(rawTickets) ? rawTickets : [];
  if (sent.length < 1 || sent.length > PERSONALIZED_MAX_PHOTOS) return refuse(PHOTO_SWAP_NEEDS_PHOTO);
  if (!deps.ticketKey) return refuse(PHOTO_SWAP_PHOTO_EXPIRED);
  const now = deps.now();
  // Only a session this request's own page issued, under the link still in force.
  const session = openSwapUploadSession(rawSession, deps.ticketKey, now, detail.id, detail.linkTokenHash);
  const tickets: UploadTicketPayload[] = [];
  for (const ticket of sent) {
    const opened = openUploadTicket(ticket, deps.ticketKey, now, "PHOTO");
    if (!opened || !session || opened.sessionId !== session.sessionId) return refuse(PHOTO_SWAP_PHOTO_EXPIRED);
    tickets.push(opened);
  }
  if (new Set(tickets.map((t) => t.objectKey)).size !== tickets.length) return refuse(PHOTO_SWAP_PHOTO_EXPIRED);
  // A photo already on this request (or any other) cannot be sent again as a new one.
  if (tickets.some((t) => detail.files.some((file) => file.objectKey === t.objectKey))) {
    return refuse(PHOTO_SWAP_PHOTO_EXPIRED);
  }
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const files: NewRequestFile[] = tickets.map((t) => ({
    id: newId(),
    purpose: "PHOTO",
    objectKey: t.objectKey,
    mimeType: t.mimeType,
    sha256: t.sha256,
    width: t.width,
    height: t.height,
    sizeBytes: t.sizeBytes,
  }));

  const done = await deps.store.moveStatus({
    requestId: detail.id,
    from: "DESIGN_READY",
    to: "IN_DESIGN",
    at: now,
    photoSwap: {
      proofId: proof.id,
      comment: PHOTO_SWAP_COMMENT,
      free,
      expectFreeSwapsUsed: detail.freeSwapsUsed,
      files,
    },
    // Repeated inside the write: the same link, the same preview, the same swap count.
    expectTokenHash: detail.linkTokenHash,
    expectNotHeld: true,
    expectLatestSentProof: { id: proof.id, version: proof.version },
    event: {
      actor: "CUSTOMER",
      type: "PHOTO_SWAP_REQUESTED",
      detail: {
        proofVersion: proof.version,
        photos: files.length,
        free,
        freeSwapsUsed: detail.freeSwapsUsed + (free ? 1 : 0),
        freeSwapsAllowed: standing.freeAllowed,
        swapsUsed: standing.used + 1,
        maxSwaps: standing.maxSwaps,
        depositsActive: active,
      },
    },
  });
  if (!done) return refuse("This was already answered. Reload the page to see where things stand.");
  // Photos replaced before the ones just replaced are no longer needed: only the newest two
  // sets are kept. A failed delete changes nothing for the customer.
  await pruneReplacedPhotos(deps, detail.id).catch(() => undefined);
  if (settings.notifyFounder) await deps.notifier.founder("PHOTO_SWAP_REQUESTED", detail.requestNumber);
  if (typeof token === "string") {
    await deps.notifier.customer("PHOTO_SWAP_RECEIVED", {
      requestNumber: detail.requestNumber,
      email: detail.email,
      customerName: detail.customerName,
      token,
    });
  }
  return { ok: true };
}

/**
 * Deletes a Personalized order's superseded photos: the photos in use and the set they
 * replaced are kept, anything replaced earlier is deleted from storage (review PT-M4).
 * Returns how many files were deleted.
 */
export async function pruneReplacedPhotos(
  deps: Pick<WorkflowDeps, "store" | "files" | "now">,
  requestId: string
): Promise<number> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return 0;
  const gone: string[] = [];
  for (const file of replacedPhotosToDelete(detail.files)) {
    let removed = false;
    try {
      removed = await deps.files.remove(file.objectKey);
    } catch {
      removed = false;
    }
    if (removed) gone.push(file.id);
  }
  if (gone.length === 0) return 0;
  await deps.store.markFilesDeleted(requestId, gone, [], deps.now(), {
    actor: "SYSTEM",
    type: "REPLACED_PHOTOS_DELETED",
    detail: { files: gone.length },
  });
  return gone.length;
}

/**
 * For the upload route: whether a replacement-photo session may still upload. True only
 * while its request is a Personalized order at review, not held, still under the link the
 * session was issued for, and with a photo change it can send.
 */
export async function swapUploadStillOpen(
  deps: Pick<WorkflowDeps, "store" | "now" | "paymentsConfigured">,
  swap: SwapBinding
): Promise<boolean> {
  const detail = await deps.store.getRequest(swap.requestId);
  if (!detail || detail.heldAt || detail.linkTokenHash !== swap.tokenHash) return false;
  if (isLinkExpired(detail.linkExpiresAt, deps.now())) return false;
  const settings = await deps.store.getSettings();
  return customerPageModel(detail, settings, deps.paymentsConfigured).photoSwap?.canSend === true;
}

/** A sent proof image for the customer's page. Null for anything not theirs to see. */
/**
 * Where a proof the customer may see is stored, after the same checks as customerProofFile,
 * without reading the file. The route uses it to look for the stored display copy first.
 */
export async function customerProofSource(
  deps: Pick<WorkflowDeps, "store" | "now">,
  token: unknown,
  proofId: string
): Promise<{ objectKey: string; mimeType: string } | null> {
  const detail = await resolveCustomerRequest(deps, token);
  // A held request shows nothing through its link.
  if (!detail || detail.heldAt) return null;
  const proof = detail.proofs.find((p) => p.id === proofId && p.sentAt && !p.deletedAt);
  return proof ? { objectKey: proof.objectKey, mimeType: safeImageType(proof.mimeType) } : null;
}

export async function customerProofFile(
  deps: Pick<WorkflowDeps, "store" | "files" | "now">,
  token: unknown,
  proofId: string
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const proof = await customerProofSource(deps, token, proofId);
  if (!proof) return null;
  const bytes = await deps.files.read(proof.objectKey);
  return bytes ? { bytes, mimeType: proof.mimeType } : null;
}

// ── Admin: quotes ───────────────────────────────────────────

const QUOTE_EDITABLE: readonly DesignRequestStatus[] = [
  "SUBMITTED",
  "AWAITING_DEPOSIT",
  "IN_DESIGN",
  "DESIGN_READY",
  "CHANGE_AWAITING_DEPOSIT",
];

export type SaveQuoteResult = { ok: true; version: number; totalMinor: bigint } | Refusal;

/** A Personalized request has no quote step: its price is the template's, fixed at the request. */
const FIXED_PRICE =
  "A Personalized request has a fixed price taken from its template. To price it differently, cancel it and start a custom request.";

/** Saves the working quote. The server adds the lines up; a sent quote is never rewritten. */
export async function saveQuote(
  deps: WorkflowDeps,
  requestId: string,
  lines: readonly QuoteLine[]
): Promise<SaveQuoteResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (detail.tier === "PERSONALIZED") return refuse(FIXED_PRICE);
  if (!QUOTE_EDITABLE.includes(detail.status)) {
    return refuse("The price cannot be changed at this stage. Reopen the request first.");
  }
  const computed = computeQuote(lines);
  if (!computed.ok) return refuse(QUOTE_ERROR_TEXT[computed.error]);
  const saved = await deps.store.saveDraftQuote(requestId, QUOTE_EDITABLE, computed.lines, computed.totalMinor, {
    actor: "ADMIN",
    type: "QUOTE_SAVED",
    detail: { lines: computed.lines.length },
  });
  if (!saved) return refuse(MOVED);
  return { ok: true, version: saved.version, totalMinor: computed.totalMinor };
}

/**
 * What happened to the customer's link after a send (review finding CO-M3).
 * - `emailed`: the email carrying a NEW link was accepted, and only then the old link ended.
 * - `emailFailed`: the email was refused. Nothing was rotated: the customer's earlier link
 *   still works and shows the new quote or design. The admin is told.
 * - `token`: set only when no email can be sent at all (email is not set up). The new link is
 *   then shown to the admin once, to pass on by hand.
 */
export type SendResult =
  | { ok: true; emailed: boolean; emailFailed: boolean; token: string | null }
  | Refusal;

type LinkOutcome = { emailed: boolean; emailFailed: boolean; token: string | null };

/**
 * Sends first, rotates after. The new link's hash is stored only once the email carrying it
 * was accepted, and only while the request still carries the hash we read (so two sends at
 * once cannot both win).
 */
async function deliverNewLink(
  deps: WorkflowDeps,
  detail: Pick<RequestDetail, "id" | "requestNumber" | "email" | "customerName" | "linkTokenHash">,
  kind: CustomerEmailKind,
  at: Date
): Promise<LinkOutcome> {
  const link = newLink(deps);
  const event = { actor: "ADMIN" as const, type: "LINK_ROTATED", detail: { emailed: deps.emailConfigured } };
  if (!deps.emailConfigured) {
    // No email exists to carry the link: the admin passes it on by hand.
    const set = await deps.store.setLinkToken(detail.id, detail.linkTokenHash, link.tokenHash, at, event);
    return { emailed: false, emailFailed: false, token: set ? link.token : null };
  }
  const sent = await deps.notifier.customer(kind, {
    requestNumber: detail.requestNumber,
    email: detail.email,
    customerName: detail.customerName,
    token: link.token,
  });
  if (!sent.sent) return { emailed: false, emailFailed: true, token: null };
  const set = await deps.store.setLinkToken(detail.id, detail.linkTokenHash, link.tokenHash, at, event);
  // Not stored (another send won meanwhile): the emailed link does not open, the earlier one does.
  return set ? { emailed: true, emailFailed: false, token: null } : { emailed: false, emailFailed: true, token: null };
}

const HELD = "This request is held for review. Release it first.";

/** "Send quote": the first quote, or a revised one. Emails a fresh link, then ends the old one. */
export async function sendQuote(deps: WorkflowDeps, requestId: string): Promise<SendResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (detail.heldAt) return refuse(HELD);
  if (detail.tier === "PERSONALIZED") return refuse(FIXED_PRICE);
  const { draft } = quoteView(detail);
  if (!draft) return refuse("Save a quote first.");
  const at = deps.now();
  let done: boolean;
  if (detail.status === "SUBMITTED") {
    if (!canTransition("SUBMITTED", "AWAITING_DEPOSIT", "ADMIN", { hasQuote: true })) return refuse(MOVED);
    done = await deps.store.moveStatus({
      requestId,
      from: "SUBMITTED",
      to: "AWAITING_DEPOSIT",
      at,
      sendQuoteId: draft.id,
      event: { actor: "ADMIN", type: "QUOTE_SENT", detail: { version: draft.version } },
    });
  } else if (QUOTE_EDITABLE.includes(detail.status)) {
    done = await deps.store.touchRequest(
      requestId,
      detail.status,
      { sendQuoteId: draft.id },
      at,
      { actor: "ADMIN", type: "REVISED_QUOTE_SENT", detail: { version: draft.version } }
    );
  } else {
    return refuse("A quote cannot be sent at this stage.");
  }
  if (!done) return refuse(MOVED);
  return { ok: true, ...(await deliverNewLink(deps, detail, "QUOTE_READY", at)) };
}

export type AdminResult = { ok: true } | Refusal;

/** Takes back a quote the customer has not answered. */
export async function withdrawQuote(deps: WorkflowDeps, requestId: string): Promise<AdminResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (detail.tier === "PERSONALIZED") return refuse(FIXED_PRICE);
  if (!quoteView(detail).pending) return refuse("There is no sent quote to withdraw.");
  const at = deps.now();
  const event = { actor: "ADMIN" as const, type: "QUOTE_WITHDRAWN" };
  let done: boolean;
  if (detail.status === "AWAITING_DEPOSIT") {
    const hasPayment = detail.paidDepositsMinor > 0n;
    if (!canTransition("AWAITING_DEPOSIT", "SUBMITTED", "ADMIN", { hasPaymentForStep: hasPayment })) {
      return refuse("A deposit was paid for this quote. It cannot be withdrawn.");
    }
    done = await deps.store.moveStatus({
      requestId,
      from: "AWAITING_DEPOSIT",
      to: "SUBMITTED",
      at,
      supersedeSentQuotes: true,
      event,
    });
  } else {
    done = await deps.store.touchRequest(requestId, detail.status, { supersedeSentQuotes: true }, at, event);
  }
  return done ? { ok: true } : refuse(MOVED);
}

/** A fresh link for the admin to send by hand. No email is involved: the old link stops working. */
export async function issueNewLink(deps: WorkflowDeps, requestId: string): Promise<SendResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (detail.heldAt) return refuse(HELD);
  const link = newLink(deps);
  const done = await deps.store.setLinkToken(requestId, detail.linkTokenHash, link.tokenHash, deps.now(), {
    actor: "ADMIN",
    type: "LINK_REISSUED",
  });
  return done ? { ok: true, emailed: false, emailFailed: false, token: link.token } : refuse(MOVED);
}

/**
 * Releases a request that was held for review: the customer is now written to with their
 * private link. If that email is refused the request stays held, so nothing is lost.
 */
export async function releaseHeldRequest(deps: WorkflowDeps, requestId: string): Promise<SendResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (!detail.heldAt) return refuse("This request is not held.");
  const at = deps.now();
  const outcome = await deliverNewLink(
    deps,
    detail,
    detail.tier === "PERSONALIZED" ? "PERSONALIZED_RECEIVED" : "REQUEST_RECEIVED",
    at
  );
  if (outcome.emailFailed || (!outcome.emailed && !outcome.token)) {
    return refuse("The email to the customer was refused, so the request is still held. Try again.");
  }
  const released = await deps.store.releaseHeld(requestId, at, { actor: "ADMIN", type: "HOLD_RELEASED" });
  return released ? { ok: true, ...outcome } : refuse(MOVED);
}

const SWAP_GRANTABLE: readonly DesignRequestStatus[] = [
  "AWAITING_DEPOSIT",
  "IN_DESIGN",
  "DESIGN_READY",
  "CHANGE_AWAITING_DEPOSIT",
];

/** Personalized: the admin allows one more photo change on top of the order's cap. Logged. */
export async function grantPhotoSwap(deps: WorkflowDeps, requestId: string): Promise<AdminResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (detail.tier !== "PERSONALIZED") return refuse("Only a Personalized order has photo changes.");
  if (!SWAP_GRANTABLE.includes(detail.status)) {
    return refuse("A photo change cannot be added at this stage.");
  }
  const done = await deps.store.grantExtraPhotoSwap(requestId, SWAP_GRANTABLE, deps.now(), {
    actor: "ADMIN",
    type: "PHOTO_SWAP_GRANTED",
    detail: { extraPhotoSwaps: detail.extraPhotoSwaps + 1 },
  });
  return done ? { ok: true } : refuse(MOVED);
}

// ── Admin: proofs ───────────────────────────────────────────

export type AddProofResult = { ok: true; version: number } | Refusal;

/** Uploads one proof image (front or back) to the working version. */
export async function addProofImage(
  deps: WorkflowDeps,
  requestId: string,
  bytes: Uint8Array,
  side: unknown
): Promise<AddProofResult> {
  if (side !== "front" && side !== "back") return refuse("Choose front or back.");
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (detail.status !== "IN_DESIGN") {
    return refuse(PROOF_NOT_IN_DESIGN);
  }
  if (side === "back" && detail.sides !== "double") {
    return refuse("This piece is single-sided: it has no back.");
  }
  const checked = checkUploadCandidate(bytes);
  if (!checked.ok) return refuse(checked.message);
  const stored = await deps.storeProof(bytes);
  if (!stored.ok) {
    return refuse(
      stored.reason === "invalid" ? "That image could not be read." : PROOF_STORAGE_DOWN
    );
  }
  let proof: Awaited<ReturnType<CustomOrderWorkflowStore["addProof"]>> = null;
  try {
    proof = await deps.store.addProof(
      requestId,
      ["IN_DESIGN"],
      {
        side: side as ProofSide,
        objectKey: stored.image.objectKey,
        mimeType: stored.image.mimeType,
        sha256: stored.image.sha256,
      },
      // The record of what was attached: the side and the stored file's content hash (also on the proof row).
      { actor: "ADMIN", type: "PROOF_ATTACHED", detail: { side, sha256: stored.image.sha256 } }
    );
  } finally {
    // Stored but not recorded: take the file back, or write it down for the clean-up.
    if (!proof) await removeOrTrack(deps, stored.image.objectKey);
  }
  if (!proof) return refuse(MOVED);
  // An earlier unsent image of the same side was replaced: its file goes too.
  if (proof.replacedObjectKey) await removeOrTrack(deps, proof.replacedObjectKey);
  return { ok: true, version: proof.version };
}

/** Deletes a stored file; when that fails, records it so the clean-up tries again. */
async function removeOrTrack(deps: Pick<WorkflowDeps, "files" | "store">, objectKey: string): Promise<void> {
  let gone = false;
  try {
    gone = await deps.files.remove(objectKey);
  } catch {
    gone = false;
  }
  if (!gone) await deps.store.trackOrphan(objectKey).catch(() => undefined);
}

/** Removes a proof image that was never sent, and its stored file. */
export async function discardProof(deps: WorkflowDeps, requestId: string, proofId: string): Promise<AdminResult> {
  const objectKey = await deps.store.removeUnsentProof(requestId, proofId, {
    actor: "ADMIN",
    type: "PROOF_DISCARDED",
  });
  if (!objectKey) return refuse("That design image was already sent, or no longer exists.");
  await removeOrTrack(deps, objectKey);
  return { ok: true };
}

/** "Send design": the working proof version goes to the customer with a fresh link. */
export async function sendDesign(deps: WorkflowDeps, requestId: string): Promise<SendResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  if (detail.status !== "IN_DESIGN") return refuse("A design can be sent only while the request is in design.");
  // One complete, consistent version: every side the piece has, all in the SAME version.
  const { unsent } = proofView(detail);
  const hasNewProof = unsent.some((p) => p.side === "front");
  if (!hasNewProof) return refuse("Attach the design image (front) first.");
  const needed = requiredSides(detail.sides);
  if (needed.some((side) => !unsent.some((p) => p.side === side))) {
    return refuse(
      "This piece is double-sided: attach the front and the back of this version before sending (APR-002)."
    );
  }
  if (unsent.length !== needed.length) return refuse(MOVED);
  if (!canTransition("IN_DESIGN", "DESIGN_READY", "ADMIN", { hasNewProof })) return refuse(MOVED);
  const version = unsent[0].version;
  const at = deps.now();
  const done = await deps.store.moveStatus({
    requestId,
    from: "IN_DESIGN",
    to: "DESIGN_READY",
    at,
    sendProofVersion: version,
    sendProofCount: needed.length,
    event: { actor: "ADMIN", type: "DESIGN_SENT", detail: { proofVersion: version } },
  });
  if (!done) return refuse(MOVED);
  return { ok: true, ...(await deliverNewLink(deps, detail, "DESIGN_READY", at)) };
}

// ── Admin: edit, notes, status ────────────────────────────────────────

const BRIEF_EDITABLE: readonly DesignRequestStatus[] = ["SUBMITTED", "AWAITING_DEPOSIT", "IN_DESIGN"];

export interface BriefInput {
  /** A catalog size id, or "other". */
  sizeChoice: string;
  otherWidth: string;
  otherHeight: string;
  otherUnit: string;
  sides: string;
  names: string;
  eventDate: string;
  verseText: string;
}

/** "Edit": size, sides, names, date and wording. Not after the design was sent. */
export async function updateBrief(deps: WorkflowDeps, requestId: string, input: BriefInput): Promise<AdminResult> {
  const current = await deps.store.getRequest(requestId);
  if (current?.tier === "PERSONALIZED") {
    return refuse("A Personalized request follows its template: the size and wording cannot be edited here.");
  }
  if (input.sides !== "single" && input.sides !== "double") return refuse("Choose single-sided or double-sided.");
  const names = oneLine(String(input.names ?? ""));
  const eventDate = oneLine(String(input.eventDate ?? ""));
  const verseText = manyLines(String(input.verseText ?? ""));
  if (names.length > NAMES_FIELD_MAX) return refuse(`Names can be at most ${NAMES_FIELD_MAX} characters.`);
  if (eventDate.length > EVENT_DATE_MAX) return refuse(`The date can be at most ${EVENT_DATE_MAX} characters.`);
  if (verseText.length > VERSE_MAX) return refuse(`The wording can be at most ${VERSE_MAX} characters.`);

  let catalogVariantId: string | null = null;
  let customWidthMm: number | null = null;
  let customHeightMm: number | null = null;
  if (input.sizeChoice === "other") {
    const unit: SizeUnit = input.otherUnit === "mm" ? "mm" : "in";
    const settings = await deps.store.getSettings();
    const checked = checkCustomSize(input.otherWidth, input.otherHeight, unit, settings);
    if (!checked.ok) return refuse(`${SIZE_PROBLEM_TEXT[checked.problem]} The limits are ${formatLimits(settings)}.`);
    customWidthMm = checked.size.widthMm;
    customHeightMm = checked.size.heightMm;
  } else {
    const option = await deps.findSizeOption(String(input.sizeChoice ?? ""));
    if (!option) return refuse("That size is not one of the offered sizes.");
    catalogVariantId = option.variantId;
  }
  const done = await deps.store.updateBrief(
    requestId,
    BRIEF_EDITABLE,
    {
      catalogVariantId,
      customWidthMm,
      customHeightMm,
      sides: input.sides,
      names: names || null,
      eventDate: eventDate || null,
      verseText: verseText || null,
    },
    { actor: "ADMIN", type: "BRIEF_EDITED", detail: { customSize: catalogVariantId === null } }
  );
  return done
    ? { ok: true }
    : refuse("The brief can be edited only before the design is sent. Reopen the request first.");
}

export async function saveInternalNotes(deps: WorkflowDeps, requestId: string, raw: unknown): Promise<AdminResult> {
  const notes = manyLines(typeof raw === "string" ? raw : "");
  if (notes.length > INTERNAL_NOTES_MAX) return refuse(`Notes can be at most ${INTERNAL_NOTES_MAX} characters.`);
  const done = await deps.store.saveInternalNotes(requestId, notes || null, {
    actor: "ADMIN",
    type: "NOTES_SAVED",
  });
  return done ? { ok: true } : refuse(NOT_FOUND);
}

function cleanReason(raw: unknown): string {
  return oneLine(typeof raw === "string" ? raw : "").slice(0, REASON_MAX);
}

/** Decline (rights or feasibility), cancel, or reopen an approved design. */
export async function adminMove(
  deps: WorkflowDeps,
  requestId: string,
  move: "decline" | "cancel" | "reopen",
  rawReason?: unknown
): Promise<AdminResult> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return refuse(NOT_FOUND);
  const at = deps.now();
  const reason = cleanReason(rawReason);
  if (move === "reopen") {
    if (!canTransition(detail.status, "IN_DESIGN", "ADMIN")) return refuse("Only an approved design can be reopened.");
    const done = await deps.store.moveStatus({
      requestId,
      from: detail.status,
      to: "IN_DESIGN",
      at,
      clearApproval: true,
      event: { actor: "ADMIN", type: "REOPENED" },
    });
    return done ? { ok: true } : refuse(MOVED);
  }
  const to: DesignRequestStatus = move === "decline" ? "DECLINED" : "CANCELLED";
  if (!reason) return refuse("Give a reason. The customer sees the reason for a declined request.");
  if (!canTransition(detail.status, to, "ADMIN", { hasReason: true })) {
    return refuse(
      move === "decline"
        ? "A request can be declined only before a quote is sent. Cancel it instead."
        : "This request can no longer be cancelled here."
    );
  }
  const done = await deps.store.moveStatus({
    requestId,
    from: detail.status,
    to,
    at,
    closeReason: reason,
    closing: { closedAt: at, linkExpiresAt: linkExpiryAfterClose(at) },
    supersedeSentQuotes: true,
    event: { actor: "ADMIN", type: move === "decline" ? "DECLINED" : "CANCELLED" },
  });
  return done ? { ok: true } : refuse(MOVED);
}

/** A stored photo, reference or proof of one request, for the signed-in admin. */
export async function adminFile(
  deps: Pick<WorkflowDeps, "store" | "files">,
  requestId: string,
  fileId: string
): Promise<{ bytes: Uint8Array; mimeType: string; name: string } | null> {
  const detail = await deps.store.getRequest(requestId);
  if (!detail) return null;
  const file = detail.files.find((f) => f.id === fileId && !f.deletedAt);
  const proof = file ? null : detail.proofs.find((p) => p.id === fileId && !p.deletedAt);
  const found = file
    ? { objectKey: file.objectKey, mimeType: file.mimeType, label: file.purpose.toLowerCase() }
    : proof
      ? { objectKey: proof.objectKey, mimeType: proof.mimeType, label: `design-v${proof.version}-${proof.side}` }
      : null;
  if (!found) return null;
  const bytes = await deps.files.read(found.objectKey);
  if (!bytes) return null;
  const extension = found.mimeType === "image/png" ? "png" : found.mimeType === "image/jpeg" ? "jpg" : "webp";
  // Built from the request number and fixed words only: never from anything a customer typed.
  return {
    bytes,
    mimeType: safeImageType(found.mimeType),
    name: `${detail.requestNumber}-${found.label}-${fileId.slice(0, 8)}.${extension}`,
  };
}

// ── Settings ─────────────────────────────────────────────

export type SaveSettingsResult = { ok: true } | { ok: false; messages: string[] };

export async function saveSettings(
  deps: Pick<WorkflowDeps, "store">,
  values: CustomOrderSettingsValues
): Promise<SaveSettingsResult> {
  const problems = settingsProblems(values);
  if (problems.length > 0) return { ok: false, messages: problems.map((p) => SETTINGS_PROBLEM_TEXT[p]) };
  await deps.store.saveSettings(values, {
    actor: "ADMIN",
    type: "SETTINGS_CHANGED",
    detail: { ...values },
  });
  return { ok: true };
}

// ── Unpaid requests: reminder at day 7, close at day 14 (founder answer 6) ───────────

export interface UnpaidSweepResult {
  closed: number;
  reminded: number;
  /** Reminders that were due but could not be emailed (email is not configured, or refused). */
  remindersSkipped: number;
  /**
   * Requests left alone because the customer cannot pay yet: deposits are active and paying is
   * not built. They wait on us, so they are neither reminded nor closed.
   */
  waitingOnUs: number;
}

export async function runUnpaidSweep(deps: WorkflowDeps): Promise<UnpaidSweepResult> {
  const settings = await deps.store.getSettings();
  const now = deps.now();
  const result: UnpaidSweepResult = { closed: 0, reminded: 0, remindersSkipped: 0, waitingOnUs: 0 };
  const rows = await deps.store.listAwaitingDeposit(200);
  if (blockedOnUnbuiltPayment(settings, deps.paymentsConfigured)) {
    result.waitingOnUs = rows.length;
    return result;
  }
  for (const row of rows) {
    const facts = {
      status: "AWAITING_DEPOSIT" as const,
      waitingSince: row.waitingSince,
      reminderSentAt: row.reminderSentAt,
    };
    if (unpaidCloseDue(facts, settings.unpaidCloseDays, now)) {
      if (!canTransition("AWAITING_DEPOSIT", "EXPIRED", "ADMIN", { pastUnpaidLimit: true })) continue;
      const done = await deps.store.moveStatus({
        requestId: row.id,
        from: "AWAITING_DEPOSIT",
        to: "EXPIRED",
        at: now,
        closeReason: `No reply within ${settings.unpaidCloseDays} days`,
        closing: { closedAt: now, linkExpiresAt: linkExpiryAfterClose(now) },
        supersedeSentQuotes: true,
        // Held meanwhile: it does not expire (the list already leaves held requests out).
        expectNotHeld: true,
        event: { actor: "ADMIN", type: "EXPIRED", detail: { days: settings.unpaidCloseDays } },
      });
      if (done) result.closed += 1;
      continue;
    }
    if (unpaidReminderDue(facts, settings.unpaidReminderDays, now)) {
      if (!deps.emailConfigured) {
        result.remindersSkipped += 1;
        continue;
      }
      // Send first: the reminder carries a fresh link, and the old one ends only once the
      // email was accepted. A refused email changes nothing and is tried again next time.
      const link = newLink(deps);
      // A Personalized order has a fixed price, not a quote: its reminder says "your order".
      const kind = row.tier === "PERSONALIZED" ? "PERSONALIZED_UNPAID_REMINDER" : "UNPAID_REMINDER";
      const sent = await deps.notifier.customer(kind, {
        requestNumber: row.requestNumber,
        email: row.email,
        customerName: row.customerName,
        token: link.token,
      });
      if (!sent.sent) {
        result.remindersSkipped += 1;
        continue;
      }
      const marked = await deps.store.markReminderSent(row.id, link.tokenHash, now, {
        actor: "SYSTEM",
        type: "UNPAID_REMINDER_SENT",
      });
      if (marked) result.reminded += 1;
    }
  }
  return result;
}

// ── Retention: deleting stored files (section 9) ─────────────────────────────

export interface FileDeletionResult {
  requests: number;
  files: number;
  orphans: number;
  /** Files the store refused to delete this time; they are tried again, after the others. */
  failed: number;
  /** Approved designs kept because the request is still inside its retention period. */
  kept: number;
  /** Requests and abandoned images still waiting after this batch. */
  remaining: number;
}

const emptyDeletion = (): FileDeletionResult => ({ requests: 0, files: 0, orphans: 0, failed: 0, kept: 0, remaining: 0 });

async function removeQuietly(deps: Pick<WorkflowDeps, "files">, objectKey: string): Promise<boolean> {
  try {
    return await deps.files.remove(objectKey);
  } catch {
    return false;
  }
}

async function deleteStoredFiles(
  deps: Pick<WorkflowDeps, "store" | "files" | "now">,
  row: ClosedRequestFiles,
  result: FileDeletionResult
): Promise<void> {
  // The design the customer approved is the record of what was agreed. It is kept until the
  // retention date has passed, even when the admin deletes this request's files by hand.
  const keepApproved = !isPastRetention(row.status, row.closedAt, deps.now());
  const fileIds: string[] = [];
  const proofIds: string[] = [];
  let failed = 0;
  for (const file of row.files) {
    if (await removeQuietly(deps, file.objectKey)) fileIds.push(file.id);
    else failed += 1;
  }
  for (const proof of row.proofs) {
    if (keepApproved && row.approvedProofId !== null && proof.id === row.approvedProofId) {
      result.kept += 1;
      continue;
    }
    if (await removeQuietly(deps, proof.objectKey)) proofIds.push(proof.id);
    else failed += 1;
  }
  result.failed += failed;
  // A request whose files would not go moves behind the others, so it cannot block the queue.
  if (failed > 0) await deps.store.noteRequestDeleteFailed(row.requestId);
  if (fileIds.length + proofIds.length === 0) return;
  await deps.store.markFilesDeleted(row.requestId, fileIds, proofIds, deps.now(), {
    actor: "ADMIN",
    type: "FILES_DELETED",
    detail: { files: fileIds.length, proofs: proofIds.length },
  });
  result.requests += 1;
  result.files += fileIds.length + proofIds.length;
}

/**
 * Deletes images uploaded with a form that was never sent, and stored objects recorded as
 * having no row. Small and bounded, so it can run by itself after an upload and when the
 * admin opens the queue. Never throws.
 */
export async function sweepOrphanUploads(
  deps: Pick<WorkflowDeps, "store" | "files" | "now">,
  batch = OPPORTUNISTIC_BATCH
): Promise<{ deleted: number; failed: number }> {
  try {
    const now = deps.now();
    const orphans = await deps.store.listUnclaimedUploads(
      new Date(now.getTime() - ORPHAN_UPLOAD_HOURS * HOUR_MS),
      batch
    );
    const gone: string[] = [];
    const stuck: string[] = [];
    for (const orphan of orphans) {
      // A reservation that never got a file has nothing in storage to delete.
      if (orphan.objectKey.startsWith(PENDING_OBJECT_PREFIX) || (await removeQuietly(deps, orphan.objectKey))) {
        gone.push(orphan.id);
      } else {
        stuck.push(orphan.id);
      }
    }
    if (stuck.length > 0) await deps.store.noteUploadDeleteFailed(stuck);
    return { deleted: await deps.store.markUploadsDeleted(gone, now), failed: stuck.length };
  } catch {
    return { deleted: 0, failed: 0 };
  }
}

/**
 * "Delete expired files": one batch per press, and how much is still waiting. Files of
 * requests past their retention date, and images uploaded with a form that was never sent.
 * Rows for quotes, payments and events stay.
 */
export async function deleteExpiredFiles(
  deps: Pick<WorkflowDeps, "store" | "files" | "now">,
  batch = RETENTION_BATCH
): Promise<FileDeletionResult> {
  const now = deps.now();
  const result = emptyDeletion();
  const withoutOrder: DesignRequestStatus[] = ["CANCELLED", "DECLINED", "EXPIRED"];
  const withoutOrderBefore = new Date(now.getTime() - RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER * DAY_MS);
  const deliveredBefore = new Date(now.getTime() - RETENTION_DAYS_AFTER_DELIVERED * DAY_MS);
  const orphansBefore = new Date(now.getTime() - ORPHAN_UPLOAD_HOURS * HOUR_MS);
  const rows = [
    ...(await deps.store.listClosedRequestsWithFiles(withoutOrder, withoutOrderBefore, batch)),
    ...(await deps.store.listClosedRequestsWithFiles(["DELIVERED"], deliveredBefore, batch)),
  ];
  for (const row of rows) {
    // The rule decides, not the query: a row that is not past retention is left alone.
    if (!isPastRetention(row.status, row.closedAt, now)) continue;
    await deleteStoredFiles(deps, row, result);
  }
  const swept = await sweepOrphanUploads(deps, batch);
  result.orphans = swept.deleted;
  result.failed += swept.failed;
  result.remaining =
    (await deps.store.countClosedRequestsWithFiles(withoutOrder, withoutOrderBefore)) +
    (await deps.store.countClosedRequestsWithFiles(["DELIVERED"], deliveredBefore)) +
    (await deps.store.countUnclaimedUploads(orphansBefore));
  return result;
}

/** "Delete this request's files now": only once the request is closed. */
export async function deleteRequestFilesNow(
  deps: Pick<WorkflowDeps, "store" | "files" | "now">,
  requestId: string
): Promise<{ ok: true; result: FileDeletionResult } | Refusal> {
  const row = await deps.store.getRequestFiles(requestId);
  if (!row) return refuse(NOT_FOUND);
  if (!isClosedStatus(row.status)) {
    return refuse("Files can be deleted once the request is closed. Cancel the request first.");
  }
  const result = emptyDeletion();
  await deleteStoredFiles(deps, row, result);
  return { ok: true, result };
}
