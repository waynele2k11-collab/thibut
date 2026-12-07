// Keepsake editor: "Show on block". The geometry, words and rules of the product picture the
// editor draws itself: the design on a plain clear block, seen from the front. Pure: no canvas,
// no browser. The drawing lives in src/components/keepsake-editor/block-picture.ts.
//
// The founder's rule (7 Dec 2026): pictures are "as realistic as we can", and "after Thi Bút
// designs and the customer approves, they can expect the same product". The promise is about
// content: the same photo, wording and layout. So this picture is made by our own code from the
// real artwork, never by an image generator, and its words claim nothing a picture cannot back.
// The material is not settled (film cast in resin today; a printed clear block is being
// tested), so the picture and its words say "block" and never name a material.
import { centimetresText, dimensionsText, inchesText } from "../catalog/sizeLabel";
import { CLEAR_FILM_WARNING } from "./color";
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
 * edge band along the top and the right, drawn at `EDGE_DEPTH_FACTOR` of its real length at
 * `EDGE_ANGLE_DEG`. A front view cannot show depth at true scale without turning the block
 * (which would distort the artwork), so the band is a drawing convention, not a measurement:
 * every exported picture that shows the size says the real thickness in numbers and says
 * "Edge not to scale".
 */
export const EDGE_DEPTH_FACTOR = 0.5;
export const EDGE_ANGLE_DEG = 38;

export type BlockPictureKind = "sample" | "proof";
export type CaptionLocale = "en" | "vi";
/** How the design a sample picture shows is sold: with the customer's photo, or as it is. */
export type SamplePurpose = "personalized" | "ready-made";

/**
 * The fixed line on each picture, as two sentences (one line when it fits, two when not).
 * None of them promises more than a picture can back: a sample is a sample, and a proof's
 * piece has "the same photo, wording and layout". No sentence names a material.
 */
export const SAMPLE_CAPTIONS: Record<SamplePurpose, Record<CaptionLocale, readonly [string, string]>> = {
  personalized: {
    en: ["Sample design.", "Yours is made with your own photo."],
    vi: ["Mẫu tham khảo.", "Sản phẩm của quý khách được làm với ảnh của chính quý khách."],
  },
  "ready-made": {
    en: ["Sample design.", "Made to order."],
    vi: ["Mẫu tham khảo.", "Làm theo đơn đặt hàng."],
  },
};
export const PROOF_CAPTIONS: Record<CaptionLocale, readonly [string, string]> = {
  en: ["Your design.", "Your piece is made with the same photo, wording and layout."],
  vi: ["Bản thiết kế của quý khách.", "Sản phẩm của quý khách được làm với cùng ảnh, lời chữ và bố cục."],
};

/** A proof's line follows the request's customer language as the request panel names it. */
export function captionLocaleFor(customerLanguage: string | null | undefined): CaptionLocale {
  return customerLanguage === "Vietnamese" ? "vi" : "en";
}

/**
 * The line a picture carries. A proof's language comes from the request; a sample's language
 * is the admin's own choice in the panel (English unless he picks Vietnamese), never the
 * request's.
 */
export function blockCaption(
  kind: BlockPictureKind,
  locale: CaptionLocale,
  purpose: SamplePurpose = "personalized"
): readonly [string, string] {
  const language = locale === "vi" ? "vi" : "en";
  if (kind === "proof") return PROOF_CAPTIONS[language];
  return SAMPLE_CAPTIONS[purpose === "ready-made" ? "ready-made" : "personalized"][language];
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

/**
 * The size line: "4 × 6 in (10 × 15 cm), 1 in (2.5 cm) thick. Edge not to scale." Width and
 * height are written by the shop's own size formatter, so the picture and the size list on
 * the site always show the same numbers (rounded to a tenth of an inch and, from 10 cm up,
 * to the whole centimetre: 25 mm reads "1 in").
 */
export function sizeLineText(pieceWmm: number, pieceHmm: number, thicknessMm: number, locale: CaptionLocale = "en"): string {
  const face =
    dimensionsText({ widthMm: pieceWmm, heightMm: pieceHmm }) ??
    `${inchesText(pieceWmm)} × ${inchesText(pieceHmm)} in (${centimetresText(pieceWmm)} × ${centimetresText(pieceHmm)} cm)`;
  const depth = `${inchesText(thicknessMm)} in (${centimetresText(thicknessMm)} cm)`;
  return locale === "vi"
    ? `${face}, dày ${depth}. Cạnh không theo tỉ lệ.`
    : `${face}, ${depth} thick. Edge not to scale.`;
}

/**
 * The band at the head of a picture `width` pixels wide: the caption on one line when it fits,
 * else two, then the size line when there is one. The words are never changed to fit.
 */
export function captionBandSpec(
  width: number,
  sentences: readonly [string, string],
  sizeLine: string | null = null
): { height: number; fontPx: number; lines: string[] } {
  const w = Math.max(1, width);
  const usable = w * 0.94;
  // Arial averages about half its size per character (a little more with accented capitals).
  const widthAt = (chars: number, fontPx: number) => chars * fontPx * 0.55;
  const oneLine = sentences.join(" ");
  const caption = widthAt(oneLine.length, Math.max(11, Math.round(w * 0.021))) <= usable ? [oneLine] : [...sentences];
  const lines = sizeLine ? [...caption, sizeLine] : caption;
  const longest = Math.max(...lines.map((line) => line.length));
  const fontPx = Math.max(7, Math.min(Math.max(11, Math.round(w * 0.021)), Math.floor(usable / (longest * 0.55))));
  return { height: Math.max(28, Math.round(fontPx * (1.45 * lines.length + 1))), fontPx, lines };
}

/** The share of a sample picture's height kept empty at the foot, clear of the shop's badge. */
export const SAMPLE_FOOT_CLEAR = 0.14;

export type BlockPictureLayout = {
  canvasW: number;
  canvasH: number;
  /** Height of the caption band at the head of the picture. */
  bandH: number;
  /** The lines of the band: the caption, then the size line when it is shown. */
  bandLines: string[];
  bandFontPx: number;
  /** One scale for the whole block face. */
  pxPerMm: number;
  /** The front face: the piece's own proportions, so the artwork is scaled evenly. */
  face: { x: number; y: number; w: number; h: number };
  /** How far the edge band reaches to the right (dx) and upward (dy), in pixels. */
  edge: { dx: number; dy: number };
  /** A thin ruler under the block, as wide as its face, when the size line is shown. */
  ruler: { x0: number; x1: number; y: number; tick: number } | null;
};

/**
 * Where everything goes in a picture whose longer side is `longPx`.
 *
 * A sample picture is always 3:2, the shape the shop shows its pictures in, so nothing is cut
 * off there; the band is at the head and the foot is left empty, clear of the shop's badge.
 * A proof picture is 3:2 for a piece wider than tall and 4:5 otherwise, and gives the artwork
 * as much of the frame as it can.
 */
export function blockPictureLayout(input: {
  kind: BlockPictureKind;
  pieceWmm: number;
  pieceHmm: number;
  thicknessMm: number;
  /** Show the real size (the band's last line and the ruler). */
  sizeLine: boolean;
  caption: readonly [string, string];
  locale?: CaptionLocale;
  longPx?: number;
}): BlockPictureLayout {
  const long = Math.max(200, Math.round(input.longPx ?? BLOCK_PICTURE_LONG_PX));
  const landscape = input.kind === "sample" || input.pieceWmm > input.pieceHmm * 1.05;
  const canvasW = landscape ? long : Math.round((long * 4) / 5);
  const canvasH = landscape ? Math.round((long * 2) / 3) : long;

  const thickness = Math.min(MAX_BLOCK_THICKNESS_MM, Math.max(MIN_BLOCK_THICKNESS_MM, input.thicknessMm));
  const band = captionBandSpec(
    canvasW,
    input.caption,
    input.sizeLine ? sizeLineText(input.pieceWmm, input.pieceHmm, thickness, input.locale ?? "en") : null
  );
  const angle = (EDGE_ANGLE_DEG * Math.PI) / 180;
  const edgeMmX = thickness * EDGE_DEPTH_FACTOR * Math.cos(angle);
  const edgeMmY = thickness * EDGE_DEPTH_FACTOR * Math.sin(angle);

  const pad = Math.round(Math.min(canvasW, canvasH) * 0.045);
  const rulerH = input.sizeLine ? Math.round(canvasW * 0.022) : 0;
  const foot = input.kind === "sample" ? Math.round(canvasH * SAMPLE_FOOT_CLEAR) : pad;
  const availW = canvasW - 2 * pad;
  const availH = canvasH - band.height - pad - foot - rulerH;
  const boxWmm = input.pieceWmm + edgeMmX;
  const boxHmm = input.pieceHmm + edgeMmY;
  const pxPerMm = Math.min(availW / boxWmm, availH / boxHmm);

  const faceW = input.pieceWmm * pxPerMm;
  const faceH = input.pieceHmm * pxPerMm;
  const dx = edgeMmX * pxPerMm;
  const dy = edgeMmY * pxPerMm;
  const boxX = pad + (availW - (faceW + dx)) / 2;
  const boxY = band.height + pad + (availH - (faceH + dy)) / 2;
  const face = { x: boxX, y: boxY + dy, w: faceW, h: faceH };
  const ruler = input.sizeLine
    ? { x0: face.x, x1: face.x + face.w, y: face.y + face.h + rulerH * 0.6, tick: rulerH * 0.22 }
    : null;
  return { canvasW, canvasH, bandH: band.height, bandLines: band.lines, bandFontPx: band.fontPx, pxPerMm, face, edge: { dx, dy }, ruler };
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

/** How many blocks carry the "light colours print faint on clear film" warning. */
export function faintColourCount(issues: readonly { message: string }[]): number {
  return issues.filter((issue) => issue.message === CLEAR_FILM_WARNING).length;
}

/**
 * A proof picture paints every colour solid. Without white ink behind the artwork, light
 * colours come out faint or invisible on a clear block, so a proof showing them solid would
 * show the customer something the piece will not have. While the admin has not said that
 * white ink is printed behind the artwork, a design with light colours gets no proof picture.
 * "Download anyway" does not lift this: it accepts the warning for the films only.
 */
export function proofPictureRefusal(state: { whiteInkBehind: boolean; faintColours: number }): string | null {
  if (state.whiteInkBehind || state.faintColours <= 0) return null;
  return `${state.faintColours === 1 ? "One text block uses" : `${state.faintColours} text blocks use`} a light colour that prints faint or invisible without white ink, but the proof picture would show it solid. Tick “White ink is printed behind the artwork” if this piece is made that way, or darken the colour. “Download anyway” does not lift this for a proof picture.`;
}

/** Shown beside the buttons, always. For the admin: it may name both ways of making the piece. */
export const BLOCK_PICTURE_COLOUR_NOTE =
  "Colours on the piece can look different from this screen. The picture does not show white ink, how see-through pale areas of a photo are without it, the tint of the block (cast resin or acrylic) or the finish of its edges.";
export const BLOCK_PICTURE_FONT_NOTE =
  "A brush font in this design has not loaded yet. The picture cannot be downloaded until it has.";
export const BLOCK_PICTURE_ATTACH_NOTE = "Download, then attach it on the request page.";
/** There is no upload for shop pictures yet; this is what is true today. */
export const BLOCK_PICTURE_SHOP_NOTE =
  "For the shop: Catalog has no upload for pictures yet. A design's pictures are files in the site's public folder, named on the design in Catalog, Designs. Give this file to whoever deploys the site.";
