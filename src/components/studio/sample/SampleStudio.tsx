"use client";

// Admin Studio samples: the panel around the piece-shaped stage. Admin only: StudioWorkspace
// renders this component only when its `isAdmin` prop is true.
import { useCallback, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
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
  parseMm,
  pieceSizeProblem,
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
import type {
  SampleBackground,
  SampleSelection,
  SampleStageProps,
  SampleStageRef,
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

export interface SampleStudioProps {
  /** The brush text and seal as the Studio draws them, in the chosen ink. */
  artworkSvg: string;
  catalog: SampleCatalog;
  /** Clears the text for the next sample; size, fonts and brush settings stay. */
  onStartAnother: () => void;
  stageRef: React.RefObject<SampleStageRef | null>;
}

type SavedSample = { title: string; published: boolean; adminUrl: string; storefrontUrl: string | null };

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

function stamp(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
}

export function SampleStudio({ artworkSvg, catalog, onStartAnother, stageRef }: SampleStudioProps) {
  const ids = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [sizeId, setSizeId] = useState<string>(KEEPSAKE_SIZES[0].id);
  const [piece, setPiece] = useState<PieceSize>({
    wMm: KEEPSAKE_SIZES[0].wMm,
    hMm: KEEPSAKE_SIZES[0].hMm,
    marginMm: DEFAULT_MARGIN_MM,
  });
  const [widthText, setWidthText] = useState(String(KEEPSAKE_SIZES[0].wMm));
  const [heightText, setHeightText] = useState(String(KEEPSAKE_SIZES[0].hMm));
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [background, setBackground] = useState<SampleBackground>("paper");
  const [status, setStatus] = useState<{ imageCount: number; selection: SampleSelection }>({
    imageCount: 0,
    selection: null,
  });
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<"none" | "size" | "save">("none");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [division, setDivision] = useState<SampleCatalogOption["division"]>(
    catalog.divisions[0]?.division ?? "personal"
  );
  const [subcategory, setSubcategory] = useState(catalog.divisions[0]?.subcategories[0]?.slug ?? "");
  const [productIds, setProductIds] = useState<string[]>(catalog.products[0] ? [catalog.products[0].id] : []);
  const [published, setPublished] = useState(false);
  const [saved, setSaved] = useState<SavedSample | null>(null);

  const stage = useMemo(() => stageSizeFor(piece), [piece]);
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

  const downloadProof = () =>
    run(async () => {
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      const pixels = proofPixels(piece);
      const blob = await stageApi.exportBlob({ width: pixels.width, part: "all", background, type: "image/png" });
      const withDpi = withPngDpi(new Uint8Array(await blob.arrayBuffer()), pixels.dpi);
      download(new Blob([withDpi as BlobPart], { type: "image/png" }), `studio-proof-${stamp()}.png`);
      setMessage({
        tone: "info",
        text: `Proof downloaded at ${pixels.width} × ${pixels.height} pixels (${pixels.dpi} dpi${pixels.reduced ? ", reduced to keep the file workable" : ""}). It is a concept image, not a photograph of a finished piece.`,
      });
    });

  const downloadLayers = () =>
    run(async () => {
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      const pixels = proofPixels(piece);
      const hasImages = status.imageCount > 0;
      const code = stamp();
      const brush = await stageApi.exportBlob({
        width: pixels.width,
        part: "artwork",
        background: "transparent",
        type: "image/png",
      });
      download(
        new Blob([withPngDpi(new Uint8Array(await brush.arrayBuffer()), pixels.dpi) as BlobPart], { type: "image/png" }),
        HANDOFF_BRUSH_FILE
      );
      if (hasImages) {
        const images = await stageApi.exportBlob({
          width: pixels.width,
          part: "images",
          background: "transparent",
          type: "image/png",
        });
        download(
          new Blob([withPngDpi(new Uint8Array(await images.arrayBuffer()), pixels.dpi) as BlobPart], { type: "image/png" }),
          HANDOFF_IMAGES_FILE
        );
      }
      const project = handoffProjectJson(piece, title || `Studio sample ${code}`, hasImages);
      download(new Blob([project], { type: "application/json" }), `studio-sample-${code}.keepsake.json`);
      setMessage({
        tone: "info",
        text: `Downloaded ${hasImages ? "two layer images" : "the brush layer"} and a keepsake project file. In the Keepsake Editor, open the project file, then attach the downloaded images by name.`,
      });
    });

  const saveSample = (thenStartAnother: boolean) =>
    run(async () => {
      const stageApi = stageRef.current;
      if (!stageApi) throw new Error("The stage is not ready yet.");
      setSaved(null);
      const size = samplePixels(stage);
      // A solid ground: the shop shows the sample on its own, never over a page colour.
      const ground: SampleBackground = background === "transparent" ? "paper" : background;
      let blob: Blob | null = null;
      for (const [scale, quality] of [
        [1, 0.9],
        [1, 0.8],
        [0.8, 0.8],
        [0.6, 0.75],
      ] as const) {
        const attempt = await stageApi.exportBlob({
          width: Math.round(size.width * scale),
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
      form.append("image", blob, "sample.jpg");
      form.append(
        "details",
        JSON.stringify({ title, description, division, subcategory, productIds, published })
      );
      const response = await fetch("/api/admin/studio/samples", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as
        | { ok: true; title: string; published: boolean; adminUrl: string; storefrontUrl: string | null }
        | { ok: false; message?: string }
        | null;
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(
          body && body.ok === false && body.message
            ? body.message
            : "The sample could not be saved. Check that you are still signed in and try again."
        );
      }
      setSaved({
        title: body.title,
        published: body.published,
        adminUrl: body.adminUrl,
        storefrontUrl: body.storefrontUrl,
      });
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
  const canSave = title.trim().length >= 3 && subcategory !== "" && (!published || productIds.length > 0);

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
            onClick={() => setPanel(panel === "save" ? "none" : "save")}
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
                : "Click an image or the brush text to select it."}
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
              Saves what is on the stage as a design in the shop, marked “Concept render”: an
              illustration of the idea, not a photograph of a finished piece.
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
                <Link className="underline" href={saved.adminUrl}>
                  Open it in Catalog, Designs
                </Link>
                {saved.storefrontUrl ? (
                  <>
                    {" "}or{" "}
                    <Link className="underline" href={saved.storefrontUrl}>
                      see it in the shop
                    </Link>
                  </>
                ) : null}
                .
              </p>
            )}
          </form>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        <LazySampleStage apiRef={stageRef} stage={stage} artworkSvg={artworkSvg} background={background} onStatus={setStatus} />
      </div>
    </section>
  );
}
