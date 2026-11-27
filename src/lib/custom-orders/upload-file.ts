/**
 * Use case: one image is uploaded ahead of the form (docs/CUSTOM_ORDER_PLAN.md, section 9).
 * Checks the bytes, stores the image privately through the storage port and returns a sealed
 * ticket for the form to carry. The file name the browser sent is never stored or logged.
 */
import type { CustomRequestStore, PrivateImageStorage } from "./ports";
import {
  MAX_UPLOADS_PER_SESSION,
  UPLOAD_UNAVAILABLE_MESSAGE,
  checkUploadCandidate,
  isUploadPurpose,
  type UploadPurpose,
} from "./upload-rules";
import { UPLOAD_TICKET_TTL_MS, openUploadSession, sealUploadTicket } from "./upload-ticket";

export interface UploadFileDeps {
  store: Pick<CustomRequestStore, "countSessionUploads" | "recordPendingUpload">;
  storage: PrivateImageStorage;
  now: () => Date;
  /** Null when tickets cannot be sealed on this deployment (no server secret). */
  ticketKey: Uint8Array | null;
}

export type UploadFileResult =
  | { ok: true; ticket: string; width: number; height: number; sizeBytes: number; purpose: UploadPurpose }
  | { ok: false; status: 400 | 403 | 429 | 503; message: string };

export function uploadsAvailable(deps: Pick<UploadFileDeps, "storage" | "ticketKey">): boolean {
  return deps.ticketKey !== null && deps.storage.isConfigured();
}

export async function uploadRequestFile(
  deps: UploadFileDeps,
  input: { bytes: Uint8Array; purpose: unknown; session: unknown }
): Promise<UploadFileResult> {
  if (!isUploadPurpose(input.purpose)) {
    return { ok: false, status: 400, message: "That upload is not valid." };
  }
  if (!uploadsAvailable(deps)) {
    return { ok: false, status: 503, message: UPLOAD_UNAVAILABLE_MESSAGE };
  }
  const now = deps.now();
  const session = openUploadSession(input.session, deps.ticketKey as Uint8Array, now);
  if (!session) {
    return {
      ok: false,
      status: 403,
      message: "This page has been open too long. Reload it and add your images again.",
    };
  }
  const checked = checkUploadCandidate(input.bytes);
  if (!checked.ok) return { ok: false, status: 400, message: checked.message };
  if ((await deps.store.countSessionUploads(session.sessionId)) >= MAX_UPLOADS_PER_SESSION) {
    return { ok: false, status: 429, message: "Too many images were uploaded from this page." };
  }

  const stored = await deps.storage.storeImage(input.bytes, input.purpose);
  if (!stored.ok) {
    return stored.reason === "unavailable"
      ? { ok: false, status: 503, message: UPLOAD_UNAVAILABLE_MESSAGE }
      : { ok: false, status: 400, message: "That image could not be read. Try saving it again as a JPEG." };
  }
  // Recorded before the ticket is handed out: if the form is never sent, this row is how the
  // stored image is found and deleted later.
  await deps.store.recordPendingUpload({
    sessionId: session.sessionId,
    objectKey: stored.image.objectKey,
    purpose: input.purpose,
    sizeBytes: stored.image.sizeBytes,
    createdAt: now,
  });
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
