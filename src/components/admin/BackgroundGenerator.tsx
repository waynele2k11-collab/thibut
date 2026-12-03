"use client";

// The keepsake editor's "Background" panel (docs/ORDER_AUTOMATION_PLAN.md, AU-3). Admin only.
// This file, not the editor, talks to the server: it posts a few FIELDS (mood line, style,
// colours, piece size, optional request id) to the admin-only background route and gets a set
// of text-free images back. It never sends a file: the "match the colours" option reads a
// picture already in the design in this browser tab and sends only the colours it found.
import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import { fetchPrivateImage } from "@/components/admin/RequestContextPanel";
import { CheckField, HELP, PANEL, PANEL_TITLE, SMALL_BUTTON, SelectField } from "@/components/keepsake-editor/fields";
import {
  BACKGROUND_STYLES,
  MOOD_MAX_CHARS,
  backgroundPpi,
  backgroundRequestBody,
  cleanMood,
  lowPpiNote,
  type BackgroundStyleId,
} from "@/lib/design-help/background-request";
import { MIGRATION_NEEDED_TEXT, NOT_CONFIGURED_TEXT } from "@/lib/design-help/config";
import { paletteFromPixels } from "@/lib/design-help/palette";
import { BACKGROUNDS_ROUTE, conceptUrl } from "@/lib/design-help/routes";
import { GENERATED_BACKGROUND_PREFIX } from "@/lib/keepsake-editor/scene";

export interface BackgroundPanelInfo {
  configured: boolean;
  dailyRuns: number;
  runsLeft: number | null;
  keeps: boolean;
  requestId: string | null;
  concepts: { id: string; width: number; height: number }[];
}

interface Made {
  key: string;
  url: string;
  file: File;
  w: number;
  h: number;
  conceptId: string | null;
}

const STYLE_OPTIONS = BACKGROUND_STYLES.map((style) => ({ value: style.id, label: style.label }));
const SAMPLE_SIDE_PX = 48;
const EARLIER_SETS_KEPT = 3;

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

async function toMade(
  image: { mimeType: string; base64: string | null; conceptId: string | null },
  requestId: string | null
): Promise<Made | null> {
  if (image.mimeType !== "image/jpeg" && image.mimeType !== "image/png") return null;
  const key = shortId();
  const name = `${GENERATED_BACKGROUND_PREFIX}${key}.${image.mimeType === "image/png" ? "png" : "jpg"}`;
  let file: File;
  try {
    if (image.base64 !== null) {
      const bytes = new Uint8Array(Array.from(atob(image.base64), (ch) => ch.charCodeAt(0)));
      file = new File([bytes], name, { type: image.mimeType });
    } else if (image.conceptId && requestId) {
      // Kept with the request: read back through the admin-only concept route.
      file = await fetchPrivateImage(conceptUrl(requestId, image.conceptId), () => name);
    } else {
      return null;
    }
    const bitmap = await createImageBitmap(file);
    const made: Made = { key, url: URL.createObjectURL(file), file, w: bitmap.width, h: bitmap.height, conceptId: image.conceptId };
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
  onUse: (file: File) => void | Promise<void>;
}) {
  const moodId = useId();
  const [mood, setMood] = useState("");
  const [style, setStyle] = useState<BackgroundStyleId>(BACKGROUND_STYLES[0].id);
  const [matchColours, setMatchColours] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sets, setSets] = useState<Made[][]>([]);
  const [left, setLeft] = useState<number | null>(info.runsLeft);
  const [dailyRuns, setDailyRuns] = useState(info.dailyRuns);
  const [stored, setStored] = useState(info.concepts);
  const urls = useRef(new Set<string>());

  // Leaving the editor frees every picture this panel made.
  useEffect(() => {
    const held = urls.current;
    return () => {
      for (const url of held) URL.revokeObjectURL(url);
      held.clear();
    };
  }, []);

  const moodProblem = cleanMood(mood) === null ? "The mood line cannot hold a web address or a file." : null;
  const current = sets[0] ?? [];
  const earlier = sets.slice(1);
  const locked = working || busy;

  const generate = async () => {
    if (locked || moodProblem) return;
    setWorking(true);
    setProblem(null);
    setNote(null);
    try {
      const palette = matchColours && paletteSource ? coloursOf(paletteSource) : [];
      const response = await fetch(BACKGROUNDS_ROUTE, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: backgroundRequestBody({ mood: cleanMood(mood) ?? "", style, palette, pieceWmm, pieceHmm, requestId: info.requestId }),
        cache: "no-store",
        credentials: "same-origin",
      });
      const answer = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            message?: string;
            code?: string;
            images?: { mimeType: string; base64: string | null; conceptId: string | null }[];
            stored?: number;
            runsLeft?: number;
            dailyRuns?: number;
          }
        | null;
      if (!response.ok || !answer?.ok || !Array.isArray(answer.images)) {
        if (answer?.code === "limit") setLeft(0);
        setProblem(
          typeof answer?.message === "string" && answer.message
            ? answer.message
            : response.status === 404
              ? "You may be signed out. Reload the page and sign in again."
              : "The backgrounds could not be made. Try again."
        );
        return;
      }
      const made = (await Promise.all(answer.images.map((image) => toMade(image, info.requestId)))).filter((item): item is Made => item !== null);
      if (made.length === 0) {
        setProblem("The backgrounds came back but could not be opened. Try again.");
        return;
      }
      for (const item of made) urls.current.add(item.url);
      setSets((before) => {
        const next = [made, ...before];
        for (const dropped of next.slice(EARLIER_SETS_KEPT + 1).flat()) {
          URL.revokeObjectURL(dropped.url);
          urls.current.delete(dropped.url);
        }
        return next.slice(0, EARLIER_SETS_KEPT + 1);
      });
      if (typeof answer.runsLeft === "number") setLeft(answer.runsLeft);
      if (typeof answer.dailyRuns === "number") setDailyRuns(answer.dailyRuns);
      if (info.keeps) {
        setNote(
          (answer.stored ?? 0) === made.length
            ? "Kept with this request as concepts. Only you can see them."
            : "Made, but not all could be kept with the request. Use the one you want now."
        );
      }
    } catch {
      setProblem("The backgrounds could not be made. Check the connection and try again.");
    } finally {
      setWorking(false);
    }
  };

  const dropFromSets = (key: string) => {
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

  /** Takes a kept concept off the request. Sends no body: the address names the concept. */
  const discardStored = async (conceptId: string): Promise<boolean> => {
    if (!info.requestId) return false;
    try {
      const response = await fetch(conceptUrl(info.requestId, conceptId), {
        method: "DELETE",
        cache: "no-store",
        credentials: "same-origin",
      });
      return response.ok;
    } catch {
      return false;
    }
  };

  const discard = async (item: Made) => {
    if (locked) return;
    if (item.conceptId) {
      setWorking(true);
      const gone = await discardStored(item.conceptId);
      setWorking(false);
      if (!gone) {
        setProblem("That concept could not be discarded. Try again.");
        return;
      }
      setStored((before) => before.filter((concept) => concept.id !== item.conceptId));
    }
    dropFromSets(item.key);
  };

  const applyStored = async (conceptId: string) => {
    if (locked || !info.requestId) return;
    setWorking(true);
    setProblem(null);
    try {
      const file = await fetchPrivateImage(
        conceptUrl(info.requestId, conceptId),
        (type) => `${GENERATED_BACKGROUND_PREFIX}${conceptId.slice(0, 8)}.${type === "image/png" ? "png" : "jpg"}`
      );
      await onUse(file);
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : "That concept could not be loaded.");
    } finally {
      setWorking(false);
    }
  };

  const discardKept = async (conceptId: string) => {
    if (locked) return;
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
  };

  const shownIds = new Set(sets.flat().map((item) => item.conceptId).filter((id): id is string => id !== null));
  const keptBefore = stored.filter((concept) => !shownIds.has(concept.id));
  const useHint = canUse
    ? null
    : "This design already holds three pictures you added. Remove one before using a generated background.";

  const thumb = (item: Made, size: "large" | "small") => {
    const low = lowPpiNote(backgroundPpi(item.w, item.h, filmWmm, filmHmm));
    return (
      <li key={item.key} className="space-y-2">
        {/* A picture held in this tab's memory: shown as it is, never through the image optimizer. */}
        <Image
          src={item.url}
          alt="Generated background, no text"
          width={item.w}
          height={item.h}
          unoptimized
          className={`w-full rounded border border-outline-variant object-cover ${size === "large" ? "aspect-[4/3]" : "aspect-square"}`}
        />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={SMALL_BUTTON} disabled={locked || !canUse} onClick={() => void onUse(item.file)}>
            Use as background
          </button>
          <button type="button" className={SMALL_BUTTON} disabled={locked} onClick={() => void discard(item)}>
            Discard
          </button>
        </div>
        <p className={HELP}>
          {item.w} × {item.h} px{low ? `. ${low}` : ""}
        </p>
      </li>
    );
  };

  return (
    <section aria-labelledby="ke-background-title" className={PANEL}>
      <h2 id="ke-background-title" className={PANEL_TITLE}>
        Background
      </h2>
      {!info.configured ? (
        <p className={HELP}>{NOT_CONFIGURED_TEXT}</p>
      ) : left === null ? (
        <p className={HELP}>{MIGRATION_NEEDED_TEXT}</p>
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
            />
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
              ? "The colours are worked out in this browser tab. Only the colours are sent, never the photo."
              : "Add a photo or picture to the design first to match its colours."}{" "}
            Describe the mood yourself; do not paste a customer&apos;s wording, names or notes. The mood line,
            the style, the colours and the piece size are sent to the image service. No picture is sent,
            and the images come back with no text and no people.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={SMALL_BUTTON} disabled={locked || left <= 0 || moodProblem !== null} onClick={() => void generate()}>
              {working ? "Making three backgrounds…" : sets.length > 0 ? "Regenerate background" : "Generate background"}
            </button>
            <p className={HELP} aria-live="polite">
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
                ? "Opened from a Personalized request: backgrounds are not kept. They stay in this tab until you leave."
                : "Opened without a request: backgrounds are not kept. They stay in this tab until you leave."}
          </p>
          <div aria-live="polite" className="space-y-2">
            {problem && (
              <p role="alert" className="rounded border border-error bg-error-container px-3 py-2 text-sm text-on-error-container">
                {problem}
              </p>
            )}
            {note && <p className={HELP}>{note}</p>}
            {useHint && (current.length > 0 || keptBefore.length > 0) && <p className={HELP}>{useHint}</p>}
          </div>
          {current.length > 0 && <ul className="grid grid-cols-1 gap-4">{current.map((item) => thumb(item, "large"))}</ul>}
          {earlier.length > 0 && (
            <div className="space-y-2 border-t border-surface-variant pt-3">
              <h3 className={ADMIN_LABEL}>Earlier sets from this visit</h3>
              <ul className="grid grid-cols-3 gap-3">{earlier.flat().map((item) => thumb(item, "small"))}</ul>
            </div>
          )}
        </>
      )}
      {info.requestId && keptBefore.length > 0 && (
        <div className="space-y-2 border-t border-surface-variant pt-3">
          <h3 className={ADMIN_LABEL}>Concepts kept with this request</h3>
          <ul className="grid grid-cols-3 gap-3">
            {keptBefore.map((concept) => (
              <li key={concept.id} className="space-y-2">
                {/* An admin-only address; shown as stored, not through the image optimizer. */}
                <Image
                  src={conceptUrl(info.requestId!, concept.id)}
                  alt="Kept background concept, no text"
                  width={concept.width}
                  height={concept.height}
                  unoptimized
                  className="aspect-square w-full rounded border border-outline-variant object-cover"
                />
                <div className="flex flex-col gap-2">
                  <button type="button" className={SMALL_BUTTON} disabled={locked || !canUse} onClick={() => void applyStored(concept.id)}>
                    Use as background
                  </button>
                  <button type="button" className={SMALL_BUTTON} disabled={locked} onClick={() => void discardKept(concept.id)}>
                    Discard
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
