// Keepsake editor: "Show on block". Draws the design on a plain clear block, seen from the
// front, as a calm product picture. Browser only (Canvas 2D). Nothing here talks to the network,
// and nothing here is made by an image generator: the artwork is drawn by `drawPreview`, the
// same code that draws the print layers, so the picture cannot differ from the films.
//
// What is drawn, and nothing more: a light surface, a soft shadow where the block stands, the
// block's front face with the artwork, its top and right edges, and thin lines on its edges.
// No glow, bloom, sparkle, flare, reflection or decoration is ever added.
import {
  blockBackdrop,
  captionBandSpec,
  type BlockPictureLayout,
} from "@/lib/keepsake-editor/block-view";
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
const EDGE_HIGHLIGHT = "rgba(255, 255, 255, 0.85)";
const INNER_LINE = "rgba(255, 255, 255, 0.4)";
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

/** The caption band at the foot of the picture, and the words on it. */
function drawCaption(ctx: Ctx, y: number, width: number, height: number, caption: readonly [string, string]): void {
  const spec = captionBandSpec(width, caption);
  ctx.save();
  ctx.fillStyle = BAND_FILL;
  ctx.fillRect(0, y, width, height);
  ctx.fillStyle = BAND_TEXT;
  ctx.font = `${spec.fontPx}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  spec.lines.forEach((line, i) => {
    ctx.fillText(line, width / 2, y + (height * (i + 0.5)) / spec.lines.length, width * 0.94);
  });
  ctx.restore();
}

/**
 * Draws the whole picture into a canvas of `layout.canvasW × layout.canvasH`. The artwork is
 * placed on the front face at one scale in both directions and is never mirrored: it is the
 * piece as the customer looks at it.
 */
export function drawBlockPicture(
  ctx: Ctx,
  scene: Scene,
  sheet: SheetSpec,
  assets: DrawAssets,
  layout: BlockPictureLayout,
  options: { backdropId: string; caption: readonly [string, string] }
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
  drawSurface(ctx, options.backdropId, canvasW, canvasH - bandH);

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
  drawSurface(ctx, options.backdropId, canvasW, canvasH - bandH);
  ctx.restore();

  // Front face: a faint tint, then the artwork exactly as the layers hold it.
  ctx.save();
  path(ctx, front);
  ctx.clip();
  ctx.fillStyle = FACE_TINT;
  ctx.fillRect(x0, y0, face.w, face.h);
  ctx.translate(x0, y0);
  const scale = face.w / mmToPxExact(sheet.pieceWmm, sheet.dpi);
  drawPreview(ctx, scene, sheet, scale, assets, {
    backdrop: "none",
    visible: { back: true, middle: true, front: true },
    guides: false,
  });
  ctx.restore();

  // The edges: the top catches a little more light than the side. Flat fills, no shine.
  ctx.save();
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
  // A thin line just inside the face, where the polished edge meets it.
  const inset = Math.max(2, canvasW * 0.004);
  ctx.strokeStyle = INNER_LINE;
  ctx.strokeRect(x0 + inset, y0 + inset, face.w - 2 * inset, face.h - 2 * inset);
  // The lit edges of the face: top and left.
  ctx.strokeStyle = EDGE_HIGHLIGHT;
  ctx.lineWidth = line * 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, y1);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x1, y0);
  ctx.stroke();
  ctx.restore();

  if (layout.cue) {
    const cue = layout.cue;
    const tick = cue.fontPx * 0.4;
    ctx.save();
    ctx.strokeStyle = CUE_COLOR;
    ctx.fillStyle = CUE_COLOR;
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.moveTo(cue.x0, cue.y);
    ctx.lineTo(cue.x1, cue.y);
    ctx.moveTo(cue.x0, cue.y - tick);
    ctx.lineTo(cue.x0, cue.y + tick);
    ctx.moveTo(cue.x1, cue.y - tick);
    ctx.lineTo(cue.x1, cue.y + tick);
    ctx.stroke();
    ctx.font = `${cue.fontPx}px Arial, Helvetica, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(cue.label, (cue.x0 + cue.x1) / 2, cue.labelY, canvasW * 0.94);
    ctx.restore();
  }

  drawCaption(ctx, canvasH - bandH, canvasW, bandH, options.caption);
  ctx.restore();
}
