/**
 * Use case: one image is uploaded ahead of the form (docs/CUSTOM_ORDER_PLAN.md, section 9).
 * Checks the bytes, stores the image privately through the storage port and returns a sealed
 * ticket for the form to carry. The file name the browser sent is never stored or logged.
 */
import type { CustomRequestStore, PrivateImageStorage } from "./ports";
import {
  MAX_PHOTOS,
  MAX_REFERENCE_UPLOADS,
  MAX_UPLOADS_PER_SESSION,
  UPLOAD_REFUSED_MESSAGE,
  UPLOAD_UNAVAILABLE_MESSAGE,
  checkUploadCandidate,
  isUploadPurpose,
  type UploadPurpose,
} from "./upload-rules";
import { PERSONALIZED_MAX_PHOTOS } from "./template-rules";
import { UPLOAD_TICKET_TTL_MS, openUploadSession, sealUploadTicket, type SwapBinding } from "./upload-ticket";

export interface UploadFileDeps {
  store: Pick<
    CustomRequestStore,
    "getSettings" | "reserveUpload" | "uploadUsage" | "completeUpload" | "discardUpload" | "trackOrphan"
  >;
  storage: PrivateImageStorage;
  now: () => Date;
  /** Null when tickets cannot be sealed on this deployment (no server secret). */
  ticketKey: Uint8Array | null;
  /** Runs after an accepted upload: a small, bounded clean-up of abandoned images. */
  afterAccepted?: () => Promise<unknown>;
  /**
   * For a replacement-photo session: true only while its request can still take a different
   * photo under the very link the session was issued for. Absent: such sessions are refused.
   */
  swapStillOpen?: (swap: SwapBinding) => Promise<boolean>;
}

const SESSION_REFUSED = "This page has been open too long. Reload it and add your images again.";

const MB = 1024 * 1024;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type UploadFileResult =
  | { ok: true; ticket: string; width: number; height: number; sizeBytes: number; purpose: UploadPurpose }
  | { ok: false; status: 400 | 403 | 429 | 503; message: string };

export function uploadsAvailable(deps: Pick<UploadFileDeps, "storage" | "ticketKey">): boolean {
  return deps.ticketKey !== null && deps.storage.isConfigured();
}

export async function uploadRequestFile(
  deps: UploadFileDeps,
  input: { bytes: Uint8Array; purpose: unknown; session: unknown; clientHash?: string | null }
): Promise<UploadFileResult> {
  if (!isUploadPurpose(input.purpose)) {
    return { ok: false, status: 400, message: "That upload is not valid." };
  }
  if (!uploadsAvailable(deps)) {
    return { ok: false, status: 503, message: UPLOAD_UNAVAILABLE_MESSAGE };
  }
  const now = deps.now();
  const session = openUploadSession(input.session, deps.ticketKey as Uint8Array, now);
  if (!session) return { ok: false, status: 403, message: SESSION_REFUSED };
  if (session.swap) {
    // A replacement photo: photos only, and only while that request can still take one
    // under the link the session was issued for (review PT-M4).
    if (input.purpose !== "PHOTO") return { ok: false, status: 400, message: "That upload is not valid." };
    const open = deps.swapStillOpen ? await deps.swapStillOpen(session.swap) : false;
    if (!open) return { ok: false, status: 403, message: SESSION_REFUSED };
  }
  const checked = checkUploadCandidate(input.bytes);
  if (!checked.ok) return { ok: false, status: 400, message: checked.message };

  // The caps are counted in the database, after this upload's own record is written, so
  // uploads sent side by side all see each other. If the database cannot be reached the
  // error is thrown and nothing is stored: the caps fail closed.
  const settings = await deps.store.getSettings();
  const clientHash = input.clientHash ?? null;
  const reservationId = await deps.store.reserveUpload({
    sessionId: session.sessionId,
    purpose: input.purpose,
    sizeBytes: input.bytes.length,
    clientHash,
    createdAt: now,
  });
  let allowed = false;
  try {
    const usage = await deps.store.uploadUsage({
      sessionId: session.sessionId,
      purpose: input.purpose,
      clientHash,
      daySince: new Date(now.getTime() - DAY_MS),
      hourSince: new Date(now.getTime() - HOUR_MS),
    });
    const perPurpose = session.swap
      ? PERSONALIZED_MAX_PHOTOS
      : input.purpose === "PHOTO"
        ? MAX_PHOTOS
        : MAX_REFERENCE_UPLOADS;
    allowed =
      usage.dayCount <= settings.maxUploadsPerDay &&
      usage.dayBytes <= settings.maxUploadMbPerDay * MB &&
      usage.sessionCount <= Math.min(settings.maxUploadsPerSession, MAX_UPLOADS_PER_SESSION) &&
      usage.sessionPurposeCount <= perPurpose &&
      usage.addressSessions <= settings.maxUploadSessionsPerHour;
  } finally {
    if (!allowed) await deps.store.discardUpload(reservationId);
  }
  if (!allowed) return { ok: false, status: 429, message: UPLOAD_REFUSED_MESSAGE };

  let stored: Awaited<ReturnType<PrivateImageStorage["storeImage"]>>;
  try {
    stored = await deps.storage.storeImage(input.bytes, input.purpose);
  } catch (error: unknown) {
    await deps.store.discardUpload(reservationId);
    throw error;
  }
  if (!stored.ok) {
    await deps.store.discardUpload(reservationId);
    return stored.reason === "unavailable"
      ? { ok: false, status: 503, message: UPLOAD_UNAVAILABLE_MESSAGE }
      : { ok: false, status: 400, message: "That image could not be read. Try saving it again as a JPEG." };
  }
  // The record now points at the stored image: if the form is never sent, this is how the
  // image is found and deleted later. If the record cannot be updated, the stored image is
  // written down on its own so the clean-up still finds it, and no ticket is handed out.
  let completed = false;
  try {
    completed = await deps.store.completeUpload(reservationId, {
      objectKey: stored.image.objectKey,
      sizeBytes: stored.image.sizeBytes,
    });
  } finally {
    if (!completed) {
      await deps.store.trackOrphan(stored.image.objectKey).catch(() => undefined);
      await deps.store.discardUpload(reservationId).catch(() => undefined);
    }
  }
  if (!completed) return { ok: false, status: 503, message: UPLOAD_UNAVAILABLE_MESSAGE };
  await deps.afterAccepted?.().catch(() => undefined);
  const ticket = sealUploadTicket(
    {
      sessionId: session.sessionId,
      purpose: input.purpose,
      objectKey: stored.image.objectKey,
      mimeType: stored.image.mimeType,
      sha256: stored.image.sha256,
      width: stored.image.width,
      height: stored.image.height,
      sizeBytes: stored.image.sizeBytes,
      expiresAt: now.getTime() + UPLOAD_TICKET_TTL_MS,
    },
    deps.ticketKey as Uint8Array
  );
  return {
    ok: true,
    ticket,
    width: stored.image.width,
    height: stored.image.height,
    sizeBytes: stored.image.sizeBytes,
    purpose: input.purpose,
  };
}
