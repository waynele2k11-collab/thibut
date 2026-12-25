/**
 * Custom order settings (docs/CUSTOM_ORDER_PLAN.md, section 5): one row, edited by the admin.
 * Pure: the values, their defaults and their limits. Rates and amounts are copied onto each
 * request when used, so changing a setting never alters an existing request.
 */
import {
  DEFAULT_DEPOSIT_PERCENT,
  DEFAULT_MAX_PHOTO_SWAPS,
  MAX_PHOTO_SWAPS_LIMIT,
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
  /** Personalized: the most photo changes one order may have, the free ones included. */
  maxPhotoSwapsPerOrder: number;
  maxReferences: number;
  unpaidReminderDays: number;
  unpaidCloseDays: number;
  notifyFounder: boolean;
  /** Flood limits (review CO-H1): images accepted by the upload route in any 24 hours. */
  maxUploadsPerDay: number;
  /** Megabytes of images accepted by the upload route in any 24 hours. */
  maxUploadMbPerDay: number;
  /** Visits to the form, from one network address, that may upload in any hour. */
  maxUploadSessionsPerHour: number;
  /** Images one visit to the form may upload: the form's photo and reference slots. */
  maxUploadsPerSession: number;
  /** Flood limits (review CO-H2): past this many requests in 24 hours, new ones are held for review. */
  reviewHoldPerDay: number;
  /** Past this many requests in 24 hours the form asks people to email instead. */
  emergencyStopPerDay: number;
}

export const MAX_REFERENCES_LIMIT = 5;

/** Used when the settings row has not been created yet. The same values the migration sets. */
export const DEFAULT_CUSTOM_ORDER_SETTINGS: CustomOrderSettingsValues = {
  depositsEnabled: true,
  depositPercent: DEFAULT_DEPOSIT_PERCENT,
  freePhotoSwaps: 1,
  maxPhotoSwapsPerOrder: DEFAULT_MAX_PHOTO_SWAPS,
  ...DEFAULT_SIZE_LIMITS,
  maxReferences: 3,
  unpaidReminderDays: DEFAULT_UNPAID_REMINDER_DAYS,
  unpaidCloseDays: DEFAULT_UNPAID_CLOSE_DAYS,
  notifyFounder: true,
  maxUploadsPerDay: 400,
  maxUploadMbPerDay: 1000,
  maxUploadSessionsPerHour: 4,
  maxUploadsPerSession: 8,
  reviewHoldPerDay: 20,
  emergencyStopPerDay: 200,
};

/** The stored column names, in one place for the two database stores. */
export const SETTINGS_COLUMNS = [
  "depositsEnabled",
  "depositPercent",
  "freePhotoSwaps",
  "maxPhotoSwapsPerOrder",
  "minWidthMm",
  "minHeightMm",
  "maxWidthMm",
  "maxHeightMm",
  "maxReferences",
  "unpaidReminderDays",
  "unpaidCloseDays",
  "notifyFounder",
  "maxUploadsPerDay",
  "maxUploadMbPerDay",
  "maxUploadSessionsPerHour",
  "maxUploadsPerSession",
  "reviewHoldPerDay",
  "emergencyStopPerDay",
] as const satisfies ReadonlyArray<keyof CustomOrderSettingsValues>;

/** Limits for the flood settings themselves: [smallest, largest]. */
export const FLOOD_SETTING_RANGE = {
  maxUploadsPerDay: [10, 5000],
  maxUploadMbPerDay: [50, 20000],
  maxUploadSessionsPerHour: [1, 50],
  maxUploadsPerSession: [1, 16],
  reviewHoldPerDay: [1, 1000],
  emergencyStopPerDay: [2, 5000],
} as const;

export type SettingsProblem =
  | "deposit-percent"
  | "free-photo-swaps"
  | "max-photo-swaps"
  | "size-limits"
  | "max-references"
  | "reminder-days"
  | "close-days"
  | "upload-limits"
  | "request-limits";

/** Every problem with a proposed set of values; an empty list means they can be saved. */
export function settingsProblems(values: CustomOrderSettingsValues): SettingsProblem[] {
  const problems: SettingsProblem[] = [];
  if (!isValidDepositPercent(values.depositPercent)) problems.push("deposit-percent");
  const freeSwapsValid =
    Number.isInteger(values.freePhotoSwaps) &&
    values.freePhotoSwaps >= FREE_PHOTO_SWAPS_MIN &&
    values.freePhotoSwaps <= FREE_PHOTO_SWAPS_MAX;
  if (!freeSwapsValid) problems.push("free-photo-swaps");
  if (
    !Number.isInteger(values.maxPhotoSwapsPerOrder) ||
    values.maxPhotoSwapsPerOrder < 1 ||
    values.maxPhotoSwapsPerOrder > MAX_PHOTO_SWAPS_LIMIT ||
    // The cap counts the free ones, so it cannot be smaller than them.
    (freeSwapsValid && values.maxPhotoSwapsPerOrder < values.freePhotoSwaps)
  ) {
    problems.push("max-photo-swaps");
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
  const inRange = (name: keyof typeof FLOOD_SETTING_RANGE) => {
    const value = values[name];
    const [min, max] = FLOOD_SETTING_RANGE[name];
    return Number.isInteger(value) && value >= min && value <= max;
  };
  if (
    !inRange("maxUploadsPerDay") ||
    !inRange("maxUploadMbPerDay") ||
    !inRange("maxUploadSessionsPerHour") ||
    !inRange("maxUploadsPerSession")
  ) {
    problems.push("upload-limits");
  }
  if (
    !inRange("reviewHoldPerDay") ||
    !inRange("emergencyStopPerDay") ||
    values.emergencyStopPerDay <= values.reviewHoldPerDay
  ) {
    problems.push("request-limits");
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

/**
 * Wave 4a (TB-M05a): deposit and change-deposit checkout via Stripe is built and gated by
 * the per-environment PaymentSettings switch (`onlinePaymentsOpen()`). When online payments
 * are OFF (the default), `depositsActive` is false and custom orders stay quote-first without
 * charging; when TEST or LIVE is open and `depositsEnabled` is true, customers pay via Stripe.
 */
export const DEPOSIT_PAYMENT_BUILT = true;

/** True when a request cannot move on only because paying a deposit is not built yet. */
export function blockedOnUnbuiltPayment(
  settings: Pick<CustomOrderSettingsValues, "depositsEnabled">,
  paymentsConfigured: boolean
): boolean {
  return depositsActive(settings, paymentsConfigured) && !DEPOSIT_PAYMENT_BUILT;
}

/** The terms written on a request when it was sent. Null on a request older than the columns. */
export interface RequestTermsSnapshot {
  depositPercentAtSubmit: number | null;
  freePhotoSwapsAtSubmit: number | null;
  maxPhotoSwapsAtSubmit: number | null;
  /** Photo changes the admin granted on top of the cap. */
  extraPhotoSwaps: number;
}

export interface RequestTerms {
  depositPercent: number;
  freePhotoSwaps: number;
  /** The most photo changes this order may have: its cap plus what the admin granted. */
  maxPhotoSwaps: number;
}

/** What to write on a new request: today's settings, so later changes leave it alone. */
export function termsSnapshot(
  settings: Pick<CustomOrderSettingsValues, "depositPercent" | "freePhotoSwaps" | "maxPhotoSwapsPerOrder">
): { depositPercentAtSubmit: number; freePhotoSwapsAtSubmit: number; maxPhotoSwapsAtSubmit: number } {
  return {
    depositPercentAtSubmit: settings.depositPercent,
    freePhotoSwapsAtSubmit: settings.freePhotoSwaps,
    maxPhotoSwapsAtSubmit: settings.maxPhotoSwapsPerOrder,
  };
}

/**
 * The terms of one request: what was written on it when it was sent. Today's settings are
 * used only for a request that has no snapshot (made before the columns existed).
 */
export function requestTerms(
  request: RequestTermsSnapshot,
  settings: Pick<CustomOrderSettingsValues, "depositPercent" | "freePhotoSwaps" | "maxPhotoSwapsPerOrder">
): RequestTerms {
  const cap = request.maxPhotoSwapsAtSubmit ?? settings.maxPhotoSwapsPerOrder;
  const free = request.freePhotoSwapsAtSubmit ?? settings.freePhotoSwaps;
  return {
    depositPercent: request.depositPercentAtSubmit ?? settings.depositPercent,
    freePhotoSwaps: Math.max(0, Math.min(free, cap)),
    maxPhotoSwaps: Math.max(0, cap) + Math.max(0, request.extraPhotoSwaps),
  };
}

export type DepositState = "off" | "on-unpaid" | "active";

export function depositState(
  settings: Pick<CustomOrderSettingsValues, "depositsEnabled">,
  paymentsConfigured: boolean
): DepositState {
  if (!settings.depositsEnabled) return "off";
  return paymentsConfigured ? "active" : "on-unpaid";
}

/** One plain line for the admin's queue and request pages. */
export function depositStateText(
  settings: Pick<CustomOrderSettingsValues, "depositsEnabled">,
  paymentsConfigured: boolean
): string {
  const state = depositState(settings, paymentsConfigured);
  if (state === "off") return "Deposits: off";
  if (state === "on-unpaid") {
    return "Deposits: on, but payments are not set up, so customers accept quotes without paying";
  }
  return DEPOSIT_PAYMENT_BUILT
    ? "Deposits: active"
    : "Deposits: active. Paying a deposit is not built yet, so customers are told payment is being set up and cannot accept a quote or ask for a change. Switch deposits off to let them continue";
}

export const SETTINGS_PROBLEM_TEXT: Record<SettingsProblem, string> = {
  "deposit-percent": "The deposit must be a whole percent from 1 to 50.",
  "free-photo-swaps": "Free photo swaps must be a whole number from 0 to 5.",
  "max-photo-swaps":
    "Photo changes per order must be a whole number from 1 to 10, and not fewer than the free ones.",
  "size-limits": "The size limits must be whole millimetres, with each minimum no larger than its maximum.",
  "max-references": "References allowed must be a whole number from 0 to 5.",
  "reminder-days": "The reminder must come at least one day before the request is closed.",
  "close-days": "Days before closing must be a whole number from 1 to 90.",
  "upload-limits":
    "Upload limits: 10 to 5000 images a day, 50 to 20000 MB a day, 1 to 50 form visits an hour per address, 1 to 16 images per visit.",
  "request-limits":
    "Request limits: hold for review after 1 to 1000 a day, and stop the form at a higher number, up to 5000.",
};
