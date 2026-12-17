"use client";

// Keepsake editor (docs/KEEPSAKE_EDITOR_PLAN.md). A production tool for the admin: typed text in
// real fonts, the customer's photo and artwork, placed on up to three film layers, exported as one
// transparent PNG per film plus a preview. Everything happens in this browser tab. The photo is
// read from the file input, kept in memory and never sent anywhere. The one thing that leaves
// the tab is typed by the admin: the Background panel (a separate admin component) sends a
// mood line, a style, colours and the piece size to make a text-free background.
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  blockPictureRefusal,
  captionLocaleFor,
  faintColourCount,
  proofPictureRefusal,
  type BlockPictureKind,
} from "@/lib/keepsake-editor/block-view";
import { blocksExport, describeIssues, sceneIssues, warningKey, warningsOf } from "@/lib/keepsake-editor/issues";
import { initialEditorState, reduceEditor, sameAspect } from "@/lib/keepsake-editor/reducer";
import {
  LAYER_IDS,
  LAYER_LABELS,
  MAX_NAME_CHARS,
  MAX_PROJECT_FILE_CHARS,
  PROJECT_FILE_ERROR,
  canSetBackground,
  emptyScene,
  isGeneratedBackground,
  parseProjectFile,
  type LayerId,
  type SwapDetail,
} from "@/lib/keepsake-editor/scene";
import { DEFAULT_MARGIN_MM, KEEPSAKE_SIZES } from "@/lib/keepsake-editor/sizes";
import { MAX_PIECE_MM, MIN_PIECE_MM, resolveSheet, type SheetSpec } from "@/lib/keepsake-editor/units";
import {
  matchTemplateLayers,
  templateFilesUrl,
  templateProjectName,
  toolFileUsable,
  type ToolRequestContext,
  type ToolRequestFile,
} from "@/lib/custom-orders/tool-context";
import {
  REQUEST_PANEL_BUTTON,
  RequestContextPanel,
  fetchPrivateImage,
  fetchRequestFile,
  fetchTemplateProjectText,
} from "@/components/admin/RequestContextPanel";
import { BackgroundGenerator, type BackgroundPanelInfo } from "@/components/admin/BackgroundGenerator";
import { BlockPanel } from "./BlockPanel";
import { BlockPicturePanel, type BlockPictureChoice } from "./BlockPicturePanel";
import { ExportPanel } from "./ExportPanel";
import { PreviewCanvas } from "./PreviewCanvas";
import { SizePanel } from "./SizePanel";
import {
  CONCEPT_PREVIEW_BAND,
  imageSizes,
  makeMeasure,
  type Backdrop,
  type DrawAssets,
  type LoadedImage,
} from "./draw";
import {
  ExportError,
  assertFontsReady,
  downloadBlob,
  exportBlockPicturePng,
  exportLayerPng,
  exportPreviewPng,
  nonEmptyLayers,
  projectBlob,
  sceneFingerprint,
  startFilmJob,
  type FilmJob,
} from "./export";
import { CheckField, HELP, PANEL, SelectField } from "./fields";
import { editorFontFamily, useEditorFonts, type EditorFont } from "./use-fonts";

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_SIDE_PX = 12000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
// Both presets start in Great Vibes (SIL Open Font License). UTM Thư Pháp Thiên Ân stays in the
// list, with a note on its licence basis, for the admin to choose on purpose.
const HERO_FONT_ID = "great-vibes";
const VERSE_FONT_ID = "great-vibes";
/** A pause between files, so the browser treats them as separate downloads. */
const DOWNLOAD_GAP_MS = 400;

const BACKDROP_OPTIONS = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "checked", label: "Checked (shows what is clear)" },
] as const;

function newId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function readImage(file: File): Promise<LoadedImage> {
  if (!IMAGE_TYPES.includes(file.type)) {
    throw new ExportError("Use a JPEG, PNG or WebP image. TIFF and HEIC files cannot be read reliably by browsers.");
  }
  if (file.size > MAX_IMAGE_BYTES) throw new ExportError("That image is larger than 25 MB.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new ExportError("That image could not be read.");
  }
  if (Math.max(bitmap.width, bitmap.height) > MAX_IMAGE_SIDE_PX) {
    bitmap.close();
    throw new ExportError("That image is larger than 12,000 pixels on its longer side.");
  }
  return { bitmap, w: bitmap.width, h: bitmap.height };
}

/** The scene the editor opens with: the request's piece size and number, when it came from one. */
function startingScene(request: ToolRequestContext | null) {
  const piece = request?.pieceMm;
  const fits =
    piece &&
    [piece.wMm, piece.hMm].every((side) => Number.isFinite(side) && side >= MIN_PIECE_MM && side <= MAX_PIECE_MM);
  const scene = emptyScene(
    fits ? piece.wMm : KEEPSAKE_SIZES[0].wMm,
    fits ? piece.hMm : KEEPSAKE_SIZES[0].hMm,
    DEFAULT_MARGIN_MM
  );
  // The request number only: never a customer's name (it is printed on the border label).
  return request ? { ...scene, name: request.requestNumber } : scene;
}

export function KeepsakeEditor({
  fonts,
  request = null,
  designHelp = null,
}: {
  fonts: EditorFont[];
  /** The customer request the editor was opened from (Prepare Films), if any. */
  request?: ToolRequestContext | null;
  /** What the Background panel is told by the server; absent, the panel is not drawn. */
  designHelp?: BackgroundPanelInfo | null;
}) {
  const [state, dispatch] = useReducer(reduceEditor, undefined, () => initialEditorState(startingScene(request)));
  const scene = state.scene;
  const [images, setImages] = useState<ReadonlyMap<string, LoadedImage>>(() => new Map());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [backdrop, setBackdrop] = useState<Backdrop>("light");
  const [visible, setVisible] = useState<Record<LayerId, boolean>>({ back: true, middle: true, front: true });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const fontStatus = useEditorFonts(fonts);
  /** The warnings the admin accepted with "Download anyway"; a different set needs a new tick. */
  const [acceptedKey, setAcceptedKey] = useState<string | null>(null);
  /** The last download's job code and the state of the project it belongs to. */
  const [lastJob, setLastJob] = useState<{ hash: string; code: string } | null>(null);
  /** True while a Personalized template is loading: the editor below the request panel is locked. */
  const [templateLoading, setTemplateLoading] = useState(false);
  const imagesRef = useRef(images);
  const closedRef = useRef(new WeakSet<ImageBitmap>());

  // An image is live while its block is in the scene or in the one step of undo. A removed photo
  // is kept only while "Undo last change" could bring it back; after that it is dropped here and
  // its pixels are freed below.
  const keepKey = useMemo(() => {
    const ids = new Set<string>();
    for (const block of scene.blocks) ids.add(block.id);
    for (const block of state.previous?.blocks ?? []) ids.add(block.id);
    return Array.from(ids).sort().join(",");
  }, [scene.blocks, state.previous]);
  const liveImages = useMemo<ReadonlyMap<string, LoadedImage>>(() => {
    const keep = new Set(keepKey.split(","));
    return new Map(Array.from(images).filter(([id]) => keep.has(id)));
  }, [images, keepKey]);

  const assets = useMemo<DrawAssets>(() => ({ images: liveImages, fontFamily: editorFontFamily }), [liveImages]);
  const sizes = useMemo(() => imageSizes(assets), [assets]);
  // A canvas that is never shown: it measures text with the same fonts the films are drawn in.
  const measureCtx = useMemo(() => document.createElement("canvas").getContext("2d"), []);
  const measure = useMemo(() => (measureCtx ? makeMeasure(measureCtx, assets) : null), [measureCtx, assets]);
  const sheet = useMemo<SheetSpec | null>(() => {
    try {
      return resolveSheet(scene.pieceWmm, scene.pieceHmm, scene.marginMm, scene.cropBorder);
    } catch {
      return null;
    }
  }, [scene.pieceWmm, scene.pieceHmm, scene.marginMm, scene.cropBorder]);
  const issues = useMemo(
    () => sceneIssues(scene, fonts, fontStatus, sizes, sheet && measure ? { sheet, measure } : null),
    [scene, fonts, fontStatus, sizes, sheet, measure]
  );
  const described = useMemo(() => describeIssues(scene, issues), [scene, issues]);
  const warnKey = useMemo(() => warningKey(issues), [issues]);
  const accepted = warnKey === "" || acceptedKey === warnKey;
  const fingerprint = useMemo(() => sceneFingerprint(scene, assets), [scene, assets]);
  const layers = useMemo(() => nonEmptyLayers(scene), [scene]);
  // "Show on block": the proof's fixed line is in the language the request's customer reads.
  const proofLocale = captionLocaleFor(request?.customerLanguage);
  const proofRefusal = proofPictureRefusal({
    whiteInkBehind: scene.whiteInkBehind === true,
    faintColours: faintColourCount(issues),
  });
  const blockRefusal = blockPictureRefusal({
    hasSheet: sheet !== null,
    hasArtwork: layers.length > 0,
    blocking: issues.filter((issue) => issue.level === "block").length,
    warnings: warningsOf(issues).length,
    warningsAccepted: accepted,
  });
  const fontsPending = scene.blocks.some((block) => block.kind === "text" && block.text.trim() !== "" && fontStatus[block.fontId] !== "ready");
  const attachedIds = useMemo(() => new Set(liveImages.keys()), [liveImages]);
  const redrawKey = useMemo(() => JSON.stringify(fontStatus), [fontStatus]);

  useEffect(() => {
    if (!state.dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.dirty]);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  // Free the pixels of images that can no longer come back.
  useEffect(() => {
    for (const [id, image] of images) {
      if (liveImages.has(id) || closedRef.current.has(image.bitmap)) continue;
      image.bitmap.close();
      closedRef.current.add(image.bitmap);
    }
  }, [images, liveImages]);

  // Leaving the page frees every image.
  useEffect(
    () => () => {
      for (const image of imagesRef.current.values()) image.bitmap.close();
    },
    []
  );

  const fail = (error: unknown, fallback: string) =>
    setMessage({ kind: "error", text: error instanceof ExportError ? error.message : fallback });

  const addText = (preset: "hero" | "verse") => {
    const preferred = preset === "hero" ? HERO_FONT_ID : VERSE_FONT_ID;
    const font = fonts.find((f) => f.id === preferred) ?? fonts[0];
    if (!font) return;
    const id = newId("t");
    dispatch({ type: "addText", id, preset, fontId: font.id });
    setSelectedId(id);
    setMessage(null);
  };

  const addImage = async (file: File, isCustomerPhoto: boolean) => {
    try {
      const image = await readImage(file);
      const id = newId("i");
      setImages((prev) => new Map(prev).set(id, image));
      dispatch({ type: "addImage", id, fileName: file.name, aspect: image.h / image.w, isCustomerPhoto });
      setSelectedId(id);
      setMessage(null);
    } catch (error) {
      fail(error, "That image could not be added.");
    }
  };

  const attachImage = async (blockId: string, file: File) => {
    try {
      const image = await readImage(file);
      const replaced = liveImages.get(blockId);
      setImages((prev) => new Map(prev).set(blockId, image));
      dispatch({ type: "update", id: blockId, patch: { fileName: file.name } });
      setMessage(null);
      // The file it replaces is not drawn again: free its pixels.
      if (replaced && replaced.bitmap !== image.bitmap) replaced.bitmap.close();
    } catch (error) {
      fail(error, "That image could not be attached.");
    }
  };

  // ── Opened from a customer request (CO-16) ────────────────────────────────
  // Its pictures are read through the admin-only file route into this tab's memory, exactly
  // like a file chosen from the computer. The editor still stores nothing on the server.
  const photoSlot = scene.blocks.find((block) => block.kind === "image" && block.isCustomerPhoto) ?? null;

  const addRequestFile = async (file: ToolRequestFile) => {
    if (!request || busy || !toolFileUsable(file)) return;
    setBusy(true);
    try {
      await addImage(await fetchRequestFile(request, file), file.kind === "photo");
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "That image could not be added." });
    } finally {
      setBusy(false);
    }
  };

  const placePhotoInSlot = async (file: ToolRequestFile) => {
    if (!request || !photoSlot || busy || !toolFileUsable(file)) return;
    setBusy(true);
    try {
      await attachImage(photoSlot.id, await fetchRequestFile(request, file));
      setSelectedId(photoSlot.id);
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "That photo could not be placed." });
    } finally {
      setBusy(false);
    }
  };

  /** Personalized: opens the template's stored project and attaches its fixed layers by name. */
  const loadTemplate = async () => {
    const template = request?.template;
    if (!request || !template || !template.hasProject || busy) return;
    if (
      (state.dirty || scene.blocks.length > 0) &&
      !window.confirm("Load the template? It replaces the project that is open now. Save the project file first if you need it.")
    ) {
      return;
    }
    // The editor is locked (inert) until the load ends, so nothing can be added, attached or
    // opened meanwhile and then silently replaced.
    setBusy(true);
    setTemplateLoading(true);
    setMessage(null);
    const read: LoadedImage[] = [];
    try {
      const base = templateFilesUrl(template.designId);
      const text = await fetchTemplateProjectText(`${base}/project`, MAX_PROJECT_FILE_CHARS);
      let loaded;
      try {
        loaded = parseProjectFile(text);
      } catch {
        throw new ExportError(PROJECT_FILE_ERROR);
      }
      const plan = matchTemplateLayers(loaded.blocks, template.layers);
      const next = new Map<string, LoadedImage>();
      for (const item of plan.attach) {
        const file = await fetchPrivateImage(`${base}/files/${item.layerId}`, () => item.fileName);
        const image = await readImage(file);
        read.push(image);
        next.set(item.blockId, image);
      }
      // What is attached now, not what was attached at the click: anything added meanwhile is
      // freed too.
      const old = Array.from(imagesRef.current.values());
      // The request number stays in the project name (it is printed on the border label).
      dispatch({
        type: "load",
        scene: { ...loaded, name: templateProjectName(request.requestNumber, loaded.name, MAX_NAME_CHARS) },
      });
      setImages(next);
      setSelectedId(plan.photoSlotIds[0] ?? null);
      setAcceptedKey(null);
      setLastJob(null);
      for (const image of old) {
        if (closedRef.current.has(image.bitmap)) continue;
        image.bitmap.close();
        closedRef.current.add(image.bitmap);
      }
      const sizeDiffers =
        request.pieceMm && (request.pieceMm.wMm !== loaded.pieceWmm || request.pieceMm.hMm !== loaded.pieceHmm);
      setMessage({
        kind: "ok",
        text: [
          `Template loaded with ${plan.attach.length} layer picture${plan.attach.length === 1 ? "" : "s"} attached.`,
          plan.missing.length > 0 ? `Not found among the template's stored layers, attach by hand: ${plan.missing.join(", ")}.` : "",
          plan.photoSlotIds.length > 0
            ? "Now press “Use in the photo slot” on the customer's photo."
            : "This project has no photo slot: add the customer's photo as an image.",
          sizeDiffers
            ? `The template is ${loaded.pieceWmm} × ${loaded.pieceHmm} mm and this order is ${request.pieceMm!.wMm} × ${request.pieceMm!.hMm} mm: set the size and scale the blocks yourself.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
    } catch (error) {
      for (const image of read) image.bitmap.close();
      setMessage({
        kind: "error",
        text: error instanceof Error && error.message ? error.message : "The template could not be loaded.",
      });
    } finally {
      setBusy(false);
      setTemplateLoading(false);
    }
  };

  // ── Background panel ──────────────────────────────────────────────────────
  // A generated background arrives as a file in this tab's memory, like one chosen from the
  // computer. It goes on the Back layer edge to edge, in place of an earlier generated
  // background only; "Undo last change" brings back what was there.
  const paletteSource = useMemo(() => {
    const pictures = scene.blocks.filter((block) => block.kind === "image" && !isGeneratedBackground(block));
    const first = pictures.find((block) => block.kind === "image" && block.isCustomerPhoto) ?? pictures[0];
    return first ? (liveImages.get(first.id)?.bitmap ?? null) : null;
  }, [scene.blocks, liveImages]);

  const setBackground = async (file: File, storedId?: string | null, own = false) => {
    if (busy) return;
    if (!canSetBackground(scene)) {
      setMessage({
        kind: "error",
        text: own
          ? "This design already holds three pictures you added. Remove one before adding a background."
          : "This design already holds three pictures you added. Remove one before using a generated background.",
      });
      return;
    }
    setBusy(true);
    try {
      const image = await readImage(file);
      const id = newId("i");
      setImages((prev) => new Map(prev).set(id, image));
      if (own) {
        // His own file: placed the same way, never marked generated, no stored copy anywhere.
        dispatch({ type: "setBackground", id, fileName: file.name, sourceAspect: image.h / image.w, own: true });
      } else {
        dispatch({ type: "setBackground", id, fileName: file.name, sourceAspect: image.h / image.w, storedId: storedId ?? null });
      }
      setSelectedId(id);
      setMessage({ kind: "ok", text: "Background placed on the Back layer, edge to edge. “Undo last change” brings back what was there." });
    } catch (error) {
      fail(error, "That background could not be used.");
    } finally {
      setBusy(false);
    }
  };

  // The upscaled version of the background that is already in the design: the same block in
  // the same place, size and crop, with more pixels. "Undo last change" brings back the earlier file.
  const placedBackground = scene.blocks.find((block) => isGeneratedBackground(block));
  const placedBackgroundId = placedBackground?.kind === "image" ? (placedBackground.storedId ?? null) : null;
  const swapBackground = async (file: File, detail: SwapDetail) => {
    if (busy) return;
    // Only for the background this version was made from; anything else goes the usual way.
    if (!placedBackground || placedBackgroundId === null || placedBackgroundId !== detail.sourceId) {
      await setBackground(file, detail.storedId);
      return;
    }
    setBusy(true);
    try {
      const image = await readImage(file);
      // The shape of the picture in the block now: its own file when it is open here, else the stored size.
      const now = liveImages.get(placedBackground.id);
      const fromAspect = now ? now.h / now.w : detail.sourceH / detail.sourceW;
      const toAspect = image.h / image.w;
      if (!sameAspect(fromAspect, toAspect)) {
        setMessage({
          kind: "error",
          text: "The upscaled version does not have the same shape as the background in the design, so it was not put in its place. Nothing was changed.",
        });
        return;
      }
      const id = newId("i");
      setImages((prev) => new Map(prev).set(id, image));
      dispatch({ type: "swapBackground", id, fileName: file.name, sourceId: detail.sourceId, storedId: detail.storedId, fromAspect, toAspect });
      setSelectedId(id);
      setMessage({ kind: "ok", text: "The upscaled version is in the design, in the same place, size and crop. “Undo last change” brings back the earlier one." });
    } catch (error) {
      fail(error, "That background could not be used.");
    } finally {
      setBusy(false);
    }
  };

  const fillFilm = (blockId: string) => {
    const image = liveImages.get(blockId);
    if (!image) return;
    dispatch({ type: "fillFilm", id: blockId, sourceAspect: image.h / image.w });
  };

  /**
   * One job for the project as it is now. While the project does not change, every download gets
   * the same job code, so films downloaded one at a time still show that they belong together.
   */
  const jobForNow = (): FilmJob => {
    const fresh = startFilmJob(scene, assets, new Date().toISOString());
    if (lastJob && lastJob.hash === fresh.hash) return { ...fresh, code: lastJob.code };
    return fresh;
  };

  /** `work` gets one snapshot of the project; every file it makes comes from that snapshot. */
  const runExport = async (
    work: (job: FilmJob, sheetSpec: SheetSpec) => Promise<string[]>,
    done: (files: string[], job: FilmJob) => string
  ) => {
    if (!sheet || busy || blocksExport(issues) || !accepted) return;
    const job = jobForNow();
    const warned = warningsOf(issues).length;
    setBusy(true);
    setMessage(null);
    try {
      await assertFontsReady(job.scene, assets, (fontId) => fontStatus[fontId] === "ready");
      const files = await work(job, sheet);
      setLastJob({ hash: job.hash, code: job.code });
      const tail = warned > 0 ? ` ${warned} warning${warned === 1 ? " was" : "s were"} accepted.` : "";
      setMessage({ kind: "ok", text: `${done(files, job)} Job code ${job.code}.${tail}` });
    } catch (error) {
      fail(error, "The file could not be created.");
    } finally {
      setBusy(false);
    }
  };

  const downloadLayer = (layer: LayerId) => {
    void runExport(
      async (job, sheetSpec) => {
        const { blob, fileName } = await exportLayerPng(job, layer, sheetSpec, assets);
        downloadBlob(blob, fileName);
        return [fileName];
      },
      (files) => `Downloaded the ${LAYER_LABELS[layer]} film: ${files[0]}.`
    );
  };

  const downloadPreview = () => {
    void runExport(
      async (job, sheetSpec) => {
        const { blob, fileName } = await exportPreviewPng(job, sheetSpec, assets, backdrop);
        downloadBlob(blob, fileName);
        return [fileName];
      },
      (files) => `Downloaded the preview: ${files[0]}.`
    );
  };

  const downloadAll = () => {
    void runExport(
      async (job, sheetSpec) => {
        const files: string[] = [];
        for (const layer of job.layers) {
          const { blob, fileName } = await exportLayerPng(job, layer, sheetSpec, assets);
          downloadBlob(blob, fileName);
          files.push(fileName);
          await new Promise((resolve) => window.setTimeout(resolve, DOWNLOAD_GAP_MS));
        }
        const preview = await exportPreviewPng(job, sheetSpec, assets, backdrop);
        downloadBlob(preview.blob, preview.fileName);
        files.push(preview.fileName);
        return files;
      },
      (files, job) =>
        `Downloaded ${job.layers.length} film${job.layers.length === 1 ? "" : "s"} and the preview (${files.length} files).`
    );
  };

  /** "Show on block": one picture, from the same snapshot and under the same checks as the films. */
  const downloadBlockPicture = (kind: BlockPictureKind, choice: BlockPictureChoice) => {
    // A proof picture has one more rule than the films: see `proofPictureRefusal`.
    if (kind === "proof" && proofRefusal !== null) return;
    void runExport(
      async (job, sheetSpec) => {
        const { blob, fileName } = await exportBlockPicturePng(job, sheetSpec, assets, {
          kind,
          backdropId: choice.backdropId,
          sizeLine: choice.sizeLine,
          // A proof speaks the customer's language; a sample speaks the one chosen in the panel.
          captionLocale: kind === "proof" ? proofLocale : choice.sampleLocale,
          samplePurpose: choice.samplePurpose,
          requestNumber: request?.requestNumber ?? null,
        });
        downloadBlob(blob, fileName);
        return [fileName];
      },
      (files) => `Downloaded the ${kind} picture: ${files[0]}.`
    );
  };

  const saveProject = () => {
    const { blob, fileName } = projectBlob(scene);
    downloadBlob(blob, fileName);
    setMessage({ kind: "ok", text: `Saved the project file: ${fileName}. Images are not included.` });
  };

  const openProject = async (file: File) => {
    try {
      if (file.size > MAX_PROJECT_FILE_CHARS * 4) throw new Error(PROJECT_FILE_ERROR);
      const loaded = parseProjectFile(await file.text());
      const old = Array.from(images.values());
      dispatch({ type: "load", scene: loaded });
      setImages(new Map());
      setSelectedId(null);
      setAcceptedKey(null);
      setLastJob(null);
      // The opened project starts without images: free the ones that were attached.
      for (const image of old) image.bitmap.close();
      const count = loaded.blocks.filter((b) => b.kind === "image").length;
      setMessage({
        kind: "ok",
        text: count > 0 ? `Project opened. Attach its ${count} image file${count === 1 ? "" : "s"} again.` : "Project opened.",
      });
    } catch {
      setMessage({ kind: "error", text: PROJECT_FILE_ERROR });
    }
  };

  if (fonts.length === 0) {
    return (
      <p role="alert" className="rounded border border-error bg-error-container px-4 py-3 text-on-error-container">
        No font is available. A font is offered only when its file is in assets/fonts, the catalogue marks it
        approved for commercial print, and it has every Vietnamese letter.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div aria-live="polite" className="min-h-6">
        {message && (
          <p
            role={message.kind === "error" ? "alert" : "status"}
            className={`rounded border px-4 py-3 font-body-md text-body-md ${
              message.kind === "error"
                ? "border-error bg-error-container text-on-error-container"
                : "border-primary bg-surface-container-lowest text-on-background"
            }`}
          >
            {message.text}
          </p>
        )}
      </div>
      {request && (
        <RequestContextPanel
          context={request}
          fileActions={(file) => (
            <div className="flex flex-col gap-1.5">
              {file.kind === "photo" && !file.replaced && photoSlot && (
                <button type="button" className={REQUEST_PANEL_BUTTON} disabled={busy} onClick={() => void placePhotoInSlot(file)}>
                  Use in the photo slot
                </button>
              )}
              <button type="button" className={REQUEST_PANEL_BUTTON} disabled={busy} onClick={() => void addRequestFile(file)}>
                {file.kind === "photo" ? "Add as the customer photo" : "Add as an image"}
              </button>
            </div>
          )}
        >
          {request.template && (
            <div className="flex flex-wrap items-center gap-2 border-t border-surface-variant pt-3">
              <button
                type="button"
                className={REQUEST_PANEL_BUTTON}
                disabled={busy || !request.template.hasProject}
                onClick={() => void loadTemplate()}
              >
                Load the template: {request.template.designTitle}
              </button>
              <p className={`${HELP} basis-full`}>
                {request.template.hasProject
                  ? "Opens the template's project with its layer pictures attached. Then place the customer's photo in the photo slot, export the preview, and upload it on the request."
                  : "This template has no project file stored yet. Upload one on the template's page."}
              </p>
            </div>
          )}
          <p className={HELP}>
            Pictures loaded here stay in this browser tab, like files chosen from this computer. The preview
            is attached on the request page; this editor sends nothing to the customer.
          </p>
        </RequestContextPanel>
      )}
      <p className={`${HELP} lg:hidden`}>
        This editor is made for a laptop screen. On a narrow screen the panels stack under the preview.
      </p>
      <div
        className={`grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] ${templateLoading ? "opacity-60" : ""}`}
        inert={templateLoading}
        aria-busy={templateLoading}
      >
        <div className="space-y-4">
          <section aria-labelledby="ke-preview-title" className={PANEL}>
            <h2 id="ke-preview-title" className="font-headline-sm text-headline-sm text-on-background">
              Preview
            </h2>
            {sheet ? (
              <PreviewCanvas
                scene={scene}
                sheet={sheet}
                assets={assets}
                selectedId={selectedId}
                backdrop={backdrop}
                visible={visible}
                redrawKey={redrawKey}
                onSelect={setSelectedId}
                onMove={(id, xMm, yMm) =>
                  dispatch({ type: "update", id, patch: { xMm, yMm }, coalesceKey: `${id}:drag` })
                }
                onMoveEnd={() => dispatch({ type: "endRun" })}
              />
            ) : (
              <p role="alert" className="text-error">
                This size and margin leave no room for a film. Change the size or the margin.
              </p>
            )}
            <p className={HELP}>
              {CONCEPT_PREVIEW_BAND} The dashed line is the film edge; the space outside it is the margin
              between film and piece. The dotted line inside it is the safe zone: keep text and faces
              inside it. Neither line is printed.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <SelectField label="Backdrop" value={backdrop} options={BACKDROP_OPTIONS} onChange={setBackdrop} />
              <fieldset className="space-y-1">
                <legend className="block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1.5">
                  Layers shown
                </legend>
                {LAYER_IDS.map((layer) => (
                  <CheckField
                    key={layer}
                    label={LAYER_LABELS[layer]}
                    checked={visible[layer]}
                    onChange={(checked) => setVisible((prev) => ({ ...prev, [layer]: checked }))}
                  />
                ))}
              </fieldset>
            </div>
          </section>
        </div>
        {/* Leaving a field ends its run of edits, so the next edit is its own undo step. */}
        <div className="space-y-4" onBlur={() => dispatch({ type: "endRun" })}>
          <SizePanel scene={scene} sheet={sheet} dispatch={dispatch} />
          {designHelp && (
            <BackgroundGenerator
              info={designHelp}
              pieceWmm={scene.pieceWmm}
              pieceHmm={scene.pieceHmm}
              filmWmm={scene.pieceWmm - 2 * scene.marginMm}
              filmHmm={scene.pieceHmm - 2 * scene.marginMm}
              paletteSource={paletteSource}
              canUse={canSetBackground(scene)}
              busy={busy}
              onUse={setBackground}
              onAddOwn={(file) => setBackground(file, null, true)}
              placedId={placedBackgroundId}
              onSwap={swapBackground}
            />
          )}
          <BlockPanel
            scene={scene}
            selectedId={selectedId}
            fonts={fonts}
            fontStatus={fontStatus}
            attachedIds={attachedIds}
            issues={issues}
            dispatch={dispatch}
            onSelect={setSelectedId}
            onAddText={addText}
            onAddImage={(file, isCustomerPhoto) => void addImage(file, isCustomerPhoto)}
            onAttach={(blockId, file) => void attachImage(blockId, file)}
            onFillFilm={fillFilm}
          />
          <BlockPicturePanel
            scene={scene}
            sheet={sheet}
            assets={assets}
            redrawKey={redrawKey}
            proofLocale={proofLocale}
            fromRequest={request !== null}
            refusal={blockRefusal}
            proofRefusal={proofRefusal}
            fontsPending={fontsPending}
            busy={busy}
            dispatch={dispatch}
            onDownload={downloadBlockPicture}
          />
          <ExportPanel
            scene={scene}
            sheet={sheet}
            layers={layers}
            described={described}
            accepted={accepted}
            jobCode={lastJob && lastJob.hash === fingerprint ? lastJob.code : null}
            busy={busy}
            canUndo={state.previous !== null}
            dispatch={dispatch}
            onAccept={(tick) => setAcceptedKey(tick ? warnKey : null)}
            onDownloadAll={downloadAll}
            onDownloadLayer={downloadLayer}
            onDownloadPreview={downloadPreview}
            onSaveProject={saveProject}
            onOpenProject={(file) => void openProject(file)}
          />
        </div>
      </div>
    </div>
  );
}
