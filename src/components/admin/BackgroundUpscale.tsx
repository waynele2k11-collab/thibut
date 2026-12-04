"use client";

// "Upscale" under a generated background in the keepsake editor's Background panel
// (docs/ORDER_AUTOMATION_PLAN.md, AU-3c). Admin only. This file makes ONE request: a POST of
// six small FIELDS (which generated image, by id; where it is kept; the mode; the film's size)
// to the admin-only upscale route. It never sends a file, a picture or an address: the server
// reads the image from private storage itself, so only a background the generator made can be
// upscaled. The answer holds no picture either; the panel reads the result by its own GET.
import { useId, useState } from "react";
import { HELP, SMALL_BUTTON } from "@/components/keepsake-editor/fields";
import { UPSCALE_ROUTE } from "@/lib/design-help/routes";
import {
  UPSCALE_MIGRATION_TEXT,
  UPSCALE_MODEL,
  UPSCALE_NO_KEY_TEXT,
  UPSCALE_RATE_TEXT,
  aiLimitReachedText,
  checkUpscale,
  upscaleRequestBody,
  type UpscaleMode,
  type UpscaleSourceKind,
} from "@/lib/design-help/upscale";

export interface UpscaleInfo {
  /** False when upscales cannot be written down yet (migration 0016). */
  ready: boolean;
  aiConfigured: boolean;
  dailyAi: number;
  aiLeft: number | null;
}

/** A stored generated image, named by id. Never the picture. */
export interface UpscaleSourceRef {
  kind: UpscaleSourceKind;
  id: string;
  /** The Custom request a concept belongs to; null for a temporary image. */
  requestId: string | null;
}

export interface UpscaledImage {
  kind: UpscaleSourceKind;
  id: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

interface Answer {
  ok?: boolean;
  message?: string;
  counted?: boolean;
  aiLeft?: number | null;
  image?: UpscaledImage;
  ppiBefore?: number;
  ppiAfter?: number;
  notes?: string[];
}

export function UpscaleControls({
  source,
  name,
  width,
  height,
  filmWmm,
  filmHmm,
  info,
  aiLeft,
  disabled,
  onBusy,
  onAiLeft,
  onDone,
  onFail,
}: {
  source: UpscaleSourceRef;
  /** How the image is named to a screen reader, e.g. "background 2 of 3". */
  name: string;
  width: number;
  height: number;
  filmWmm: number;
  filmHmm: number;
  info: UpscaleInfo;
  /** AI upscales left today, as last told by the server. */
  aiLeft: number | null;
  disabled: boolean;
  onBusy: (busy: boolean, status: string) => void;
  onAiLeft: (left: number) => void;
  onDone: (image: UpscaledImage, summary: { mode: UpscaleMode; ppiBefore: number; ppiAfter: number; notes: string[] }) => void | Promise<void>;
  onFail: (message: string, counted: boolean) => void;
}) {
  const areaId = useId();
  const [open, setOpen] = useState(false);
  const check = checkUpscale(width, height, filmWmm, filmHmm);

  const run = async (mode: UpscaleMode) => {
    if (disabled || !check.ok || !info.ready) return;
    onBusy(true, mode === "ai" ? "Upscaling with fal. This can take up to a minute." : "Enlarging on this server.");
    try {
      const response = await fetch(UPSCALE_ROUTE, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: upscaleRequestBody({ source: source.kind, id: source.id, requestId: source.kind === "concept" ? source.requestId : null, mode, filmWmm, filmHmm }),
        cache: "no-store",
        credentials: "same-origin",
      });
      const answer = (await response.json().catch(() => null)) as Answer | null;
      if (typeof answer?.aiLeft === "number") onAiLeft(answer.aiLeft);
      if (!response.ok || !answer?.ok || !answer.image || typeof answer.image.id !== "string") {
        onFail(
          typeof answer?.message === "string" && answer.message
            ? answer.message
            : response.status === 404
              ? "You may be signed out. Reload the page and sign in again. Nothing was counted."
              : "The image could not be upscaled. If an AI upscale was counted, the number left will show it after a reload.",
          answer?.counted === true
        );
        return;
      }
      await onDone(answer.image, {
        mode,
        ppiBefore: typeof answer.ppiBefore === "number" ? answer.ppiBefore : check.ppiBefore,
        ppiAfter: typeof answer.ppiAfter === "number" ? answer.ppiAfter : check.ppiAfter,
        notes: Array.isArray(answer.notes) ? answer.notes.filter((line): line is string => typeof line === "string") : [],
      });
      setOpen(false);
    } catch {
      onFail("The answer did not arrive. Check the connection. If an AI upscale was counted, the number left will show it after a reload.", false);
    } finally {
      onBusy(false, "");
    }
  };

  const aiProblem = !info.aiConfigured
    ? UPSCALE_NO_KEY_TEXT
    : aiLeft === null
      ? UPSCALE_MIGRATION_TEXT
      : aiLeft <= 0
        ? aiLimitReachedText(info.dailyAi)
        : null;

  return (
    <div className="space-y-2">
      <button
        type="button"
        className={SMALL_BUTTON}
        aria-expanded={open}
        aria-controls={areaId}
        aria-label={`Upscale ${name}`}
        disabled={disabled}
        onClick={() => setOpen((before) => !before)}
      >
        Upscale…
      </button>
      {open && (
        <div id={areaId} className="space-y-2 rounded border border-outline-variant p-3">
          {!info.ready ? (
            <p className={HELP}>{UPSCALE_MIGRATION_TEXT}</p>
          ) : !check.ok ? (
            <p className={HELP}>{check.message}</p>
          ) : (
            <>
              <p className={HELP}>
                At this piece size the image has about {check.ppiBefore} pixels per inch. Twice the size ({check.width} × {check.height} px)
                gives about {check.ppiAfter}. The result is kept beside this one; this one is not changed.
              </p>
              <button type="button" className={SMALL_BUTTON} disabled={disabled} aria-label={`Enlarge ${name} 2x, free`} onClick={() => void run("free")}>
                Enlarge 2x (free)
              </button>
              <p className={HELP}>
                Plain resampling on this server. Nothing is sent anywhere and nothing is counted. It adds pixels, not detail.
              </p>
              <button
                type="button"
                className={SMALL_BUTTON}
                disabled={disabled || aiProblem !== null}
                aria-label={`Upscale ${name} 2x with AI, sent to fal`}
                onClick={() => void run("ai")}
              >
                Upscale 2x with AI (fal)
              </button>
              <p className={HELP}>
                {aiProblem ??
                  `Sends this one image to fal (model ${UPSCALE_MODEL}). It is an AI-made background with no customer content; no photo and nothing a customer wrote is sent. ${UPSCALE_RATE_TEXT} ${aiLeft} of ${info.dailyAi} AI upscales left today.`}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
