/**
 * Artwork shape and dominant color classification (Wave 2 / Step 2a-3).
 * Pure pixel-math only — ZERO AI, ZERO network, ZERO database.
 *
 * Dominant colors are suggested deterministically from raw RGBA pixel buffers and confirmed
 * by an administrator before being stored in `DesignAttribute` (migration 0027).
 */
import type { Locale } from "@/i18n/locale";

export const ARTWORK_SHAPES = ["PORTRAIT", "LANDSCAPE", "SQUARE", "ROUND"] as const;
export type ArtworkShape = (typeof ARTWORK_SHAPES)[number];

export const ARTWORK_SHAPE_LABELS: Readonly<Record<ArtworkShape, { en: string; vi: string }>> = {
  PORTRAIT: { en: "Portrait", vi: "Khổ dọc" },
  LANDSCAPE: { en: "Landscape", vi: "Khổ ngang" },
  SQUARE: { en: "Square", vi: "Khổ vuông" },
  ROUND: { en: "Round", vi: "Khổ tròn" },
};

export function isArtworkShape(value: unknown): value is ArtworkShape {
  return typeof value === "string" && (ARTWORK_SHAPES as readonly string[]).includes(value);
}

export function artworkShapeLabel(shape: ArtworkShape, locale: Locale): string {
  return ARTWORK_SHAPE_LABELS[shape][locale];
}

/** Infers portrait / landscape / square from positive pixel or millimeter dimensions. */
export function inferShapeFromDimensions(width: number | null | undefined, height: number | null | undefined): ArtworkShape | null {
  if (typeof width !== "number" || typeof height !== "number" || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  if (width <= 0 || height <= 0) return null;
  const ratio = width / height;
  if (ratio > 1.15) return "LANDSCAPE";
  if (ratio < 0.87) return "PORTRAIT";
  return "SQUARE";
}

export const ARTWORK_COLOR_CODES = ["black", "red", "gold", "blue", "green", "white", "earth", "multicolor"] as const;
export type ArtworkColorCode = (typeof ARTWORK_COLOR_CODES)[number];

export const ARTWORK_COLOR_LABELS: Readonly<Record<ArtworkColorCode, { en: string; vi: string }>> = {
  black: { en: "Ink Black", vi: "Đen mực" },
  red: { en: "Vermilion & Red", vi: "Đỏ son" },
  gold: { en: "Gold & Amber", vi: "Vàng kim" },
  blue: { en: "Indigo & Blue", vi: "Xanh lam" },
  green: { en: "Jade & Green", vi: "Xanh ngọc" },
  white: { en: "Paper & White", vi: "Trắng giấy" },
  earth: { en: "Warm Earth", vi: "Nâu đất" },
  multicolor: { en: "Multicolor", vi: "Đa sắc" },
};

const COLOR_SET = new Set<string>(ARTWORK_COLOR_CODES);

export function isArtworkColorCode(value: unknown): value is ArtworkColorCode {
  return typeof value === "string" && COLOR_SET.has(value);
}

export function artworkColorsOf(value: unknown): ArtworkColorCode[] {
  const list = Array.isArray(value) ? value : [];
  return [...new Set(list.filter(isArtworkColorCode))].slice(0, 4);
}

export function artworkColorLabel(code: ArtworkColorCode, locale: Locale): string {
  return ARTWORK_COLOR_LABELS[code][locale];
}

type SingleColorBucket = Exclude<ArtworkColorCode, "multicolor">;

/** Converts 8-bit RGB (0..255) to HSL (h in 0..360, s/l in 0..1) and classifies into one editorial bucket. */
export function classifyRgbPixel(r: number, g: number, b: number): SingleColorBucket {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const delta = max - min;

  if (l <= 0.17) return "black";
  if (l >= 0.88 && delta < 0.14) return "white";

  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  if (s < 0.14) {
    if (l < 0.35) return "black";
    if (l > 0.78) return "white";
    return "earth";
  }

  let h = 0;
  if (delta > 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6;
    else if (max === gn) h = (bn - rn) / delta + 2;
    else h = (rn - gn) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  // Red / vermilion / crimson / deep rose
  if (h < 18 || h >= 332) return l < 0.25 && s < 0.4 ? "earth" : "red";
  // Warm amber / gold / ochre vs brown earth
  if (h < 62) {
    if (l < 0.42 && s < 0.65) return "earth";
    return "gold";
  }
  // Jade / botanical green
  if (h < 168) return "green";
  // Indigo / teal / azure / violet-blue
  if (h < 275) return "blue";
  // Plum / magenta leaning red
  return "red";
}

/**
 * Deterministic pixel-math dominant color extractor (zero AI).
 * Reads a packed RGBA Uint8Array (4 bytes per pixel), skips transparent pixels (alpha < 128),
 * ranks editorial color buckets by pixel coverage, and returns up to 3 curated color codes.
 */
export function extractDominantArtworkColorsFromRgba(
  rgba: Uint8Array,
  width: number,
  height: number
): ArtworkColorCode[] {
  const pixelCount = Math.min(Math.floor(rgba.byteLength / 4), Math.max(0, width * height));
  if (pixelCount <= 0) return [];

  const counts: Record<SingleColorBucket, number> = {
    black: 0,
    red: 0,
    gold: 0,
    blue: 0,
    green: 0,
    white: 0,
    earth: 0,
  };
  let opaqueCount = 0;
  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    if ((rgba[offset + 3] ?? 0) < 128) continue;
    opaqueCount += 1;
    const bucket = classifyRgbPixel(rgba[offset] ?? 0, rgba[offset + 1] ?? 0, rgba[offset + 2] ?? 0);
    counts[bucket] += 1;
  }
  if (opaqueCount === 0) return [];

  const ranked = (Object.entries(counts) as Array<[SingleColorBucket, number]>)
    .map(([code, count]) => ({ code, share: count / opaqueCount }))
    .filter((entry) => entry.share >= 0.08)
    .sort((a, b) => b.share - a.share);

  const chromaticCount = ranked.filter(
    (entry) => entry.code !== "black" && entry.code !== "white" && entry.share >= 0.12
  ).length;

  const picked: ArtworkColorCode[] = [];
  for (const entry of ranked) {
    // Only include paper-white if it is genuinely dominant and fewer than 2 non-white colors exist.
    if (entry.code === "white" && ranked.length > 2 && entry.share < 0.72) continue;
    picked.push(entry.code);
    if (picked.length >= 3) break;
  }

  if (chromaticCount >= 4) {
    return ["multicolor", ...picked.slice(0, 2)];
  }
  if (picked.length === 0 && ranked.length > 0) {
    return [ranked[0]!.code];
  }
  return picked;
}
