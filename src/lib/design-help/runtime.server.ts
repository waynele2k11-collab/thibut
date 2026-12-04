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
import { chicagoDay, runsLeft } from "./limits";

const access = designHelpAccess(
  () => prisma as unknown as DesignHelpDb,
  (line) => console.error(line)
);

export const designHelp = access;

/** True when an image-service key that could work is configured. Never returns the key. */
export function imageGenerationConfigured(): boolean {
  return imageKeyUsable(process.env.FAL_KEY);
}

/** One run at a time for one admin on this server; the rate limit covers other servers. */
const running = new Set<string>();

export function generateDeps(): GenerateDeps {
  return {
    keyUsable: imageGenerationConfigured(),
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
    generate: (input) => visualAI.generateTextFreeBackgroundSet(input),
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

export interface DesignHelpPanelInfo {
  configured: boolean;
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
  return {
    configured: imageGenerationConfigured(),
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
