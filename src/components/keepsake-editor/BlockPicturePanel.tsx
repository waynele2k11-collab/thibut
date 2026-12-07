"use client";

// Keepsake editor: the "Show on block" panel. A read-only picture of the design on a plain
// clear block, and the two downloads made from it. Drawn in this browser; nothing is sent.
import { useEffect, useRef, useState } from "react";
import { ADMIN_LABEL } from "@/components/admin/AdminNotice";
import {
  BLOCK_BACKDROPS,
  BLOCK_PICTURE_ATTACH_NOTE,
  BLOCK_PICTURE_COLOUR_NOTE,
  BLOCK_PICTURE_FONT_NOTE,
  MAX_BLOCK_THICKNESS_MM,
  MIN_BLOCK_THICKNESS_MM,
  blockCaption,
  blockPictureLayout,
  blockThicknessOf,
  type BlockBackdropId,
  type BlockPictureKind,
  type CaptionLocale,
} from "@/lib/keepsake-editor/block-view";
import type { Action } from "@/lib/keepsake-editor/reducer";
import type { Scene } from "@/lib/keepsake-editor/scene";
import type { SheetSpec } from "@/lib/keepsake-editor/units";
import { drawBlockPicture } from "./block-picture";
import type { DrawAssets } from "./draw";
import { CheckField, HELP, NumberField, PANEL, PANEL_TITLE, SMALL_BUTTON, SelectField } from "./fields";

const SCREEN_LONG_PX = 720;

export function BlockPicturePanel({
  scene,
  sheet,
  assets,
  redrawKey,
  captionLocale,
  fromRequest,
  refusal,
  fontsPending,
  busy,
  dispatch,
  onDownload,
}: {
  scene: Scene;
  sheet: SheetSpec | null;
  assets: DrawAssets;
  /** Changes when fonts finish loading, so the picture is drawn again with the real font. */
  redrawKey: string;
  /** Vietnamese when the request's customer reads Vietnamese; English otherwise. */
  captionLocale: CaptionLocale;
  /** The editor was opened from a customer request. */
  fromRequest: boolean;
  /** Why nothing can be downloaded right now, or null. The same rule as the films. */
  refusal: string | null;
  /** A brush font used in the design has not loaded. */
  fontsPending: boolean;
  busy: boolean;
  dispatch: (action: Action) => void;
  onDownload: (kind: BlockPictureKind, options: { backdropId: BlockBackdropId; scaleCue: boolean }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [open, setOpen] = useState(false);
  const [backdropId, setBackdropId] = useState<BlockBackdropId>(BLOCK_BACKDROPS[0].id);
  const [scaleCue, setScaleCue] = useState(true);
  // What is on screen: the sample picture, or the proof picture (no scale cue, the proof's line).
  const [showing, setShowing] = useState<BlockPictureKind>(fromRequest ? "proof" : "sample");
  const thickness = blockThicknessOf(scene);
  const disabled = busy || refusal !== null || fontsPending;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!open || !canvas || !sheet) return;
    const caption = blockCaption(showing, captionLocale);
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const layout = blockPictureLayout({
      pieceWmm: sheet.pieceWmm,
      pieceHmm: sheet.pieceHmm,
      thicknessMm: thickness,
      scaleCue: showing === "sample" && scaleCue,
      caption,
      longPx: Math.round(SCREEN_LONG_PX * ratio),
    });
    canvas.width = layout.canvasW;
    canvas.height = layout.canvasH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawBlockPicture(ctx, scene, sheet, assets, layout, { backdropId, caption });
  }, [open, scene, sheet, assets, redrawKey, backdropId, scaleCue, showing, captionLocale, thickness]);

  return (
    <section aria-labelledby="ke-block-title" className={PANEL}>
      <h2 id="ke-block-title" className={PANEL_TITLE}>
        Show on block
      </h2>
      <p className={HELP}>
        The design on a plain clear block, seen from the front, drawn on this computer from the same layers as
        the films. Nothing is added that the piece will not have: no glow, sparkle or reflection.
      </p>
      <button type="button" className={SMALL_BUTTON} aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        {open ? "Hide the block picture" : "Show on block"}
      </button>
      {open && (
        <div className="space-y-4">
          {sheet ? (
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`The design on a clear block ${thickness} mm thick, seen from the front. ${blockCaption(showing, captionLocale).join(" ")}`}
              className="h-auto w-full max-w-[720px] rounded border border-outline-variant"
            />
          ) : (
            <p className={HELP}>Fix the piece size to see the picture.</p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField
              label="Picture shown"
              value={showing}
              options={[
                { value: "sample", label: "Sample picture (catalog)" },
                { value: "proof", label: "Proof picture (one customer)" },
              ]}
              onChange={(value) => setShowing(value as BlockPictureKind)}
            />
            <SelectField
              label="Surface"
              value={backdropId}
              options={BLOCK_BACKDROPS.map((b) => ({ value: b.id, label: b.label }))}
              onChange={(value) => setBackdropId(value as BlockBackdropId)}
            />
            <NumberField
              label="Block thickness"
              suffix="mm"
              value={thickness}
              min={MIN_BLOCK_THICKNESS_MM}
              max={MAX_BLOCK_THICKNESS_MM}
              step={1}
              onCommit={(thicknessMm) => dispatch({ type: "setBlockThickness", thicknessMm })}
            />
          </div>
          <CheckField
            label="Show the real size under the block (sample picture only)"
            help="A thin line the width of the block, with its width, height and thickness in inches and centimetres. A proof picture never carries it."
            checked={scaleCue}
            onChange={setScaleCue}
          />
          <p className={HELP}>
            The edge is drawn at half its real depth, the usual way to draw an object seen slightly from one
            side; the face and the artwork are at one scale and are never stretched. The thickness is kept
            in the project file.
          </p>
          <div className="space-y-2">
            <p className={ADMIN_LABEL}>Downloads</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={SMALL_BUTTON} disabled={disabled} onClick={() => onDownload("sample", { backdropId, scaleCue })}>
                Download sample picture
              </button>
              <button type="button" className={SMALL_BUTTON} disabled={disabled} onClick={() => onDownload("proof", { backdropId, scaleCue: false })}>
                Download proof picture
              </button>
            </div>
            <div aria-live="polite" className="space-y-1">
              {refusal && <p className={HELP}>{refusal}</p>}
              {fontsPending && <p className={HELP}>{BLOCK_PICTURE_FONT_NOTE}</p>}
            </div>
            <p className={HELP}>
              The sample picture always carries: “{blockCaption("sample", captionLocale).join(" ")}” The proof
              picture always carries: “{blockCaption("proof", captionLocale).join(" ")}”
            </p>
            <p className={HELP}>{BLOCK_PICTURE_COLOUR_NOTE}</p>
            <p className={HELP}>
              {fromRequest ? `For this customer's proof: ${BLOCK_PICTURE_ATTACH_NOTE}` : `For a customer's proof: ${BLOCK_PICTURE_ATTACH_NOTE}`}{" "}
              For the shop, upload the sample picture on the design in Catalog.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
