/**
 * How a size is written for people: "Small · 4 × 4 in (10 × 10 cm)". Pure.
 *
 * A size is a name on a catalog variant plus, since migration 0009, its real width and height
 * in whole millimetres (the one stored unit). This module is the single place that turns the
 * two into text, and the single list of the shop's standard keepsake sizes (the defaults the
 * migration and the seed install, and the presets the keepsake editor and the Studio offer).
 *
 * Rounding, as shown to customers:
 *  - inches: to one decimal place, and a whole number when that decimal is zero
 *    (102 mm is "4", 152 mm is "6", 203 mm is "8", 254 mm is "10", 127 mm is "5", 95 mm is "3.7");
 *  - centimetres: a whole number from 10 cm up (102 mm is "10", 254 mm is "25"), one decimal
 *    place below 10 cm (95 mm is "9.5"), again dropping a zero decimal.
 */

export const MM_PER_INCH = 25.4;

export interface DimensionsMm {
  widthMm: number;
  heightMm: number;
}

type LooseDimensions = { widthMm?: number | null; heightMm?: number | null } | null | undefined;

/** Shown once beside a list of sizes. */
export const SIZE_ORIENTATION_NOTE =
  "Sizes are width × height; a piece can be made portrait or landscape.";

/** The largest side a variant may be given in admin. */
export const MAX_VARIANT_SIDE_MM = 1000;

export interface StandardKeepsakeSize {
  /** The last part of the seeded SKU: `resin-keepsake-rectangle-<key>`. */
  key: string;
  name: string;
  widthMm: number;
  heightMm: number;
}

/**
 * The shop's standard keepsake sizes, shorter side first. Chosen by the founder on
 * 2026-11-28; real mold and sheet sizes should be confirmed against a first test piece.
 * An administrator can change the stored dimensions on the Catalog page.
 */
export const STANDARD_KEEPSAKE_SIZES: readonly StandardKeepsakeSize[] = [
  { key: "small", name: "Small", widthMm: 102, heightMm: 102 }, // 4 × 4 in
  { key: "medium", name: "Medium", widthMm: 102, heightMm: 152 }, // 4 × 6 in
  { key: "large", name: "Large", widthMm: 152, heightMm: 203 }, // 6 × 8 in
  { key: "extra-large", name: "Extra Large", widthMm: 203, heightMm: 254 }, // 8 × 10 in
];

function dropZeroDecimal(tenths: number): string {
  const whole = Math.trunc(tenths / 10);
  const fraction = tenths % 10;
  return fraction === 0 ? String(whole) : `${whole}.${fraction}`;
}

/** "4", "3.7": inches to one decimal place. */
export function inchesText(mm: number): string {
  return dropZeroDecimal(Math.round((mm / MM_PER_INCH) * 10));
}

/** "10", "9.5": whole centimetres from 10 cm up, one decimal place below. */
export function centimetresText(mm: number): string {
  if (mm >= 100) return String(Math.round(mm / 10));
  return dropZeroDecimal(Math.round(mm));
}

/** The dimensions when both sides are usable numbers, else null. */
export function usableDimensions(dimensions: LooseDimensions): DimensionsMm | null {
  if (!dimensions) return null;
  const { widthMm, heightMm } = dimensions;
  if (typeof widthMm !== "number" || typeof heightMm !== "number") return null;
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm)) return null;
  if (widthMm <= 0 || heightMm <= 0) return null;
  return { widthMm, heightMm };
}

/** "4 × 6 in (10 × 15 cm)", or null when there are no usable dimensions. */
export function dimensionsText(dimensions: LooseDimensions): string | null {
  const usable = usableDimensions(dimensions);
  if (!usable) return null;
  const { widthMm, heightMm } = usable;
  return `${inchesText(widthMm)} × ${inchesText(heightMm)} in (${centimetresText(widthMm)} × ${centimetresText(heightMm)} cm)`;
}

/**
 * "Small · 4 × 4 in (10 × 10 cm)". The name is returned untouched when the dimensions are
 * missing, so a size the admin has not measured yet reads exactly as before.
 */
export function sizeLabel(name: string, dimensions?: LooseDimensions): string {
  const text = dimensionsText(dimensions);
  return text ? `${name} · ${text}` : name;
}

// ---------------------------------------------------------------- admin input

export const VARIANT_SIZE_UNITS = ["in", "mm"] as const;
export type VariantSizeUnit = (typeof VARIANT_SIZE_UNITS)[number];

export type VariantDimensionsProblem = "both-or-neither" | "not-a-number" | "out-of-range" | "unit";

export type VariantDimensionsResult =
  | { ok: true; dimensions: DimensionsMm | null }
  | { ok: false; problem: VariantDimensionsProblem };

export const VARIANT_DIMENSIONS_PROBLEM_TEXT: Record<VariantDimensionsProblem, string> = {
  "both-or-neither": "Enter both the width and the height, or leave both empty.",
  "not-a-number": "Type the width and the height as numbers, for example 4 and 6.",
  "out-of-range": "Each side must be more than 0 and at most 1000 mm (about 39 in).",
  unit: "Choose inches or millimetres.",
};

function readSide(raw: string): number | null {
  if (!/^\d{1,4}([.,]\d{1,2})?$/.test(raw)) return null;
  const value = Number(raw.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/**
 * Reads the width and height an administrator typed for a variant. Both empty clears the
 * dimensions. The result is whole millimetres, shorter side first (a piece can be made either
 * way round, so one stored order keeps every label consistent).
 */
export function parseVariantDimensions(
  rawWidth: unknown,
  rawHeight: unknown,
  rawUnit: unknown
): VariantDimensionsResult {
  const width = typeof rawWidth === "string" ? rawWidth.trim() : "";
  const height = typeof rawHeight === "string" ? rawHeight.trim() : "";
  if (width === "" && height === "") return { ok: true, dimensions: null };
  if (width === "" || height === "") return { ok: false, problem: "both-or-neither" };
  if (rawUnit !== "in" && rawUnit !== "mm") return { ok: false, problem: "unit" };

  const w = readSide(width);
  const h = readSide(height);
  if (w === null || h === null) return { ok: false, problem: "not-a-number" };

  const toMm = (value: number) => Math.round(rawUnit === "in" ? value * MM_PER_INCH : value);
  const sides = [toMm(w), toMm(h)];
  if (sides.some((side) => !Number.isInteger(side) || side <= 0 || side > MAX_VARIANT_SIDE_MM)) {
    return { ok: false, problem: "out-of-range" };
  }
  return {
    ok: true,
    dimensions: { widthMm: Math.min(sides[0], sides[1]), heightMm: Math.max(sides[0], sides[1]) },
  };
}

/**
 * What the admin form shows for stored dimensions. Inches when typing them back gives the same
 * millimetres (102 mm shows as 4 in, and 4 in is stored as 102 mm); otherwise millimetres, so
 * saving the row again never moves the size.
 */
export function variantDimensionsFormValues(dimensions: LooseDimensions): {
  width: string;
  height: string;
  unit: VariantSizeUnit;
} {
  const usable = usableDimensions(dimensions);
  if (!usable) return { width: "", height: "", unit: "in" };
  const { widthMm, heightMm } = usable;
  const roundTrips = (mm: number) => Math.round(Number(inchesText(mm)) * MM_PER_INCH) === mm;
  if (roundTrips(widthMm) && roundTrips(heightMm)) {
    return { width: inchesText(widthMm), height: inchesText(heightMm), unit: "in" };
  }
  return { width: String(widthMm), height: String(heightMm), unit: "mm" };
}

/**
 * True when a piece of these dimensions is inside the custom "Other size" limits, either way
 * round. Information for the admin only; a standard size may sit outside them.
 */
export function withinSizeLimits(
  dimensions: DimensionsMm,
  limits: { minWidthMm: number; minHeightMm: number; maxWidthMm: number; maxHeightMm: number }
): boolean {
  const fits = (w: number, h: number) =>
    w >= limits.minWidthMm && h >= limits.minHeightMm && w <= limits.maxWidthMm && h <= limits.maxHeightMm;
  return fits(dimensions.widthMm, dimensions.heightMm) || fits(dimensions.heightMm, dimensions.widthMm);
}
