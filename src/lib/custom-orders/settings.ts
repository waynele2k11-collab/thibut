/**
 * Custom order settings (docs/CUSTOM_ORDER_PLAN.md, section 5): one row, edited by the admin.
 * Pure: the values, their defaults and their limits. Rates and amounts are copied onto each
 * request when used, so changing a setting never alters an existing request.
 */
import {
  DEFAULT_DEPOSIT_PERCENT,
  FREE_PHOTO_SWAPS_MAX,
  FREE_PHOTO_SWAPS_MIN,
  isValidDepositPercent,
} from "./deposit";
import { DEFAULT_UNPAID_CLOSE_DAYS, DEFAULT_UNPAID_REMINDER_DAYS } from "./retention";
import { DEFAULT_SIZE_LIMITS, areValidSizeLimits, type SizeLimits } from "./size";

export interface CustomOrderSettingsValues extends SizeLimits {
  depositsEnabled: boolean;
  depositPercent: number;
  freePhotoSwaps: number;
  maxReferences: number;
  unpaidReminderDays: number;
  unpaidCloseDays: number;
  notifyFounder: boolean;
}

export const MAX_REFERENCES_LIMIT = 5;

/** Used when the settings row has not been created yet. The same values the migration sets. */
export const DEFAULT_CUSTOM_ORDER_SETTINGS: CustomOrderSettingsValues = {
  depositsEnabled: true,
  depositPercent: DEFAULT_DEPOSIT_PERCENT,
  freePhotoSwaps: 1,
  ...DEFAULT_SIZE_LIMITS,
  maxReferences: 3,
  unpaidReminderDays: DEFAULT_UNPAID_REMINDER_DAYS,
  unpaidCloseDays: DEFAULT_UNPAID_CLOSE_DAYS,
  notifyFounder: true,
};

export type SettingsProblem =
  | "deposit-percent"
  | "free-photo-swaps"
  | "size-limits"
  | "max-references"
  | "reminder-days"
  | "close-days";

/** Every problem with a proposed set of values; an empty list means they can be saved. */
export function settingsProblems(values: CustomOrderSettingsValues): SettingsProblem[] {
  const problems: SettingsProblem[] = [];
  if (!isValidDepositPercent(values.depositPercent)) problems.push("deposit-percent");
  if (
    !Number.isInteger(values.freePhotoSwaps) ||
    values.freePhotoSwaps < FREE_PHOTO_SWAPS_MIN ||
    values.freePhotoSwaps > FREE_PHOTO_SWAPS_MAX
  ) {
    problems.push("free-photo-swaps");
  }
  if (!areValidSizeLimits(values)) problems.push("size-limits");
  if (
    !Number.isInteger(values.maxReferences) ||
    values.maxReferences < 0 ||
    values.maxReferences > MAX_REFERENCES_LIMIT
  ) {
    problems.push("max-references");
  }
  if (
    !Number.isInteger(values.unpaidCloseDays) ||
    values.unpaidCloseDays < 1 ||
    values.unpaidCloseDays > 90
  ) {
    problems.push("close-days");
  }
  if (
    !Number.isInteger(values.unpaidReminderDays) ||
    values.unpaidReminderDays < 1 ||
    values.unpaidReminderDays >= values.unpaidCloseDays
  ) {
    problems.push("reminder-days");
  }
  return problems;
}

/**
 * Deposits apply only when the switch is on AND payments are configured. With either off the
 * request goes from an accepted quote straight to design, which is what makes the flow testable
 * before Stripe exists.
 */
export function depositsActive(
  settings: Pick<CustomOrderSettingsValues, "depositsEnabled">,
  paymentsConfigured: boolean
): boolean {
  return settings.depositsEnabled && paymentsConfigured;
}

export const SETTINGS_PROBLEM_TEXT: Record<SettingsProblem, string> = {
  "deposit-percent": "The deposit must be a whole percent from 1 to 50.",
  "free-photo-swaps": "Free photo swaps must be a whole number from 0 to 5.",
  "size-limits": "The size limits must be whole millimetres, with each minimum no larger than its maximum.",
  "max-references": "References allowed must be a whole number from 0 to 5.",
  "reminder-days": "The reminder must come at least one day before the request is closed.",
  "close-days": "Days before closing must be a whole number from 1 to 90.",
};
