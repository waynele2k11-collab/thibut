"use client";

// The keepsake editor's "Background" panel (docs/ORDER_AUTOMATION_PLAN.md, AU-3). Admin only.
// This file, not the editor, talks to the server: it posts a few FIELDS (mood line, style,
// colours, piece size, optional request id, and for "Try with ..." the name of the image
// service) to the admin-only background route. The answer holds no picture: it lists ids and
// sizes, and each image is then read by its own GET from an admin-only address (the request's
// concept route, or the temporary-image route when there is no Custom request). It never sends
// a file: the "match the colours" option reads a picture already in the design in this browser
// tab and sends only the colours it found.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import { UpscaleControls, type UpscaleInfo, type UpscaleSourceRef, type UpscaledImage } from "@/components/admin/BackgroundUpscale";
import { fetchPrivateImage } from "@/components/admin/RequestContextPanel";
import { CheckField, HELP, PANEL, PANEL_TITLE, SMALL_BUTTON, SelectField } from "@/components/keepsake-editor/fields";
import {
  BACKGROUND_STYLES,
  MOOD_MAX_CHARS,
  backgroundPpi,
  backgroundRequestBody,
  chooseImageSize,
  cleanMood,
  imageExtension,
  lowPpiNote,
  paletteWords,
  type BackgroundStyleId,
} from "@/lib/design-help/background-request";
import { MIGRATION_NEEDED_TEXT, NOT_CONFIGURED_TEXT, TEMP_MIGRATION_NEEDED_TEXT } from "@/lib/design-help/config";
import { paletteFromPixels } from "@/lib/design-help/palette";
import { googleAspectRatio, keptShare, nearestGoogleAspect, trimNote, type ImageProviderId } from "@/lib/design-help/providers";
import { BACKGROUNDS_ROUTE, conceptUrl, tempImageUrl } from "@/lib/design-help/routes";
import { GENERATED_BACKGROUND_PREFIX, type SwapDetail } from "@/lib/keepsake-editor/scene";

export interface BackgroundPanelInfo {
  configured: boolean;
  /** The image service the next press uses, named before the press. */
  provider: {
    id: ImageProviderId;
    label: string;
    model: string;
    imageSize: string | null;
    other: { id: ImageProviderId; label: string } | null;
  } | null;
  providerProblem: string | null;
  /** False when a run without a Custom request cannot be made yet (migration 0015). */
  tempReady: boolean;
  dailyRuns: number;
  runsLeft: number | null;
  keeps: boolean;
  requestClosed: boolean;
  requestId: string | null;
  concepts: { id: string; width: number; height: number }[];
  /** "Upscale" on a generated background (AU-3c); absent, it is not offered. */
  upscale?: UpscaleInfo;
}

interface Made {
  key: string;
  url: string;
  file: File;
  w: number;
  h: number;
  conceptId: string | null;
  /** Set for a temporary image (no Custom request): kept privately for this admin for a day. */
  tempId: string | null;
  /** For an upscaled version: the stored image it was made from, and that image's pixel size. */
  from?: { id: string; w: number; h: number };
}


/** One image of the answer: where to read it from and what it is. Never the picture itself. */
interface AnswerImage {
  kind: "concept" | "temp";
  id: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

interface Answer {
  ok?: boolean;
  message?: string;
  code?: string;
  counted?: boolean;
  images?: AnswerImage[];
  stored?: number;
  notes?: string[];
  runsLeft?: number;
  dailyRuns?: number;
  provider?: ImageProviderId;
  providerLabel?: string;
  model?: string;
  imageSize?: string | null;
  other?: ImageProviderId | null;
}

const STYLE_OPTIONS = BACKGROUND_STYLES.map((style) => ({ value: style.id, label: style.label }));
const SAMPLE_SIDE_PX = 48;
const EARLIER_SETS_KEPT = 3;
export const REQUEST_CLOSED_PANEL_TEXT =
  "This request is closed, so backgrounds are not made or kept for it. Reopen the request first, or open the editor without a request.";

/** The colours of a picture that is already in the design, found in this tab. Nothing is sent. */
function coloursOf(bitmap: ImageBitmap): string[] {
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_SIDE_PX;
  canvas.height = SAMPLE_SIDE_PX;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  try {
    ctx.drawImage(bitmap, 0, 0, SAMPLE_SIDE_PX, SAMPLE_SIDE_PX);
    return paletteFromPixels(ctx.getImageData(0, 0, SAMPLE_SIDE_PX, SAMPLE_SIDE_PX).data);
  } catch {
    return [];
  }
}

function shortId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A generated background's file name; the extension is what the file really is. */
function backgroundName(key: string, mimeType: string): string {
  return `${GENERATED_BACKGROUND_PREFIX}${key}.${imageExtension(mimeType)}`;
}

/** The admin-only address one image of the answer is read from; null when it has none. */
function imageAddress(image: AnswerImage, requestId: string | null): string | null {
  if (typeof image?.id !== "string" || !image.id) return null;
  if (image.kind === "concept") return requestId ? conceptUrl(requestId, image.id) : null;
  return image.kind === "temp" ? tempImageUrl(image.id) : null;
}

/** Reads one image of the answer by its own GET, at the pixel size it was stored in. */
async function toMade(image: AnswerImage, requestId: string | null): Promise<Made | null> {
  const address = imageAddress(image, requestId);
  if (!address) return null;
  const key = shortId();
  try {
    const file = await fetchPrivateImage(address, (type) => backgroundName(key, type));
    const bitmap = await createImageBitmap(file);
    const made: Made = {
      key,
      url: URL.createObjectURL(file),
      file,
      w: bitmap.width,
      h: bitmap.height,
      conceptId: image.kind === "concept" ? image.id : null,
      tempId: image.kind === "temp" ? image.id : null,
    };
    bitmap.close();
    return made;
  } catch {
    return null;
  }
}

export function BackgroundGenerator({
  info,
  pieceWmm,
  pieceHmm,
  filmWmm,
  filmHmm,
  paletteSource,
  canUse,
  busy,
  onUse,
  placedId = null,
  onSwap,
  onAddOwn,
}: {
  info: BackgroundPanelInfo;
  pieceWmm: number;
  pieceHmm: number;
  filmWmm: number;
  filmHmm: number;
  /** A picture already in the design (the customer photo first), for "match the colours". */
  paletteSource: ImageBitmap | null;
  /** False when the design already holds three pictures the admin added by hand. */
  canUse: boolean;
  busy: boolean;
  /** `storedId` is the stored generated image the file was read from, when there still is one. */
  onUse: (file: File, storedId?: string | null) => void | Promise<void>;
  /** The stored id of the generated background that is in the design; null when there is none or it is not known. */
  placedId?: string | null;
  /** Puts the upscaled version in the place of the background it was made from: same position, size and crop. */
  onSwap?: (file: File, detail: SwapDetail) => void | Promise<void>;
  /** A background file the admin picked himself: placed like a generated one, never sent anywhere. */
  onAddOwn?: (file: File) => void | Promise<void>;
}) {
  const ownId = useId();
  const ownHelpId = useId();
  const moodId = useId();
  const moodHelpId = useId();
  const [mood, setMood] = useState("");
  const [style, setStyle] = useState<BackgroundStyleId>(BACKGROUND_STYLES[0].id);
  // Off until the admin ticks it: colours taken from a customer's photo are sent only by choice.
  const [matchColours, setMatchColours] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [sets, setSets] = useState<Made[][]>([]);
  const [left, setLeft] = useState<number | null>(info.runsLeft);
  const [dailyRuns, setDailyRuns] = useState(info.dailyRuns);
  const [stored, setStored] = useState(info.concepts);
  // Set when a press failed and the other image service is set up: offered for the next press only.
  const [offerOther, setOfferOther] = useState(false);
  // Upscaled versions made in this visit, newest first, and the AI upscales left today.
  const [upscaled, setUpscaled] = useState<Made[]>([]);
  const [aiLeft, setAiLeft] = useState<number | null>(info.upscale?.aiLeft ?? null);
  const urls = useRef(new Set<string>());

  // Leaving the editor frees every picture this panel made.
  useEffect(() => {
    const held = urls.current;
    return () => {
      for (const url of held) URL.revokeObjectURL(url);
      held.clear();
    };
  }, []);

  // What "match the colours" would send, worked out in this tab and shown before it is sent.
  const palette = useMemo(() => (matchColours && paletteSource ? coloursOf(paletteSource) : []), [matchColours, paletteSource]);
  const colourWords = paletteWords(palette);
  const moodProblem = cleanMood(mood) === null ? "The mood line cannot hold a web address or a file." : null;
  const current = sets[0] ?? [];
  const earlier = sets.slice(1);
  const locked = working || busy;
  // Without a Custom request the images are temporary ones, which need their own table.
  const tempBlocked = !info.keeps && !info.tempReady;
  const canGenerate = info.configured && left !== null && !info.requestClosed && !tempBlocked;
  // How much of each image "Fill the film" would trim away for this piece, said before the press.
  const pieceRatio = pieceWmm / pieceHmm;
  const fal = chooseImageSize(pieceWmm, pieceHmm).custom;
  const trim = trimNote(
    keptShare(info.provider?.id === "google" ? googleAspectRatio(nearestGoogleAspect(pieceWmm, pieceHmm)) : fal.width / fal.height, pieceRatio)
  );

  /** `press` names the image service for this one press ("Try with ..."); null uses the setting. */
  const generate = async (press: ImageProviderId | null = null) => {
    if (locked || moodProblem || !canGenerate) return;
    setWorking(true);
    setProblem(null);
    setNotes([]);
    setOfferOther(false);
    setStatus("Making three backgrounds. This can take up to a minute.");
    try {
      const response = await fetch(BACKGROUNDS_ROUTE, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: backgroundRequestBody({ mood: cleanMood(mood) ?? "", style, palette, pieceWmm, pieceHmm, requestId: info.requestId, provider: press }),
        cache: "no-store",
        credentials: "same-origin",
      });
      const answer = (await response.json().catch(() => null)) as Answer | null;
      if (typeof answer?.runsLeft === "number") setLeft(answer.runsLeft);
      if (typeof answer?.dailyRuns === "number") setDailyRuns(answer.dailyRuns);
      if (!response.ok || !answer?.ok || !Array.isArray(answer.images)) {
        if (answer?.code === "limit") setLeft(0);
        setProblem(
          typeof answer?.message === "string" && answer.message
            ? answer.message
            : response.status === 404
              ? "You may be signed out. Reload the page and sign in again. Nothing was counted."
              : "The backgrounds could not be made. If the run was counted, the number of runs left will show it after a reload."
        );
        setStatus(answer?.counted ? "No backgrounds came back. The run was counted." : "No backgrounds were made.");
        // The other service is never tried by itself; it is offered for the next press.
        setOfferOther(press === null && answer?.provider === info.provider?.id && answer?.other === info.provider?.other?.id && Boolean(info.provider?.other));
        return;
      }
      const opened = await Promise.all(answer.images.map((image) => toMade(image, info.requestId)));
      const made = opened.filter((item): item is Made => item !== null);
      const unopened = opened.length - made.length;
      if (made.length === 0) {
        setProblem("The backgrounds were made but could not be read back or opened in this browser. The run was counted.");
        setStatus("No backgrounds could be opened. The run was counted.");
        return;
      }
      for (const item of made) urls.current.add(item.url);
      setSets((before) => {
        // The server deletes this admin's earlier temporary images when a new set is stored;
        // the pictures already read into this tab stay usable until the visit ends.
        const next = [made, ...before.map((group) => group.map((item) => (item.tempId ? { ...item, tempId: null } : item)))];
        for (const dropped of next.slice(EARLIER_SETS_KEPT + 1).flat()) {
          URL.revokeObjectURL(dropped.url);
          urls.current.delete(dropped.url);
        }
        return next.slice(0, EARLIER_SETS_KEPT + 1);
      });
      // The same goes for upscaled temporary images: their stored copies went with the earlier set.
      setUpscaled((before) => before.map((item) => (item.tempId ? { ...item, tempId: null } : item)));
      setNotes([
        typeof answer.providerLabel === "string" && typeof answer.model === "string"
          ? `Made by ${answer.providerLabel} (${answer.model}${typeof answer.imageSize === "string" ? `, ${answer.imageSize}` : ""}).`
          : "",
        ...(Array.isArray(answer.notes) ? answer.notes.filter((line): line is string => typeof line === "string") : []),
        unopened > 0 ? `${unopened} more could not be read back or opened in this browser.` : "",
        matchColours && palette.length === 0 ? "No usable colours were found in the picture, so none were sent." : "",
        info.keeps && (answer.stored ?? 0) > 0 ? "Kept with this request as concepts. Only you can see them." : "",
      ].filter(Boolean));
      setStatus(`${made.length} background${made.length === 1 ? "" : "s"} ready.`);
    } catch {
      setProblem("The answer did not arrive. Check the connection. If the run was counted, the number of runs left will show it after a reload.");
      setStatus("No backgrounds were made.");
    } finally {
      setWorking(false);
    }
  };

  const dropFromSets = (key: string) => {
    setUpscaled((before) =>
      before.filter((item) => {
        if (item.key !== key) return true;
        URL.revokeObjectURL(item.url);
        urls.current.delete(item.url);
        return false;
      })
    );
    setSets((before) =>
      before
        .map((group) =>
          group.filter((item) => {
            if (item.key !== key) return true;
            URL.revokeObjectURL(item.url);
            urls.current.delete(item.url);
            return false;
          })
        )
        .filter((group) => group.length > 0)
    );
  };

  /**
   * Deletes one stored image. Sends no body: the address names the image, which is either a
   * concept kept with the request or a temporary image of this admin's own.
   */
  const removeStored = async (address: string): Promise<boolean> => {
    try {
      const response = await fetch(address, {
        method: "DELETE",
        cache: "no-store",
        credentials: "same-origin",
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  const discardStored = async (conceptId: string): Promise<boolean> =>
    info.requestId ? removeStored(conceptUrl(info.requestId, conceptId)) : false;

  const discard = async (item: Made) => {
    if (locked) return;
    setProblem(null);
    if (item.conceptId) {
      setWorking(true);
      const gone = await discardStored(item.conceptId);
      setWorking(false);
      if (!gone) {
        setProblem("That concept could not be discarded. Try again.");
        return;
      }
      setStored((before) => before.filter((concept) => concept.id !== item.conceptId));
    } else if (item.tempId) {
      // The stored copy goes too. If that fails it is still deleted within a day.
      setWorking(true);
      const gone = await removeStored(tempImageUrl(item.tempId));
      setWorking(false);
      if (!gone) {
        setProblem("That background could not be deleted from storage. Try again; it is deleted by itself within a day.");
        return;
      }
    }
    dropFromSets(item.key);
    setStatus("Background discarded.");
  };

  const applyStored = async (conceptId: string) => {
    if (locked || !info.requestId) return;
    setWorking(true);
    setProblem(null);
    try {
      const file = await fetchPrivateImage(conceptUrl(info.requestId, conceptId), (type) => backgroundName(conceptId.slice(0, 8), type));
      await onUse(file, conceptId);
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : "That concept could not be loaded.");
    } finally {
      setWorking(false);
    }
  };

  const discardKept = async (conceptId: string) => {
    if (locked) return;
    setProblem(null);
    setWorking(true);
    const gone = await discardStored(conceptId);
    setWorking(false);
    if (!gone) {
      setProblem("That concept could not be discarded. Try again.");
      return;
    }
    setStored((before) => before.filter((concept) => concept.id !== conceptId));
    const shown = sets.flat().find((item) => item.conceptId === conceptId);
    if (shown) dropFromSets(shown.key);
    setStatus("Concept discarded.");
  };

  // ── Upscale (AU-3c) ──────────────────────────────────────────────────────
  // The stored image a thumbnail stands for, by id; null once its stored copy is gone.
  const sourceOf = (item: { conceptId: string | null; tempId: string | null }): UpscaleSourceRef | null =>
    item.conceptId && info.requestId
      ? { kind: "concept", id: item.conceptId, requestId: info.requestId }
      : item.tempId
        ? { kind: "temp", id: item.tempId, requestId: null }
        : null;

  const upscaleOf = (source: UpscaleSourceRef | null, name: string, w: number, h: number) =>
    info.upscale && source && !info.requestClosed ? (
      <UpscaleControls
        source={source}
        name={name}
        width={w}
        height={h}
        filmWmm={filmWmm}
        filmHmm={filmHmm}
        info={info.upscale}
        aiLeft={aiLeft}
        disabled={locked}
        onBusy={(on, line) => {
          setWorking(on);
          if (on) {
            setProblem(null);
            setStatus(line);
          }
        }}
        onAiLeft={setAiLeft}
        onFail={(message, counted) => {
          setProblem(message);
          setStatus(counted ? "No upscaled image came back. The AI upscale was counted." : "No upscaled image was made.");
        }}
        onDone={async (image: UpscaledImage, summary) => {
          const made = await toMade(image, info.requestId);
          if (!made) {
            setProblem("The upscaled image was made but could not be read back or opened in this browser.");
            setStatus("The upscaled image could not be opened.");
            return;
          }
          urls.current.add(made.url);
          made.from = { id: source.id, w, h };
          setUpscaled((before) => [made, ...before]);
          setNotes(summary.notes);
          setStatus(
            `Upscaled version ready: ${made.w} × ${made.h} px, about ${summary.ppiAfter} pixels per inch at this piece size (it was ${summary.ppiBefore}).`
          );
        }}
      />
    ) : null;

  const storedIdOf = (item: Made): string | null => item.conceptId ?? item.tempId;
  /** True when the background in the design is the very image this upscaled version was made from. */
  const swaps = (item: Made): boolean => Boolean(onSwap && item.from && placedId !== null && placedId === item.from.id);
  /** In the place of the background it was made from when that one is in the design; else as a new background. */
  const placeUpscaled = (item: Made) =>
    void (swaps(item) && onSwap && item.from
      ? onSwap(item.file, { sourceId: item.from.id, storedId: storedIdOf(item), sourceW: item.from.w, sourceH: item.from.h })
      : onUse(item.file, storedIdOf(item)));

  const shownIds = new Set([...sets.flat(), ...upscaled].map((item) => item.conceptId).filter((id): id is string => id !== null));
  const keptBefore = stored.filter((concept) => !shownIds.has(concept.id));
  const useHint = canUse
    ? null
    : "This design already holds three pictures you added. Remove one before using a generated background.";

  const thumb = (item: Made, size: "large" | "small", name: string) => {
    const low = lowPpiNote(backgroundPpi(item.w, item.h, filmWmm, filmHmm));
    return (
      <li key={item.key} className="space-y-2">
        {/* A picture held in this tab's memory: shown as it is, never through the image optimizer. */}
        <Image
          src={item.url}
          alt={`${name}, no text`}
          width={item.w}
          height={item.h}
          unoptimized
          className={`w-full rounded border border-outline-variant object-cover ${size === "large" ? "aspect-[4/3]" : "aspect-square"}`}
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={SMALL_BUTTON}
            disabled={locked || !canUse}
            aria-label={`Use ${name} as the background`}
            onClick={() => void onUse(item.file, storedIdOf(item))}
          >
            Use as background
          </button>
          <button type="button" className={SMALL_BUTTON} disabled={locked} aria-label={`Discard ${name}`} onClick={() => void discard(item)}>
            Discard
          </button>
        </div>
        <p className={HELP}>
          {item.w} × {item.h} px{low ? `. ${low}` : ""}
        </p>
        {upscaleOf(sourceOf(item), name, item.w, item.h)}
      </li>
    );
  };

  return (
    <section aria-labelledby="ke-background-title" aria-busy={working} className={PANEL}>
      <h2 id="ke-background-title" className={PANEL_TITLE}>
        Background
      </h2>
      {onAddOwn && (
        <div className="space-y-2">
          <label htmlFor={ownId} className={ADMIN_LABEL}>
            Add my own background
          </label>
          <input
            id={ownId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy || !canUse}
            aria-describedby={ownHelpId}
            className={ADMIN_FIELD}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared so the same file can be picked again after an undo.
              event.target.value = "";
              if (file) void onAddOwn(file);
            }}
          />
          <p id={ownHelpId} className={HELP}>
            {canUse
              ? "Your own picture, placed on the Back layer edge to edge. The file stays on this computer and is not sent anywhere. It takes the place of a generated background; “Undo last change” brings that back."
              : "This design already holds three pictures you added. Remove one to add a background."}
          </p>
          <p className={ADMIN_LABEL}>Or make one</p>
        </div>
      )}
      {!info.configured ? (
        <p className={HELP}>{info.providerProblem ?? NOT_CONFIGURED_TEXT}</p>
      ) : left === null ? (
        <p className={HELP}>{MIGRATION_NEEDED_TEXT}</p>
      ) : info.requestClosed ? (
        <p className={HELP}>{REQUEST_CLOSED_PANEL_TEXT}</p>
      ) : tempBlocked ? (
        <p className={HELP}>{TEMP_MIGRATION_NEEDED_TEXT}</p>
      ) : (
        <>
          <div>
            <label htmlFor={moodId} className={ADMIN_LABEL}>
              Mood (your own words)
            </label>
            <input
              id={moodId}
              type="text"
              value={mood}
              maxLength={MOOD_MAX_CHARS}
              placeholder="soft gold lotus, calm, warm light"
              onChange={(event) => setMood(event.target.value)}
              className={ADMIN_FIELD}
              aria-invalid={moodProblem ? true : undefined}
              aria-describedby={moodHelpId}
            />
            <p id={moodHelpId} className={`${HELP} mt-1`}>
              Do not type customer names or details here. This line is sent to the image service and, for a
              Custom request, kept in its history. Email addresses and long numbers are removed.
            </p>
            {moodProblem && (
              <p role="alert" className="mt-1 text-sm text-error">
                {moodProblem}
              </p>
            )}
          </div>
          <SelectField label="Style" value={style} options={STYLE_OPTIONS} onChange={setStyle} />
          <CheckField
            label="Match the colours of the photo in this design"
            checked={matchColours && paletteSource !== null}
            onChange={setMatchColours}
          />
          <p className={HELP}>
            {paletteSource
              ? "Off unless you tick it. Only colour names such as “warm gold, deep red” are sent; never the photo. The colours are worked out in this browser tab."
              : "Add a photo or picture to the design first to match its colours."}
            {matchColours && paletteSource
              ? colourWords.length > 0
                ? ` Colours that will be sent: ${colourWords.join(", ")}.`
                : " No usable colours were found in the picture, so none will be sent."
              : ""}
          </p>
          <p className={HELP}>
            {info.provider
              ? `Image service: ${info.provider.label}, model ${info.provider.model}${info.provider.imageSize ? `, size ${info.provider.imageSize}` : ""}. It is chosen in Custom Orders, Settings.`
              : ""}
          </p>
          <p className={HELP}>
            What is sent to the image service: the mood line, the style, the colour names and the piece&apos;s shape.
            No picture is sent, and the images are asked for with no text and no people. Look at each one before using it.
          </p>
          {trim && <p className={HELP}>{trim}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={SMALL_BUTTON} disabled={locked || left <= 0 || moodProblem !== null} onClick={() => void generate()}>
              {working ? "Making three backgrounds…" : sets.length > 0 ? "Regenerate background" : "Generate background"}
            </button>
            <p className={HELP}>
              {left > 0
                ? `${left} of ${dailyRuns} runs left today.`
                : dailyRuns === 0
                  ? "Switched off: the daily limit is 0 (Custom Orders, Settings)."
                  : `Today's limit of ${dailyRuns} runs is used. It starts again at midnight, Central time.`}
            </p>
          </div>
          <p className={HELP}>
            {info.keeps
              ? "Opened from a Custom request: each background is also kept with that request as a concept that only you can see."
              : info.requestId
                ? "Opened from a Personalized request: backgrounds are not kept with it. Each one is held privately for you only, for up to a day, and deleted when you discard it or make another set. Nothing about the customer is attached."
                : "Opened without a request: each background is held privately for you only, for up to a day, and deleted when you discard it or make another set."}
          </p>
        </>
      )}
      {/* Shown in every state of the panel, so a failed Use or Discard is never silent. */}
      <div className="space-y-2">
        <p role="status" aria-live="polite" className={status ? HELP : "sr-only"}>
          {status}
        </p>
        {problem && (
          <p role="alert" className="rounded border border-error bg-error-container px-3 py-2 text-sm text-on-error-container">
            {problem}
          </p>
        )}
        {offerOther && info.provider?.other && canGenerate && (left ?? 0) > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={SMALL_BUTTON}
              disabled={locked || moodProblem !== null}
              onClick={() => void generate(info.provider!.other!.id)}
            >
              Try with {info.provider.other.label}
            </button>
            <p className={HELP}>
              A separate run on the other image service, which charges on its own account. Nothing was sent there yet.
            </p>
          </div>
        )}
        {notes.map((line) => (
          <p key={line} className={HELP}>
            {line}
          </p>
        ))}
        {useHint && (current.length > 0 || keptBefore.length > 0) && <p className={HELP}>{useHint}</p>}
      </div>
      {upscaled.length > 0 && (
        <div className="space-y-2">
          <h3 className={ADMIN_LABEL}>Upscaled versions</h3>
          <ul className="grid grid-cols-1 gap-4">
            {upscaled.map((item, index) => {
              const name = `upscaled background ${index + 1} of ${upscaled.length}`;
              return (
                <li key={item.key} className="space-y-2">
                  {/* A picture held in this tab's memory: shown as it is, never through the image optimizer. */}
                  <Image
                    src={item.url}
                    alt={`${name}, no text`}
                    width={item.w}
                    height={item.h}
                    unoptimized
                    className="aspect-[4/3] w-full rounded border border-outline-variant object-cover"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={SMALL_BUTTON}
                      disabled={locked || (!swaps(item) && !canUse)}
                      aria-label={swaps(item) ? `Use upscaled version: ${name}` : `Use as background: ${name}`}
                      onClick={() => placeUpscaled(item)}
                    >
                      {swaps(item) ? "Use upscaled version" : "Use as background"}
                    </button>
                    <button type="button" className={SMALL_BUTTON} disabled={locked} aria-label={`Discard ${name}`} onClick={() => void discard(item)}>
                      Discard
                    </button>
                  </div>
                  <p className={HELP}>
                    {item.w} × {item.h} px, about {backgroundPpi(item.w, item.h, filmWmm, filmHmm)} pixels per inch at this piece size.{" "}
                    {swaps(item)
                      ? "The background it was made from is in the design. It takes that one's place: same position, size and crop."
                      : "The background it was made from is not in the design, so it is placed like any generated background: on the Back layer, edge to edge."}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {current.length > 0 && (
        <ul className="grid grid-cols-1 gap-4">
          {current.map((item, index) => thumb(item, "large", `background ${index + 1} of ${current.length}`))}
        </ul>
      )}
      {earlier.length > 0 && (
        <div className="space-y-2 border-t border-surface-variant pt-3">
          <h3 className={ADMIN_LABEL}>Earlier sets from this visit</h3>
          <ul className="grid grid-cols-3 gap-3">
            {earlier.flat().map((item, index) => thumb(item, "small", `earlier background ${index + 1} of ${earlier.flat().length}`))}
          </ul>
        </div>
      )}
      {info.requestId && keptBefore.length > 0 && (
        <div className="space-y-2 border-t border-surface-variant pt-3">
          <h3 className={ADMIN_LABEL}>Concepts kept with this request</h3>
          <ul className="grid grid-cols-3 gap-3">
            {keptBefore.map((concept, index) => {
              const name = `kept concept ${index + 1} of ${keptBefore.length}`;
              return (
                <li key={concept.id} className="space-y-2">
                  {/* An admin-only address; shown as stored, not through the image optimizer. */}
                  <Image
                    src={conceptUrl(info.requestId!, concept.id)}
                    alt={`${name}, no text`}
                    width={concept.width}
                    height={concept.height}
                    unoptimized
                    className="aspect-square w-full rounded border border-outline-variant object-cover"
                  />
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      className={SMALL_BUTTON}
                      disabled={locked || !canUse}
                      aria-label={`Use ${name} as the background`}
                      onClick={() => void applyStored(concept.id)}
                    >
                      Use as background
                    </button>
                    <button
                      type="button"
                      className={SMALL_BUTTON}
                      disabled={locked}
                      aria-label={`Discard ${name}`}
                      onClick={() => void discardKept(concept.id)}
                    >
                      Discard
                    </button>
                  </div>
                  {upscaleOf({ kind: "concept", id: concept.id, requestId: info.requestId! }, name, concept.width, concept.height)}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
