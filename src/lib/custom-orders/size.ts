/**
 * Piece sizes for custom orders (docs/CUSTOM_ORDER_PLAN.md, section 4). Pure.
 * The customer may type inches or millimetres; the server stores whole millimetres.
 */

export const SIZE_UNITS = ["in", "mm"] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];

export const MM_PER_INCH = 25.4;

export interface SizeMm {
  widthMm: number;
  heightMm: number;
}

export interface SizeLimits {
  minWidthMm: number;
  minHeightMm: number;
  maxWidthMm: number;
  maxHeightMm: number;
}

/** 3 x 3 in to 8 x 10 in, in whole millimetres. Starting numbers; the admin can change them. */
export const DEFAULT_SIZE_LIMITS: SizeLimits = {
  minWidthMm: 76,
  minHeightMm: 76,
  maxWidthMm: 203,
  maxHeightMm: 254,
};

/** Whole millimetres. 3 in is 76.2 mm, stored as 76; 8 in as 203; 10 in as 254. */
export function toMm(value: number, unit: SizeUnit): number {
  return Math.round(unit === "in" ? value * MM_PER_INCH : value);
}

/** Inches to one decimal place, for showing a stored size back to the customer. */
export function mmToInchesLabel(mm: number): string {
  const tenths = Math.round((mm / MM_PER_INCH) * 10);
  const whole = Math.trunc(tenths / 10);
  const fraction = tenths % 10;
  return fraction === 0 ? String(whole) : `${whole}.${fraction}`;
}

/**
 * Reads what a customer typed for one dimension: digits with at most one decimal separator
 * (point or comma) and at most two decimals. Null for anything else, including signs,
 * exponents and empty text.
 */
export function parseDimension(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!/^\d{1,4}([.,]\d{1,2})?$/.test(text)) return null;
  const value = Number(text.replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export type SizeProblem = "not-a-number" | "too-small" | "too-large";

export type CustomSizeResult =
  | { ok: true; size: SizeMm }
  | { ok: false; problem: SizeProblem };

function fits(size: SizeMm, limits: SizeLimits): boolean {
  return (
    size.widthMm >= limits.minWidthMm &&
    size.heightMm >= limits.minHeightMm &&
    size.widthMm <= limits.maxWidthMm &&
    size.heightMm <= limits.maxHeightMm
  );
}

/**
 * Checks an "Other size" against the limits, either way round: 10 x 8 in is accepted when
 * 8 x 10 in is the maximum. The size is returned as typed (not rotated).
 */
export function checkCustomSize(
  rawWidth: unknown,
  rawHeight: unknown,
  unit: SizeUnit,
  limits: SizeLimits
): CustomSizeResult {
  const width = parseDimension(rawWidth);
  const height = parseDimension(rawHeight);
  if (width === null || height === null) return { ok: false, problem: "not-a-number" };
  const size: SizeMm = { widthMm: toMm(width, unit), heightMm: toMm(height, unit) };
  const turned: SizeMm = { widthMm: size.heightMm, heightMm: size.widthMm };
  if (fits(size, limits) || fits(turned, limits)) return { ok: true, size };

  const shortSide = Math.min(size.widthMm, size.heightMm);
  const longSide = Math.max(size.widthMm, size.heightMm);
  const minShort = Math.min(limits.minWidthMm, limits.minHeightMm);
  const minLong = Math.max(limits.minWidthMm, limits.minHeightMm);
  if (shortSide < minShort || longSide < minLong) return { ok: false, problem: "too-small" };
  return { ok: false, problem: "too-large" };
}

/** True when the limits themselves make sense (used by the settings page). */
export function areValidSizeLimits(limits: SizeLimits): boolean {
  const values = [limits.minWidthMm, limits.minHeightMm, limits.maxWidthMm, limits.maxHeightMm];
  if (!values.every((v) => Number.isInteger(v) && v >= 10 && v <= 2000)) return false;
  return limits.minWidthMm <= limits.maxWidthMm && limits.minHeightMm <= limits.maxHeightMm;
}

/** "76 x 76 mm (3 x 3 in)" */
export function formatSizeMm(size: SizeMm): string {
  return `${size.widthMm} x ${size.heightMm} mm (${mmToInchesLabel(size.widthMm)} x ${mmToInchesLabel(size.heightMm)} in)`;
}

/** "3 x 3 in to 8 x 10 in" for the form's hint. `to` is that word in the page's language. */
export function formatLimits(limits: SizeLimits, to = "to"): string {
  return `${mmToInchesLabel(limits.minWidthMm)} x ${mmToInchesLabel(limits.minHeightMm)} in ${to} ${mmToInchesLabel(limits.maxWidthMm)} x ${mmToInchesLabel(limits.maxHeightMm)} in`;
}

export const SIZE_PROBLEM_TEXT: Record<SizeProblem, string> = {
  "not-a-number": "Type the width and the height as numbers, for example 5 and 7.",
  "too-small": "That size is smaller than we can make.",
  "too-large": "That size is larger than we can make.",
};
