// Keepsake editor: "Show on block". Draws the design on a plain clear block, seen from the
// front, as a calm product picture. Browser only (Canvas 2D). Nothing here talks to the network,
// and nothing here is made by an image generator: the artwork is drawn by `drawPreview`, the
// same code that draws the print layers, so the picture cannot differ from the films.
//
// What is drawn, and nothing more: a light surface, a soft shadow where the block stands, the
// block's front face with the artwork, an edge band along its top and right, and thin lines on
// its edges. No glow, bloom, sparkle, flare, reflection or decoration is ever added, and no
// line or fill is ever drawn over the artwork: everything on the face is painted before the
// artwork, and everything after it is clipped to outside the face.
import { blockBackdrop, type BlockPictureLayout } from "@/lib/keepsake-editor/block-view";
import { BAND_FILL, BAND_TEXT } from "@/lib/keepsake-editor/palette";
import type { Scene } from "@/lib/keepsake-editor/scene";
import { mmToPxExact, type SheetSpec } from "@/lib/keepsake-editor/units";
import { drawPreview, type DrawAssets } from "./draw";

type Ctx = CanvasRenderingContext2D;

/** Canvas paint for the block. Fixed, plain, and the same for every picture. */
const CUE_COLOR = "#4a4a48";
/** The faint tint a clear block gives to what is seen through it. */
const FACE_TINT = "rgba(196, 216, 220, 0.14)";
const TOP_EDGE_FILL = "rgba(255, 255, 255, 0.5)";
const SIDE_EDGE_FILL = "rgba(150, 166, 170, 0.26)";
const EDGE_LINE = "rgba(70, 82, 86, 0.3)";
const FACE_LINE = "rgba(255, 255, 255, 0.7)";
const SHADOW_COLOR = "rgba(40, 34, 26, 0.3)";

/** A repeatable sequence in 0..1, so the wood grain is the same every time it is drawn. */
function sequence(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function drawSurface(ctx: Ctx, backdropId: string, w: number, h: number): void {
  const backdrop = blockBackdrop(backdropId);
  const wash = ctx.createLinearGradient(0, 0, 0, h);
  wash.addColorStop(0, backdrop.top);
  wash.addColorStop(1, backdrop.bottom);
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  if (backdrop.grain) {
    // Pale wood: thin, slightly uneven horizontal lines. Drawn, not photographed.
    const next = sequence(20261207);
    ctx.save();
    ctx.strokeStyle = backdrop.grain;
    const lines = Math.round(h / 14);
    for (let i = 0; i < lines; i += 1) {
      const y = (i + next()) * (h / lines);
      ctx.globalAlpha = 0.12 + next() * 0.2;
      ctx.lineWidth = Math.max(1, (0.6 + next() * 1.6) * (w / 2000));
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.3, y + (next() - 0.5) * 8, w * 0.7, y + (next() - 0.5) * 8, w, y + (next() - 0.5) * 4);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function path(ctx: Ctx, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
}

/** The band at the head of the picture: the caption, then the size line when it is shown. */
function drawBand(ctx: Ctx, layout: BlockPictureLayout): void {
  const { canvasW, bandH, bandLines, bandFontPx } = layout;
  ctx.save();
  ctx.fillStyle = BAND_FILL;
  ctx.fillRect(0, 0, canvasW, bandH);
  ctx.fillStyle = BAND_TEXT;
  ctx.font = `${bandFontPx}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  bandLines.forEach((line, i) => {
    ctx.fillText(line, canvasW / 2, (bandH * (i + 0.5)) / bandLines.length, canvasW * 0.94);
  });
  ctx.restore();
}

/**
 * Draws the whole picture into a canvas of `layout.canvasW × layout.canvasH`. The artwork is
 * placed on the front face at one scale in both directions and is never mirrored: it is the
 * piece as the customer looks at it. The words on the band come from the layout.
 */
export function drawBlockPicture(
  ctx: Ctx,
  scene: Scene,
  sheet: SheetSpec,
  assets: DrawAssets,
  layout: BlockPictureLayout,
  options: { backdropId: string }
): void {
  const { canvasW, canvasH, bandH, face, edge } = layout;
  const line = Math.max(1, canvasW / 1000);
  const x0 = face.x;
  const y0 = face.y;
  const x1 = face.x + face.w;
  const y1 = face.y + face.h;
  const front = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const;
  const top = [[x0, y0], [x1, y0], [x1 + edge.dx, y0 - edge.dy], [x0 + edge.dx, y0 - edge.dy]] as const;
  const side = [[x1, y0], [x1 + edge.dx, y0 - edge.dy], [x1 + edge.dx, y1 - edge.dy], [x1, y1]] as const;
  const outline = [
    [x0, y0],
    [x0 + edge.dx, y0 - edge.dy],
    [x1 + edge.dx, y0 - edge.dy],
    [x1 + edge.dx, y1 - edge.dy],
    [x1, y1],
    [x0, y1],
  ] as const;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.save();
  ctx.translate(0, bandH);
  drawSurface(ctx, options.backdropId, canvasW, canvasH - bandH);
  ctx.restore();

  // A soft shadow where the block stands. The block's own shape is filled with the surface
  // colour, so the shadow shows only around and below it, never through it.
  ctx.save();
  ctx.shadowColor = SHADOW_COLOR;
  ctx.shadowBlur = canvasW * 0.022;
  ctx.shadowOffsetX = canvasW * 0.004;
  ctx.shadowOffsetY = canvasW * 0.012;
  ctx.fillStyle = blockBackdrop(options.backdropId).bottom;
  path(ctx, outline);
  ctx.fill();
  ctx.restore();
  // The same surface again inside the block's shape: what is seen through a clear block.
  ctx.save();
  path(ctx, outline);
  ctx.clip();
  ctx.translate(0, bandH);
  drawSurface(ctx, options.backdropId, canvasW, canvasH - bandH);
  ctx.restore();

  // Front face. First the faint tint and the face's own thin line; then, last on the face,
  // the artwork exactly as the layers hold it. Nothing is painted on the face after this.
  ctx.save();
  path(ctx, front);
  ctx.clip();
  ctx.fillStyle = FACE_TINT;
  ctx.fillRect(x0, y0, face.w, face.h);
  ctx.lineWidth = line * 2;
  ctx.strokeStyle = FACE_LINE;
  ctx.strokeRect(x0, y0, face.w, face.h);
  ctx.translate(x0, y0);
  const scale = face.w / mmToPxExact(sheet.pieceWmm, sheet.dpi);
  drawPreview(ctx, scene, sheet, scale, assets, {
    backdrop: "none",
    visible: { back: true, middle: true, front: true },
    guides: false,
  });
  ctx.restore();

  // The edge band and the block's outline, clipped to everything except the face, so not even
  // half a line's width falls on the artwork. Flat fills, no shine.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, bandH, canvasW, canvasH - bandH);
  ctx.rect(x0, y0, face.w, face.h);
  ctx.clip("evenodd");
  ctx.fillStyle = TOP_EDGE_FILL;
  path(ctx, top);
  ctx.fill();
  ctx.fillStyle = SIDE_EDGE_FILL;
  path(ctx, side);
  ctx.fill();
  ctx.lineJoin = "round";
  ctx.lineWidth = line;
  ctx.strokeStyle = EDGE_LINE;
  path(ctx, outline);
  ctx.stroke();
  path(ctx, front);
  ctx.stroke();
  if (layout.ruler) {
    const ruler = layout.ruler;
    ctx.strokeStyle = CUE_COLOR;
    ctx.beginPath();
    ctx.moveTo(ruler.x0, ruler.y);
    ctx.lineTo(ruler.x1, ruler.y);
    ctx.moveTo(ruler.x0, ruler.y - ruler.tick);
    ctx.lineTo(ruler.x0, ruler.y + ruler.tick);
    ctx.moveTo(ruler.x1, ruler.y - ruler.tick);
    ctx.lineTo(ruler.x1, ruler.y + ruler.tick);
    ctx.stroke();
  }
  ctx.restore();

  drawBand(ctx, layout);
  ctx.restore();
}
