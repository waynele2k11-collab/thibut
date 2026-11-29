/**
 * When a request's private files may be deleted, and the unpaid-request reminders
 * (docs/CUSTOM_ORDER_PLAN.md, section 9; founder answer 6). Pure.
 * Rows for quotes, payments and events are never deleted by retention.
 */
import type { DesignRequestStatus } from "./status";

const DAY_MS = 24 * 60 * 60 * 1000;

export const RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER = 30;
export const RETENTION_DAYS_AFTER_DELIVERED = 365;

export const DEFAULT_UNPAID_REMINDER_DAYS = 7;
export const DEFAULT_UNPAID_CLOSE_DAYS = 14;

/**
 * The first moment the files may be deleted, or null while the request is still open.
 * `closedAt` is when it was cancelled, declined, expired or delivered.
 */
export function filesDeleteAfter(
  status: DesignRequestStatus,
  closedAt: Date | null | undefined
): Date | null {
  if (!closedAt) return null;
  if (status === "CANCELLED" || status === "DECLINED" || status === "EXPIRED") {
    return new Date(closedAt.getTime() + RETENTION_DAYS_AFTER_CLOSED_WITHOUT_ORDER * DAY_MS);
  }
  if (status === "DELIVERED") {
    return new Date(closedAt.getTime() + RETENTION_DAYS_AFTER_DELIVERED * DAY_MS);
  }
  return null;
}

export function isPastRetention(
  status: DesignRequestStatus,
  closedAt: Date | null | undefined,
  now: Date
): boolean {
  const after = filesDeleteAfter(status, closedAt);
  return after !== null && now.getTime() >= after.getTime();
}

/**
 * Personalized: which superseded photos to delete. The photos in use (never replaced) and
 * the newest replaced set are kept; every set replaced before that goes. A set is the photos
 * replaced in one swap, which share one `replacedAt`.
 */
export function replacedPhotosToDelete<
  F extends { purpose: string; replacedAt?: Date | null; deletedAt: Date | null },
>(files: readonly F[]): F[] {
  const replaced = files.filter((file) => file.purpose === "PHOTO" && file.replacedAt && !file.deletedAt);
  const times = [...new Set(replaced.map((file) => (file.replacedAt as Date).getTime()))].sort((a, b) => b - a);
  if (times.length <= 1) return [];
  const newest = times[0];
  return replaced.filter((file) => (file.replacedAt as Date).getTime() !== newest);
}

export interface UnpaidFacts {
  status: DesignRequestStatus;
  /** When the request started waiting for the deposit (the quote was sent). */
  waitingSince: Date | null | undefined;
  reminderSentAt: Date | null | undefined;
}

/** One reminder, once, at `reminderDays` after the wait began. */
export function unpaidReminderDue(facts: UnpaidFacts, reminderDays: number, now: Date): boolean {
  if (facts.status !== "AWAITING_DEPOSIT" || !facts.waitingSince || facts.reminderSentAt) {
    return false;
  }
  return now.getTime() >= facts.waitingSince.getTime() + reminderDays * DAY_MS;
}

/** The request may be closed as EXPIRED from `closeDays` after the wait began. */
export function unpaidCloseDue(facts: UnpaidFacts, closeDays: number, now: Date): boolean {
  if (facts.status !== "AWAITING_DEPOSIT" || !facts.waitingSince) return false;
  return now.getTime() >= facts.waitingSince.getTime() + closeDays * DAY_MS;
}
