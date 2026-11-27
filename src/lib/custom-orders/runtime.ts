import "server-only";
/**
 * Wires the custom order use cases to the real database, private storage and (later) email.
 * Pages, actions and routes import from here; the use cases themselves stay free of I/O.
 */
import crypto from "node:crypto";
import { UploadService } from "@/lib/services/UploadService";
import type { CustomOrderNotifier, PrivateImageStorage } from "./ports";
import { prismaCustomRequestStore } from "./request-store";
import type { SubmitRequestDeps } from "./submit-request";
import type { UploadFileDeps } from "./upload-file";
import {
  deriveReceiptKey,
  deriveUploadTicketKey,
  newUploadSession,
  sealUploadSession,
} from "./upload-ticket";

/** Folder names in private storage. Fixed here; never taken from a request. */
const STORAGE_FOLDER = { PHOTO: "custom-request-photos", REFERENCE: "custom-request-references" } as const;

let devFallbackSecret: string | null = null;

/**
 * The server secret that seals upload tickets and the confirmation receipt: the signing secret
 * the site already requires for guest sessions. Outside production a random one is made for
 * the life of the process, so the form works on a developer's machine. In production a
 * missing secret means tickets cannot be sealed, and uploads are reported as unavailable.
 */
function serverSecret(): string | null {
  const configured = process.env.ANON_SESSION_SECRET?.trim() ?? "";
  if (configured.length >= 32) return configured;
  if (process.env.NODE_ENV === "production") return null;
  if (!devFallbackSecret) devFallbackSecret = crypto.randomBytes(32).toString("hex");
  return devFallbackSecret;
}

export function uploadTicketKey(): Uint8Array | null {
  const secret = serverSecret();
  return secret ? deriveUploadTicketKey(secret) : null;
}

export function receiptKey(): Uint8Array | null {
  const secret = serverSecret();
  return secret ? deriveReceiptKey(secret) : null;
}

function blobConfigured(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.VERCEL_BLOB_READ_WRITE_TOKEN?.trim()
  );
}

/** Private storage through the service the rest of the site uses (never a public address). */
export const privateImageStorage: PrivateImageStorage = {
  isConfigured() {
    // Outside production the service keeps files in a private local folder, so uploads work
    // on a developer's machine without a storage account.
    return blobConfigured() || process.env.NODE_ENV !== "production";
  },
  async storeImage(bytes, purpose) {
    const stored = await UploadService.uploadImage(bytes, "upload", STORAGE_FOLDER[purpose]);
    if (
      !stored.success ||
      !stored.objectKey ||
      !stored.mimeType ||
      !stored.sha256 ||
      !stored.width ||
      !stored.height ||
      !stored.sizeBytes
    ) {
      return stored.statusCode === 400
        ? { ok: false, reason: "invalid", message: "The image could not be read" }
        : { ok: false, reason: "unavailable", message: "Private storage is unavailable" };
    }
    return {
      ok: true,
      image: {
        objectKey: stored.objectKey,
        mimeType: stored.mimeType,
        sha256: stored.sha256,
        width: stored.width,
        height: stored.height,
        sizeBytes: stored.sizeBytes,
      },
    };
  },
};

/**
 * Emails arrive with task CO-06. Until then nothing is sent: the customer is shown the private
 * link once on the confirmation page, and this line records that the email was skipped, with
 * the request number only (no address, no name, no link).
 */
export const pendingEmailNotifier: CustomOrderNotifier = {
  async requestReceived(notice) {
    console.info(`[CustomOrders] Email skipped for request ${notice.requestNumber}: not built yet`);
    return { emailedCustomer: false };
  },
};

export function submitRequestDeps(): SubmitRequestDeps {
  return {
    store: prismaCustomRequestStore,
    notifier: pendingEmailNotifier,
    now: () => new Date(),
    ticketKey: uploadTicketKey(),
  };
}

export function uploadFileDeps(): UploadFileDeps {
  return {
    store: prismaCustomRequestStore,
    storage: privateImageStorage,
    now: () => new Date(),
    ticketKey: uploadTicketKey(),
  };
}

/** A fresh sealed upload session for one showing of the form, or "" when uploads are off. */
export function issueUploadSession(): string {
  const key = uploadTicketKey();
  return key ? sealUploadSession(newUploadSession(new Date()), key) : "";
}

export { prismaCustomRequestStore as customRequestStore };
