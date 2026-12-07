// Keepsake editor: "Show on block". The geometry, words and rules of the product picture the
// editor draws itself: the design on a plain clear block, seen from the front. Pure: no canvas,
// no browser. The drawing lives in src/components/keepsake-editor/block-picture.ts.
//
// The founder's rule (7 Dec 2026): pictures are "as realistic as we can". So this picture is
// made by our own code from the real artwork, never by an image generator, and it shows only
// what a clear acrylic block is: a flat face, an edge, a soft shadow. Nothing here glows.
import type { Scene } from "./scene";

/** The block's thickness. Kept in the project file once the admin changes it. */
export const DEFAULT_BLOCK_THICKNESS_MM = 25;
export const MIN_BLOCK_THICKNESS_MM = 3;
export const MAX_BLOCK_THICKNESS_MM = 50;

export function blockThicknessOf(scene: Pick<Scene, "blockThicknessMm">): number {
  const t = scene.blockThicknessMm;
  return typeof t === "number" && Number.isFinite(t) && t >= MIN_BLOCK_THICKNESS_MM && t <= MAX_BLOCK_THICKNESS_MM
    ? t
    : DEFAULT_BLOCK_THICKNESS_MM;
}

/**
 * The block is drawn front-on, so the artwork is never distorted. Its thickness shows as an
 * edge along the top and the right, receding at `EDGE_ANGLE_DEG` and drawn at `EDGE_DEPTH_FACTOR`
 * of its real length: the usual drawing convention (cabinet projection) for an object seen
 * from slightly to one side, where a receding edge at full length looks too deep. The scale
 * cue under the block states the real thickness in numbers.
 */
export const EDGE_DEPTH_FACTOR = 0.5;
export const EDGE_ANGLE_DEG = 38;

export type BlockPictureKind = "sample" | "proof";
export type CaptionLocale = "en" | "vi";

/**
 * The fixed line under each picture, as two sentences (one line when it fits, two when not).
 * The Vietnamese is used for a proof whose customer reads Vietnamese.
 */
export const BLOCK_CAPTIONS: Record<BlockPictureKind, Record<CaptionLocale, readonly [string, string]>> = {
  sample: {
    en: ["Sample design.", "Yours is made with your own photo and words."],
    vi: ["Mẫu thiết kế.", "Sản phẩm của quý khách được làm với ảnh và lời chữ của chính quý khách."],
  },
  proof: {
    en: ["Your design.", "We make your piece from exactly this."],
    vi: ["Bản thiết kế của quý khách.", "Chúng tôi làm sản phẩm của quý khách đúng theo bản này."],
  },
};

/** The request's customer language as the request panel names it. Anything else is English. */
export function captionLocaleFor(customerLanguage: string | null | undefined): CaptionLocale {
  return customerLanguage === "Vietnamese" ? "vi" : "en";
}

export function blockCaption(kind: BlockPictureKind, locale: CaptionLocale): readonly [string, string] {
  return BLOCK_CAPTIONS[kind][locale === "vi" ? "vi" : "en"];
}

/** Light, plain surfaces the block can stand on. Drawn by code; never a photograph. */
export const BLOCK_BACKDROPS = [
  { id: "warm-white", label: "Warm white", top: "#faf7f1", bottom: "#efe9de", grain: null },
  { id: "light-grey", label: "Light grey", top: "#f1f2f2", bottom: "#e1e3e4", grain: null },
  { id: "pale-wood", label: "Pale wood", top: "#ead9c0", bottom: "#dcc7a8", grain: "#c9b08c" },
] as const;
export type BlockBackdropId = (typeof BLOCK_BACKDROPS)[number]["id"];

export function blockBackdrop(id: string): (typeof BLOCK_BACKDROPS)[number] {
  return BLOCK_BACKDROPS.find((b) => b.id === id) ?? BLOCK_BACKDROPS[0];
}

/** The picture's longer side in pixels: a web picture, not a print file. */
export const BLOCK_PICTURE_LONG_PX = 2000;

function trimNumber(value: number, digits: number): string {
  return value.toFixed(digits).replace(/\.?0+$/, "");
}

/** "4 × 6 in (10.2 × 15.2 cm), 1 in (2.5 cm) thick": the real size, never rounded up to look bigger. */
export function scaleCueLabel(pieceWmm: number, pieceHmm: number, thicknessMm: number): string {
  const inches = (mm: number) => trimNumber(mm / 25.4, 1);
  const cm = (mm: number) => trimNumber(mm / 10, 1);
  return `${inches(pieceWmm)} × ${inches(pieceHmm)} in (${cm(pieceWmm)} × ${cm(pieceHmm)} cm), ${inches(thicknessMm)} in (${cm(thicknessMm)} cm) thick`;
}

/** The caption band for a picture `width` pixels wide: one line when it fits, else two. */
export function captionBandSpec(
  width: number,
  sentences: readonly [string, string]
): { height: number; fontPx: number; lines: string[] } {
  const w = Math.max(1, width);
  const usable = w * 0.94;
  // Arial averages about half its size per character (wider for accented capitals: 0.55).
  const widthAt = (chars: number, fontPx: number) => chars * fontPx * 0.55;
  const oneLine = sentences.join(" ");
  const fontPx = Math.max(11, Math.round(w * 0.021));
  if (widthAt(oneLine.length, fontPx) <= usable) {
    return { height: Math.max(28, Math.round(fontPx * 2.4)), fontPx, lines: [oneLine] };
  }
  const longest = Math.max(...sentences.map((line) => line.length));
  const twoLineFont = Math.max(7, Math.min(fontPx, Math.floor(usable / (longest * 0.55))));
  return { height: Math.round(twoLineFont * 3.4), fontPx: twoLineFont, lines: [...sentences] };
}

export type BlockPictureLayout = {
  canvasW: number;
  canvasH: number;
  /** Height of the caption band at the foot of the picture. */
  bandH: number;
  /** One scale for the whole block, face and edge alike. */
  pxPerMm: number;
  /** The front face: the piece's own proportions, so the artwork is scaled evenly. */
  face: { x: number; y: number; w: number; h: number };
  /** How far the edge recedes to the right (dx) and upward (dy), in pixels. */
  edge: { dx: number; dy: number };
  /** The scale cue under the block, or null when it is switched off. */
  cue: { x0: number; x1: number; y: number; labelY: number; fontPx: number; label: string } | null;
};

/**
 * Where everything goes in a picture whose longer side is `longPx`. A piece wider than it is
 * tall gets a 3:2 picture; a square or upright piece gets 4:5. Throws nothing: sizes outside
 * the editor's own limits are clamped by the callers before they get here.
 */
export function blockPictureLayout(input: {
  pieceWmm: number;
  pieceHmm: number;
  thicknessMm: number;
  scaleCue: boolean;
  caption: readonly [string, string];
  longPx?: number;
}): BlockPictureLayout {
  const long = Math.max(200, Math.round(input.longPx ?? BLOCK_PICTURE_LONG_PX));
  const landscape = input.pieceWmm > input.pieceHmm * 1.05;
  const canvasW = landscape ? long : Math.round((long * 4) / 5);
  const canvasH = landscape ? Math.round((long * 2) / 3) : long;
  const bandH = captionBandSpec(canvasW, input.caption).height;

  const thickness = Math.min(MAX_BLOCK_THICKNESS_MM, Math.max(MIN_BLOCK_THICKNESS_MM, input.thicknessMm));
  const angle = (EDGE_ANGLE_DEG * Math.PI) / 180;
  const edgeMmX = thickness * EDGE_DEPTH_FACTOR * Math.cos(angle);
  const edgeMmY = thickness * EDGE_DEPTH_FACTOR * Math.sin(angle);

  const pad = Math.round(Math.min(canvasW, canvasH) * 0.09);
  const cueFont = Math.max(11, Math.round(canvasW * 0.02));
  const cueH = input.scaleCue ? Math.round(cueFont * 3.4) : 0;
  const availW = canvasW - 2 * pad;
  const availH = canvasH - bandH - 2 * pad - cueH;
  const boxWmm = input.pieceWmm + edgeMmX;
  const boxHmm = input.pieceHmm + edgeMmY;
  const pxPerMm = Math.min(availW / boxWmm, availH / boxHmm);

  const faceW = input.pieceWmm * pxPerMm;
  const faceH = input.pieceHmm * pxPerMm;
  const dx = edgeMmX * pxPerMm;
  const dy = edgeMmY * pxPerMm;
  const boxW = faceW + dx;
  const boxH = faceH + dy;
  const boxX = pad + (availW - boxW) / 2;
  const boxY = pad + (availH - boxH) / 2;
  const face = { x: boxX, y: boxY + dy, w: faceW, h: faceH };

  const cue = input.scaleCue
    ? {
        x0: face.x,
        x1: face.x + face.w,
        y: face.y + face.h + Math.round(cueFont * 1.2),
        labelY: face.y + face.h + Math.round(cueFont * 2.5),
        fontPx: cueFont,
        label: scaleCueLabel(input.pieceWmm, input.pieceHmm, thickness),
      }
    : null;
  return { canvasW, canvasH, bandH, pxPerMm, face, edge: { dx, dy }, cue };
}

/**
 * Why a block picture cannot be downloaded right now, or null when it can. The same rule as
 * the films: nothing is exported while a block stops export, or while warnings are unread.
 */
export function blockPictureRefusal(state: {
  hasSheet: boolean;
  hasArtwork: boolean;
  blocking: number;
  warnings: number;
  warningsAccepted: boolean;
}): string | null {
  if (!state.hasSheet) return "Fix the piece size first.";
  if (!state.hasArtwork) return "Add text or an image first.";
  if (state.blocking > 0) {
    return `${state.blocking === 1 ? "One block stops" : `${state.blocking} blocks stop`} export. Fix ${state.blocking === 1 ? "it" : "them"} under “Checks before download” first.`;
  }
  if (state.warnings > 0 && !state.warningsAccepted) {
    return "Read the warnings under “Checks before download” and tick “Download anyway” first.";
  }
  return null;
}

/** Shown beside the buttons, always. */
export const BLOCK_PICTURE_COLOUR_NOTE =
  "Colours in print can look a little different from this screen. The picture does not show white ink, the exact tint of the acrylic or the polish of its edges.";
export const BLOCK_PICTURE_FONT_NOTE =
  "A brush font in this design has not loaded yet. The picture cannot be downloaded until it has.";
export const BLOCK_PICTURE_ATTACH_NOTE = "Download, then attach it on the request page.";
