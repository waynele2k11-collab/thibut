import "server-only";
/**
 * Design help wired to this site: the database, private storage, the image service and the
 * rate limiter. Routes, pages and actions import from here; the rules live in the files
 * beside this one and are free of I/O.
 */
import prisma from "@/lib/prisma";
import { visualAI } from "@/lib/ai/visual-provider";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { removeStoredFile } from "@/lib/custom-orders/runtime";
import { isClosedStatus, type DesignRequestStatus } from "@/lib/custom-orders/status";
import { checkDistributedRateLimit } from "@/lib/security/rate-limit";
import { designHelpAccess, type DesignHelpDb, type StoredConcept } from "./access";
import { sweepExpiredConcepts } from "./concept-retention";
import { imageKeyUsable } from "./config";
import { keepsConcepts, type GenerateDeps } from "./generate";
import { encodeJpegOnce } from "./encode.server";
import { enlargeOnce } from "./enlarge.server";
import {
  GOOGLE_DEBUG_REFUSAL_TEXT,
  googleClientOptions,
  googleDebugOn,
  makeGoogleCreate,
  type GoogleInteractionsClient,
} from "./google-client";
import { generateGoogleSet } from "./google-set";
import { writePrivateImage } from "./image-store.server";
import { SETTINGS_UNREADABLE_TEXT } from "./generate";
import { TEMP_IMAGE_KEEP_HOURS, sweepOldTempImages } from "./temp-images";
import { statusClass } from "./outcome";
import {
  UPSCALE_MODEL,
  UPSCALE_RESULT_MAX_BYTES,
  falErrorDetail,
  fetchAllowedImage,
  type FalUpscaleOutcome,
  type UpscaleDeps,
} from "./upscale";
import { chicagoDay, runsLeft } from "./limits";
import {
  providerInfo,
  resolveProvider,
  type GoogleImageSize,
  type ImageProviderId,
  type ProviderKeys,
  type ProviderSetting,
} from "./providers";

const access = designHelpAccess(
  () => prisma as unknown as DesignHelpDb,
  (line) => console.error(line)
);

export const designHelp = access;

/** Which image services have a key that could work. Never returns a key. */
export function imageProviderKeys(): ProviderKeys {
  return { google: imageKeyUsable(process.env.GEMINI_API_KEY), fal: imageKeyUsable(process.env.FAL_KEY) };
}

/** True when at least one image service has a key that could work. */
export function imageGenerationConfigured(): boolean {
  const keys = imageProviderKeys();
  return keys.google || keys.fal;
}

/**
 * Google's image model through the installed SDK (@google/genai, `ai.interactions.create`).
 * The key is read here, on the server, and goes only into the SDK's client, which is built
 * with the public Gemini address and API version written out (google-client.ts), so no
 * environment variable can send the key or the prompt elsewhere. The SDK is loaded only when
 * Google is used.
 */
const googleCreate = makeGoogleCreate(async () => {
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI(googleClientOptions((process.env.GEMINI_API_KEY ?? "").trim())) as unknown as GoogleInteractionsClient;
});

/** One sentence when Google must not be called right now (the SDK would print the key); else null. */
export function googleBlockedText(): string | null {
  return googleDebugOn(process.env.GOOGLE_GENAI_DEBUG) ? GOOGLE_DEBUG_REFUSAL_TEXT : null;
}

/** A request's id, tier and status only. The brief, the wording and the contact details are not read. */
async function findRequestTier(requestId: string): Promise<{ id: string; tier: string; status: string } | null> {
  const row = await prisma.designRequest.findUnique({ where: { id: requestId }, select: { id: true, tier: true, status: true } });
  return row ? { id: row.id, tier: row.tier, status: row.status } : null;
}

/** One run at a time for one admin on this server; the rate limit covers other servers. */
const running = new Set<string>();

export function generateDeps(): GenerateDeps {
  return {
    keys: imageProviderKeys(),
    loadImageSettings: () => access.loadImageSettings(),
    googleBlocked: googleBlockedText(),
    tempAvailable: () => access.tempImagesAvailable(),
    encodeJpeg: encodeJpegOnce,
    begin(adminId) {
      if (running.has(adminId)) return false;
      running.add(adminId);
      return true;
    },
    end(adminId) {
      running.delete(adminId);
    },
    async allowNow(adminId) {
      const result = await checkDistributedRateLimit({
        bucket: "design-help-backgrounds",
        key: adminId,
        limit: 4,
        windowMs: 60_000,
      });
      return result.allowed;
    },
    loadDailyRuns: () => access.loadDailyRuns(),
    reserveRun: (input) => access.reserveRun(input),
    cancelRun: (runId) => access.cancelRun(runId),
    findRequest: findRequestTier,
    // One service per run. Only the fields named here are handed to it.
    generate: (input) =>
      input.provider === "google"
        ? generateGoogleSet(
            { prompt: input.prompt, aspect: input.google.aspect, size: input.google.imageSize, count: input.count, deadlineAt: input.deadlineAt },
            googleCreate
          )
        : visualAI.generateTextFreeBackgroundSet({
            prompt: input.prompt,
            size: input.size,
            count: input.count,
            deadlineAt: input.deadlineAt,
            retryNeedsMs: input.retryNeedsMs,
          }),
    recordRun: (runId, detail) => access.recordRun(runId, detail),
    // Written once, as the bytes are: no re-encode here (prepare.ts decided what is stored).
    storeImage: (kind, image) =>
      writePrivateImage(kind === "concept" ? "custom-request-concepts" : "design-help-temp", image.bytes, image.mimeType, {
        blobToken: process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.VERCEL_BLOB_READ_WRITE_TOKEN?.trim() || null,
        production: process.env.NODE_ENV === "production",
      }),
    saveTempImage: (input) => access.saveTempImage(input),
    dropEarlierTemp: (adminId, exceptRunId) => dropEarlierTempImages(adminId, exceptRunId),
    async removeFile(objectKey) {
      await removeStoredFile(objectKey);
    },
    saveConcept: (input) => access.saveConcept(input),
    async addEvent(requestId, detail) {
      await prisma.designRequestEvent.create({
        data: { requestId, actor: "ADMIN", type: "BACKGROUND_CONCEPTS_MADE", detail: detail as object },
      });
    },
    now: () => new Date(),
  };
}

/** The image service a press would use, as the panel shows it before the press. */
export interface PanelProvider {
  id: ImageProviderId;
  label: string;
  model: string;
  /** Google's size setting; null for fal. */
  imageSize: GoogleImageSize | null;
  /** The other service, when it is set up too. */
  other: { id: ImageProviderId; label: string } | null;
}

/** What Custom Orders, Settings shows about the image services. Never a key. */
export async function loadImageServiceState(): Promise<{
  keys: ProviderKeys;
  setting: ProviderSetting;
  imageSize: GoogleImageSize;
  inUse: PanelProvider | null;
  problem: string | null;
  /** False when the stored setting could not be read (not the same as "none stored"). */
  settingsRead: boolean;
}> {
  const keys = imageProviderKeys();
  const read = await access.loadImageSettings();
  if (!read.ok) {
    // Not "Automatic": a setting that could not be read is shown as that.
    return { keys, setting: "auto", imageSize: "2K", inUse: null, problem: SETTINGS_UNREADABLE_TEXT, settingsRead: false };
  }
  const settings = read.settings;
  const choice = resolveProvider(settings.provider, keys);
  const blocked = choice.ok && choice.provider === "google" ? googleBlockedText() : null;
  return {
    keys,
    setting: settings.provider,
    imageSize: settings.imageSize,
    inUse: choice.ok && !blocked ? panelProvider(choice, settings.imageSize) : null,
    problem: choice.ok ? blocked : choice.message,
    settingsRead: true,
  };
}

function panelProvider(
  choice: Extract<ReturnType<typeof resolveProvider>, { ok: true }>,
  imageSize: GoogleImageSize
): PanelProvider {
  return {
    id: choice.provider,
    label: choice.label,
    model: choice.model,
    imageSize: choice.provider === "google" ? imageSize : null,
    other: choice.other ? { id: choice.other, label: providerInfo(choice.other).label } : null,
  };
}

export interface DesignHelpPanelInfo {
  configured: boolean;
  /** The service the next press uses; null when none, or the chosen one, is set up. */
  provider: PanelProvider | null;
  /** Why there is none, in one sentence. */
  providerProblem: string | null;
  /** False when a run without a Custom request cannot be made yet (migration 0015). */
  tempReady: boolean;
  dailyRuns: number;
  /** Null when today's runs cannot be counted (migration 0013 not applied). */
  runsLeft: number | null;
  /** True when the editor was opened from an open Custom request: its concepts are kept. */
  keeps: boolean;
  /** True when the request the editor was opened from is closed: nothing is made for it. */
  requestClosed: boolean;
  requestId: string | null;
  concepts: { id: string; width: number; height: number }[];
  /** "Upscale" on a generated background (AU-3c). */
  upscale: UpscalePanelInfo;
}

export interface UpscalePanelInfo {
  /** False when upscales cannot be written down yet (migration 0016). */
  ready: boolean;
  /** True when FAL_KEY is set, so "Upscale 2x with AI" can be offered. */
  aiConfigured: boolean;
  dailyAi: number;
  /** Null when today's AI upscales cannot be counted. */
  aiLeft: number | null;
}

/** What the Background panel is told about upscaling. Never throws. */
export async function loadUpscalePanelInfo(): Promise<UpscalePanelInfo> {
  const ready = await access.upscaleAvailable();
  const dailyAi = await access.loadDailyAiUpscales();
  const used = ready ? await access.aiUpscalesUsedOn(chicagoDay(new Date())) : null;
  return { ready, aiConfigured: imageProviderKeys().fal, dailyAi, aiLeft: used === null ? null : runsLeft(dailyAi, used) };
}

/** What the editor's Background panel is told when the page is opened. Never throws. */
export async function loadDesignHelpPanelInfo(
  request: { requestId: string; tier: "Custom" | "Personalized" } | null
): Promise<DesignHelpPanelInfo> {
  const dailyRuns = await access.loadDailyRuns();
  const used = await access.usedOn(chicagoDay(new Date()));
  let requestClosed = false;
  if (request) {
    // The status only; if it cannot be read the press itself is still checked on the server.
    const row = await prisma.designRequest
      .findUnique({ where: { id: request.requestId }, select: { status: true } })
      .catch(() => null);
    requestClosed = row ? isClosedStatus(row.status as DesignRequestStatus) : false;
  }
  const custom = request !== null && keepsConcepts(request.tier === "Custom" ? "CUSTOM" : "PERSONALIZED");
  // Concepts made while the request was open stay listed (to use or discard) until its files are deleted.
  const concepts: StoredConcept[] = custom && request ? await access.listConcepts(request.requestId) : [];
  const service = await loadImageServiceState();
  return {
    configured: service.inUse !== null,
    provider: service.inUse,
    providerProblem: service.problem,
    tempReady: await access.tempImagesAvailable(),
    dailyRuns,
    runsLeft: used === null ? null : runsLeft(dailyRuns, used),
    keeps: custom && !requestClosed,
    requestClosed,
    requestId: request?.requestId ?? null,
    concepts: concepts.map(({ id, width, height }) => ({ id, width, height })),
    upscale: await loadUpscalePanelInfo(),
  };
}

/** The bytes of one concept of that request, for the admin only; null for anything else. */
export async function readConcept(
  requestId: string,
  conceptId: string
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const concept = await access.findConcept(requestId, conceptId);
  if (!concept || !/^image\/(?:jpeg|png|webp)$/.test(concept.mimeType)) return null;
  const bytes = await privateFileStore.read(concept.objectKey);
  return bytes ? { bytes, mimeType: concept.mimeType } : null;
}

/**
 * "Discard": the concept is marked first, so it is no longer listed whatever happens next,
 * and then its stored file is deleted. A file that will not go is written down and tried
 * again by "Delete expired files" (and by "Delete this request's files now").
 */
export async function discardConcept(requestId: string, conceptId: string): Promise<boolean> {
  const concept = await access.findConcept(requestId, conceptId);
  if (!concept) return false;
  const now = new Date();
  if (!(await access.markDiscarded(concept.id, now, false))) return false;
  const gone = await removeStoredFile(concept.objectKey);
  if (gone) await access.markDeleted(concept.id, now);
  await prisma.designRequestEvent
    .create({ data: { requestId, actor: "ADMIN", type: "BACKGROUND_CONCEPT_DISCARDED", detail: { fileDeleted: gone } } })
    .catch(() => undefined);
  return true;
}

/** With "Delete this request's files now": every concept file of that request. */
export async function deleteConceptFilesOf(requestId: string): Promise<{ deleted: number; failed: number }> {
  let deleted = 0;
  let failed = 0;
  for (const concept of await access.listFilesOf(requestId)) {
    if (await removeStoredFile(concept.objectKey)) {
      await access.markDeleted(concept.id, new Date());
      deleted += 1;
    } else {
      failed += 1;
    }
  }
  return { deleted, failed };
}

/**
 * With "Delete expired files": concept files of requests past their retention date. The
 * admin's button runs it; nothing is scheduled.
 */
export function deleteExpiredConceptFiles(): Promise<{ deleted: number; failed: number; remaining: boolean }> {
  return sweepExpiredConcepts({
    listDue: (cutoffs, skip, take) => access.listDueFiles(cutoffs, skip, take),
    removeFile: (objectKey) => removeStoredFile(objectKey),
    markDeleted: (conceptId, now) => access.markDeleted(conceptId, now),
    now: () => new Date(),
  });
}

/** One temporary image, for the admin who made it only; null for anyone or anything else. */
export async function readTempImage(adminId: string, imageId: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const image = await access.findTempImage(adminId, imageId);
  if (!image || !/^image\/(?:jpeg|png)$/.test(image.mimeType)) return null;
  const bytes = await privateFileStore.read(image.objectKey);
  return bytes ? { bytes, mimeType: image.mimeType } : null;
}

/** "Discard" on a temporary image: marked first, then its file is deleted. */
export async function discardTempImage(adminId: string, imageId: string): Promise<boolean> {
  const image = await access.findTempImage(adminId, imageId);
  if (!image) return false;
  if (!(await access.markTempDeleted(image.id, new Date()))) return false;
  // A file that will not go is written down and tried again by the clean-up of abandoned files.
  await removeStoredFile(image.objectKey);
  return true;
}

/** A new set replaces that admin's earlier temporary images. Never throws. */
async function dropEarlierTempImages(adminId: string, exceptRunId: string): Promise<void> {
  try {
    for (const image of await access.listEarlierTempImages(adminId, exceptRunId)) {
      if (await access.markTempDeleted(image.id, new Date())) await removeStoredFile(image.objectKey);
    }
  } catch {
    // The retention button removes what is left after 24 hours.
  }
}

/** With "Delete expired files": temporary images older than a day, whoever made them. */
export function deleteExpiredTempImages(): Promise<{ deleted: number; failed: number; remaining: boolean }> {
  return sweepOldTempImages({
    listOld: (before, skip, take) => access.listOldTempImages(before, skip, take),
    markDeleted: (imageId, now) => access.markTempDeleted(imageId, now),
    removeFile: (objectKey) => removeStoredFile(objectKey),
    now: () => new Date(),
    keepHours: TEMP_IMAGE_KEEP_HOURS,
  });
}

// ── Upscale (AU-3c) ─────────────────────────────────────────────────────────

/** Reads at most `max` bytes of an answer as text; null when it is longer or unreadable. */
async function readAnswerCapped(response: Response, max: number): Promise<string | null> {
  const declared = Number.parseInt(response.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declared) && declared > max) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * The one call to fal's upscaler. The body is exactly what `falUpscaleBody` built: the AI-made
 * background as a `data:` address, and the factor. The key goes in a header and is never
 * logged; fal's own error sentence is cleaned before it is passed on; no redirect is followed.
 */
async function callFalUpscale(body: { image_url: string; scale: number }, deadlineAt: number): Promise<FalUpscaleOutcome> {
  const key = process.env.FAL_KEY?.trim();
  if (!imageKeyUsable(key)) return { reached: false, why: "network", statusClass: null, detail: null };
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) return { reached: false, why: "network", statusClass: null, detail: null };
  const signal = AbortSignal.timeout(Math.max(1, remaining));
  let response: Response;
  try {
    response = await fetch(`https://fal.run/${UPSCALE_MODEL}`, {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      signal,
    });
  } catch (error: unknown) {
    // Cut off by the time limit, fal may already be working (and charging): counted.
    const timedOut = signal.aborted || (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"));
    console.warn("[DesignHelp] Upscale: no answer,", timedOut ? "time limit" : "network");
    return timedOut ? { reached: true, answer: null, problem: "deadline" } : { reached: false, why: "network", statusClass: null, detail: null };
  }
  if (!response.ok) {
    console.warn("[DesignHelp] Upscale: refused,", statusClass(response.status));
    const text = await readAnswerCapped(response, 4_000).catch(() => null);
    return { reached: false, why: "refused", statusClass: statusClass(response.status), detail: text ? falErrorDetail(text) : null };
  }
  try {
    // A data address holds the image as base64 (four characters for three bytes), plus a little JSON.
    const text = await readAnswerCapped(response, Math.ceil(UPSCALE_RESULT_MAX_BYTES / 3) * 4 + 4_096);
    if (text === null) return { reached: true, answer: null, problem: "answer-too-large" };
    return { reached: true, answer: JSON.parse(text) as unknown, problem: null };
  } catch {
    return { reached: true, answer: null, problem: signal.aborted ? "deadline" : "unexpected" };
  }
}

/** One upscale at a time for one admin on this server. */
const upscaling = new Set<string>();

export function upscaleDeps(): UpscaleDeps {
  return {
    falKeyUsable: imageProviderKeys().fal,
    available: () => access.upscaleAvailable(),
    begin(adminId) {
      if (upscaling.has(adminId)) return false;
      upscaling.add(adminId);
      return true;
    },
    end(adminId) {
      upscaling.delete(adminId);
    },
    async allowNow(adminId) {
      const result = await checkDistributedRateLimit({ bucket: "design-help-upscale", key: adminId, limit: 6, windowMs: 60_000 });
      return result.allowed;
    },
    loadDailyAi: () => access.loadDailyAiUpscales(),
    findSource: (kind, id, adminId, requestId) => access.findUpscaleSource(kind, id, adminId, requestId),
    findRequest: findRequestTier,
    readFile: (objectKey) => privateFileStore.read(objectKey),
    start: (input) => access.startUpscale(input),
    cancel: (upscaleId) => access.cancelUpscale(upscaleId),
    finish: (upscaleId, result) => access.finishUpscale(upscaleId, result),
    enlarge: enlargeOnce,
    callFal: callFalUpscale,
    // Only ever given an address that passed `allowedFalMediaUrl` (upscale.ts).
    fetchResult: (url, msLeft) => fetchAllowedImage(url, { fetchFn: (address, init) => fetch(address, init), maxBytes: UPSCALE_RESULT_MAX_BYTES, msLeft }),
    encodeJpeg: encodeJpegOnce,
    storeImage: (kind, image) =>
      writePrivateImage(kind === "concept" ? "custom-request-concepts" : "design-help-temp", image.bytes, image.mimeType, {
        blobToken: process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.VERCEL_BLOB_READ_WRITE_TOKEN?.trim() || null,
        production: process.env.NODE_ENV === "production",
      }),
    saveConcept: (input) => access.saveConcept(input),
    saveTempImage: (input) => access.saveTempImage(input),
    async removeFile(objectKey) {
      await removeStoredFile(objectKey);
    },
    async addEvent(requestId, detail) {
      await prisma.designRequestEvent.create({
        data: { requestId, actor: "ADMIN", type: "BACKGROUND_UPSCALED", detail: detail as object },
      });
    },
    now: () => new Date(),
  };
}
