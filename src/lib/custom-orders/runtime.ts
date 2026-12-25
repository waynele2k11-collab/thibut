import { deriveViewPassKey } from "./view-pass";
import "server-only";
/**
 * Wires the custom order use cases to the real database, private storage and (later) email.
 * Pages, actions and routes import from here; the use cases themselves stay free of I/O.
 */
import crypto from "node:crypto";
import { occasionIndex } from "@/lib/catalog/categoryTree";
import { loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { UploadService } from "@/lib/services/UploadService";
import { onlinePaymentsOpen } from "@/lib/payments/gate";
import {
  deriveAdminLinkKey,
  deriveAdminNoticeKey,
  openAdminNotice,
  sealAdminNotice,
} from "./admin-notice";
import { looksLikeRealStripeKey, usableServerSecret } from "./config-checks";
import { customOrderEmailConfigured, customOrderEmailProblem, customOrderNotifier } from "./emails";
import type { PrivateImageStorage, StoreImageResult } from "./ports";
import { privateFileStore } from "./private-files";
import { prismaCustomRequestStore } from "./request-store";
import type { SubmitPersonalizedDeps } from "./submit-personalized";
import type { SubmitRequestDeps } from "./submit-request";
import { prismaTemplateStore } from "./template-store";
import type { TemplateDeps } from "./templates";
import type { UploadFileDeps } from "./upload-file";
import { MAX_STORED_IMAGE_BYTES, MAX_UPLOAD_DIMENSION } from "./upload-rules";
import { sweepOrphanUploads, swapUploadStillOpen, type WorkflowDeps } from "./workflow";
import { prismaWorkflowStore } from "./workflow-store";
import {
  deriveDepositReturnKey,
  deriveReceiptKey,
  deriveUploadTicketKey,
  newSwapUploadSession,
  newUploadSession,
  sealUploadSession,
  type UploadFormKind,
} from "./upload-ticket";

/** Folder names in private storage. Fixed here; never taken from a request. */
const STORAGE_FOLDER = { PHOTO: "custom-request-photos", REFERENCE: "custom-request-references" } as const;
const PROOF_FOLDER = "custom-request-proofs";
const TEMPLATE_LAYER_FOLDER = "design-template-layers";

let devFallbackSecret: string | null = null;

/**
 * The server secret that seals upload tickets and the confirmation receipt: the signing secret
 * the site already requires for guest sessions. Outside production a random one is made for
 * the life of the process, so the form works on a developer's machine. In production a
 * missing secret means tickets cannot be sealed, and uploads are reported as unavailable.
 */
function serverSecret(): string | null {
  // A value copied from an example file is known to everyone: it counts as missing.
  const configured = usableServerSecret(process.env.ANON_SESSION_SECRET);
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") return null;
  if (!devFallbackSecret) devFallbackSecret = crypto.randomBytes(32).toString("hex");
  return devFallbackSecret;
}

/**
 * A keyed hash of a visitor's network address, for the per-address caps counted in the
 * database. The address itself is never stored. Null when no server secret is available.
 */
export function clientHashFor(clientIp: string): string | null {
  const secret = serverSecret();
  if (!secret || !clientIp) return null;
  const key = crypto.hkdfSync(
    "sha256",
    Buffer.from(secret, "utf8"),
    Buffer.from("thibut-custom-orders", "utf8"),
    Buffer.from("client-address", "utf8"),
    32
  );
  return crypto.createHmac("sha256", Buffer.from(key)).update(clientIp).digest("hex").slice(0, 40);
}

export function uploadTicketKey(): Uint8Array | null {
  const secret = serverSecret();
  return secret ? deriveUploadTicketKey(secret) : null;
}

export function receiptKey(): Uint8Array | null {
  const secret = serverSecret();
  return secret ? deriveReceiptKey(secret) : null;
}

/** Seals the tokenless Stripe deposit return cookie (audit W4A-C1). A key of its own. */
export function depositReturnKey(): Uint8Array | null {
  const secret = serverSecret();
  return secret ? deriveDepositReturnKey(secret) : null;
}

/** Signs the pass of the private page's language redirect (view-pass.ts). A key of its own. */
export function viewPassKey(): Uint8Array | null {
  const secret = serverSecret();
  return secret ? deriveViewPassKey(secret) : null;
}

/** Seals the customer link the admin is shown once. A key of its own, not the receipt's. */
export function adminLinkKey(): Uint8Array | null {
  const secret = serverSecret();
  return secret ? deriveAdminLinkKey(secret) : null;
}

/** The value for `?notice=` or `?error=` on an admin page, or "" when it cannot be signed. */
export function signAdminNotice(kind: "notice" | "error", path: string, message: string): string {
  const secret = serverSecret();
  return secret ? sealAdminNotice({ kind, path, message }, deriveAdminNoticeKey(secret), new Date()) : "";
}

/** The sentence to show, or null: only one this server signed for this page in the last minutes. */
export function readAdminNotice(kind: "notice" | "error", path: string, value: unknown): string | null {
  const secret = serverSecret();
  if (!secret) return null;
  return openAdminNotice(value, { kind, path }, deriveAdminNoticeKey(secret), new Date());
}

function blobConfigured(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.VERCEL_BLOB_READ_WRITE_TOKEN?.trim()
  );
}

/** Private storage through the service the rest of the site uses (never a public address). */
async function storeIn(folder: string, bytes: Uint8Array): Promise<StoreImageResult> {
    // Refused before decoding when over about 40 megapixels; the re-written image is capped too.
    const stored = await UploadService.uploadImage(bytes, "upload", folder, {
      maxBytes: MAX_STORED_IMAGE_BYTES,
      maxDimension: MAX_UPLOAD_DIMENSION,
    });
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
  return looksLikeRealStripeKey(process.env.STRIPE_SECRET_KEY);
}

/**
 * Live per-environment gate for custom-order deposits (CLAUDE.md rule 6 / Wave 4a):
 * true ONLY when PaymentSettings (`OFF | TEST | LIVE`) is open AND a matching Stripe key is
 * loaded for this environment. Always returns false while PaymentSettings is OFF.
 */
export async function customOrderPaymentsOpen(): Promise<boolean> {
  return onlinePaymentsOpen();
}

/**
 * Everything the admin pages, the customer link and the retention buttons need.
 * Defaults `paymentsOpen` to `false` (fail closed per CLAUDE.md rule 6 / audit W4A-C2):
 * callers that need live payment state must pass `await customOrderPaymentsOpen()`.
 */
export function workflowDeps(paymentsOpen = false): WorkflowDeps {
  return {
    store: prismaWorkflowStore,
    notifier: customOrderNotifier,
    files: privateFileStore,
    now: () => new Date(),
    paymentsConfigured: paymentsOpen,
    emailConfigured: customOrderEmailConfigured(),
    emailProblem: customOrderEmailProblem(),
    storeProof: (bytes) => storeIn(PROOF_FOLDER, bytes),
    findSizeOption: (variantId) => prismaCustomRequestStore.findCustomSizeOption(variantId),
    // A Personalized photo swap carries upload tickets, opened with the same key as the form's.
    ticketKey: uploadTicketKey(),
  };
}

/** Deletes a privately stored file; one that will not go is written down to be tried again. */
export async function removeStoredFile(objectKey: string): Promise<boolean> {
  let gone = false;
  try {
    gone = await privateFileStore.remove(objectKey);
  } catch {
    gone = false;
  }
  if (!gone) await prismaCustomRequestStore.trackOrphan(objectKey).catch(() => undefined);
  return gone;
}

/** Personalized templates: the admin's page and routes, and the storefront's reads. */
export function templateDeps(): TemplateDeps {
  return {
    store: prismaTemplateStore,
    storeLayer: (bytes) => storeIn(TEMPLATE_LAYER_FOLDER, bytes),
    removeFile: async (objectKey) => {
      let gone = false;
      try {
        gone = await privateFileStore.remove(objectKey);
      } catch {
        gone = false;
      }
      // Not deleted: written down so the clean-up of abandoned files tries again.
      if (!gone) await prismaCustomRequestStore.trackOrphan(objectKey).catch(() => undefined);
    },
  };
}

export function submitPersonalizedDeps(paymentsOpen = false): SubmitPersonalizedDeps {
  return {
    store: prismaCustomRequestStore,
    templates: prismaTemplateStore,
    notifier: customOrderNotifier,
    now: () => new Date(),
    ticketKey: uploadTicketKey(),
    paymentsConfigured: paymentsOpen,
  };
}

export function submitRequestDeps(): SubmitRequestDeps {
  return {
    store: prismaCustomRequestStore,
    notifier: customOrderNotifier,
    now: () => new Date(),
    ticketKey: uploadTicketKey(),
    // The collections and occasions a request may name are the visible categories in admin.
    loadOccasions: async () => occasionIndex(await loadCategoryTree()),
  };
}

export function uploadFileDeps(): UploadFileDeps {
  return {
    store: prismaCustomRequestStore,
    storage: privateImageStorage,
    now: () => new Date(),
    ticketKey: uploadTicketKey(),
    // A small, bounded clean-up of abandoned images rides along with each accepted upload.
    afterAccepted: () => sweepOrphanUploads(workflowDeps()),
    // A replacement photo uploads only while its request can still take one (review PT-M4, W4A-C2).
    swapStillOpen: async (swap) => swapUploadStillOpen(workflowDeps(await customOrderPaymentsOpen()), swap),
  };
}

/**
 * A fresh sealed upload session for one showing of one form, or "" when uploads are off. The
 * session says which form it is for, and only that form accepts it.
 */
export function issueUploadSession(form: UploadFormKind): string {
  const key = uploadTicketKey();
  return key ? sealUploadSession(newUploadSession(new Date(), form), key) : "";
}

/**
 * A sealed upload session for replacement photos, issued only by the customer's private page:
 * bound to that request and to the hash of the link the page was opened with, and short-lived.
 * "" when uploads are off.
 */
export function issueSwapUploadSession(requestId: string, linkTokenHash: string): string {
  const key = uploadTicketKey();
  return key ? sealUploadSession(newSwapUploadSession(new Date(), requestId, linkTokenHash), key) : "";
}

export { prismaCustomRequestStore as customRequestStore, prismaTemplateStore as templateStore };
