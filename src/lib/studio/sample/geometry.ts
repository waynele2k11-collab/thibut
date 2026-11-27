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

/** Pixels for a print-resolution export of the film, reduced when the longer side would pass `maxSide`. */
export function proofPixels(piece: PieceSize, maxSide = MAX_PROOF_SIDE_PX): ExportPixels {
  const film = filmSizeMm(piece);
  const longerMm = Math.max(film.wMm, film.hMm);
  let dpi = PRINT_DPI;
  let reduced = false;
  if (mmToPx(longerMm, dpi) > maxSide) {
    dpi = Math.floor((maxSide * 25.4) / longerMm);
    reduced = true;
  }
  return { width: mmToPx(film.wMm, dpi), height: mmToPx(film.hMm, dpi), dpi, reduced };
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
