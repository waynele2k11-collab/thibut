"use client";

// Keepsake editor: the "Show on block" panel. A read-only picture of the design on a plain
// clear block, and the two downloads made from it. Drawn in this browser; nothing is sent.
import { useEffect, useId, useRef, useState } from "react";
import { ADMIN_LABEL } from "@/components/admin/AdminNotice";
import {
  BLOCK_BACKDROPS,
  BLOCK_PICTURE_ATTACH_NOTE,
  BLOCK_PICTURE_COLOUR_NOTE,
  BLOCK_PICTURE_FONT_NOTE,
  BLOCK_PICTURE_SHOP_NOTE,
  MAX_BLOCK_THICKNESS_MM,
  MIN_BLOCK_THICKNESS_MM,
  blockCaption,
  blockPictureLayout,
  blockThicknessOf,
  type BlockBackdropId,
  type BlockPictureKind,
  type CaptionLocale,
  type SamplePurpose,
} from "@/lib/keepsake-editor/block-view";
import type { Action } from "@/lib/keepsake-editor/reducer";
import type { Scene } from "@/lib/keepsake-editor/scene";
import type { SheetSpec } from "@/lib/keepsake-editor/units";
import { drawBlockPicture } from "./block-picture";
import type { DrawAssets } from "./draw";
import { CheckField, HELP, NumberField, PANEL, PANEL_TITLE, SMALL_BUTTON, SelectField } from "./fields";

const SCREEN_LONG_PX = 720;

/** What a download is made with: the choices of the panel at the moment of the press. */
export type BlockPictureChoice = {
  backdropId: BlockBackdropId;
  sizeLine: boolean;
  /** A sample only: the caption's language, chosen here and never taken from a request. */
  sampleLocale: CaptionLocale;
  samplePurpose: SamplePurpose;
};

export function BlockPicturePanel({
  scene,
  sheet,
  assets,
  redrawKey,
  proofLocale,
  fromRequest,
  refusal,
  proofRefusal,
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
  /** A proof's line: Vietnamese when the request's customer reads Vietnamese; English otherwise. */
  proofLocale: CaptionLocale;
  /** The editor was opened from a customer request. */
  fromRequest: boolean;
  /** Why nothing can be downloaded right now, or null. The same rule as the films. */
  refusal: string | null;
  /** Why the proof picture alone cannot be downloaded (light colours without white ink), or null. */
  proofRefusal: string | null;
  /** A brush font used in the design has not loaded. */
  fontsPending: boolean;
  busy: boolean;
  dispatch: (action: Action) => void;
  onDownload: (kind: BlockPictureKind, choice: BlockPictureChoice) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reasonId = useId();
  const proofReasonId = useId();
  const [open, setOpen] = useState(false);
  const [backdropId, setBackdropId] = useState<BlockBackdropId>(BLOCK_BACKDROPS[0].id);
  const [sizeLine, setSizeLine] = useState(true);
  const [sampleLocale, setSampleLocale] = useState<CaptionLocale>("en");
  const [samplePurpose, setSamplePurpose] = useState<SamplePurpose>("personalized");
  // What is on screen: the sample picture, or the proof picture.
  const [showing, setShowing] = useState<BlockPictureKind>(fromRequest ? "proof" : "sample");
  const thickness = blockThicknessOf(scene);
  const whiteInk = scene.whiteInkBehind === true;
  const blocked = busy || refusal !== null || fontsPending;
  const proofBlocked = blocked || proofRefusal !== null;
  const shownLocale = showing === "proof" ? proofLocale : sampleLocale;
  const shownCaption = blockCaption(showing, shownLocale, samplePurpose);
  const shownLayout = sheet
    ? blockPictureLayout({
        kind: showing,
        pieceWmm: sheet.pieceWmm,
        pieceHmm: sheet.pieceHmm,
        thicknessMm: thickness,
        sizeLine,
        caption: shownCaption,
        locale: shownLocale,
      })
    : null;
  const choice: BlockPictureChoice = { backdropId, sizeLine, sampleLocale, samplePurpose };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!open || !canvas || !sheet) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const layout = blockPictureLayout({
      kind: showing,
      pieceWmm: sheet.pieceWmm,
      pieceHmm: sheet.pieceHmm,
      thicknessMm: thickness,
      sizeLine,
      caption: blockCaption(showing, shownLocale, samplePurpose),
      locale: shownLocale,
      longPx: Math.round(SCREEN_LONG_PX * ratio),
    });
    canvas.width = layout.canvasW;
    canvas.height = layout.canvasH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawBlockPicture(ctx, scene, sheet, assets, layout, { backdropId });
  }, [open, scene, sheet, assets, redrawKey, backdropId, sizeLine, showing, shownLocale, samplePurpose, thickness]);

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
          {sheet && shownLayout ? (
            <>
              <canvas
                ref={canvasRef}
                role="img"
                aria-label={`The design on a clear block, seen from the front, with an edge band along the top and right. ${showing === "proof" ? "Proof picture." : "Sample picture."} The words on the picture are given below it.`}
                className="h-auto w-full max-w-[720px] rounded border border-outline-variant"
              />
              <p className={HELP}>
                Words on this picture:{" "}
                {shownLayout.bandLines.map((line) => (
                  <span key={line} lang={shownLocale} className="block">
                    {line}
                  </span>
                ))}
              </p>
            </>
          ) : (
            <p className={HELP}>Fix the piece size to see the picture.</p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField
              label="Picture shown"
              value={showing}
              options={[
                { value: "sample", label: "Sample picture (shop)" },
                { value: "proof", label: "Proof picture (one customer)" },
              ]}
              onChange={setShowing}
            />
            <SelectField
              label="Surface"
              value={backdropId}
              options={BLOCK_BACKDROPS.map((b) => ({ value: b.id, label: b.label }))}
              onChange={setBackdropId}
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
            <SelectField
              label="This sample is for"
              value={samplePurpose}
              options={[
                { value: "personalized", label: "A design the customer personalizes" },
                { value: "ready-made", label: "A ready-made design" },
              ]}
              onChange={setSamplePurpose}
            />
            <SelectField
              label="Words on a sample picture"
              value={sampleLocale}
              options={[
                { value: "en", label: "English" },
                { value: "vi", label: "Vietnamese" },
              ]}
              onChange={setSampleLocale}
            />
          </div>
          <CheckField
            label="Show the real size on the picture"
            help="Width, height and thickness in inches and centimetres, in the shop's own numbers, with “Edge not to scale”. On unless you switch it off, for a sample and for a proof."
            checked={sizeLine}
            onChange={setSizeLine}
          />
          <CheckField
            label="White ink is printed behind the artwork"
            help="Tick it only if this piece is made with white behind the colours. The picture paints every colour solid; without white ink, light colours come out faint or invisible on a clear block, so a design with light colours gets no proof picture until this is ticked or the colours are darkened. Saved with the project."
            checked={whiteInk}
            onChange={(whiteInkBehind) => dispatch({ type: "setWhiteInkBehind", whiteInkBehind })}
          />
          <p className={HELP}>
            The edge band is a drawing convention, not a measurement: it is drawn at half the real depth, and
            the size line says so (“Edge not to scale”). The face and the artwork are at one scale and are
            never stretched. The thickness and the white-ink tick are kept in the project file and do not
            change the films or their job code.
          </p>
          <div className="space-y-2">
            <p className={ADMIN_LABEL}>Downloads</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={SMALL_BUTTON}
                disabled={blocked}
                aria-describedby={blocked ? reasonId : undefined}
                onClick={() => onDownload("sample", choice)}
              >
                Download sample picture
              </button>
              <button
                type="button"
                className={SMALL_BUTTON}
                disabled={proofBlocked}
                aria-describedby={blocked ? reasonId : proofRefusal ? proofReasonId : undefined}
                onClick={() => onDownload("proof", choice)}
              >
                Download proof picture
              </button>
            </div>
            <div aria-live="polite" className="space-y-1">
              <p id={reasonId} className={HELP}>
                {refusal ?? (fontsPending ? BLOCK_PICTURE_FONT_NOTE : "")}
              </p>
              <p id={proofReasonId} className={HELP}>
                {proofRefusal ?? ""}
              </p>
            </div>
            <p className={HELP}>
              A sample picture carries: “{blockCaption("sample", "en", samplePurpose).join(" ")}” A proof picture
              carries: “{blockCaption("proof", "en").join(" ")}” (in Vietnamese for a customer who reads
              Vietnamese). The customer&apos;s page says the same under every proof, and adds that it is a
              picture of the design, not a photograph of the finished piece.
            </p>
            <p className={HELP}>{BLOCK_PICTURE_COLOUR_NOTE}</p>
            <p className={HELP}>
              {fromRequest ? "For this customer's proof: " : "For a customer's proof: "}
              {BLOCK_PICTURE_ATTACH_NOTE} The customer can open it at full size from their page.
            </p>
            <p className={HELP}>{BLOCK_PICTURE_SHOP_NOTE}</p>
          </div>
        </div>
      )}
    </section>
  );
}
