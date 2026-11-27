import "server-only";
/**
 * Wires the custom order use cases to the real database, private storage and (later) email.
 * Pages, actions and routes import from here; the use cases themselves stay free of I/O.
 */
import crypto from "node:crypto";
import { UploadService } from "@/lib/services/UploadService";
import { customOrderEmailConfigured, customOrderNotifier } from "./emails";
import type { PrivateImageStorage, StoreImageResult } from "./ports";
import { privateFileStore } from "./private-files";
import { prismaCustomRequestStore } from "./request-store";
import type { SubmitRequestDeps } from "./submit-request";
import type { UploadFileDeps } from "./upload-file";
import type { WorkflowDeps } from "./workflow";
import { prismaWorkflowStore } from "./workflow-store";
import {
  deriveReceiptKey,
  deriveUploadTicketKey,
  newUploadSession,
  sealUploadSession,
} from "./upload-ticket";

/** Folder names in private storage. Fixed here; never taken from a request. */
const STORAGE_FOLDER = { PHOTO: "custom-request-photos", REFERENCE: "custom-request-references" } as const;
const PROOF_FOLDER = "custom-request-proofs";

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
async function storeIn(folder: string, bytes: Uint8Array): Promise<StoreImageResult> {
    const stored = await UploadService.uploadImage(bytes, "upload", folder);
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
}

export const privateImageStorage: PrivateImageStorage = {
  isConfigured() {
    // Outside production the service keeps files in a private local folder, so uploads work
    // on a developer's machine without a storage account.
    return blobConfigured() || process.env.NODE_ENV !== "production";
  },
  storeImage(bytes, purpose) {
    return storeIn(STORAGE_FOLDER[purpose], bytes);
  },
};

/**
 * True when the payment provider's secret key is present (and is not the placeholder the code
 * falls back to). Deposits apply only then; see `depositsActive` in settings.ts.
 */
export function paymentsConfigured(): boolean {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  return key.length > 0 && key !== "sk_test_placeholder" && !key.includes("placeholder");
}

/** Everything the admin pages, the customer link and the retention buttons need. */
export function workflowDeps(): WorkflowDeps {
  return {
    store: prismaWorkflowStore,
    notifier: customOrderNotifier,
    files: privateFileStore,
    now: () => new Date(),
    paymentsConfigured: paymentsConfigured(),
    emailConfigured: customOrderEmailConfigured(),
    storeProof: (bytes) => storeIn(PROOF_FOLDER, bytes),
    findSizeOption: (variantId) => prismaCustomRequestStore.findCustomSizeOption(variantId),
  };
}

export function submitRequestDeps(): SubmitRequestDeps {
  return {
    store: prismaCustomRequestStore,
    notifier: customOrderNotifier,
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
