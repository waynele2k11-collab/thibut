// Admin Studio to keepsake editor: the hand-off is images, not data (plan section 1, B). Pure.
// The Studio downloads one picture per film (all images together; the brush text and seal) at
// the film's exact size, plus a keepsake project file that places them. The admin opens the
// project in the editor and attaches the two pictures by name.
import { emptyScene, serializeProject, type ImageBlock, type Scene } from "../../keepsake-editor/scene";
import { filmSizeMm, type PieceSize } from "./geometry";

export const HANDOFF_IMAGES_FILE = "studio-images-layer.png";
export const HANDOFF_BRUSH_FILE = "studio-brush-layer.png";
export const HANDOFF_PHOTO_FILE = "customer-photo";

function fullFilmBlock(id: string, layer: ImageBlock["layer"], fileName: string, filmWmm: number): ImageBlock {
  return {
    id,
    kind: "image",
    layer,
    fileName,
    isCustomerPhoto: false,
    // The exported pictures are the film's own size, so they sit exactly on it.
    xMm: 0,
    yMm: 0,
    widthMm: filmWmm,
    rotationDeg: 0,
    crop: { x: 0, y: 0, w: 1, h: 1 },
  };
}

/**
 * A keepsake project for a Studio sample: images on Back, brush text on Front, and a marked
 * place on Middle for the customer's photo. `hasImages` is false when the stage held no image;
 * `hasBrush` is false when it held no brush text (an image-only sample).
 */
export function buildHandoffScene(piece: PieceSize, name: string, hasImages: boolean, hasBrush = true): Scene {
  const film = filmSizeMm(piece);
  const scene = emptyScene(piece.wMm, piece.hMm, piece.marginMm);
  const blocks: ImageBlock[] = [];
  if (hasImages) blocks.push(fullFilmBlock("studio-images", "back", HANDOFF_IMAGES_FILE, film.wMm));
  const photoWidth = Math.max(2, Math.round(film.wMm * 0.4 * 10) / 10);
  blocks.push({
    id: "customer-photo",
    kind: "image",
    layer: "middle",
    fileName: HANDOFF_PHOTO_FILE,
    isCustomerPhoto: true,
    xMm: Math.round(((film.wMm - photoWidth) / 2) * 10) / 10,
    yMm: Math.round(film.hMm * 0.2 * 10) / 10,
    widthMm: photoWidth,
    rotationDeg: 0,
    crop: { x: 0, y: 0, w: 1, h: 1 },
  });
  if (hasBrush) blocks.push(fullFilmBlock("studio-brush", "front", HANDOFF_BRUSH_FILE, film.wMm));
  return { ...scene, name: name.trim().slice(0, 80) || "Studio sample", blocks };
}

export function handoffProjectJson(piece: PieceSize, name: string, hasImages: boolean, hasBrush = true): string {
  return serializeProject(buildHandoffScene(piece, name, hasImages, hasBrush));
}
