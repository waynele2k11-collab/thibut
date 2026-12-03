import "server-only";
/**
 * Design help wired to this site: the database, private storage, the image service and the
 * rate limiter. Routes, pages and actions import from here; the rules live in the files
 * beside this one and are free of I/O.
 */
import prisma from "@/lib/prisma";
import { visualAI } from "@/lib/ai/visual-provider";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER, isPastRetention } from "@/lib/custom-orders/retention";
import { removeStoredFile, storeConceptImage } from "@/lib/custom-orders/runtime";
import type { DesignRequestStatus } from "@/lib/custom-orders/status";
import { checkDistributedRateLimit } from "@/lib/security/rate-limit";
import { designHelpAccess, type DesignHelpDb, type StoredConcept } from "./access";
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
      // The id and the tier only. The brief, the wording and the contact details are not read.
      const row = await prisma.designRequest.findUnique({ where: { id: requestId }, select: { id: true, tier: true } });
      return row ? { id: row.id, tier: row.tier } : null;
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
  /** True when the editor was opened from a Custom request: its concepts are kept. */
  keeps: boolean;
  requestId: string | null;
  concepts: { id: string; width: number; height: number }[];
}

/** What the editor's Background panel is told when the page is opened. Never throws. */
export async function loadDesignHelpPanelInfo(
  request: { requestId: string; tier: "Custom" | "Personalized" } | null
): Promise<DesignHelpPanelInfo> {
  const dailyRuns = await access.loadDailyRuns();
  const used = await access.usedOn(chicagoDay(new Date()));
  const keeps = request !== null && keepsConcepts(request.tier === "Custom" ? "CUSTOM" : "PERSONALIZED");
  const concepts: StoredConcept[] = keeps && request ? await access.listConcepts(request.requestId) : [];
  return {
    configured: imageGenerationConfigured(),
    dailyRuns,
    runsLeft: used === null ? null : runsLeft(dailyRuns, used),
    keeps,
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

/** "Discard": the concept is no longer listed and its stored file is deleted. */
export async function discardConcept(requestId: string, conceptId: string): Promise<boolean> {
  const concept = await access.findConcept(requestId, conceptId);
  if (!concept) return false;
  const gone = await removeStoredFile(concept.objectKey);
  const marked = await access.markDiscarded(concept.id, new Date(), gone);
  if (marked) {
    await prisma.designRequestEvent
      .create({ data: { requestId, actor: "ADMIN", type: "BACKGROUND_CONCEPT_DISCARDED", detail: { fileDeleted: gone } } })
      .catch(() => undefined);
  }
  return marked;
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

/** With "Delete expired files": concept files of requests past their retention date. */
export async function deleteExpiredConceptFiles(batch = 200): Promise<{ deleted: number; failed: number }> {
  const now = new Date();
  // No request's files go sooner than the shortest retention period.
  const closedBefore = new Date(now.getTime() - RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER * 24 * 60 * 60 * 1000);
  let deleted = 0;
  let failed = 0;
  for (const concept of await access.listFilesOfClosed(closedBefore, batch)) {
    // The same rule as the request's other files decides; the query only narrows.
    if (!isPastRetention(concept.status as DesignRequestStatus, concept.closedAt, now)) continue;
    if (await removeStoredFile(concept.objectKey)) {
      await access.markDeleted(concept.id, now);
      deleted += 1;
    } else {
      failed += 1;
    }
  }
  return { deleted, failed };
}
