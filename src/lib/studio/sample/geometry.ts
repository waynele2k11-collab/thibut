// Admin Studio samples: the piece-shaped stage and image placement. Pure: no React, no DOM.
import {
  MAX_PIECE_MM,
  MIN_FILM_MM,
  MIN_PIECE_MM,
  PRINT_DPI,
  mmToPx,
} from "../../keepsake-editor/units";

/** The longer side of the stage in stage units. Everything on the stage is placed in these. */
export const STAGE_LONG_SIDE = 1000;
export const MAX_SAMPLE_IMAGES = 3;
/** A new image is fitted inside this share of the stage. */
export const NEW_IMAGE_FIT = 0.8;
export const MIN_OBJECT_SCALE_SIDE = 24;
/** The longest side of an exported proof, in pixels. */
export const MAX_PROOF_SIDE_PX = 4800;
/** About 12 megapixels: a canvas this size works in every current browser, phones included. */
export const MAX_PROOF_PIXELS = 12_000_000;
/** A picture added to the stage may not decode to more than this many pixels. */
export const MAX_LOCAL_IMAGE_PIXELS = 50_000_000;
/** The longest side of the image saved to the shop. */
export const SAMPLE_IMAGE_SIDE_PX = 2000;
export const NUDGE_STEP = 5;
export const NUDGE_STEP_LARGE = 25;

export type StageSize = { width: number; height: number };
export type PieceSize = { wMm: number; hMm: number; marginMm: number };

export const PIECE_SIZE_ERROR = `Width and height must be between ${MIN_PIECE_MM} and ${MAX_PIECE_MM} mm.`;

/** A number typed by the admin, or null. Accepts a comma as the decimal mark. */
export function parseMm(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export function pieceSizeProblem(piece: PieceSize): string | null {
  for (const side of [piece.wMm, piece.hMm]) {
    if (!Number.isFinite(side) || side < MIN_PIECE_MM || side > MAX_PIECE_MM) return PIECE_SIZE_ERROR;
  }
  if (!Number.isFinite(piece.marginMm) || piece.marginMm < 0) return "The margin cannot be negative.";
  if (piece.wMm - 2 * piece.marginMm < MIN_FILM_MM || piece.hMm - 2 * piece.marginMm < MIN_FILM_MM) {
    return "The margin leaves no room for the artwork.";
  }
  return null;
}

/** The printed film: the piece less the margin on every side. The stage shows the film. */
export function filmSizeMm(piece: PieceSize): { wMm: number; hMm: number } {
  return { wMm: piece.wMm - 2 * piece.marginMm, hMm: piece.hMm - 2 * piece.marginMm };
}

/** Swaps width and height. */
export function turnPiece(piece: PieceSize): PieceSize {
  return { ...piece, wMm: piece.hMm, hMm: piece.wMm };
}

/** The stage in stage units for a film: the longer side is STAGE_LONG_SIDE. */
export function stageSizeFor(piece: PieceSize): StageSize {
  const film = filmSizeMm(piece);
  if (!(film.wMm > 0) || !(film.hMm > 0)) return { width: STAGE_LONG_SIDE, height: STAGE_LONG_SIDE };
  if (film.wMm >= film.hMm) {
    return { width: STAGE_LONG_SIDE, height: Math.max(1, Math.round((STAGE_LONG_SIDE * film.hMm) / film.wMm)) };
  }
  return { width: Math.max(1, Math.round((STAGE_LONG_SIDE * film.wMm) / film.hMm)), height: STAGE_LONG_SIDE };
}

/** The scale that fits a `w` x `h` picture inside `share` of the stage without distorting it. */
export function fitScale(w: number, h: number, stage: StageSize, share = NEW_IMAGE_FIT): number {
  if (!(w > 0) || !(h > 0)) return 1;
  return Math.min((stage.width * share) / w, (stage.height * share) / h);
}

/** The scale that covers the whole stage (the picture may be cropped by the stage edge). */
export function coverScale(w: number, h: number, stage: StageSize): number {
  if (!(w > 0) || !(h > 0)) return 1;
  return Math.max(stage.width / w, stage.height / h);
}

/**
 * A new uniform scale after multiplying by `factor`, kept so the picture is never smaller than
 * MIN_OBJECT_SCALE_SIDE on its longer side nor more than four stages wide.
 */
export function resizeKeepingAspect(
  w: number,
  h: number,
  currentScale: number,
  factor: number,
  stage: StageSize
): number {
  if (!(w > 0) || !(h > 0) || !Number.isFinite(currentScale) || !Number.isFinite(factor)) return currentScale;
  const longer = Math.max(w, h);
  const min = MIN_OBJECT_SCALE_SIDE / longer;
  const max = (4 * Math.max(stage.width, stage.height)) / longer;
  return Math.min(max, Math.max(min, currentScale * factor));
}

/** Keeps an object's centre on the stage, so a picture can never be lost off the edge. */
export function clampCentre(x: number, y: number, stage: StageSize): { x: number; y: number } {
  const safe = (v: number, max: number) => (Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : max / 2);
  return { x: safe(x, stage.width), y: safe(y, stage.height) };
}

/** Moves a centre when the stage changes shape, keeping its relative place. */
export function remapCentre(x: number, y: number, from: StageSize, to: StageSize): { x: number; y: number } {
  return clampCentre((x / from.width) * to.width, (y / from.height) * to.height, to);
}

export type ExportPixels = { width: number; height: number; dpi: number; reduced: boolean };

/**
 * Pixels for an export of the film: the ONE size function for the proof and for every layer
 * file, so they always agree. Print resolution (300 dpi), reduced to a whole dpi when the
 * longer side would pass `maxSide` or the picture would pass `maxPixels` (about 12 megapixels).
 * Width and height are exactly the film's millimetres at the returned dpi.
 */
export function proofPixels(
  piece: PieceSize,
  maxSide = MAX_PROOF_SIDE_PX,
  maxPixels = MAX_PROOF_PIXELS
): ExportPixels {
  const film = filmSizeMm(piece);
  const longerMm = Math.max(film.wMm, film.hMm);
  let dpi = PRINT_DPI;
  if (mmToPx(longerMm, dpi) > maxSide) {
    dpi = Math.min(dpi, Math.floor((maxSide * 25.4) / longerMm));
  }
  const areaSquareInches = (film.wMm / 25.4) * (film.hMm / 25.4);
  if (areaSquareInches > 0 && areaSquareInches * dpi * dpi > maxPixels) {
    dpi = Math.min(dpi, Math.floor(Math.sqrt(maxPixels / areaSquareInches)));
  }
  dpi = Math.max(1, dpi);
  // Rounding each side can still tip a picture just over the limit: step down until it fits.
  while (dpi > 1 && mmToPx(film.wMm, dpi) * mmToPx(film.hMm, dpi) > maxPixels) dpi -= 1;
  return {
    width: Math.max(1, mmToPx(film.wMm, dpi)),
    height: Math.max(1, mmToPx(film.hMm, dpi)),
    dpi,
    reduced: dpi < PRINT_DPI,
  };
}

/**
 * Pixels for the print original kept with a saved sample. Normally the film at print
 * resolution (`proofPixels`). A small piece at 300 dpi has fewer pixels than the picture the
 * shop shows; the server refuses a print file smaller than that picture, so for such a piece
 * the original is exported at the shop picture's size and the resolution written in the file
 * is raised to match (the printed size in millimetres stays the film's).
 */
export function printOriginalPixels(
  piece: PieceSize,
  shopPicture: { width: number; height: number },
  maxDpi = 1200
): ExportPixels {
  const print = proofPixels(piece);
  if (print.width >= shopPicture.width && print.height >= shopPicture.height) return print;
  const film = filmSizeMm(piece);
  const inches = film.wMm / 25.4;
  const dpi = inches > 0 ? Math.round(shopPicture.width / inches) : PRINT_DPI;
  return {
    width: Math.max(1, Math.round(shopPicture.width)),
    height: Math.max(1, Math.round(shopPicture.height)),
    dpi: Math.max(print.dpi, Math.min(maxDpi, dpi)),
    reduced: print.reduced,
  };
}

/** Pixels for the shop image: the stage's shape with the longer side at `side`. */
export function samplePixels(stage: StageSize, side = SAMPLE_IMAGE_SIDE_PX): { width: number; height: number } {
  const longer = Math.max(stage.width, stage.height);
  return {
    width: Math.max(1, Math.round((stage.width / longer) * side)),
    height: Math.max(1, Math.round((stage.height / longer) * side)),
  };
}

/** The first font named in each font-family of the brush SVG: the fonts the export must have loaded. */
export function primaryFontFamilies(svg: string): string[] {
  const families = new Set<string>();
  const pattern = /font-family\s*[:=]\s*["']?\s*(?:&apos;|&#39;|')?([^'",;&<>]+?)(?:&apos;|&#39;|')?\s*[,;"<]/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(svg)) !== null) {
    const name = match[1].trim();
    if (name && !/^(serif|sans-serif|cursive|monospace|fantasy|inherit)$/i.test(name)) families.add(name);
  }
  return [...families];
}

/** The font the brush text itself is set in: the first family of the calligraphy text rule. */
export function brushFontFamily(svg: string): string | null {
  const plain = svg.replace(/&apos;|&#39;|&quot;/g, "'");
  const match = /\.calligraphy-text-[\w-]+\s*\{\s*font-family:\s*([^;]+);/.exec(plain);
  if (!match) return null;
  const first = match[1].split(",")[0]?.trim().replace(/^['"]+|['"]+$/g, "").trim();
  return first && !/^(serif|sans-serif|cursive|monospace|fantasy|inherit)$/i.test(first) ? first : null;
}

/**
 * The fonts an export must have loaded. The seal's font counts only when the seal is switched
 * on (the brush SVG names it either way), unless the brush text uses the same font.
 */
export function requiredFontFamilies(svg: string, seal: { on: boolean; fontFamily: string }): string[] {
  const brush = brushFontFamily(svg)?.toLowerCase() ?? null;
  const sealName = seal.fontFamily.trim().toLowerCase();
  return primaryFontFamilies(svg).filter((family) => {
    const name = family.toLowerCase();
    if (seal.on || name !== sealName) return true;
    return name === brush;
  });
}

/** Characters of `text` a font cannot draw: unique, in first-appearance order, whitespace ignored. */
export function missingGlyphs(text: string, hasGlyph: (ch: string) => boolean): string[] {
  const missing: string[] = [];
  for (const ch of Array.from(text.normalize("NFC"))) {
    if (/\s/u.test(ch)) continue;
    if (!hasGlyph(ch) && !missing.includes(ch)) missing.push(ch);
  }
  return missing;
}

export function missingGlyphsMessage(fontFamily: string, missing: readonly string[]): string {
  const shown = missing.slice(0, 12).join(" ");
  const more = missing.length > 12 ? ` and ${missing.length - 12} more` : "";
  return `The font ${fontFamily} has no letter for: ${shown}${more}. These would be drawn in a different font, so nothing was exported. Change the text or choose another font.`;
}
