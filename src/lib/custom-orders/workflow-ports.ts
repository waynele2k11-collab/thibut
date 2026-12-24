/**
 * Ports for the part of custom orders that comes after the form: the admin queue, quotes,
 * proofs, the customer's private link, settings and retention (docs/CUSTOM_ORDER_PLAN.md,
 * sections 5 to 7 and 9). The use cases in workflow.ts depend on these interfaces only, so
 * tests run them against tests/helpers/custom-order-workflow-fakes.ts and the database code
 * stays in workflow-store.ts.
 */
import type { NewRequestFile } from "./ports";
import type { QuoteLine } from "./quote";
import type { CustomOrderSettingsValues } from "./settings";
import type { DesignRequestStatus, RequestTier } from "./status";

export type QuoteStatus = "DRAFT" | "SENT" | "ACCEPTED" | "SUPERSEDED";
export type ProofSide = "front" | "back";

export interface RequestSummary {
  id: string;
  requestNumber: string;
  tier: RequestTier;
  status: DesignRequestStatus;
  customerName: string | null;
  email: string;
  /** The catalog size's name, or null for a custom size. */
  sizeLabel: string | null;
  customWidthMm: number | null;
  customHeightMm: number | null;
  createdAt: Date;
  /** Set while the request is held for review: the customer has not been sent a link yet. */
  heldAt: Date | null;
}

export interface RequestFileRow {
  id: string;
  purpose: "PHOTO" | "REFERENCE";
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  deletedAt: Date | null;
  /** Personalized: set when the customer sent a different photo in place of this one. */
  replacedAt?: Date | null;
  createdAt?: Date;
}

export interface RequestReferenceRow {
  kind: "CATALOG_DESIGN" | "UPLOAD";
  position: number;
  design: { slug: string; title: string } | null;
  fileId: string | null;
}

export interface QuoteRow {
  id: string;
  version: number;
  lines: QuoteLine[];
  totalMinor: bigint;
  status: QuoteStatus;
  sentAt: Date | null;
  acceptedAt: Date | null;
}

export interface ProofRow {
  id: string;
  version: number;
  side: ProofSide;
  objectKey: string;
  mimeType: string;
  sha256: string;
  sentAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface ChangeRow {
  id: string;
  proofId: string;
  comment: string;
  status: string;
  createdAt: Date;
  /** Personalized photo swap: whether it used one of the order's free swaps. */
  free?: boolean;
  /** Personalized photo swap: the first of the replacement photos. */
  newPhotoId?: string | null;
}

export interface EventRow {
  actor: string;
  type: string;
  detail: Record<string, unknown> | null;
  createdAt: Date;
}

export interface RequestDetail extends RequestSummary {
  phone: string | null;
  division: string;
  occasion: string | null;
  catalogVariantId: string | null;
  sides: "single" | "double";
  names: string | null;
  eventDate: string | null;
  verseText: string | null;
  language: string;
  notes: string | null;
  internalNotes: string | null;
  closeReason: string | null;
  linkTokenHash: string;
  linkExpiresAt: Date | null;
  acceptedQuoteId: string | null;
  approvedProofId: string | null;
  approvedAt: Date | null;
  /** Linked production Order once the final balance is paid (Wave 4b / TB-M05b). */
  orderId?: string | null;
  orderNumber?: string | null;
  reminderSentAt: Date | null;
  closedAt: Date | null;
  /** The brief was edited after a quote was sent or accepted: the price may no longer fit. */
  quoteNeedsReview: boolean;
  /** The double-sided multiplier of the request's product, in basis points (16000 = 1.6x). */
  doubleSidedMultiplierBps: number | null;
  /** The catalog price of the chosen size, when a catalog size was chosen. */
  catalogBaseMinor: bigint | null;
  /** Deposits already paid. Always zero until payments exist (Phase 1b). */
  paidDepositsMinor: bigint;
  /** Personalized: free photo swaps already used on this order. */
  freeSwapsUsed: number;
  /** The terms written on the request when it was sent (null on older requests). */
  depositPercentAtSubmit: number | null;
  freePhotoSwapsAtSubmit: number | null;
  maxPhotoSwapsAtSubmit: number | null;
  /** Personalized: photo changes the admin granted on top of the cap. */
  extraPhotoSwaps: number;
  /** Personalized: the template the request was made from, and its design. */
  template: { id: string; designId: string; designSlug: string; designTitle: string } | null;
  files: RequestFileRow[];
  references: RequestReferenceRow[];
  quotes: QuoteRow[];
  proofs: ProofRow[];
  changes: ChangeRow[];
  events: EventRow[];
}

/** Written with every change. Counts, ids and choices only: no customer text, no token. */
export interface NewEvent {
  actor: "ADMIN" | "CUSTOMER" | "SYSTEM";
  type: string;
  detail?: Record<string, string | number | boolean | null>;
}

export interface BriefPatch {
  catalogVariantId: string | null;
  customWidthMm: number | null;
  customHeightMm: number | null;
  sides: "single" | "double";
  names: string | null;
  eventDate: string | null;
  verseText: string | null;
}

/** A status move. `from` is repeated inside the write, so only one of two attempts wins. */
export interface StatusMove {
  requestId: string;
  from: DesignRequestStatus;
  to: DesignRequestStatus;
  at: Date;
  event: NewEvent;
  /** Replaces the link hash, ending the old link. */
  newTokenHash?: string;
  closeReason?: string | null;
  /** Set when the request closes: closedAt and the link's end. */
  closing?: { closedAt: Date; linkExpiresAt: Date };
  /** Quote to mark SENT (earlier SENT quotes become SUPERSEDED). */
  sendQuoteId?: string;
  /** Quote to mark ACCEPTED and record on the request (the earlier accepted one is superseded). */
  acceptQuoteId?: string;
  /** Marks SENT quotes of this request SUPERSEDED (withdraw). */
  supersedeSentQuotes?: boolean;
  /** Proof version to mark sent; open changes become DONE. */
  sendProofVersion?: number;
  /** With `sendProofVersion`: exactly this many unsent images must be in that version. */
  sendProofCount?: number;
  /**
   * A customer's write: the request must still carry this link hash, so a decision made with
   * a link that was replaced meanwhile is not recorded.
   */
  expectTokenHash?: string;
  /**
   * The request must not be held for review. Set on every customer write and on the unpaid
   * close: a held request is not answered, changed or expired (review PT-H1).
   */
  expectNotHeld?: boolean;
  /** A customer's write: this proof (and its canonical sha256 fingerprint) must still be the newest one sent. */
  expectLatestSentProof?: { id: string; version: number; fingerprint?: string };
  /** A customer's approval: no quote may be waiting for an answer. */
  expectNoSentQuote?: boolean;
  /** Records the approval (APR-004). */
  approval?: { proofId: string; byEmail: string };
  /** Clears a recorded approval (APR-006). */
  clearApproval?: boolean;
  /** A change request written with the move. */
  change?: { proofId: string; comment: string };
  /**
   * Personalized: the customer sends a different photo. In the same write the earlier photos
   * are marked as replaced, the new ones are added and their upload records claimed, the
   * change is recorded, and (when `free`) one free swap is used. The write happens only
   * while the order still shows `expectFreeSwapsUsed`, so two swaps sent together cannot
   * both be free.
   */
  photoSwap?: {
    proofId: string;
    comment: string;
    free: boolean;
    expectFreeSwapsUsed: number;
    files: NewRequestFile[];
  };
}

export interface ClosedRequestFiles {
  requestId: string;
  status: DesignRequestStatus;
  closedAt: Date | null;
  /** The proof the customer approved, if any: kept until the retention date. */
  approvedProofId: string | null;
  files: Array<{ id: string; objectKey: string }>;
  proofs: Array<{ id: string; objectKey: string }>;
}

export interface AwaitingDepositRow {
  id: string;
  requestNumber: string;
  tier: RequestTier;
  email: string;
  customerName: string | null;
  /** When the current quote was sent. */
  waitingSince: Date | null;
  reminderSentAt: Date | null;
}

export interface CustomOrderWorkflowStore {
  getSettings(): Promise<CustomOrderSettingsValues>;
  /** Saves the single settings row and writes one event (no request attached). */
  saveSettings(values: CustomOrderSettingsValues, event: NewEvent): Promise<void>;

  listRequests(filter: {
    status: DesignRequestStatus | null;
    /** Absent or null: both tiers. */
    tier?: RequestTier | null;
    page: number;
    pageSize: number;
  }): Promise<{ rows: RequestSummary[]; total: number }>;
  getRequest(id: string): Promise<RequestDetail | null>;
  /** Looked up by the SHA-256 hash of the link token. */
  findRequestByTokenHash(tokenHash: string): Promise<RequestDetail | null>;

  /** Only while the request is in one of `allowed`. False when it was not (nothing written). */
  updateBrief(
    requestId: string,
    allowed: readonly DesignRequestStatus[],
    patch: BriefPatch,
    event: NewEvent
  ): Promise<boolean>;
  saveInternalNotes(requestId: string, notes: string | null, event: NewEvent): Promise<boolean>;

  /**
   * Writes the working quote: updates the newest version while it is still a DRAFT, otherwise
   * adds the next version. A sent quote is never rewritten.
   */
  saveDraftQuote(
    requestId: string,
    allowed: readonly DesignRequestStatus[],
    lines: QuoteLine[],
    totalMinor: bigint,
    event: NewEvent
  ): Promise<{ id: string; version: number } | null>;

  /** One atomic step. False when the request was no longer in `move.from`. */
  moveStatus(move: StatusMove): Promise<boolean>;
  /**
   * The same extras as a move (send or accept a quote, new link) without a status change.
   * Still checks the request is in `expected`. False when it was not.
   */
  touchRequest(
    requestId: string,
    expected: DesignRequestStatus,
    extras: Pick<
      StatusMove,
      | "newTokenHash"
      | "sendQuoteId"
      | "acceptQuoteId"
      | "supersedeSentQuotes"
      | "expectTokenHash"
      | "expectNotHeld"
    >,
    at: Date,
    event: NewEvent
  ): Promise<boolean>;
  /**
   * Replaces the link hash, but only while the request still carries `expectHash`. Used after
   * an email carrying the new link was accepted for delivery. False when it did not match.
   */
  setLinkToken(requestId: string, expectHash: string, newHash: string, at: Date, event: NewEvent): Promise<boolean>;
  /**
   * Ends the hold on a request held for review. False when it was not held. The unpaid clock
   * starts now: a price already recorded as sent (Personalized) is re-dated to `at`, and any
   * reminder mark is cleared.
   */
  releaseHeld(requestId: string, at: Date, event: NewEvent): Promise<boolean>;
  countHeld(): Promise<number>;
  /**
   * Personalized: one more photo change on top of the order's cap. Only while the request is
   * in one of `allowed`. False when it was not (nothing written).
   */
  grantExtraPhotoSwap(
    requestId: string,
    allowed: readonly DesignRequestStatus[],
    at: Date,
    event: NewEvent
  ): Promise<boolean>;

  /**
   * Adds a proof image, placed by `planProofUpload` (proof-plan.ts): it joins the working
   * version, replacing an unsent image of the same side, or starts the next version. Only
   * while the request is in `allowed`: null when it was not (nothing written).
   */
  addProof(
    requestId: string,
    allowed: readonly DesignRequestStatus[],
    proof: { side: ProofSide; objectKey: string; mimeType: string; sha256: string },
    event: NewEvent
  ): Promise<{ id: string; version: number; replacedObjectKey: string | null } | null>;
  /** Removes a proof that was never sent. Returns its storage address, or null. */
  removeUnsentProof(requestId: string, proofId: string, event: NewEvent): Promise<string | null>;

  /** Requests in `statuses`, closed before `closedBefore`, that still hold stored files. */
  listClosedRequestsWithFiles(
    statuses: readonly DesignRequestStatus[],
    closedBefore: Date,
    limit: number
  ): Promise<ClosedRequestFiles[]>;
  countClosedRequestsWithFiles(statuses: readonly DesignRequestStatus[], closedBefore: Date): Promise<number>;
  /** Counts a failed delete, so this request moves behind the others next time. */
  noteRequestDeleteFailed(requestId: string): Promise<void>;
  /** The stored files of one request, whatever its age. */
  getRequestFiles(requestId: string): Promise<ClosedRequestFiles | null>;
  markFilesDeleted(
    requestId: string,
    fileIds: readonly string[],
    proofIds: readonly string[],
    at: Date,
    event: NewEvent
  ): Promise<void>;

  /** Requests waiting for the customer's answer. Never one that is held for review. */
  listAwaitingDeposit(limit: number): Promise<AwaitingDepositRow[]>;
  /** Marks the reminder as sent and replaces the link hash. False when no longer waiting, or held. */
  markReminderSent(requestId: string, newTokenHash: string, at: Date, event: NewEvent): Promise<boolean>;

  /** From part 1: images uploaded with a form that was never sent. Fewest failed deletes first. */
  listUnclaimedUploads(before: Date, limit: number): Promise<Array<{ id: string; objectKey: string }>>;
  countUnclaimedUploads(before: Date): Promise<number>;
  markUploadsDeleted(ids: readonly string[], at: Date): Promise<number>;
  noteUploadDeleteFailed(ids: readonly string[]): Promise<void>;
  /** Records a stored object that no row points at, so the clean-up deletes it. */
  trackOrphan(objectKey: string): Promise<void>;
}

/** Reading and deleting private stored files. Never returns a public address. */
export interface PrivateFileStore {
  read(objectKey: string): Promise<Uint8Array | null>;
  /** True when the file is gone (deleted now, or already absent). */
  remove(objectKey: string): Promise<boolean>;
}

export type CustomerEmailKind =
  | "REQUEST_RECEIVED"
  | "QUOTE_READY"
  | "DESIGN_READY"
  | "CHANGE_RECEIVED"
  | "UNPAID_REMINDER"
  | "PERSONALIZED_UNPAID_REMINDER"
  | "PERSONALIZED_RECEIVED"
  | "PHOTO_SWAP_RECEIVED";
export type FounderEmailKind =
  | "CHANGE_REQUESTED"
  | "DESIGN_APPROVED"
  | "QUOTE_ACCEPTED"
  | "PHOTO_SWAP_REQUESTED"
  | "BALANCE_PAID"
  | "LATE_PAYMENT_REVIEW";

export interface CustomerNotice {
  requestNumber: string;
  email: string;
  customerName: string | null;
  /** The private link token: goes into the email and nowhere else. */
  token: string;
  /**
   * The request's language (the wording its customer ticked), when the caller knows it. Absent: the notifier
   * looks it up by the request number (request-locale-store.ts), and English if none is stored.
   */
  siteLocale?: "en" | "vi";
}

export interface WorkflowNotifier {
  /** Must never throw. `sent` is false when email is not configured or the send failed. */
  customer(kind: CustomerEmailKind, notice: CustomerNotice): Promise<{ sent: boolean }>;
  /** To the founder's address, when one is set. Carries the request number only. */
  founder(kind: FounderEmailKind, requestNumber: string): Promise<{ sent: boolean }>;
}
