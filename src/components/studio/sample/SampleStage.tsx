"use client";

// Admin Studio samples: the piece-shaped stage. Images and the brush artwork can be selected,
// moved, resized (always keeping their proportions), rotated and re-ordered. Images stay in
// the browser as object URLs; nothing here sends a file anywhere.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import * as fabric from "fabric";
import { GUIDE_SAFE_HEX, PURE_WHITE_HEX, SEAL_VERMILION_HEX, STAGE_PAPER_HEX } from "@/lib/studio/inkPalette";
import {
  MAX_LOCAL_IMAGE_PIXELS,
  MAX_SAMPLE_IMAGES,
  NUDGE_STEP,
  clampCentre,
  coverScale,
  fitScale,
  primaryFontFamilies,
  remapCentre,
  requiredFontFamilies,
  resizeKeepingAspect,
  type StageSize,
} from "@/lib/studio/sample/geometry";

type Role = "image" | "artwork";
export type SampleBackground = "paper" | "white" | "transparent";
export type SampleSelection = Role | null;
export type SampleExportPart = "all" | "images" | "artwork";

const roles = new WeakMap<fabric.FabricObject, Role>();
const objectUrls = new WeakMap<fabric.FabricObject, string>();
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** A picture this large is refused before the browser tries to decode it. */
const MAX_LOCAL_IMAGE_BYTES = 40 * 1024 * 1024;

export const FONT_NOT_READY_MESSAGE =
  "The brush font has not loaded, so the text on screen is not the real lettering. Reload the page and try again; nothing was exported.";

export interface SampleStageRef {
  /** Adds pictures from the admin's computer. Returns a sentence when some were refused. */
  addFiles: (files: readonly File[]) => Promise<string | null>;
  removeSelected: () => void;
  clearImages: () => void;
  moveLayer: (direction: "forward" | "backward") => void;
  nudge: (dx: number, dy: number) => void;
  scaleBy: (factor: number) => void;
  rotateBy: (degrees: number) => void;
  fitSelected: (mode: "fit" | "fill") => void;
  resetArtwork: () => void;
  /** Null when every brush font is loaded; otherwise the sentence to show. */
  fontProblem: () => string | null;
  /**
   * Draws the stage (or one part of it) at exactly `width` x `height` pixels. The two must
   * have the stage's proportions. Throws when a font is missing.
   */
  exportBlob: (options: {
    width: number;
    height: number;
    part: SampleExportPart;
    background: SampleBackground;
    type: "image/png" | "image/jpeg";
    quality?: number;
  }) => Promise<Blob>;
}

export interface SampleStageProps {
  /** The stage's controls. A plain prop, because a lazily loaded component may not pass `ref` on. */
  apiRef?: React.Ref<SampleStageRef>;
  stage: StageSize;
  /** The brush text and seal. Empty when there is no text: then the stage draws no lettering. */
  artworkSvg: string;
  /** Whether the seal is switched on, and its font: the seal font is required only then. */
  seal: { on: boolean; fontFamily: string };
  background: SampleBackground;
  onStatus: (status: SampleStageStatus) => void;
}

export interface SampleStageStatus {
  imageCount: number;
  selection: SampleSelection;
  /** True while brush text is on the stage. */
  hasArtwork: boolean;
  /** Goes up whenever something on the stage is added, removed, moved, resized or turned. */
  revision: number;
}

function backgroundColor(background: SampleBackground): string {
  if (background === "white") return PURE_WHITE_HEX;
  if (background === "paper") return STAGE_PAPER_HEX;
  return "";
}

function byRole(canvas: fabric.Canvas, role: Role): fabric.FabricObject[] {
  return canvas.getObjects().filter((object) => roles.get(object) === role);
}

function styleHandles(object: fabric.FabricObject): void {
  object.set({
    originX: "center",
    originY: "center",
    cornerColor: SEAL_VERMILION_HEX,
    cornerStyle: "circle",
    cornerSize: 16,
    touchCornerSize: 36,
    transparentCorners: false,
    borderColor: SEAL_VERMILION_HEX,
    lockScalingFlip: true,
  });
  // Corner handles only: a side handle would stretch the picture out of proportion.
  object.setControlsVisibility({ ml: false, mr: false, mt: false, mb: false });
}

function loadedFamilies(): Set<string> {
  const names = new Set<string>();
  if (typeof document === "undefined" || !document.fonts) return names;
  document.fonts.forEach((face) => {
    if (face.status === "loaded") names.add(face.family.replace(/^["']|["']$/g, "").toLowerCase());
  });
  return names;
}

export const SampleStage = forwardRef<SampleStageRef, SampleStageProps>(function SampleStage(
  { apiRef, stage, artworkSvg, seal, background, onStatus },
  ref
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasElRef = useRef<HTMLCanvasElement>(null);
  const [canvas, setCanvas] = useState<fabric.Canvas | null>(null);
  const stageRef = useRef(stage);
  const artworkSvgRef = useRef(artworkSvg);
  const artworkFit = useRef(1);
  const onStatusRef = useRef(onStatus);
  const sealRef = useRef(seal);
  const revisionRef = useRef(0);
  // Goes up when the browser finishes loading fonts, so lettering first drawn with a stand-in
  // font is drawn again with the real one.
  const [fontsLoadedCount, setFontsLoadedCount] = useState(0);

  useEffect(() => {
    sealRef.current = seal;
  }, [seal]);
  useEffect(() => {
    if (typeof document === "undefined" || !document.fonts?.addEventListener) return;
    const onLoaded = () => setFontsLoadedCount((count) => count + 1);
    document.fonts.addEventListener("loadingdone", onLoaded);
    return () => document.fonts.removeEventListener("loadingdone", onLoaded);
  }, []);

  useEffect(() => {
    onStatusRef.current = onStatus;
  }, [onStatus]);
  useEffect(() => {
    artworkSvgRef.current = artworkSvg;
  }, [artworkSvg]);

  // The canvas itself.
  useEffect(() => {
    if (!canvasElRef.current) return;
    const created = new fabric.Canvas(canvasElRef.current, {
      width: stageRef.current.width,
      height: stageRef.current.height,
      preserveObjectStacking: true,
      uniformScaling: true,
      selection: false,
    });
    const report = () => {
      const active = created.getActiveObject();
      onStatusRef.current({
        imageCount: byRole(created, "image").length,
        selection: active ? (roles.get(active) ?? null) : null,
        hasArtwork: byRole(created, "artwork").length > 0,
        revision: revisionRef.current,
      });
    };
    const changed = () => {
      revisionRef.current += 1;
      report();
    };
    const keepOnStage = (event: { target?: fabric.FabricObject }) => {
      const target = event.target;
      if (!target) return;
      const centre = clampCentre(target.left ?? 0, target.top ?? 0, stageRef.current);
      target.set({ left: centre.x, top: centre.y });
      target.setCoords();
    };
    created.on("selection:created", report);
    created.on("selection:updated", report);
    created.on("selection:cleared", report);
    created.on("object:added", changed);
    created.on("object:removed", changed);
    created.on("object:modified", (event) => {
      keepOnStage(event);
      changed();
    });
    // Changes made through the buttons and the keyboard do not raise fabric's own events.
    created.on("custom:changed" as never, changed as never);
    setCanvas(created);
    return () => {
      for (const object of created.getObjects()) {
        const url = objectUrls.get(object);
        if (url) URL.revokeObjectURL(url);
      }
      created.dispose();
    };
  }, []);

  // Stage shape: objects keep their relative place when the piece size changes.
  useEffect(() => {
    if (!canvas) return;
    const previous = stageRef.current;
    if (previous.width !== stage.width || previous.height !== stage.height) {
      for (const object of canvas.getObjects()) {
        const centre = remapCentre(object.left ?? 0, object.top ?? 0, previous, stage);
        object.set({ left: centre.x, top: centre.y });
        object.setCoords();
      }
      stageRef.current = stage;
    }
    const container = viewportRef.current;
    if (!container) return;
    const applySize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      const pad = rect.width < 640 ? 12 : 32;
      const zoom = Math.max(
        0.05,
        Math.min((rect.width - pad) / stage.width, (rect.height - pad) / stage.height, 1.2)
      );
      canvas.setDimensions({ width: Math.round(stage.width * zoom), height: Math.round(stage.height * zoom) });
      canvas.setZoom(zoom);
      canvas.requestRenderAll();
    };
    applySize();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(applySize);
      observer.observe(container);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", applySize);
    return () => window.removeEventListener("resize", applySize);
  }, [canvas, stage]);

  // Background colour.
  useEffect(() => {
    if (!canvas) return;
    canvas.backgroundColor = backgroundColor(background);
    canvas.requestRenderAll();
  }, [canvas, background]);

  // Brush artwork: the same SVG the Studio draws, set with the fonts loaded in this page.
  useEffect(() => {
    if (!canvas) return;
    if (!artworkSvg) {
      // No brush text: nothing is drawn, not even a placeholder.
      for (const existing of byRole(canvas, "artwork")) canvas.remove(existing);
      canvas.requestRenderAll();
      return;
    }
    let cancelled = false;
    const families = primaryFontFamilies(artworkSvg);
    const load = async () => {
      if (typeof document !== "undefined" && document.fonts?.load) {
        await Promise.all(
          families.map((family) => document.fonts.load(`64px "${family}"`).catch(() => undefined))
        );
      }
      if (cancelled) return;
      const { objects, options } = await fabric.loadSVGFromString(artworkSvg);
      if (cancelled) return;
      const valid = objects.filter((object): object is fabric.FabricObject => object !== null);
      if (valid.length === 0) return;
      const group = fabric.util.groupSVGElements(valid, options);
      const current = stageRef.current;
      const fit = fitScale(group.width || current.width, group.height || current.height, current, 0.9);

      const existing = byRole(canvas, "artwork")[0];
      const index = existing ? canvas.getObjects().indexOf(existing) : -1;
      const relative = existing ? (existing.scaleX ?? 1) / (artworkFit.current || 1) : 1;
      styleHandles(group);
      group.set({
        left: existing?.left ?? current.width / 2,
        top: existing?.top ?? current.height / 2,
        angle: existing?.angle ?? 0,
        scaleX: fit * relative,
        scaleY: fit * relative,
      });
      const wasActive = existing !== undefined && canvas.getActiveObject() === existing;
      if (existing) canvas.remove(existing);
      roles.set(group, "artwork");
      artworkFit.current = fit;
      if (index >= 0) canvas.insertAt(index, group);
      else canvas.add(group);
      if (wasActive) canvas.setActiveObject(group);
      group.setCoords();
      canvas.requestRenderAll();
    };
    load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canvas, artworkSvg, fontsLoadedCount]);

  useImperativeHandle(
    apiRef ?? ref,
    (): SampleStageRef => {
      const selected = (): fabric.FabricObject | null => canvas?.getActiveObject() ?? null;
      const touched = () => {
        if (canvas) canvas.fire("custom:changed" as never);
      };
      const fontProblem = (): string | null => {
        // No brush text on the stage: no font is needed.
        if (!artworkSvgRef.current) return null;
        const loaded = loadedFamilies();
        // The seal's font is needed only while the seal is switched on.
        const missing = requiredFontFamilies(artworkSvgRef.current, sealRef.current).filter(
          (family) => !loaded.has(family.toLowerCase())
        );
        return missing.length > 0 ? FONT_NOT_READY_MESSAGE : null;
      };
      return {
        async addFiles(files) {
          if (!canvas) return "The stage is not ready yet.";
          let refused = 0;
          for (const file of files) {
            if (byRole(canvas, "image").length >= MAX_SAMPLE_IMAGES) {
              refused += 1;
              continue;
            }
            if (!ACCEPTED_TYPES.includes(file.type) || file.size === 0 || file.size > MAX_LOCAL_IMAGE_BYTES) {
              refused += 1;
              continue;
            }
            const url = URL.createObjectURL(file);
            try {
              const image = await fabric.FabricImage.fromURL(url);
              if ((image.width || 0) * (image.height || 0) > MAX_LOCAL_IMAGE_PIXELS) {
                // Too many pixels for a browser canvas to work with reliably.
                URL.revokeObjectURL(url);
                refused += 1;
                continue;
              }
              const current = stageRef.current;
              const scale = fitScale(image.width || 1, image.height || 1, current);
              styleHandles(image);
              image.set({ left: current.width / 2, top: current.height / 2, scaleX: scale, scaleY: scale });
              roles.set(image, "image");
              objectUrls.set(image, url);
              // New pictures go under the brush text; the admin can bring them forward.
              const artwork = byRole(canvas, "artwork")[0];
              const artworkIndex = artwork ? canvas.getObjects().indexOf(artwork) : -1;
              if (artworkIndex >= 0) canvas.insertAt(artworkIndex, image);
              else canvas.add(image);
              canvas.setActiveObject(image);
              image.setCoords();
            } catch {
              URL.revokeObjectURL(url);
              refused += 1;
            }
          }
          canvas.requestRenderAll();
          if (refused === 0) return null;
          return `${refused} ${refused === 1 ? "image was" : "images were"} not added. Use JPEG, PNG or WebP, at most ${MAX_SAMPLE_IMAGES} images, each under 50 megapixels.`;
        },
        removeSelected() {
          const target = selected();
          if (!canvas || !target || roles.get(target) !== "image") return;
          const url = objectUrls.get(target);
          canvas.remove(target);
          if (url) URL.revokeObjectURL(url);
          canvas.discardActiveObject();
          canvas.requestRenderAll();
        },
        clearImages() {
          if (!canvas) return;
          for (const image of byRole(canvas, "image")) {
            const url = objectUrls.get(image);
            canvas.remove(image);
            if (url) URL.revokeObjectURL(url);
          }
          canvas.discardActiveObject();
          canvas.requestRenderAll();
        },
        moveLayer(direction) {
          const target = selected();
          if (!canvas || !target) return;
          if (direction === "forward") canvas.bringObjectForward(target);
          else canvas.sendObjectBackwards(target);
          canvas.requestRenderAll();
          touched();
        },
        nudge(dx, dy) {
          const target = selected();
          if (!canvas || !target) return;
          const centre = clampCentre((target.left ?? 0) + dx, (target.top ?? 0) + dy, stageRef.current);
          target.set({ left: centre.x, top: centre.y });
          target.setCoords();
          canvas.requestRenderAll();
          touched();
        },
        scaleBy(factor) {
          const target = selected() ?? (canvas ? (byRole(canvas, "artwork")[0] ?? null) : null);
          if (!canvas || !target) return;
          const next = resizeKeepingAspect(
            target.width || 1,
            target.height || 1,
            target.scaleX ?? 1,
            factor,
            stageRef.current
          );
          target.set({ scaleX: next, scaleY: next });
          target.setCoords();
          canvas.requestRenderAll();
          touched();
        },
        rotateBy(degrees) {
          const target = selected() ?? (canvas ? (byRole(canvas, "artwork")[0] ?? null) : null);
          if (!canvas || !target) return;
          target.set({ angle: (((target.angle ?? 0) + degrees) % 360 + 360) % 360 });
          target.setCoords();
          canvas.requestRenderAll();
          touched();
        },
        fitSelected(mode) {
          const target = selected();
          if (!canvas || !target) return;
          const current = stageRef.current;
          const scale =
            mode === "fill"
              ? coverScale(target.width || 1, target.height || 1, current)
              : fitScale(target.width || 1, target.height || 1, current, 1);
          target.set({ left: current.width / 2, top: current.height / 2, angle: 0, scaleX: scale, scaleY: scale });
          target.setCoords();
          canvas.requestRenderAll();
          touched();
        },
        resetArtwork() {
          if (!canvas) return;
          const artwork = byRole(canvas, "artwork")[0];
          if (!artwork) return;
          const current = stageRef.current;
          artwork.set({
            left: current.width / 2,
            top: current.height / 2,
            angle: 0,
            scaleX: artworkFit.current,
            scaleY: artworkFit.current,
          });
          artwork.setCoords();
          canvas.requestRenderAll();
        },
        fontProblem,
        async exportBlob({ width, height, part, background: exportBackground, type, quality }) {
          if (!canvas) throw new Error("The stage is not ready yet.");
          if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
            throw new Error("The image size is not valid.");
          }
          // Never export lettering set in a stand-in font.
          if (part !== "images") {
            const problem = fontProblem();
            if (problem) throw new Error(problem);
          }
          const active = canvas.getActiveObject();
          canvas.discardActiveObject();
          const hidden: fabric.FabricObject[] = [];
          for (const object of canvas.getObjects()) {
            const role = roles.get(object);
            const show = part === "all" || (part === "images" && role === "image") || (part === "artwork" && role === "artwork");
            if (!show && object.visible) {
              object.set({ visible: false });
              hidden.push(object);
            }
          }
          const previousBackground = canvas.backgroundColor;
          // A JPEG has no transparency: it always gets a solid ground.
          canvas.backgroundColor =
            type === "image/jpeg" && exportBackground === "transparent"
              ? PURE_WHITE_HEX
              : backgroundColor(exportBackground);
          canvas.renderAll();
          try {
            // The whole stage, drawn at the asked width. The on-screen canvas is rounded to
            // whole pixels, so its height can be a pixel or two off the stage's true shape:
            // the stage's own (unrounded) size is given here, not the canvas element's.
            const zoom = canvas.getZoom() || 1;
            const current = stageRef.current;
            const multiplier = width / (current.width * zoom);
            const drawn = canvas.toCanvasElement(multiplier, {
              left: 0,
              top: 0,
              width: current.width * zoom,
              height: current.height * zoom,
            });
            // Then set down on a canvas of exactly the asked size, so the file is film-shaped
            // to the pixel whatever rounding happened on the way.
            let element = drawn;
            if (drawn.width !== width || drawn.height !== height) {
              const exact = document.createElement("canvas");
              exact.width = width;
              exact.height = height;
              const context = exact.getContext("2d");
              if (!context) throw new Error("The image could not be made. Try a smaller size.");
              context.imageSmoothingEnabled = true;
              context.imageSmoothingQuality = "high";
              context.drawImage(drawn, 0, 0, drawn.width, drawn.height, 0, 0, width, height);
              element = exact;
            }
            if (element.width !== width || element.height !== height) {
              throw new Error("The image could not be made at the right size. Try again.");
            }
            const blob = await new Promise<Blob | null>((resolve) => element.toBlob(resolve, type, quality));
            if (!blob) throw new Error("The image could not be made. Try a smaller size.");
            return blob;
          } finally {
            for (const object of hidden) object.set({ visible: true });
            canvas.backgroundColor = previousBackground;
            if (active) canvas.setActiveObject(active);
            canvas.requestRenderAll();
          }
        },
      };
    },
    [canvas]
  );

  // Keyboard: Tab picks the next item (images in order, then the brush text) and Shift+Tab the
  // previous one; arrow keys move it; Shift with an arrow key (or + and -) resizes it; Delete
  // removes a selected image. Tab past the last item leaves the stage.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!canvas) return;
    if (event.key === "Tab") {
      const items = [...byRole(canvas, "image"), ...byRole(canvas, "artwork")];
      if (items.length === 0) return;
      const active = canvas.getActiveObject();
      const index = active ? items.indexOf(active) : -1;
      const next = event.shiftKey ? (index < 0 ? items.length - 1 : index - 1) : index + 1;
      if (next < 0 || next >= items.length) {
        // Past either end: let the browser move focus on, with nothing left selected.
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        return;
      }
      event.preventDefault();
      canvas.setActiveObject(items[next]);
      canvas.requestRenderAll();
      return;
    }
    const target = canvas.getActiveObject();
    if (!target) return;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-NUDGE_STEP, 0],
      ArrowRight: [NUDGE_STEP, 0],
      ArrowUp: [0, -NUDGE_STEP],
      ArrowDown: [0, NUDGE_STEP],
    };
    const resize = (factor: number) => {
      const next = resizeKeepingAspect(
        target.width || 1,
        target.height || 1,
        target.scaleX ?? 1,
        factor,
        stageRef.current
      );
      target.set({ scaleX: next, scaleY: next });
    };
    if (Object.hasOwn(moves, event.key) && event.shiftKey) {
      event.preventDefault();
      resize(event.key === "ArrowUp" || event.key === "ArrowRight" ? 1.05 : 1 / 1.05);
    } else if (Object.hasOwn(moves, event.key)) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      const centre = clampCentre((target.left ?? 0) + dx, (target.top ?? 0) + dy, stageRef.current);
      target.set({ left: centre.x, top: centre.y });
    } else if (event.key === "+" || event.key === "=" || event.key === "-") {
      event.preventDefault();
      resize(event.key === "-" ? 1 / 1.05 : 1.05);
    } else if ((event.key === "Delete" || event.key === "Backspace") && roles.get(target) === "image") {
      event.preventDefault();
      const url = objectUrls.get(target);
      canvas.remove(target);
      if (url) URL.revokeObjectURL(url);
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      return;
    } else if (event.key === "Escape") {
      canvas.discardActiveObject();
      canvas.requestRenderAll();
      return;
    } else {
      return;
    }
    target.setCoords();
    canvas.requestRenderAll();
    canvas.fire("custom:changed" as never);
  };

  return (
    <div
      ref={viewportRef}
      tabIndex={0}
      role="group"
      aria-label="Sample stage. Press Tab to select the next image or the brush text, the arrow keys to move it, Shift with an arrow key to resize it, and Delete to remove an image."
      onKeyDown={onKeyDown}
      className="w-full h-full min-h-[240px] flex items-center justify-center p-2 sm:p-4 overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
    >
      <div
        className="relative border border-surface-variant rounded-lg overflow-hidden shrink-0 bg-surface-container-lowest"
        data-stage-guide={GUIDE_SAFE_HEX}
      >
        <canvas ref={canvasElRef} />
      </div>
    </div>
  );
});
