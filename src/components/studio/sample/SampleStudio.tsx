"use client";

// Admin Studio samples: the panel around the piece-shaped stage. Admin only: StudioWorkspace
// renders this component only when its `isAdmin` prop is true.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Download,
  ImagePlus,
  Layers,
  Maximize2,
  Minus,
  Plus,
  RotateCw,
  Save,
  Trash2,
} from "lucide-react";
import { DEFAULT_MARGIN_MM, KEEPSAKE_SIZES, KEEPSAKE_SIZES_NOTE } from "@/lib/keepsake-editor/sizes";
import { withPngDpi } from "@/lib/keepsake-editor/png";
import {
  MAX_SAMPLE_IMAGES,
  NUDGE_STEP,
  brushFontFamily,
  missingGlyphsMessage,
  parseMm,
  pieceSizeProblem,
  printOriginalPixels,
  proofPixels,
  samplePixels,
  stageSizeFor,
  turnPiece,
  type PieceSize,
} from "@/lib/studio/sample/geometry";
import {
  HANDOFF_BRUSH_FILE,
  HANDOFF_IMAGES_FILE,
  handoffProjectJson,
} from "@/lib/studio/sample/handoff";
import {
  SAMPLE_DESCRIPTION_MAX,
  SAMPLE_IMAGE_MAX_BYTES,
  SAMPLE_TITLE_MAX,
} from "@/lib/studio/sample/save-sample";
import { adminPath } from "@/lib/admin-path";
import { MAX_UPLOAD_FILE_BYTES } from "@/lib/custom-orders/upload-rules";
import {
  USE_WORDING_NOTE,
  studioStartingPhrase,
  toolFileUsable,
  type ToolRequestContext,
  type ToolRequestFile,
} from "@/lib/custom-orders/tool-context";
import { RequestContextPanel, fetchRequestFile } from "@/components/admin/RequestContextPanel";
import { DownloadForPrintButton } from "@/components/catalog/DownloadForPrintButton";
import { uploadPrintOriginal } from "@/lib/catalog/printOriginalClient";
import { fallbackDrawnChars } from "./glyph-check";
import type {
  SampleBackground,
  SampleStageProps,
  SampleStageRef,
  SampleStageStatus,
} from "./SampleStage";

const LazySampleStage = dynamic<SampleStageProps>(
  () => import("./SampleStage").then((mod) => mod.SampleStage),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full min-h-[240px] flex items-center justify-center">
        <div className="w-64 max-w-full aspect-square bg-surface-container border border-surface-variant rounded-lg animate-pulse motion-reduce:animate-none" />
      </div>
    ),
  }
);

export interface SampleCatalogOption {
  division: "personal" | "business" | "living";
  divisionName: string;
  subcategories: { slug: string; name: string }[];
}

export interface SampleProductOption {
  id: string;
  name: string;
}

export interface SampleCatalog {
  divisions: SampleCatalogOption[];
  products: SampleProductOption[];
}

/** What the lettering on the stage is made of, so its fonts can be checked before export. */
export interface SampleLettering {
  /** The brush text as drawn. Empty when no text is typed. */
  text: string;
  fontFamily: string;
  sealOn: boolean;
  sealText: string;
  sealFontFamily: string;
}

export interface SampleStudioProps {
  /** The brush text and seal as the Studio draws them, in the chosen ink. Empty: no text. */
  artworkSvg: string;
  lettering: SampleLettering;
  /** Told whenever the stage gains or loses work that has not been saved. */
  onDirtyChange?: (dirty: boolean) => void;
  catalog: SampleCatalog;
  /** Clears the text for the next sample; size, fonts and brush settings stay. */
  onStartAnother: () => void;
  stageRef: React.RefObject<SampleStageRef | null>;
  /** The customer request the Studio was opened from (the Design button), if any. */
  requestContext?: ToolRequestContext | null;
  /** Puts the request's wording in the Studio's phrase box. Only ever called from a button press. */
  onUseWording?: (text: string) => void;
}

/** The request's piece as the stage's starting size; the standard first size otherwise. */
function startingPiece(context: ToolRequestContext | null | undefined): { piece: PieceSize; sizeId: string } {
  const fallback = {
    piece: { wMm: KEEPSAKE_SIZES[0].wMm, hMm: KEEPSAKE_SIZES[0].hMm, marginMm: DEFAULT_MARGIN_MM },
    sizeId: KEEPSAKE_SIZES[0].id as string,
  };
  if (!context?.pieceMm) return fallback;
  const piece = { wMm: context.pieceMm.wMm, hMm: context.pieceMm.hMm, marginMm: DEFAULT_MARGIN_MM };
  if (pieceSizeProblem(piece)) return fallback;
  const preset = KEEPSAKE_SIZES.find((size) => size.wMm === piece.wMm && size.hMm === piece.hMm);
  return { piece, sizeId: preset ? preset.id : "custom" };
}

type SavedSample = {
  title: string;
  published: boolean;
  adminUrl: string;
  storefrontUrl: string | null;
  /** The stored picture's id, for "Download for print". */
  imageId: string | null;
  /** What happened to the full-resolution print file sent after the save. */
  printFile: { stored: true; width: number; height: number; dpi: number; reduced: boolean } | { stored: false; reason: string };
};

const BUTTON =
  "inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-lg border border-outline-variant bg-surface-container-low text-on-background font-label-caps text-[10px] uppercase tracking-wide cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const PRIMARY_BUTTON =
  "inline-flex items-center justify-center gap-1.5 min-h-11 px-4 rounded-lg bg-primary text-on-primary font-label-caps text-[10px] uppercase tracking-wide cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const FIELD =
  "w-full min-h-11 px-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-background text-base";
const LABEL = "block font-label-caps text-[10px] uppercase tracking-wide text-on-surface-variant mb-1";

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function newSaveKey(): string {
  return crypto.randomUUID();
}

/**
 * Throws, naming the characters, when any character of the lettering would be drawn in a
 * stand-in font. The server's font registry is asked first; for a font it cannot check (or if
 * the request fails) the browser compares how each character is actually drawn.
 */
async function assertLetteringDrawable(artworkSvg: string, lettering: SampleLettering): Promise<void> {
  if (!artworkSvg || lettering.text.trim() === "") return;
  const checks = [{ fontFamily: brushFontFamily(artworkSvg) ?? lettering.fontFamily, text: lettering.text }];
  if (lettering.sealOn && lettering.sealText.trim() !== "") {
    checks.push({ fontFamily: lettering.sealFontFamily, text: lettering.sealText });
  }
  let results: { fontFamily: string; checked: boolean; missing: string[] }[] = [];
  try {
    const response = await fetch(adminPath("/studio/glyphs"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checks }),
    });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; results?: typeof results } | null;
    if (response.ok && body?.ok === true && Array.isArray(body.results)) results = body.results;
  } catch {
    // Fall through to the in-browser check.
  }
  for (const [index, check] of checks.entries()) {
    const answer = results[index];
    const missing =
      answer && answer.checked === true && Array.isArray(answer.missing)
        ? answer.missing
        : (fallbackDrawnChars(check.fontFamily, check.text) ?? []);
    if (missing.length > 0) throw new Error(missingGlyphsMessage(check.fontFamily, missing));
  }
}

function stamp(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
}

export function SampleStudio({
  artworkSvg,
  lettering,
  onDirtyChange,
  catalog,
  onStartAnother,
  stageRef,
  requestContext = null,
  onUseWording,
}: SampleStudioProps) {
  const ids = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Opened from a request: the stage starts in that piece's size. Read once, on first render.
  const [start] = useState(() => startingPiece(requestContext));
  const [sizeId, setSizeId] = useState<string>(start.sizeId);
  const [piece, setPiece] = useState<PieceSize>(start.piece);
  const [widthText, setWidthText] = useState(String(start.piece.wMm));
  const [heightText, setHeightText] = useState(String(start.piece.hMm));
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [background, setBackground] = useState<SampleBackground>("paper");
  const [status, setStatus] = useState<SampleStageStatus>({
    imageCount: 0,
    selection: null,
    hasArtwork: false,
    revision: 0,
  });
  // One key per save: made when the save panel opens and again after each save, so a repeated
  // click or a retried request can never make a second design.
  const [saveKey, setSaveKey] = useState("");
  // What was on the stage, and in the form, at the last save or at the last "start another".
  const [savedWork, setSavedWork] = useState<string | null>(null);
  const [savedRequest, setSavedRequest] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<"none" | "size" | "save" | "request">(requestContext ? "request" : "none");
  const [proofSide, setProofSide] = useState<"front" | "back">("front");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [division, setDivision] = useState<SampleCatalogOption["division"]>(
    catalog.divisions[0]?.division ?? "personal"
  );
  const [subcategory, setSubcategory] = useState(catalog.divisions[0]?.subcategories[0]?.slug ?? "");
  const [productIds, setProductIds] = useState<string[]>(catalog.products[0] ? [catalog.products[0].id] : []);
  const [published, setPublished] = useState(false);
  const [saved, setSaved] = useState<SavedSample | null>(null);

  const usableWording = useMemo(() => studioStartingPhrase(requestContext?.verseText), [requestContext?.verseText]);
  const stage = useMemo(() => stageSizeFor(piece), [piece]);
  const seal = useMemo(
    () => ({ on: lettering.sealOn, fontFamily: lettering.sealFontFamily }),
    [lettering.sealOn, lettering.sealFontFamily]
  );
  const hasText = artworkSvg !== "";
  const hasContent = hasText || status.imageCount > 0;
  const work = `${status.revision}|${background}|${piece.wMm}x${piece.hMm}|${artworkSvg}`;
  const request = `${work}|${JSON.stringify([title, description, division, subcategory, productIds, published])}`;
  const dirty = hasContent && work !== savedWork;

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    // The browser shows its own wording; this only asks it to warn before the page is left.
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const subcategories = useMemo(
    () => catalog.divisions.find((d) => d.division === division)?.subcategories ?? [],
    [catalog.divisions, division]
  );

  const applySize = useCallback((next: PieceSize, presetId: string) => {
    const problem = pieceSizeProblem(next);
    setSizeError(problem);
    if (problem) return;
    setPiece(next);
    setSizeId(presetId);
    setWidthText(String(next.wMm));
    setHeightText(String(next.hMm));
  }, []);

  const applyTypedSize = () => {
    const w = parseMm(widthText);
    const h = parseMm(heightText);
    if (w === null || h === null) {
      setSizeError("Type the width and height in millimetres, for example 100 and 150.");
      return;
    }
    applySize({ ...piece, wMm: w, hMm: h }, "custom");
  };

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (error: unknown) {
      setMessage({
        tone: "error",
        text: error instanceof Error && error.message ? error.message : "That did not work. Try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const onFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;
    void run(async () => {
      const problem = await stageRef.current?.addFiles(files);
      if (problem) setMessage({ tone: "error", text: problem });
    });
  };

  const addRequestFile = (file: ToolRequestFile) =>
    run(async () => {
      if (!requestContext || !toolFileUsable(file)) return;
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      const loaded = await fetchRequestFile(requestContext, file);
      const problem = await stageApi.addFiles([loaded]);
      if (problem) throw new Error(problem);
      setMessage({ tone: "info", text: `Added the ${file.kind} to the stage, under the brush text.` });
    });

  // Sends what is on the stage to the request as a design image. It is stored unsent: the
  // request's status does not change and no email goes out until "Send design" is pressed there.
  const attachProof = () =>
    run(async () => {
      if (!requestContext) return;
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      if (!hasContent) throw new Error("There is nothing on the stage yet. Type some text or add an image.");
      await assertLetteringDrawable(artworkSvg, lettering);
      const size = samplePixels(stage);
      // The customer sees it on a page: a solid ground, never a clear one.
      const ground: SampleBackground = background === "transparent" ? "paper" : background;
      const limit = MAX_UPLOAD_FILE_BYTES - 100 * 1024;
      let blob: Blob | null = null;
      let fileName = "design.png";
      const lossless = await stageApi.exportBlob({ width: size.width, height: size.height, part: "all", background: ground, type: "image/png" });
      if (lossless.size <= limit) blob = lossless;
      for (const [scale, quality] of blob ? [] : ([
        [1, 0.9],
        [1, 0.8],
        [0.8, 0.8],
        [0.6, 0.75],
      ] as const)) {
        const attempt = await stageApi.exportBlob({
          width: Math.max(1, Math.round(size.width * scale)),
          height: Math.max(1, Math.round(size.height * scale)),
          part: "all",
          background: ground,
          type: "image/jpeg",
          quality,
        });
        if (attempt.size <= limit) {
          blob = attempt;
          fileName = "design.jpg";
          break;
        }
      }
      if (!blob) throw new Error("The design image is too large to attach. Use smaller images and try again.");
      const form = new FormData();
      form.append("file", blob, fileName);
      form.append("side", proofSide);
      const response = await fetch(`/api/admin/custom-orders/${requestContext.requestId}/proofs`, {
        method: "POST",
        headers: { Accept: "application/json" },
        body: form,
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(
          body && typeof body.message === "string" && body.message
            ? body.message
            : "The design image could not be attached. Check that you are still signed in and try again."
        );
      }
      setMessage({
        tone: "info",
        text: `${body.message ?? "Design image attached."} Open the request and press Send design when you are ready; nothing was sent to the customer.`,
      });
    });

  const downloadProof = () =>
    run(async () => {
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      await assertLetteringDrawable(artworkSvg, lettering);
      const pixels = proofPixels(piece);
      const blob = await stageApi.exportBlob({
        width: pixels.width,
        height: pixels.height,
        part: "all",
        background,
        type: "image/png",
      });
      const withDpi = withPngDpi(new Uint8Array(await blob.arrayBuffer()), pixels.dpi);
      download(new Blob([withDpi as BlobPart], { type: "image/png" }), `studio-proof-${stamp()}.png`);
      setMessage({
        tone: "info",
        text: `Proof downloaded at ${pixels.width} × ${pixels.height} pixels (${pixels.dpi} dpi${pixels.reduced ? ", reduced from 300 dpi to keep the picture under 12 megapixels" : ""}). It is a picture of the design, not a photograph of a finished piece, and it carries no line of its own: the customer’s page gives the note.`,
      });
    });

  const downloadLayers = () =>
    run(async () => {
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      // The same size function as the proof, so the layers and the proof always match.
      const pixels = proofPixels(piece);
      const hasImages = status.imageCount > 0;
      if (!hasText && !hasImages) throw new Error("There is nothing on the stage yet. Type some text or add an image.");
      await assertLetteringDrawable(artworkSvg, lettering);
      const code = stamp();
      if (hasText) {
        const brush = await stageApi.exportBlob({
          width: pixels.width,
          height: pixels.height,
          part: "artwork",
          background: "transparent",
          type: "image/png",
        });
        download(
          new Blob([withPngDpi(new Uint8Array(await brush.arrayBuffer()), pixels.dpi) as BlobPart], { type: "image/png" }),
          HANDOFF_BRUSH_FILE
        );
      }
      if (hasImages) {
        const images = await stageApi.exportBlob({
          width: pixels.width,
          height: pixels.height,
          part: "images",
          background: "transparent",
          type: "image/png",
        });
        download(
          new Blob([withPngDpi(new Uint8Array(await images.arrayBuffer()), pixels.dpi) as BlobPart], { type: "image/png" }),
          HANDOFF_IMAGES_FILE
        );
      }
      const project = handoffProjectJson(piece, title || `Studio sample ${code}`, hasImages, hasText);
      download(new Blob([project], { type: "application/json" }), `studio-sample-${code}.keepsake.json`);
      setMessage({
        tone: "info",
        text: `Downloaded ${hasImages && hasText ? "two layer images" : hasImages ? "the images layer" : "the brush layer"} (${pixels.width} × ${pixels.height} pixels, ${pixels.dpi} dpi${pixels.reduced ? ", reduced from 300 dpi to keep each picture under 12 megapixels" : ""}) and a keepsake project file. In the Keepsake Editor, open the project file, then attach the downloaded images by name.`,
      });
    });

  const saveSample = (thenStartAnother: boolean) =>
    run(async () => {
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      if (!hasContent) throw new Error("There is nothing on the stage yet. Type some text or add an image.");
      await assertLetteringDrawable(artworkSvg, lettering);
      setSaved(null);
      const key = saveKey || newSaveKey();
      if (!saveKey) setSaveKey(key);
      const sentWork = work;
      const sentRequest = request;
      const size = samplePixels(stage);
      // A solid ground: the shop shows the sample on its own, never over a page colour.
      const ground: SampleBackground = background === "transparent" ? "paper" : background;
      let blob: Blob | null = null;
      let fileName = "sample.jpg";
      // A PNG loses nothing, so the server's own re-writing is then the only lossy step. Photos
      // usually make it too large; then JPEG, stepping down only as far as needed.
      const lossless = await stageApi.exportBlob({
        width: size.width,
        height: size.height,
        part: "all",
        background: ground,
        type: "image/png",
      });
      if (lossless.size <= SAMPLE_IMAGE_MAX_BYTES - 200 * 1024) {
        blob = lossless;
        fileName = "sample.png";
      }
      for (const [scale, quality] of blob ? [] : ([
        [1, 0.9],
        [1, 0.8],
        [0.8, 0.8],
        [0.6, 0.75],
      ] as const)) {
        const attempt = await stageApi.exportBlob({
          width: Math.max(1, Math.round(size.width * scale)),
          height: Math.max(1, Math.round(size.height * scale)),
          part: "all",
          background: ground,
          type: "image/jpeg",
          quality,
        });
        if (attempt.size <= SAMPLE_IMAGE_MAX_BYTES - 200 * 1024) {
          blob = attempt;
          break;
        }
      }
      if (!blob) throw new Error("The sample image is too large to save. Use smaller images and try again.");

      const form = new FormData();
      form.append("image", blob, fileName);
      form.append(
        "details",
        JSON.stringify({
          title,
          description,
          division,
          subcategory,
          productIds,
          published,
          saveKey: key,
          content: { hasText, imageCount: status.imageCount },
        })
      );
      const response = await fetch("/api/admin/studio/samples", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as
        | { ok: true; title: string; published: boolean; adminUrl: string; storefrontUrl: string | null; imageId?: string | null }
        | { ok: false; message?: string }
        | null;
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(
          body && body.ok === false && body.message
            ? body.message
            : "The sample could not be saved. Check that you are still signed in and try again."
        );
      }
      // The shop shows small copies of the picture just saved. The print file is separate:
      // the same stage drawn at print resolution (300 dpi where the piece allows), lossless,
      // with the background as chosen here. It is sent in pieces and kept for
      // "Download for print"; visitors never get it. It is made before the stage can be
      // cleared. If it cannot be stored, the sample itself is still saved.
      const imageId = typeof body.imageId === "string" ? body.imageId : null;
      let printFile: SavedSample["printFile"] = { stored: false, reason: "The saved picture could not be identified." };
      if (imageId) {
        try {
          // Never smaller than the picture the shop shows (the server refuses that).
          const printPixels = printOriginalPixels(piece, size);
          const original = await stageApi.exportBlob({
            width: printPixels.width,
            height: printPixels.height,
            part: "all",
            background,
            type: "image/png",
          });
          const stored = await uploadPrintOriginal(
            imageId,
            withPngDpi(new Uint8Array(await original.arrayBuffer()), printPixels.dpi),
            printPixels.dpi,
            // Only the save that just made this picture may store its print file.
            { saveKey: key }
          );
          printFile = {
            stored: true,
            width: stored.width,
            height: stored.height,
            dpi: printPixels.dpi,
            reduced: printPixels.reduced,
          };
        } catch (error: unknown) {
          printFile = {
            stored: false,
            reason: error instanceof Error ? error.message : "The print file could not be stored.",
          };
        }
      }
      setSaved({
        title: body.title,
        published: body.published,
        adminUrl: body.adminUrl,
        storefrontUrl: body.storefrontUrl,
        imageId,
        printFile,
      });
      // The server has confirmed the save. Only now: a new key for the next save, the saved
      // state remembered, and (if asked) the stage cleared.
      setSaveKey(newSaveKey());
      setSavedWork(sentWork);
      setSavedRequest(sentRequest);
      if (thenStartAnother) {
        stageApi.clearImages();
        stageApi.resetArtwork();
        setTitle("");
        setDescription("");
        onStartAnother();
      }
    });

  const hasSelection = status.selection !== null;
  const imageSelected = status.selection === "image";
  const unchangedSinceSave = savedRequest !== null && request === savedRequest;
  const canSave =
    hasContent &&
    !unchangedSinceSave &&
    title.trim().length >= 3 &&
    subcategory !== "" &&
    (!published || productIds.length > 0);

  return (
    <section
      aria-label="Sample builder"
      data-admin-only="sample-builder"
      className="flex flex-col w-full h-full min-h-0"
    >
      <div className="shrink-0 border-b border-surface-variant bg-surface-container-lowest px-3 py-2 flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            id={`${ids}-file`}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={onFiles}
          />
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={busy || status.imageCount >= MAX_SAMPLE_IMAGES}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="w-4 h-4" aria-hidden="true" />
            Add image ({status.imageCount}/{MAX_SAMPLE_IMAGES})
          </button>
          <button
            type="button"
            className={BUTTON}
            aria-expanded={panel === "size"}
            onClick={() => setPanel(panel === "size" ? "none" : "size")}
          >
            <Maximize2 className="w-4 h-4" aria-hidden="true" />
            Piece size: {piece.wMm} × {piece.hMm} mm
          </button>
          {requestContext && (
            <button
              type="button"
              className={BUTTON}
              aria-expanded={panel === "request"}
              onClick={() => setPanel(panel === "request" ? "none" : "request")}
            >
              Request {requestContext.requestNumber}
            </button>
          )}
          <button type="button" className={BUTTON} disabled={busy} onClick={downloadProof}>
            <Download className="w-4 h-4" aria-hidden="true" />
            Download proof PNG
          </button>
          <button type="button" className={BUTTON} disabled={busy} onClick={downloadLayers}>
            <Layers className="w-4 h-4" aria-hidden="true" />
            Layers for the editor
          </button>
          <button
            type="button"
            className={PRIMARY_BUTTON}
            aria-expanded={panel === "save"}
            onClick={() => {
              if (panel !== "save") setSaveKey(newSaveKey());
              setPanel(panel === "save" ? "none" : "save");
            }}
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            Save as sample
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Selected item">
          <span className="font-body-md text-xs text-on-surface-variant mr-1">
            {status.selection === "image"
              ? "Image selected:"
              : status.selection === "artwork"
                ? "Brush text selected:"
                : "Click an image or the brush text to select it, or press Tab on the stage."}
          </span>
          <button type="button" className={BUTTON} disabled={!hasSelection} aria-label="Move left" onClick={() => stageRef.current?.nudge(-NUDGE_STEP, 0)}>
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} aria-label="Move right" onClick={() => stageRef.current?.nudge(NUDGE_STEP, 0)}>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} aria-label="Move up" onClick={() => stageRef.current?.nudge(0, -NUDGE_STEP)}>
            <ArrowUp className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} aria-label="Move down" onClick={() => stageRef.current?.nudge(0, NUDGE_STEP)}>
            <ArrowDown className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} aria-label="Make bigger" onClick={() => stageRef.current?.scaleBy(1.08)}>
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} aria-label="Make smaller" onClick={() => stageRef.current?.scaleBy(1 / 1.08)}>
            <Minus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} aria-label="Rotate a quarter turn" onClick={() => stageRef.current?.rotateBy(90)}>
            <RotateCw className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} onClick={() => stageRef.current?.moveLayer("forward")}>
            Forward
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} onClick={() => stageRef.current?.moveLayer("backward")}>
            Back
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} onClick={() => stageRef.current?.fitSelected("fit")}>
            Fit
          </button>
          <button type="button" className={BUTTON} disabled={!hasSelection} onClick={() => stageRef.current?.fitSelected("fill")}>
            Fill
          </button>
          <button type="button" className={BUTTON} disabled={!imageSelected} onClick={() => stageRef.current?.removeSelected()}>
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            Remove image
          </button>
          <label className="inline-flex items-center gap-1.5 ml-auto font-body-md text-xs text-on-surface-variant" htmlFor={`${ids}-ground`}>
            Ground
            <select
              id={`${ids}-ground`}
              className="min-h-11 px-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-background text-base"
              value={background}
              onChange={(event) => setBackground(event.target.value as SampleBackground)}
            >
              <option value="paper">Paper</option>
              <option value="white">White</option>
              <option value="transparent">Clear (proof only)</option>
            </select>
          </label>
        </div>

        <div aria-live="polite" className="min-h-0">
          {message && (
            <p
              className={`px-3 py-2 rounded-lg border text-xs ${
                message.tone === "error"
                  ? "bg-error-container text-on-error-container border-error"
                  : "bg-surface-container-low text-on-background border-surface-variant"
              }`}
            >
              {message.text}
            </p>
          )}
        </div>

        {panel === "request" && requestContext && (
          <div className="max-h-[50vh] overflow-y-auto">
            <RequestContextPanel
              context={requestContext}
              wordingAction={
                requestContext.verseText ? (
                  usableWording && onUseWording ? (
                    <div className="mt-2 flex flex-col gap-1.5">
                      <button
                        type="button"
                        className={`${BUTTON} self-start`}
                        disabled={busy || lettering.text.trim() === usableWording}
                        onClick={() => onUseWording(usableWording)}
                      >
                        Use this wording
                      </button>
                      <p className="font-body-md text-xs text-on-surface-variant">{USE_WORDING_NOTE}</p>
                    </div>
                  ) : (
                    <p className="mt-2 font-body-md text-xs text-on-surface-variant">
                      This wording is longer than one line or 200 characters, so it does not fit the Studio&apos;s
                      phrase box. Copy the part to draw, or set the whole wording in Prepare Films.
                    </p>
                  )
                ) : null
              }
              fileActions={(file) => (
                <button
                  type="button"
                  className={BUTTON}
                  disabled={busy || status.imageCount >= MAX_SAMPLE_IMAGES}
                  onClick={() => void addRequestFile(file)}
                >
                  Add to stage
                </button>
              )}
            >
              <div className="flex flex-wrap items-end gap-2 border-t border-surface-variant pt-3">
                {requestContext.sides === "double" && (
                  <div>
                    <label className={LABEL} htmlFor={`${ids}-proof-side`}>
                      Side
                    </label>
                    <select
                      id={`${ids}-proof-side`}
                      className={`${FIELD} sm:w-32`}
                      value={proofSide}
                      onChange={(event) => setProofSide(event.target.value === "back" ? "back" : "front")}
                    >
                      <option value="front">Front</option>
                      <option value="back">Back</option>
                    </select>
                  </div>
                )}
                <button
                  type="button"
                  className={PRIMARY_BUTTON}
                  disabled={busy || !hasContent || !requestContext.canAttachProof}
                  onClick={() => void attachProof()}
                >
                  Attach proof to this request
                </button>
                <p className="font-body-md text-xs text-on-surface-variant basis-full">
                  {requestContext.canAttachProof
                    ? !hasContent
                      ? "The stage is empty: add the wording or an image first. The Studio's sample phrase is not shown when it opens from a request."
                      : "Stores the stage as this request's design image, not sent. It replaces an unsent image of the same side. The customer sees nothing until you press Send design on the request."
                    : `A design image can be attached only while the request is in design. When this page opened it was: ${requestContext.statusLabel}. If the status has changed since, reload this page.`}
                </p>
              </div>
            </RequestContextPanel>
          </div>
        )}

        {panel === "size" && (
          <div className="rounded-lg border border-surface-variant bg-surface-container-low p-3 flex flex-col gap-2">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto_auto] gap-2 items-end">
              <div>
                <label className={LABEL} htmlFor={`${ids}-preset`}>
                  Piece size
                </label>
                <select
                  id={`${ids}-preset`}
                  className={FIELD}
                  value={sizeId}
                  onChange={(event) => {
                    const preset = KEEPSAKE_SIZES.find((size) => size.id === event.target.value);
                    if (preset) applySize({ ...piece, wMm: preset.wMm, hMm: preset.hMm }, preset.id);
                    else setSizeId("custom");
                  }}
                >
                  {KEEPSAKE_SIZES.map((size) => (
                    <option key={size.id} value={size.id}>
                      {size.label}
                    </option>
                  ))}
                  <option value="custom">Other size</option>
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor={`${ids}-w`}>
                  Width (mm)
                </label>
                <input id={`${ids}-w`} className={`${FIELD} sm:w-28`} inputMode="decimal" value={widthText} onChange={(event) => setWidthText(event.target.value)} onBlur={applyTypedSize} />
              </div>
              <div>
                <label className={LABEL} htmlFor={`${ids}-h`}>
                  Height (mm)
                </label>
                <input id={`${ids}-h`} className={`${FIELD} sm:w-28`} inputMode="decimal" value={heightText} onChange={(event) => setHeightText(event.target.value)} onBlur={applyTypedSize} />
              </div>
              <button type="button" className={BUTTON} onClick={() => applySize(turnPiece(piece), "custom")}>
                Turn (portrait / landscape)
              </button>
            </div>
            {sizeError && <p className="text-xs text-error">{sizeError}</p>}
            <p className="font-body-md text-xs text-on-surface-variant">
              The stage shows the printed film: the piece less a {piece.marginMm} mm margin on each side. {KEEPSAKE_SIZES_NOTE}
            </p>
          </div>
        )}

        {panel === "save" && (
          <form
            className="rounded-lg border border-surface-variant bg-surface-container-low p-3 flex flex-col gap-3 max-h-[60vh] overflow-y-auto"
            onSubmit={(event) => {
              event.preventDefault();
              void saveSample(false);
            }}
          >
            <p className="font-body-md text-xs text-on-surface-variant">
              Saves what is on the stage as a design in the shop, shown there as “Sample design”
              (kept in Catalog as the “Sample design” kind): an example of the design, not a photograph of a finished piece.
            </p>
            <div>
              <label className={LABEL} htmlFor={`${ids}-title`}>
                Title
              </label>
              <input id={`${ids}-title`} className={FIELD} value={title} maxLength={SAMPLE_TITLE_MAX} required minLength={3} onChange={(event) => setTitle(event.target.value)} />
            </div>
            <div>
              <label className={LABEL} htmlFor={`${ids}-description`}>
                Description (optional)
              </label>
              <textarea id={`${ids}-description`} className={`${FIELD} py-2 min-h-20`} value={description} maxLength={SAMPLE_DESCRIPTION_MAX} onChange={(event) => setDescription(event.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className={LABEL} htmlFor={`${ids}-division`}>
                  Division
                </label>
                <select
                  id={`${ids}-division`}
                  className={FIELD}
                  value={division}
                  onChange={(event) => {
                    const next = event.target.value as SampleCatalogOption["division"];
                    setDivision(next);
                    setSubcategory(catalog.divisions.find((d) => d.division === next)?.subcategories[0]?.slug ?? "");
                  }}
                >
                  {catalog.divisions.map((option) => (
                    <option key={option.division} value={option.division}>
                      {option.divisionName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL} htmlFor={`${ids}-subcategory`}>
                  Subcategory
                </label>
                <select id={`${ids}-subcategory`} className={FIELD} value={subcategory} onChange={(event) => setSubcategory(event.target.value)}>
                  {subcategories.map((option) => (
                    <option key={option.slug} value={option.slug}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <fieldset>
              <legend className={LABEL}>Offered on</legend>
              {catalog.products.length === 0 ? (
                <p className="font-body-md text-xs text-on-surface-variant">
                  No in-house product exists yet, so the sample can only be saved as a draft. Run the keepsake seed to add the products.
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {catalog.products.map((product) => (
                    <label key={product.id} className="inline-flex items-center gap-2 min-h-11 font-body-md text-sm text-on-background">
                      <input
                        type="checkbox"
                        className="w-5 h-5"
                        checked={productIds.includes(product.id)}
                        onChange={(event) =>
                          setProductIds((previous) =>
                            event.target.checked ? [...previous, product.id] : previous.filter((id) => id !== product.id)
                          )
                        }
                      />
                      {product.name}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <label className="inline-flex items-center gap-2 min-h-11 font-body-md text-sm text-on-background">
              <input type="checkbox" className="w-5 h-5" checked={published} onChange={(event) => setPublished(event.target.checked)} />
              Publish in the shop now (leave unticked to save a draft)
            </label>
            {!hasContent && (
              <p className="font-body-md text-xs text-on-surface-variant">
                The stage is empty. Type some text or add an image before saving.
              </p>
            )}
            {hasContent && unchangedSinceSave && (
              <p className="font-body-md text-xs text-on-surface-variant">
                This sample is already saved. Change something to save it again.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={PRIMARY_BUTTON} disabled={busy || !canSave}>
                {busy ? "Saving…" : "Save"}
              </button>
              <button type="button" className={BUTTON} disabled={busy || !canSave} onClick={() => void saveSample(true)}>
                Save and start another
              </button>
            </div>
            {saved && (
              <p role="status" className="px-3 py-2 rounded-lg border border-primary bg-surface-container-lowest text-xs text-on-background">
                “{saved.title}” was saved as {saved.published ? "a published design" : "a draft"}.{" "}
                <a className="underline" href={saved.adminUrl} target="_blank" rel="noopener noreferrer">
                  Open it in Catalog, Designs (new tab)
                </a>
                {saved.storefrontUrl ? (
                  <>
                    {" "}or{" "}
                    <a className="underline" href={saved.storefrontUrl} target="_blank" rel="noopener noreferrer">
                      see it in the shop (new tab)
                    </a>
                  </>
                ) : null}
                .{" "}
                {saved.printFile.stored
                  ? `The shop shows small copies. The print file is kept separately: ${saved.printFile.width} × ${saved.printFile.height} pixels at ${saved.printFile.dpi} dpi, lossless${saved.printFile.reduced ? " (reduced from 300 dpi to keep the picture under 12 megapixels)" : ""}.`
                  : `The sample is saved, but its print file was not stored: ${saved.printFile.reason} Use “Download proof PNG” now if the stage is still as saved, or save the sample again.`}
              </p>
            )}
            {saved && saved.imageId && saved.printFile.stored && (
              <DownloadForPrintButton imageId={saved.imageId} className={BUTTON} />
            )}
          </form>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        <LazySampleStage apiRef={stageRef} stage={stage} artworkSvg={artworkSvg} seal={seal} background={background} onStatus={setStatus} />
      </div>
    </section>
  );
}
