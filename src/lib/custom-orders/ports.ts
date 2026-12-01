/**
 * What the custom order use cases need from the outside world: the database, private file
 * storage and email. The use cases depend on these interfaces only, so tests run them against
 * in-memory fakes (tests/helpers/custom-order-fakes.ts) and the database code stays in one
 * file (request-store.ts).
 */
import type { QuoteLine } from "./quote";
import type { CustomOrderSettingsValues } from "./settings";
import type { DesignRequestStatus, RequestTier } from "./status";
import type { UploadPurpose } from "./upload-rules";

export interface CustomSizeOption {
  variantId: string;
  /**
   * The catalog's name for the size with its real dimensions when they are stored:
   * "Small · 4 × 4 in (10 × 10 cm)", or just "Small".
   */
  label: string;
}

export interface PublicDesignRef {
  id: string;
  slug: string;
  title: string;
  imageUrl: string;
}

export interface NewRequestFile {
  /** Chosen by the use case so references can point at the file inside one write. */
  id: string;
  purpose: UploadPurpose;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface NewRequestReference {
  kind: "CATALOG_DESIGN" | "UPLOAD";
  designId: string | null;
  fileId: string | null;
  position: number;
}

export interface NewRequestRecord {
  requestNumber: string;
  tier: RequestTier;
  status: DesignRequestStatus;
  customerName: string;
  email: string;
  phone: string | null;
  division: string;
  occasion: string | null;
  catalogVariantId: string | null;
  customWidthMm: number | null;
  customHeightMm: number | null;
  sides: "single" | "double";
  names: string | null;
  eventDate: string | null;
  verseId: string | null;
  verseText: string | null;
  language: "en" | "vi" | "both";
  notes: string | null;
  consentAt: Date;
  /** The time of the write, used to mark the upload records as claimed. */
  createdAt: Date;
  linkTokenHash: string;
  /** A keyed hash of the sender's network address, or null when none could be made. */
  clientHash: string | null;
  /** Set when the request is held for review (site-wide volume was above the threshold). */
  heldAt: Date | null;
  files: NewRequestFile[];
  references: NewRequestReference[];
  /** Personalized only: the template the request is made from. */
  templateId?: string | null;
  /**
   * The deposit percentage and photo-change rules in force when the request is sent, written
   * on the request so later changes to the settings do not alter it.
   */
  terms?: {
    depositPercentAtSubmit: number;
    freePhotoSwapsAtSubmit: number;
    maxPhotoSwapsAtSubmit: number;
  } | null;
  /**
   * Personalized only: the fixed price, written in the same write as version 1 of the
   * request's price and already marked as sent. A Personalized request has no quote step.
   */
  fixedPrice?: { lines: QuoteLine[]; totalMinor: bigint } | null;
  /** Written with the request. Holds counts and choices only: no customer text, no token. */
  event: { actor: "CUSTOMER"; type: string; detail: Record<string, string | number | boolean | null> };
}

export type CreateRequestResult =
  | { ok: true; id: string }
  /** The random request number or link hash collided with an existing row: try again. */
  | { ok: false; reason: "duplicate" }
  /** One of the images already belongs to another request (an upload ticket sent twice). */
  | { ok: false; reason: "file-reused" };

export interface CustomRequestStore {
  /** The settings row, or the defaults when it has not been created yet. Never writes. */
  getSettings(): Promise<CustomOrderSettingsValues>;
  /** Sizes the form offers as quick picks: active sizes of the in-house keepsake product. */
  listCustomSizeOptions(): Promise<CustomSizeOption[]>;
  /** The same set, looked up by id. Null when the id is not one of the offered sizes. */
  findCustomSizeOption(variantId: string): Promise<CustomSizeOption | null>;
  /** Published, public catalog designs with an image, in the order asked for. */
  findPublicDesignsBySlugs(slugs: readonly string[]): Promise<PublicDesignRef[]>;
  /** Designs offered in the form's reference picker, newest first. */
  listReferenceDesigns(limit: number): Promise<PublicDesignRef[]>;
  /** Requests created for this email since `since`. */
  countRecentRequestsForEmail(email: string, since: Date): Promise<number>;
  /** Requests created since `since`, by anyone. */
  countRequestsSince(since: Date): Promise<number>;
  /** Requests created since `since` from one network address (by its keyed hash). */
  countRequestsForClientSince(clientHash: string, since: Date): Promise<number>;
  /**
   * One atomic write: the request, its files, its references and its first event; the files'
   * upload records are marked as claimed in the same transaction.
   */
  createRequest(record: NewRequestRecord): Promise<CreateRequestResult>;
  /**
   * Remembers a request's language: the wording its customer ticked (migration 0012). Its own
   * write, after the request is saved, and it must never throw: where the table does not
   * exist yet the request simply has no remembered language, which reads as English.
   * Optional so a store written before it still satisfies this interface.
   */
  saveSiteLocale?(requestId: string, locale: "en" | "vi"): Promise<void>;
  /**
   * Step 1 of an upload: a record is written BEFORE anything is counted or stored, so that
   * parallel uploads all see each other when the caps are checked (count after write).
   * Returns the record's id.
   */
  reserveUpload(upload: PendingUpload): Promise<string>;
  /** Step 2: what has been used, this reservation included. */
  uploadUsage(query: UploadUsageQuery): Promise<UploadUsage>;
  /** Step 3 when the image was stored: the record gets the real storage address and size. */
  completeUpload(id: string, stored: { objectKey: string; sizeBytes: number }): Promise<boolean>;
  /** Step 3 when the upload was refused or failed: the record is removed and counts for nothing. */
  discardUpload(id: string): Promise<void>;
  /**
   * Records a stored object that no row points at (a write failed after the file was stored),
   * so the clean-up finds and deletes it. Never counts toward a cap.
   */
  trackOrphan(objectKey: string): Promise<void>;
  /** Images and megabytes accepted since `since`, for the admin's notice. */
  uploadTotalsSince(since: Date): Promise<{ count: number; bytes: number }>;
  /** Uploads no request claimed, created before `before`, not yet deleted. Oldest first. */
  listUnclaimedUploads(before: Date, limit: number): Promise<UnclaimedUpload[]>;
  /** How many such uploads there are (for the "remaining" count). */
  countUnclaimedUploads(before: Date): Promise<number>;
  /** Marks upload records as deleted once their stored files are gone. */
  markUploadsDeleted(ids: readonly string[], at: Date): Promise<number>;
  /** Counts a failed delete, so the same records do not block the head of the queue. */
  noteUploadDeleteFailed(ids: readonly string[]): Promise<void>;
}

export interface UploadUsageQuery {
  sessionId: string;
  purpose: UploadPurpose;
  clientHash: string | null;
  /** Start of the 24-hour window for the site-wide caps. */
  daySince: Date;
  /** Start of the one-hour window for the per-address cap. */
  hourSince: Date;
}

export interface UploadUsage {
  /** Site-wide, in the day window. */
  dayCount: number;
  dayBytes: number;
  /** This visit to the form, all purposes. */
  sessionCount: number;
  /** This visit to the form, this purpose. */
  sessionPurposeCount: number;
  /** Different form visits that uploaded from this address in the hour window. */
  addressSessions: number;
}

export interface PendingUpload {
  sessionId: string;
  purpose: UploadPurpose;
  /** The size of what was sent; replaced by the stored size when the upload completes. */
  sizeBytes: number;
  clientHash: string | null;
  createdAt: Date;
}

/** A reserved upload that has no stored file yet carries this in place of a storage address. */
export const PENDING_OBJECT_PREFIX = "pending:";

export interface UnclaimedUpload {
  id: string;
  objectKey: string;
  createdAt: Date;
}

export interface StoredImage {
  objectKey: string;
  mimeType: "image/png" | "image/webp";
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export type StoreImageResult =
  | { ok: true; image: StoredImage }
  /** `unavailable`: storage is not configured or is down. `invalid`: the pixels did not decode. */
  | { ok: false; reason: "unavailable" | "invalid"; message: string };

export interface PrivateImageStorage {
  /** False when no private storage is configured for this deployment. */
  isConfigured(): boolean;
  /** Decodes, re-encodes (dropping metadata) and stores privately under a random name. */
  storeImage(bytes: Uint8Array, purpose: UploadPurpose): Promise<StoreImageResult>;
}

export interface RequestReceivedNotice {
  requestNumber: string;
  email: string;
  customerName: string;
  /**
   * The private link token: goes into the customer's email and nowhere else. Null for a
   * request held for review: the customer is not emailed until the admin releases it.
   */
  token: string | null;
  notifyFounder: boolean;
  /** Chooses the wording of the customer's email. Absent means a custom request. */
  tier?: RequestTier;
  /**
   * The request's language: the wording the customer ticked on the form. The email follows
   * it once the "request" section is released (src/i18n/release.ts). Absent: English.
   */
  siteLocale?: "en" | "vi";
}

export interface CustomOrderNotifier {
  /**
   * Tells the customer (with the link) and, when asked, the founder. Returns whether the
   * customer's email was actually handed to the mail service. Must never throw.
   */
  requestReceived(notice: RequestReceivedNotice): Promise<{ emailedCustomer: boolean }>;
}
