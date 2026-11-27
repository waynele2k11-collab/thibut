/**
 * What the custom order use cases need from the outside world: the database, private file
 * storage and email. The use cases depend on these interfaces only, so tests run them against
 * in-memory fakes (tests/helpers/custom-order-fakes.ts) and the database code stays in one
 * file (request-store.ts).
 */
import type { CustomOrderSettingsValues } from "./settings";
import type { DesignRequestStatus, RequestTier } from "./status";
import type { UploadPurpose } from "./upload-rules";

export interface CustomSizeOption {
  variantId: string;
  /** "Small", "Medium"… as the catalog names it. */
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
  files: NewRequestFile[];
  references: NewRequestReference[];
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
  /** Requests for this email that are still open (before the balance is paid). */
  countOpenRequestsForEmail(email: string): Promise<number>;
  /**
   * One atomic write: the request, its files, its references and its first event; the files'
   * upload records are marked as claimed in the same transaction.
   */
  createRequest(record: NewRequestRecord): Promise<CreateRequestResult>;
  /** How many images this upload session has stored so far. */
  countSessionUploads(sessionId: string): Promise<number>;
  /** Written as soon as an image is stored, so an abandoned form's images can be found later. */
  recordPendingUpload(upload: PendingUpload): Promise<void>;
  /** Uploads no request claimed, created before `before`, not yet deleted. Oldest first. */
  listUnclaimedUploads(before: Date, limit: number): Promise<UnclaimedUpload[]>;
  /** Marks upload records as deleted once their stored files are gone. */
  markUploadsDeleted(ids: readonly string[], at: Date): Promise<number>;
}

export interface PendingUpload {
  sessionId: string;
  objectKey: string;
  purpose: UploadPurpose;
  sizeBytes: number;
  createdAt: Date;
}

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
  /** The private link token: goes into the customer's email and nowhere else. */
  token: string;
  notifyFounder: boolean;
}

export interface CustomOrderNotifier {
  /**
   * Tells the customer (with the link) and, when asked, the founder. Returns whether the
   * customer's email was actually handed to the mail service. Must never throw.
   */
  requestReceived(notice: RequestReceivedNotice): Promise<{ emailedCustomer: boolean }>;
}
