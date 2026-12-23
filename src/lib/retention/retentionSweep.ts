import "server-only";
import { deleteExpiredApplicationImages } from "@/lib/artists/applicationAdmin";
import { cleanUpSignInRows } from "@/lib/artists/studioAuth";
import { prismaStudioStore } from "@/lib/artists/studioStore";
import { workflowDeps } from "@/lib/custom-orders/runtime";
import { deleteExpiredFiles } from "@/lib/custom-orders/workflow";
import {
  deleteExpiredConceptFiles,
  deleteExpiredTempImages,
  pruneOldUpscaleNotes,
} from "@/lib/design-help/runtime.server";

/**
 * One pass of the shop's retention rules (security audit of 15 Dec 2026, SEC-M2). It used to
 * run only when the founder pressed "Delete expired files" on Custom Orders; the same pass now
 * also runs every day by itself (src/lib/retention/retentionCron.ts), so a privacy promise no
 * longer depends on someone remembering a button.
 *
 * Each part keeps its own rules, batch size and retention period:
 *  - files of custom requests past their retention date, and images from forms never sent;
 *  - generated background concepts of those requests, and temporary backgrounds over a day old;
 *  - sample pictures of artist applications decided more than 30 days ago;
 *  - notes of upscales older than 90 days;
 *  - old studio sign-in rows (keyed hashes only).
 * A part that throws is named in `partsFailed` and the others still run. Nothing here returns
 * or logs anything about a customer: counts only.
 */
export interface RetentionSweepResult {
  requests: number;
  files: number;
  orphans: number;
  sampleImages: number;
  /** Files a store refused to delete this time; they are tried again next time. */
  failed: number;
  /** Work still waiting after this pass (requests, abandoned images, batches). */
  remaining: number;
  /** The parts that threw, by name. */
  partsFailed: string[];
}

export async function runRetentionSweep(): Promise<RetentionSweepResult> {
  const result: RetentionSweepResult = {
    requests: 0,
    files: 0,
    orphans: 0,
    sampleImages: 0,
    failed: 0,
    remaining: 0,
    partsFailed: [],
  };
  const part = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch {
      result.partsFailed.push(name);
    }
  };

  await part("custom-request-files", async () => {
    const files = await deleteExpiredFiles(workflowDeps());
    result.requests += files.requests;
    result.files += files.files;
    result.orphans += files.orphans;
    result.failed += files.failed;
    result.remaining += files.remaining;
  });
  await part("background-concepts", async () => {
    const concepts = await deleteExpiredConceptFiles();
    result.files += concepts.deleted;
    result.failed += concepts.failed;
    if (concepts.remaining) result.remaining += 1;
  });
  await part("temporary-backgrounds", async () => {
    const temp = await deleteExpiredTempImages();
    result.files += temp.deleted;
    result.failed += temp.failed;
    if (temp.remaining) result.remaining += 1;
  });
  await part("application-samples", async () => {
    const samples = await deleteExpiredApplicationImages();
    result.sampleImages += samples.deleted;
    result.failed += samples.failed;
    result.remaining += samples.remaining;
  });
  await part("upscale-notes", async () => {
    await pruneOldUpscaleNotes();
  });
  await part("studio-sign-in-rows", async () => {
    await cleanUpSignInRows({ store: prismaStudioStore, now: () => new Date() }, 1000);
  });
  return result;
}
