/**
 * Deleting the stored files of background concepts whose request is past its retention date
 * (docs/ORDER_AUTOMATION_PLAN.md, AU-3). Pure: the database and the storage are passed in.
 *
 * It runs when the admin presses "Delete expired files" on Custom Orders, with the request's
 * other files. Nothing here is scheduled.
 */
import {
  RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER,
  RETENTION_DAYS_AFTER_DELIVERED,
  isPastRetention,
} from "@/lib/custom-orders/retention";
import type { DesignRequestStatus } from "@/lib/custom-orders/status";
import type { ClosedConcept } from "./access";

const DAY_MS = 24 * 60 * 60 * 1000;
export const CLOSED_WITHOUT_ORDER: readonly DesignRequestStatus[] = ["CANCELLED", "DECLINED", "EXPIRED"];

/** The two cut-off dates the query selects by: the same rule as `filesDeleteAfter`. */
export function conceptRetentionCutoffs(now: Date): { withoutOrderBefore: Date; deliveredBefore: Date } {
  return {
    withoutOrderBefore: new Date(now.getTime() - RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER * DAY_MS),
    deliveredBefore: new Date(now.getTime() - RETENTION_DAYS_AFTER_DELIVERED * DAY_MS),
  };
}

export interface ConceptSweepDeps {
  /**
   * Stored concept files whose request is past its retention date, oldest first, `take` of
   * them after skipping `skip`. The query selects by status and date; nothing that is not
   * yet due is returned, so files that are due are never hidden behind ones that are not.
   */
  listDue(cutoffs: { withoutOrderBefore: Date; deliveredBefore: Date }, skip: number, take: number): Promise<ClosedConcept[]>;
  removeFile(objectKey: string): Promise<boolean>;
  markDeleted(conceptId: string, now: Date): Promise<void>;
  now(): Date;
}

export const CONCEPT_SWEEP_PAGE = 100;
export const CONCEPT_SWEEP_MAX_PAGES = 5;

/**
 * One press of the button: page after page until a page comes back short, or the page limit.
 * A file that will not go stays in the list, so the next page skips past the failures and
 * they cannot hold up the rest. `remaining` is true when the page limit stopped it early.
 */
export async function sweepExpiredConcepts(
  deps: ConceptSweepDeps,
  pageSize = CONCEPT_SWEEP_PAGE,
  maxPages = CONCEPT_SWEEP_MAX_PAGES
): Promise<{ deleted: number; failed: number; remaining: boolean }> {
  const now = deps.now();
  const cutoffs = conceptRetentionCutoffs(now);
  let deleted = 0;
  let failed = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const rows = await deps.listDue(cutoffs, failed, pageSize);
    for (const concept of rows) {
      // The rule is checked again here; the query only selects.
      if (!isPastRetention(concept.status as DesignRequestStatus, concept.closedAt, now)) {
        failed += 1;
        continue;
      }
      if (await deps.removeFile(concept.objectKey)) {
        await deps.markDeleted(concept.id, now);
        deleted += 1;
      } else {
        failed += 1;
      }
    }
    if (rows.length < pageSize) return { deleted, failed, remaining: false };
  }
  return { deleted, failed, remaining: true };
}
