/**
 * Temporary images of design help (migration 0015): generated backgrounds of runs that belong
 * to no Custom request. Pure rules; the database and storage are passed in.
 *
 * They are private to the admin who made them, hold nothing about a customer, and go when he
 * discards them, when a later set of his replaces them, and here: with the admin's "Delete
 * expired files" button once they are older than a day. Nothing is scheduled.
 */
import type { TempImageFile } from "./access";

export const TEMP_IMAGE_KEEP_HOURS = 24;
export const TEMP_SWEEP_PAGE = 100;
export const TEMP_SWEEP_MAX_PAGES = 5;

export interface TempSweepDeps {
  listOld(before: Date, skip: number, take: number): Promise<TempImageFile[]>;
  /** Marks the row first, so the image is no longer served whatever happens to the file. */
  markDeleted(imageId: string, now: Date): Promise<boolean>;
  removeFile(objectKey: string): Promise<boolean>;
  now(): Date;
  keepHours: number;
}

export function tempImageCutoff(now: Date, keepHours: number = TEMP_IMAGE_KEEP_HOURS): Date {
  return new Date(now.getTime() - keepHours * 60 * 60 * 1000);
}

/** One press: page after page until a page comes back short, or the page limit. */
export async function sweepOldTempImages(
  deps: TempSweepDeps,
  pageSize = TEMP_SWEEP_PAGE,
  maxPages = TEMP_SWEEP_MAX_PAGES
): Promise<{ deleted: number; failed: number; remaining: boolean }> {
  const now = deps.now();
  const before = tempImageCutoff(now, deps.keepHours);
  let deleted = 0;
  let failed = 0;
  for (let page = 0; page < maxPages; page += 1) {
    // A row that could not be marked stays in the list: the next page steps past it.
    const rows = await deps.listOld(before, failed, pageSize);
    for (const image of rows) {
      if (!(await deps.markDeleted(image.id, now))) {
        failed += 1;
        continue;
      }
      // Marked: it is gone from the list. A file that will not go is tried again elsewhere.
      await deps.removeFile(image.objectKey);
      deleted += 1;
    }
    if (rows.length < pageSize) return { deleted, failed, remaining: false };
  }
  return { deleted, failed, remaining: true };
}
