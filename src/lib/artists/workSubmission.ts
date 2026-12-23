/**
 * Artist self-serve work submissions and admin moderation queue (Wave 1 / Phase 2 Stage B of
 * docs/PHASE2_PLAN.md and TB-MIGRATION-PLAN-2026-12). Pure: no database, no framework, no AI.
 *
 * Rules enforced here:
 *  - An invited artist owns and edits only their own DRAFT or CHANGES_REQUESTED submissions.
 *  - Originals and proof pictures are stored strictly in private folders with server-made
 *    names; nothing is ever overwritten on an already-published Design (INV-001).
 *  - Single-request uploads are capped at 4 MB (matching Vercel's 4.5 MB payload limit) and
 *    sniffed by leading bytes via `sniffUpload` (JPEG, PNG, WebP only).
 *  - Submitting requires: valid title, at least one visible art style, an uploaded artwork
 *    file, an uploaded hand-made proof picture, the versioned hand-made/non-exclusive
 *    declaration ticked, and no active confirmation withdrawal by the administrator.
 *  - Admin decisions (Approve, Request Changes, Decline) check both `status === "SUBMITTED"`
 *    and the exact reviewed version hash (`workSubmissionVersion`) + optimistic `revision`
 *    lock inside the store transaction. Publishing a Design to PUBLIC happens ONLY inside
 *    `markApproved`'s atomic transaction once the lock succeeds (W1-H1).
 *  - Unapproved withdrawn or declined submissions clean up their private files (W1-M5).
 *  - An artist can withdraw an already-approved work at any time, pausing/hiding the linked
 *    Design in the same transaction without touching past orders.
 *  - Nothing here ever sends artwork or proof files to an AI service.
 */
import crypto from "node:crypto";
import { sniffUpload } from "../custom-orders/upload-rules";
import { objectKeyInFolder } from "../catalog/catalogImages";
import { plainLine, plainParagraph } from "./artist";
import { ART_LIST_CHOICE_MAX, isArtListId, tickedArtListIds } from "./artLists";
import type { StudioLocale } from "./studio";

export const WORK_SUBMISSION_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "CHANGES_REQUESTED",
  "APPROVED",
  "DECLINED",
  "WITHDRAWN",
] as const;
export type WorkSubmissionStatus = (typeof WORK_SUBMISSION_STATUSES)[number];

export const WORK_EVENT_KINDS = [
  "CREATED",
  "UPDATED",
  "ARTWORK_UPLOADED",
  "PROOF_UPLOADED",
  "SUBMITTED",
  "CHANGES_REQUESTED",
  "APPROVED",
  "DECLINED",
  "WITHDRAWN",
] as const;
export type WorkEventKind = (typeof WORK_EVENT_KINDS)[number];

export type WorkFileKind = "artwork" | "proof";

/** Private folders for artist work submissions. Never read or removed outside these folders. */
export const WORK_ARTWORK_FOLDER = "artist-work-originals";
export const WORK_PROOF_FOLDER = "artist-work-proofs";

export const WORK_TITLE_MIN = 3;
export const WORK_TITLE_MAX = 140;
export const WORK_DESCRIPTION_MAX = 1000;
export const WORK_NOTE_MAX = 1000;

/**
 * Single-request upload ceiling (W1-H2): 4 MB leaves safe room under Vercel's 4.5 MB
 * serverless function body limit, matching UPLOAD_DISPLAY_MAX_BYTES and MAX_UPLOAD_FILE_BYTES.
 */
export const WORK_ARTWORK_MAX_BYTES = 4 * 1024 * 1024;
export const WORK_ARTWORK_MAX_LABEL = "4 MB";
export const WORK_PROOF_MAX_BYTES = 4 * 1024 * 1024;
export const WORK_PROOF_MAX_LABEL = "4 MB";
export const WORK_UPLOAD_BODY_OVERHEAD = 64 * 1024;

export const WORK_ARTWORK_MIN_LONG_SIDE = 600;
export const WORK_PROOF_MIN_LONG_SIDE = 300;
/** Keeps pixel count within sharp's 16.7 MP display-source cap (W1-H3). */
export const WORK_ARTWORK_MAX_DIMENSION = 4096;
export const WORK_PROOF_MAX_DIMENSION = 2048;

/** Whitelisted media formats an artist may request for reproduction. */
export const WORK_MEDIA_OPTIONS = [
  { code: "resin-keepsake", labelEn: "Crystal-look resin keepsake", labelVi: "Tác phẩm nhựa resin trong suốt" },
  { code: "paper-print", labelEn: "Fine-art paper print", labelVi: "Tranh in giấy mỹ thuật" },
  { code: "acrylic-display", labelEn: "Acrylic counter display", labelVi: "Biển trưng bày acrylic" },
] as const;
export type WorkMediaCode = (typeof WORK_MEDIA_OPTIONS)[number]["code"];

const VALID_MEDIA_CODES = new Set<string>(WORK_MEDIA_OPTIONS.map((option) => option.code));

export function isWorkMediaCode(value: unknown): value is WorkMediaCode {
  return typeof value === "string" && VALID_MEDIA_CODES.has(value);
}

export function workMediaCodesOf(value: unknown): WorkMediaCode[] {
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.filter(isWorkMediaCode))];
}

/** Hidden form field holding the hash of the exact revision the admin reviewed. */
export const WORK_VERSION_FIELD = "reviewed";

export const WORK_MIGRATION_TEXT =
  "Artist work submissions are not set up in this database yet: apply migration 0026 (docs/HANDOFF.md), then reload this page.";

// ---------------------------------------------------------------- closed-set banner codes (W1-M6)

export const WORK_NOTICE_CODES = ["draft-saved", "submitted", "withdrawn"] as const;
export type WorkNoticeCode = (typeof WORK_NOTICE_CODES)[number];

export const WORK_ERROR_CODES = [
  "title",
  "title-vi",
  "description",
  "style",
  "not-found",
  "locked",
  "missing-artwork",
  "missing-proof",
  "declaration",
  "confirmation-withdrawn",
  "unavailable",
  "not-saved",
  "already-closed",
] as const;
export type WorkErrorCode = (typeof WORK_ERROR_CODES)[number];

export function isWorkNoticeCode(value: unknown): value is WorkNoticeCode {
  return typeof value === "string" && (WORK_NOTICE_CODES as readonly string[]).includes(value);
}

export function isWorkErrorCode(value: unknown): value is WorkErrorCode {
  return typeof value === "string" && (WORK_ERROR_CODES as readonly string[]).includes(value);
}

// ---------------------------------------------------------------- versioned declaration

export const WORK_DECLARATION_DATE = "2026-12-23";

const WORK_DECLARATION_SENTENCES: Readonly<Record<StudioLocale, readonly string[]>> = {
  en: [
    "I created this artwork by hand (on paper or on a tablet), with no AI generation.",
    "I hold the copyright to this artwork and grant Thi Bút a non-exclusive licence to reproduce and display it; I keep my original and my rights.",
    "I understand Thi Bút reviews every submission before publishing, and I can withdraw this work from future sales at any time.",
  ],
  vi: [
    "Tôi tự tay sáng tác tác phẩm này (trên giấy hoặc trên máy tính bảng), không dùng AI tạo ra.",
    "Tôi giữ bản quyền tác phẩm này và cấp cho Thi Bút giấy phép không độc quyền để in lại và trưng bày; tôi vẫn giữ bản gốc và bản quyền của mình.",
    "Tôi hiểu Thi Bút sẽ xem xét mọi tác phẩm trước khi đăng, và tôi có thể rút tác phẩm khỏi việc bán về sau bất cứ lúc nào.",
  ],
};

export function workDeclarationSentences(locale: StudioLocale): readonly string[] {
  return WORK_DECLARATION_SENTENCES[locale];
}

/** Exact version tag of the declaration wording in one language (date + hash of the sentences). */
export function workDeclarationVersion(locale: StudioLocale): string {
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(WORK_DECLARATION_SENTENCES[locale]))
    .digest("hex")
    .slice(0, 8);
  return `${WORK_DECLARATION_DATE}.${locale}.${hash}`;
}

// ---------------------------------------------------------------- missing migration error

export class WorkSubmissionSchemaMissingError extends Error {
  constructor(model: string) {
    super(`${model} is not available in this database client`);
    this.name = "WorkSubmissionSchemaMissingError";
  }
}

export function isWorkSubmissionSchemaMissing(error: unknown): boolean {
  if (error instanceof WorkSubmissionSchemaMissingError) return true;
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return code === "P2021" || code === "P2022";
}

// ---------------------------------------------------------------- state machine guards

export function canArtistEdit(status: WorkSubmissionStatus): boolean {
  return status === "DRAFT" || status === "CHANGES_REQUESTED";
}

export function canArtistWithdraw(status: WorkSubmissionStatus): boolean {
  return status === "DRAFT" || status === "SUBMITTED" || status === "CHANGES_REQUESTED" || status === "APPROVED";
}

export function canAdminReview(status: WorkSubmissionStatus): boolean {
  return status === "SUBMITTED";
}

// ---------------------------------------------------------------- stored shape & version lock

export interface StoredWorkSubmission {
  id: string;
  creatorId: string;
  status: WorkSubmissionStatus;
  revision: number;
  title: string;
  titleVi: string | null;
  description: string | null;
  descriptionVi: string | null;
  styleIds: string[];
  specialtyIds: string[];
  requestedMediaCodes: WorkMediaCode[];
  artworkObjectKey: string | null;
  artworkMimeType: string | null;
  artworkSha256: string | null;
  artworkWidth: number | null;
  artworkHeight: number | null;
  artworkBytes: number | null;
  proofObjectKey: string | null;
  proofMimeType: string | null;
  proofSha256: string | null;
  proofBytes: number | null;
  declarationVersion: string | null;
  declarationAcceptedAt: Date | null;
  submittedAt: Date | null;
  reviewNote: string | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  designId: string | null;
  withdrawnAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredWorkEvent {
  id: string;
  submissionId: string;
  kind: WorkEventKind;
  actorKind: "ARTIST" | "ADMIN";
  actorId: string;
  revision: number;
  note: string | null;
  createdAt: Date;
}

/**
 * Short opaque hash representing the exact state of a submission when the administrator
 * opened the review page. Carries no private object key or storage path.
 */
export function workSubmissionVersion(
  submission: Pick<
    StoredWorkSubmission,
    | "id"
    | "revision"
    | "status"
    | "updatedAt"
    | "title"
    | "titleVi"
    | "description"
    | "descriptionVi"
    | "styleIds"
    | "specialtyIds"
    | "requestedMediaCodes"
    | "artworkObjectKey"
    | "artworkSha256"
    | "proofObjectKey"
    | "proofSha256"
  >
): string {
  const payload = JSON.stringify([
    submission.id,
    submission.revision,
    submission.status,
    submission.updatedAt.getTime(),
    submission.title,
    submission.titleVi ?? "",
    submission.description ?? "",
    submission.descriptionVi ?? "",
    submission.styleIds,
    submission.specialtyIds,
    submission.requestedMediaCodes,
    submission.artworkObjectKey ?? "",
    submission.artworkSha256 ?? "",
    submission.proofObjectKey ?? "",
    submission.proofSha256 ?? "",
  ]);
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 40);
}

export function hasWorkArtwork(submission: Pick<StoredWorkSubmission, "artworkObjectKey">): boolean {
  return typeof submission.artworkObjectKey === "string" && objectKeyInFolder(submission.artworkObjectKey, WORK_ARTWORK_FOLDER);
}

export function hasWorkProof(submission: Pick<StoredWorkSubmission, "proofObjectKey">): boolean {
  return typeof submission.proofObjectKey === "string" && objectKeyInFolder(submission.proofObjectKey, WORK_PROOF_FOLDER);
}

// ---------------------------------------------------------------- form parsing

export interface WorkSubmissionDraftFields {
  title: string;
  titleVi: string | null;
  description: string | null;
  descriptionVi: string | null;
  styleIds: string[];
  specialtyIds: string[];
  requestedMediaCodes: WorkMediaCode[];
}

export interface WorkFormWords {
  errTitle: string;
  errTitleVi: string;
  errDescription: string;
  errStyle: string;
  errNotFound: string;
  errLocked: string;
  errMissingArtwork: string;
  errMissingProof: string;
  errNeedsDeclaration: string;
  errConfirmationWithdrawn: string;
  errFileTooLarge: string;
  errFileNotImage: string;
  errFileTooSmall: string;
  errFileStorage: string;
  errNotSaved: string;
  errAlreadyClosed: string;
}

export const ADMIN_WORK_FORM_WORDS: WorkFormWords = {
  errTitle: `Title must be ${WORK_TITLE_MIN} to ${WORK_TITLE_MAX} characters.`,
  errTitleVi: `Vietnamese title must be ${WORK_TITLE_MAX} characters or fewer.`,
  errDescription: `Each description must be ${WORK_DESCRIPTION_MAX.toLocaleString("en-US")} characters or fewer.`,
  errStyle: "Choose at least one style.",
  errNotFound: "Submission not found.",
  errLocked: "This submission can no longer be edited.",
  errMissingArtwork: "Upload the artwork image before submitting.",
  errMissingProof: "Upload a hand-made proof picture before submitting.",
  errNeedsDeclaration: "Confirm the hand-made work declaration before submitting.",
  errConfirmationWithdrawn: "Your hand-made confirmation is paused. Please contact Thi Bút.",
  errFileTooLarge: `The image file exceeds ${WORK_ARTWORK_MAX_LABEL}.`,
  errFileNotImage: "That file could not be read as a JPEG, PNG or WebP image.",
  errFileTooSmall: "The image resolution is too small.",
  errFileStorage: "Image storage is unavailable right now. Nothing was saved.",
  errNotSaved: "Could not save changes. Please try again.",
  errAlreadyClosed: "This submission cannot be withdrawn.",
};

export const STUDIO_WORK_ERROR_CODES: WorkFormWords = {
  errTitle: "title",
  errTitleVi: "title-vi",
  errDescription: "description",
  errStyle: "style",
  errNotFound: "not-found",
  errLocked: "locked",
  errMissingArtwork: "missing-artwork",
  errMissingProof: "missing-proof",
  errNeedsDeclaration: "declaration",
  errConfirmationWithdrawn: "confirmation-withdrawn",
  errFileTooLarge: "not-saved",
  errFileNotImage: "not-saved",
  errFileTooSmall: "not-saved",
  errFileStorage: "not-saved",
  errNotSaved: "not-saved",
  errAlreadyClosed: "already-closed",
};

export type ParseWorkResult = { ok: true; fields: WorkSubmissionDraftFields } | { ok: false; message: string };

export function parseWorkMediaCodes(fields: Readonly<Record<string, unknown>>): WorkMediaCode[] {
  const picked: WorkMediaCode[] = [];
  for (const option of WORK_MEDIA_OPTIONS) {
    const val = fields[`media_${option.code}`];
    if (val === "on" || val === "true" || val === "1" || val === option.code) {
      picked.push(option.code);
    }
  }
  return picked;
}

export function parseWorkSubmissionFields(
  fields: Readonly<Record<string, unknown>>,
  words: Pick<WorkFormWords, "errTitle" | "errTitleVi" | "errDescription" | "errStyle">,
  options: { requireStyle?: boolean } = {}
): ParseWorkResult {
  const refuse = (message: string): ParseWorkResult => ({ ok: false, message });
  const title = plainLine(fields.title);
  if (title.length < WORK_TITLE_MIN || title.length > WORK_TITLE_MAX) return refuse(words.errTitle);
  const titleVi = plainLine(fields.titleVi);
  if (titleVi.length > WORK_TITLE_MAX) return refuse(words.errTitleVi);
  const description = plainParagraph(fields.description);
  const descriptionVi = plainParagraph(fields.descriptionVi);
  if (description.length > WORK_DESCRIPTION_MAX || descriptionVi.length > WORK_DESCRIPTION_MAX) {
    return refuse(words.errDescription);
  }
  const styleIds = tickedArtListIds(fields, "style");
  const specialtyIds = tickedArtListIds(fields, "specialty");
  if (options.requireStyle && styleIds.length === 0) return refuse(words.errStyle);
  const requestedMediaCodes = parseWorkMediaCodes(fields);
  return {
    ok: true,
    fields: {
      title,
      titleVi: titleVi || null,
      description: description || null,
      descriptionVi: descriptionVi || null,
      styleIds,
      specialtyIds,
      requestedMediaCodes,
    },
  };
}

export function sanitiseArtIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter(isArtListId))].slice(0, ART_LIST_CHOICE_MAX);
}

// ---------------------------------------------------------------- ports & use cases

export interface EncodedWorkImage {
  bytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  sha256: string;
}

export interface StoredWorkFileRecord {
  objectKey: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  sha256: string;
  width: number;
  height: number;
  byteLength: number;
}

export interface WorkFilePort {
  /** Re-encodes image (strips EXIF, enforces pixel cap & output byte cap). Returns null if unreadable. */
  encode(bytes: Uint8Array, kind: WorkFileKind): Promise<EncodedWorkImage | null>;
  /** Stores private object in WORK_ARTWORK_FOLDER or WORK_PROOF_FOLDER. Returns objectKey or null. */
  store(encoded: EncodedWorkImage, kind: WorkFileKind): Promise<string | null>;
  /** Removes a private object (only within the submission folders). */
  remove(objectKey: string): Promise<void>;
}

export type OptimisticWriteResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "not-found" | "not-submitted" | "changed" | "not-editable" | "confirmation-missing" };

export interface WorkSubmissionStore {
  createDraft(input: {
    creatorId: string;
    fields: WorkSubmissionDraftFields;
    at: Date;
  }): Promise<StoredWorkSubmission>;

  loadForCreator(submissionId: string, creatorId: string): Promise<StoredWorkSubmission | null>;
  listForCreator(creatorId: string): Promise<StoredWorkSubmission[]>;
  loadById(submissionId: string): Promise<StoredWorkSubmission | null>;
  listEvents(submissionId: string): Promise<StoredWorkEvent[]>;

  /** Filters submitted art list IDs to those that exist (and are visible when includeHidden is false). */
  knownArtListIds(kind: "STYLE" | "SPECIALTY", ids: readonly string[], options?: { includeHidden?: boolean }): Promise<string[]>;

  /** True when the admin has withdrawn the artist's hand-made confirmation. Throws on DB outage (fails closed). */
  isConfirmationWithdrawn(creatorId: string): Promise<boolean>;

  updateDraft(input: {
    submissionId: string;
    creatorId: string;
    expectedRevision: number;
    fields: WorkSubmissionDraftFields;
    at: Date;
  }): Promise<OptimisticWriteResult<StoredWorkSubmission>>;

  attachFile(input: {
    submissionId: string;
    creatorId: string;
    expectedRevision: number;
    kind: WorkFileKind;
    file: StoredWorkFileRecord;
    at: Date;
  }): Promise<OptimisticWriteResult<{ submission: StoredWorkSubmission; replacedKey: string | null }>>;

  submit(input: {
    submissionId: string;
    creatorId: string;
    expectedRevision: number;
    declarationVersion: string;
    at: Date;
  }): Promise<OptimisticWriteResult<StoredWorkSubmission>>;

  /**
   * Marks submission WITHDRAWN and pauses/hides any linked Design in one transaction.
   * For unapproved submissions, clears file keys and returns them in `removedKeys` for cleanup.
   */
  withdraw(input: {
    submissionId: string;
    creatorId: string;
    expectedRevision: number;
    at: Date;
  }): Promise<OptimisticWriteResult<{ submission: StoredWorkSubmission; removedKeys: string[] }>>;

  requestChanges(input: {
    submissionId: string;
    expectedRevision: number;
    adminId: string;
    note: string;
    at: Date;
  }): Promise<OptimisticWriteResult<StoredWorkSubmission>>;

  /**
   * Marks submission DECLINED, clears private file keys, and returns them in `removedKeys` for cleanup.
   */
  decline(input: {
    submissionId: string;
    expectedRevision: number;
    adminId: string;
    note: string | null;
    at: Date;
  }): Promise<OptimisticWriteResult<{ submission: StoredWorkSubmission; removedKeys: string[] }>>;

  /**
   * Atomically re-verifies artist hand-made confirmation, marks the submission APPROVED
   * (checking status='SUBMITTED' and expectedRevision), links `designId`, and—ONLY if
   * `publishNow` is true and the lock succeeded—flips the Design to PUBLISHED/PUBLIC.
   */
  markApproved(input: {
    submissionId: string;
    expectedRevision: number;
    adminId: string;
    designId: string;
    publishNow: boolean;
    fields: WorkSubmissionDraftFields;
    at: Date;
  }): Promise<OptimisticWriteResult<StoredWorkSubmission>>;
}

export interface PublishApprovedWorkInput {
  submission: StoredWorkSubmission;
  fields: WorkSubmissionDraftFields;
  categoryId: string;
  productIds: string[];
  publishNow: boolean;
  adminId: string;
}

export type PublishApprovedWorkResult =
  | { ok: true; designId: string; slug: string; published: boolean }
  | { ok: false; message: string };

export interface WorkPublishPort {
  /**
   * Creates the draft Design (PAUSED/PRIVATE) + display CatalogImage + ORIGINAL print variant
   * + DesignProvenance + DesignUpload. Never sets PUBLISHED/PUBLIC before markApproved commits.
   */
  publishSubmission(input: PublishApprovedWorkInput): Promise<PublishApprovedWorkResult>;
  /** FK-safe rollback of a newly created Design and all its copied private storage objects. */
  rollbackCreatedDesign(designId: string): Promise<void>;
}

export interface WorkSubmissionDeps {
  store: WorkSubmissionStore;
  files: WorkFilePort;
  publish?: WorkPublishPort;
  now: () => Date;
}

export type WorkActionResult<T = StoredWorkSubmission> =
  | { ok: true; data: T }
  | { ok: false; status: number; message: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isWorkSubmissionId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

async function cleanupSubmissionKeys(files: WorkFilePort, keys: readonly string[]): Promise<void> {
  for (const key of keys) {
    if (objectKeyInFolder(key, WORK_ARTWORK_FOLDER) || objectKeyInFolder(key, WORK_PROOF_FOLDER)) {
      await files.remove(key).catch(() => undefined);
    }
  }
}

/** Artist creates a new DRAFT work submission. */
export async function createWorkDraft(
  deps: WorkSubmissionDeps,
  creatorId: string,
  rawFields: Readonly<Record<string, unknown>>,
  words: WorkFormWords
): Promise<WorkActionResult> {
  const parsed = parseWorkSubmissionFields(rawFields, words, { requireStyle: false });
  if (!parsed.ok) return { ok: false, status: 400, message: parsed.message };
  const [styleIds, specialtyIds] = await Promise.all([
    deps.store.knownArtListIds("STYLE", parsed.fields.styleIds, { includeHidden: false }),
    deps.store.knownArtListIds("SPECIALTY", parsed.fields.specialtyIds, { includeHidden: false }),
  ]);
  const created = await deps.store.createDraft({
    creatorId,
    fields: { ...parsed.fields, styleIds, specialtyIds },
    at: deps.now(),
  });
  return { ok: true, data: created };
}

/** Artist updates metadata on their own DRAFT or CHANGES_REQUESTED submission. */
export async function updateWorkDraft(
  deps: WorkSubmissionDeps,
  creatorId: string,
  submissionId: string,
  rawFields: Readonly<Record<string, unknown>>,
  words: WorkFormWords
): Promise<WorkActionResult> {
  if (!isWorkSubmissionId(submissionId)) return { ok: false, status: 404, message: words.errNotFound };
  const existing = await deps.store.loadForCreator(submissionId, creatorId);
  if (!existing) return { ok: false, status: 404, message: words.errNotFound };
  if (!canArtistEdit(existing.status)) return { ok: false, status: 409, message: words.errLocked };

  const parsed = parseWorkSubmissionFields(rawFields, words, { requireStyle: false });
  if (!parsed.ok) return { ok: false, status: 400, message: parsed.message };
  const [styleIds, specialtyIds] = await Promise.all([
    deps.store.knownArtListIds("STYLE", parsed.fields.styleIds, { includeHidden: false }),
    deps.store.knownArtListIds("SPECIALTY", parsed.fields.specialtyIds, { includeHidden: false }),
  ]);
  const updated = await deps.store.updateDraft({
    submissionId: existing.id,
    creatorId,
    expectedRevision: existing.revision,
    fields: { ...parsed.fields, styleIds, specialtyIds },
    at: deps.now(),
  });
  if (!updated.ok) {
    return {
      ok: false,
      status: 409,
      message: updated.reason === "changed" ? words.errNotSaved : words.errLocked,
    };
  }
  return { ok: true, data: updated.value };
}

/** Artist uploads an original artwork or hand-made proof picture to their own editable submission. */
export async function uploadWorkFile(
  deps: WorkSubmissionDeps,
  creatorId: string,
  submissionId: string,
  kind: WorkFileKind,
  bytes: Uint8Array,
  words: WorkFormWords
): Promise<WorkActionResult> {
  if (!isWorkSubmissionId(submissionId)) return { ok: false, status: 404, message: words.errNotFound };
  const maxBytes = kind === "artwork" ? WORK_ARTWORK_MAX_BYTES : WORK_PROOF_MAX_BYTES;
  if (bytes.byteLength === 0) return { ok: false, status: 400, message: words.errFileNotImage };
  if (bytes.byteLength > maxBytes) return { ok: false, status: 413, message: words.errFileTooLarge };

  const existing = await deps.store.loadForCreator(submissionId, creatorId);
  if (!existing) return { ok: false, status: 404, message: words.errNotFound };
  if (!canArtistEdit(existing.status)) return { ok: false, status: 409, message: words.errLocked };

  // Sniff leading bytes directly (W1-H2: respects per-kind byte caps instead of a hardcoded helper cap).
  const format = sniffUpload(bytes);
  if (format !== "jpeg" && format !== "png" && format !== "webp") {
    return { ok: false, status: 400, message: words.errFileNotImage };
  }

  const encoded = await deps.files.encode(bytes, kind);
  if (!encoded) return { ok: false, status: 400, message: words.errFileNotImage };
  if (encoded.bytes.byteLength > maxBytes) {
    return { ok: false, status: 413, message: words.errFileTooLarge };
  }

  const minLongSide = kind === "artwork" ? WORK_ARTWORK_MIN_LONG_SIDE : WORK_PROOF_MIN_LONG_SIDE;
  if (Math.max(encoded.width, encoded.height) < minLongSide) {
    return { ok: false, status: 400, message: words.errFileTooSmall };
  }

  const folder = kind === "artwork" ? WORK_ARTWORK_FOLDER : WORK_PROOF_FOLDER;
  const objectKey = await deps.files.store(encoded, kind);
  if (!objectKey || !objectKeyInFolder(objectKey, folder)) {
    if (objectKey) await deps.files.remove(objectKey).catch(() => undefined);
    return { ok: false, status: 503, message: words.errFileStorage };
  }

  const fileRecord: StoredWorkFileRecord = {
    objectKey,
    mimeType: encoded.mimeType,
    sha256: encoded.sha256,
    width: encoded.width,
    height: encoded.height,
    byteLength: encoded.bytes.byteLength,
  };

  let attached: OptimisticWriteResult<{ submission: StoredWorkSubmission; replacedKey: string | null }>;
  try {
    attached = await deps.store.attachFile({
      submissionId: existing.id,
      creatorId,
      expectedRevision: existing.revision,
      kind,
      file: fileRecord,
      at: deps.now(),
    });
    // Retry once on benign parallel upload of the other slot while still editable (W1-M2).
    if (!attached.ok && attached.reason === "changed") {
      const fresh = await deps.store.loadForCreator(submissionId, creatorId);
      if (fresh && canArtistEdit(fresh.status)) {
        attached = await deps.store.attachFile({
          submissionId: fresh.id,
          creatorId,
          expectedRevision: fresh.revision,
          kind,
          file: fileRecord,
          at: deps.now(),
        });
      }
    }
  } catch (error: unknown) {
    // Never leak an orphaned private file if the database write throws (W1-M2).
    await deps.files.remove(objectKey).catch(() => undefined);
    throw error;
  }

  if (!attached.ok) {
    await deps.files.remove(objectKey).catch(() => undefined);
    return {
      ok: false,
      status: 409,
      message: attached.reason === "changed" ? words.errNotSaved : words.errLocked,
    };
  }

  // Only remove a superseded unapproved draft file; never touch files outside the submission folders.
  if (attached.value.replacedKey && objectKeyInFolder(attached.value.replacedKey, folder)) {
    await deps.files.remove(attached.value.replacedKey).catch(() => undefined);
  }
  return { ok: true, data: attached.value.submission };
}

/** Artist submits a complete DRAFT or CHANGES_REQUESTED work for admin review. */
export async function submitWorkForReview(
  deps: WorkSubmissionDeps,
  creatorId: string,
  submissionId: string,
  params: { acceptedDeclaration: boolean; locale: StudioLocale; declarationVersionShown?: unknown },
  words: WorkFormWords
): Promise<WorkActionResult> {
  if (!isWorkSubmissionId(submissionId)) return { ok: false, status: 404, message: words.errNotFound };
  const existing = await deps.store.loadForCreator(submissionId, creatorId);
  if (!existing) return { ok: false, status: 404, message: words.errNotFound };
  if (!canArtistEdit(existing.status)) return { ok: false, status: 409, message: words.errLocked };

  const expectedVersion = workDeclarationVersion(params.locale);
  if (!params.acceptedDeclaration) return { ok: false, status: 400, message: words.errNeedsDeclaration };
  if (
    typeof params.declarationVersionShown === "string" &&
    params.declarationVersionShown.length > 0 &&
    params.declarationVersionShown !== expectedVersion
  ) {
    return { ok: false, status: 409, message: words.errNeedsDeclaration };
  }

  if (existing.title.trim().length < WORK_TITLE_MIN) return { ok: false, status: 400, message: words.errTitle };
  const validStyles = await deps.store.knownArtListIds("STYLE", existing.styleIds, { includeHidden: false });
  if (validStyles.length === 0) return { ok: false, status: 400, message: words.errStyle };
  if (!hasWorkArtwork(existing)) return { ok: false, status: 400, message: words.errMissingArtwork };
  if (!hasWorkProof(existing)) return { ok: false, status: 400, message: words.errMissingProof };
  if (await deps.store.isConfirmationWithdrawn(creatorId)) {
    return { ok: false, status: 403, message: words.errConfirmationWithdrawn };
  }

  const submitted = await deps.store.submit({
    submissionId: existing.id,
    creatorId,
    expectedRevision: existing.revision,
    declarationVersion: expectedVersion,
    at: deps.now(),
  });
  if (!submitted.ok) return { ok: false, status: 409, message: words.errLocked };
  return { ok: true, data: submitted.value };
}

/**
 * Artist withdraws their work from review or from future sales. If the work was already
 * approved and linked to a Design, the store hides/pauses that Design in the same transaction.
 * If unapproved, its private submission files are deleted (W1-M5).
 */
export async function withdrawWorkSubmission(
  deps: WorkSubmissionDeps,
  creatorId: string,
  submissionId: string,
  words: WorkFormWords
): Promise<WorkActionResult> {
  if (!isWorkSubmissionId(submissionId)) return { ok: false, status: 404, message: words.errNotFound };
  const existing = await deps.store.loadForCreator(submissionId, creatorId);
  if (!existing) return { ok: false, status: 404, message: words.errNotFound };
  if (!canArtistWithdraw(existing.status)) return { ok: false, status: 409, message: words.errAlreadyClosed };

  const withdrawn = await deps.store.withdraw({
    submissionId: existing.id,
    creatorId,
    expectedRevision: existing.revision,
    at: deps.now(),
  });
  if (!withdrawn.ok) return { ok: false, status: 409, message: words.errAlreadyClosed };
  await cleanupSubmissionKeys(deps.files, withdrawn.value.removedKeys);
  return { ok: true, data: withdrawn.value.submission };
}

// ---------------------------------------------------------------- admin moderation

export type AdminReviewResult =
  | { ok: true; submission: StoredWorkSubmission; message: string; note?: string | null; designSlug?: string }
  | { ok: false; message: string };

const REVIEW_CHANGED_MSG =
  "This submission changed after the review page opened (or was already decided). Reload the page to inspect the latest version before deciding.";

/** Admin sends a submitted work back to the artist with required feedback. */
export async function requestWorkChanges(
  deps: WorkSubmissionDeps,
  params: { submissionId: string; adminId: string; note: unknown; reviewed: unknown }
): Promise<AdminReviewResult> {
  if (!isWorkSubmissionId(params.submissionId)) return { ok: false, message: "Submission not found." };
  const note = plainParagraph(params.note);
  if (note.length < 3 || note.length > WORK_NOTE_MAX) {
    return { ok: false, message: `Write a note of 3 to ${WORK_NOTE_MAX.toLocaleString("en-US")} characters explaining what needs to change.` };
  }
  const existing = await deps.store.loadById(params.submissionId);
  if (!existing) return { ok: false, message: "Submission not found." };
  if (!canAdminReview(existing.status)) return { ok: false, message: REVIEW_CHANGED_MSG };
  if (typeof params.reviewed !== "string" || params.reviewed !== workSubmissionVersion(existing)) {
    return { ok: false, message: REVIEW_CHANGED_MSG };
  }

  const saved = await deps.store.requestChanges({
    submissionId: existing.id,
    expectedRevision: existing.revision,
    adminId: params.adminId,
    note,
    at: deps.now(),
  });
  if (!saved.ok) return { ok: false, message: REVIEW_CHANGED_MSG };
  return { ok: true, submission: saved.value, note, message: "Changes requested." };
}

/** Admin declines a submitted work with an optional note and removes its unapproved private files (W1-M5). */
export async function declineWorkSubmission(
  deps: WorkSubmissionDeps,
  params: { submissionId: string; adminId: string; note: unknown; reviewed: unknown }
): Promise<AdminReviewResult> {
  if (!isWorkSubmissionId(params.submissionId)) return { ok: false, message: "Submission not found." };
  const note = plainParagraph(params.note);
  if (note.length > WORK_NOTE_MAX) {
    return { ok: false, message: `The note must be ${WORK_NOTE_MAX.toLocaleString("en-US")} characters or fewer.` };
  }
  const existing = await deps.store.loadById(params.submissionId);
  if (!existing) return { ok: false, message: "Submission not found." };
  if (!canAdminReview(existing.status)) return { ok: false, message: REVIEW_CHANGED_MSG };
  if (typeof params.reviewed !== "string" || params.reviewed !== workSubmissionVersion(existing)) {
    return { ok: false, message: REVIEW_CHANGED_MSG };
  }

  const saved = await deps.store.decline({
    submissionId: existing.id,
    expectedRevision: existing.revision,
    adminId: params.adminId,
    note: note || null,
    at: deps.now(),
  });
  if (!saved.ok) return { ok: false, message: REVIEW_CHANGED_MSG };
  await cleanupSubmissionKeys(deps.files, saved.value.removedKeys);
  return { ok: true, submission: saved.value.submission, note: note || null, message: "Submission declined." };
}

/**
 * Admin approves a submitted work (only on the exact reviewed revision), creating a draft
 * Design + CatalogImage + DesignProvenance, then atomically locking the submission to
 * APPROVED (and flipping PUBLISHED/PUBLIC only inside that lock transaction — W1-H1).
 */
export async function approveWorkSubmission(
  deps: WorkSubmissionDeps,
  params: {
    submissionId: string;
    adminId: string;
    reviewed: unknown;
    fields: Readonly<Record<string, unknown>>;
    categoryId: string;
    productIds: string[];
    publishNow: boolean;
  }
): Promise<AdminReviewResult> {
  if (!deps.publish) return { ok: false, message: "Publishing is not configured." };
  if (!isWorkSubmissionId(params.submissionId)) return { ok: false, message: "Submission not found." };
  const existing = await deps.store.loadById(params.submissionId);
  if (!existing) return { ok: false, message: "Submission not found." };
  if (!canAdminReview(existing.status)) return { ok: false, message: REVIEW_CHANGED_MSG };
  if (typeof params.reviewed !== "string" || params.reviewed !== workSubmissionVersion(existing)) {
    return { ok: false, message: REVIEW_CHANGED_MSG };
  }
  if (!hasWorkArtwork(existing)) return { ok: false, message: "This submission has no artwork image." };
  if (!hasWorkProof(existing)) return { ok: false, message: "This submission has no proof image." };

  const parsed = parseWorkSubmissionFields(params.fields, ADMIN_WORK_FORM_WORDS, { requireStyle: true });
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const [styleIds, specialtyIds] = await Promise.all([
    deps.store.knownArtListIds("STYLE", parsed.fields.styleIds, { includeHidden: true }),
    deps.store.knownArtListIds("SPECIALTY", parsed.fields.specialtyIds, { includeHidden: true }),
  ]);
  if (styleIds.length === 0) return { ok: false, message: ADMIN_WORK_FORM_WORDS.errStyle };
  const cleanFields: WorkSubmissionDraftFields = { ...parsed.fields, styleIds, specialtyIds };

  const published = await deps.publish.publishSubmission({
    submission: existing,
    fields: cleanFields,
    categoryId: params.categoryId,
    productIds: params.productIds,
    publishNow: params.publishNow,
    adminId: params.adminId,
  });
  if (!published.ok) return { ok: false, message: published.message };

  let approved: OptimisticWriteResult<StoredWorkSubmission>;
  try {
    approved = await deps.store.markApproved({
      submissionId: existing.id,
      expectedRevision: existing.revision,
      adminId: params.adminId,
      designId: published.designId,
      publishNow: params.publishNow,
      fields: cleanFields,
      at: deps.now(),
    });
  } catch (error: unknown) {
    await deps.publish.rollbackCreatedDesign(published.designId).catch(() => undefined);
    throw error;
  }

  if (!approved.ok) {
    // Submission changed or artist confirmation was withdrawn concurrently: roll back the draft Design.
    await deps.publish.rollbackCreatedDesign(published.designId).catch(() => undefined);
    if (approved.reason === "confirmation-missing") {
      return {
        ok: false,
        message: "This artist’s hand-made confirmation is no longer active. Nothing was published.",
      };
    }
    return { ok: false, message: REVIEW_CHANGED_MSG };
  }

  return {
    ok: true,
    submission: approved.value,
    designSlug: published.slug,
    message: params.publishNow
      ? "Work approved and published to the shop."
      : "Work approved and saved as a draft design in Catalog.",
  };
}
