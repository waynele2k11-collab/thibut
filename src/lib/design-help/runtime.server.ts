import "server-only";
/**
 * Design help wired to this site: the database, private storage, the image service and the
 * rate limiter. Routes, pages and actions import from here; the rules live in the files
 * beside this one and are free of I/O.
 */
import prisma from "@/lib/prisma";
import { visualAI } from "@/lib/ai/visual-provider";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { removeStoredFile, storeConceptImage } from "@/lib/custom-orders/runtime";
import { isClosedStatus, type DesignRequestStatus } from "@/lib/custom-orders/status";
import { checkDistributedRateLimit } from "@/lib/security/rate-limit";
import { designHelpAccess, type DesignHelpDb, type StoredConcept } from "./access";
import { sweepExpiredConcepts } from "./concept-retention";
import { imageKeyUsable } from "./config";
import { keepsConcepts, type GenerateDeps } from "./generate";
import { generateGoogleSet, type GoogleCreate } from "./google-set";
import type { DecodedImage } from "./image-data";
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
 * One call to Google's image model through the installed SDK (@google/genai, the Interactions
 * API: `ai.interactions.create`). The key is read here, on the server, and goes only into the
 * SDK's client. No retry (a retried call could be charged twice and would outlast the run's
 * time limit), no redirect, nothing cached. The SDK is loaded only when Google is used.
 */
const googleCreate: GoogleCreate = async (params, { timeoutMs }) => {
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: (process.env.GEMINI_API_KEY ?? "").trim() });
  return ai.interactions.create(params, {
    timeout: timeoutMs,
    maxRetries: 0,
    fetchOptions: { signal: AbortSignal.timeout(Math.max(1, timeoutMs)), cache: "no-store", redirect: "error" },
  });
};

/** Images that are not kept share one answer: a large one is re-written as a smaller JPEG. */
async function fitForAnswer(bytes: Uint8Array, maxBytes: number): Promise<DecodedImage | null> {
  try {
    const sharp = (await import("sharp")).default;
    // The same picture first, at falling quality; then smaller pictures.
    for (const [scale, quality] of [[1, 88], [1, 80], [1, 72], [0.75, 78], [0.6, 76], [0.5, 74]] as const) {
      let pipeline = sharp(bytes, { failOn: "error", limitInputPixels: 40_000_000 }).rotate();
      if (scale < 1) {
        const meta = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
        if (!meta.width) return null;
        pipeline = pipeline.resize({ width: Math.max(256, Math.round(meta.width * scale)), withoutEnlargement: true });
      }
      const out = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
      if (out.byteLength <= maxBytes) return { bytes: new Uint8Array(out), mimeType: "image/jpeg" };
    }
    return null;
  } catch {
    return null;
  }
}

/** One run at a time for one admin on this server; the rate limit covers other servers. */
const running = new Set<string>();

export function generateDeps(): GenerateDeps {
  return {
    keys: imageProviderKeys(),
    loadImageSettings: () => access.loadImageSettings(),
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
    async findRequest(requestId) {
      // The id, the tier and the status only. The brief, the wording and the contact details are not read.
      const row = await prisma.designRequest.findUnique({ where: { id: requestId }, select: { id: true, tier: true, status: true } });
      return row ? { id: row.id, tier: row.tier, status: row.status } : null;
    },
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
    fitForAnswer,
    async storeConcept(bytes) {
      const stored = await storeConceptImage(bytes);
      return stored.ok ? stored.image : null;
    },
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
}> {
  const keys = imageProviderKeys();
  const settings = await access.loadImageSettings();
  const choice = resolveProvider(settings.provider, keys);
  return {
    keys,
    setting: settings.provider,
    imageSize: settings.imageSize,
    inUse: choice.ok ? panelProvider(choice, settings.imageSize) : null,
    problem: choice.ok ? null : choice.message,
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
  dailyRuns: number;
  /** Null when today's runs cannot be counted (migration 0013 not applied). */
  runsLeft: number | null;
  /** True when the editor was opened from an open Custom request: its concepts are kept. */
  keeps: boolean;
  /** True when the request the editor was opened from is closed: nothing is made for it. */
  requestClosed: boolean;
  requestId: string | null;
  concepts: { id: string; width: number; height: number }[];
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
    dailyRuns,
    runsLeft: used === null ? null : runsLeft(dailyRuns, used),
    keeps: custom && !requestClosed,
    requestClosed,
    requestId: request?.requestId ?? null,
    concepts: concepts.map(({ id, width, height }) => ({ id, width, height })),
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
