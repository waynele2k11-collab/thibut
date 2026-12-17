/**
 * "Generate background" (docs/ORDER_AUTOMATION_PLAN.md, AU-3). The use case, free of I/O:
 * everything it touches is passed in.
 *
 * What it guarantees:
 *  - Only a checked request reaches the image service, as a prompt this server wrote. No
 *    picture and nothing a customer typed is sent.
 *  - Nothing reaches a customer. Every image is written once to private storage and the
 *    answer names it by id; the admin's browser reads each through an admin-only route. For
 *    an open Custom request they are concepts of that request; otherwise they are temporary
 *    images of the admin who made them, with nothing about a customer attached.
 *  - The admin gets the picture the service made, at its full pixel size: its own bytes when
 *    they fit one stored image, else one JPEG encode (prepare.ts). Never a smaller picture.
 *  - A run is counted against the daily limit whenever the image service accepted the call
 *    (it has probably charged), whatever could be used from its answer. Only a call that
 *    never got there, or was refused, gives the run back.
 *  - One time limit covers the whole run and ends well inside the route's own.
 *  - One image service per run, and the admin is told which (AU-3b). A run that fails on one
 *    is never sent to the other by itself: that would hide the failure and could charge twice.
 */
import {
  IMAGES_PER_RUN,
  buildBackgroundPrompt,
  chooseImageSize,
  parseBackgroundRequest,
  type BackgroundRequest,
  type ImageSizeChoice,
} from "./background-request";
import { MIGRATION_NEEDED_TEXT, TEMP_MIGRATION_NEEDED_TEXT } from "./config";
import { isClosedStatus, type DesignRequestStatus } from "@/lib/custom-orders/status";
import { chicagoDay, limitReachedText, runsLeft } from "./limits";
import type { ImageSettingsRead, ReserveResult, RunDetail } from "./access";
import { prepareForStore, type EncodeJpegOnce, type PreparedImage } from "./prepare";
import {
  nearestGoogleAspect,
  providerInfo,
  resolveProvider,
  type GoogleAspect,
  type GoogleImageSize,
  type ImageProviderId,
  type ProviderKeys,
} from "./providers";
import type { DecodedImage } from "./image-data";
import { droppedNotes, nothingUsableReason, type BackgroundSetOutcome } from "./outcome";

export type GeneratedImage = DecodedImage;

export interface StoredImage {
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

/**
 * One time limit for a whole run, counted from its start. The route may run for 60 seconds
 * (`maxDuration`); everything here is done by 52, leaving the rest for the answer.
 */
export const RUN_TIME_MS = {
  /** The image service's answer (both tries together) must be in by here. */
  service: 36_000,
  /** A second try with another size starts only with at least this much of that left. */
  retryNeeds: 15_000,
  /** Keeping an image starts only before here... */
  storeStartBy: 44_000,
  /** ...and a write still going here is given up (its file is removed when it lands). */
  storeEndBy: 52_000,
} as const;

/** What the image service is asked for. Only these leave the server (see each provider). */
export interface GenerateCall {
  provider: ImageProviderId;
  prompt: string;
  /** For fal: the custom size and its preset. */
  size: ImageSizeChoice;
  /** For Google: the shape and the size. */
  google: { aspect: GoogleAspect; imageSize: GoogleImageSize };
  count: number;
  deadlineAt: number;
  retryNeedsMs: number;
}

export interface GenerateDeps {
  /** Which image services have a key that could work. Never the keys themselves. */
  keys: ProviderKeys;
  /** The service and size chosen in settings; the defaults when none is stored; or "could not be read". */
  loadImageSettings(): Promise<ImageSettingsRead>;
  /** One sentence when Google must not be called on this site right now; else null. */
  googleBlocked: string | null;
  /** True when images that belong to no request can be kept (migration 0015). */
  tempAvailable(): Promise<boolean>;
  /** At most one run at a time for one admin; false when one is already going. */
  begin(adminId: string): boolean;
  end(adminId: string): void;
  /** False when this admin is pressing too fast. */
  allowNow(adminId: string): Promise<boolean>;
  loadDailyRuns(): Promise<number>;
  reserveRun(input: { adminId: string; day: string; requestId: string | null; cap: number }): Promise<ReserveResult>;
  cancelRun(runId: string): Promise<void>;
  /** The request's id, tier and status only: never its wording, people or contact details. */
  findRequest(requestId: string): Promise<{ id: string; tier: string; status: string } | null>;
  /** The image service. It must answer by `deadlineAt` (milliseconds since 1970). */
  generate(input: GenerateCall): Promise<BackgroundSetOutcome>;
  /** Writes down what a counted run used (service, size, calls accepted). Never throws. */
  recordRun(runId: string, detail: RunDetail): Promise<void>;
  /** One JPEG encode at the same pixel size, for an image over the size one stored image may be. */
  encodeJpeg: EncodeJpegOnce;
  /** Private storage, as the bytes are; the storage key, or null when it could not be stored. */
  storeImage(kind: "concept" | "temp", image: PreparedImage): Promise<string | null>;
  saveTempImage(input: StoredImage & { adminId: string; runId: string }): Promise<string | null>;
  /** Deletes that admin's temporary images of earlier runs. Never throws. */
  dropEarlierTemp(adminId: string, exceptRunId: string): Promise<void>;
  removeFile(objectKey: string): Promise<void>;
  saveConcept(input: StoredImage & { requestId: string; runId: string }): Promise<string | null>;
  addEvent(requestId: string, detail: Record<string, unknown>): Promise<void>;
  now(): Date;
}

export type GenerateRefusal = {
  ok: false;
  status: 400 | 404 | 409 | 429 | 502 | 503 | 504;
  code:
    | "not-configured"
    | "provider-not-set-up"
    | "settings-unreadable"
    | "bad-input"
    | "not-found"
    | "closed"
    | "busy"
    | "too-fast"
    | "limit"
    | "migration"
    | "failed"
    | "counted-nothing"
    | "deadline";
  message: string;
  /** True when this run was counted against the daily limit although nothing came of it. */
  counted: boolean;
  /** Present when the run was counted: what is left today. */
  runsLeft?: number;
  /** The image service this press used, when it got that far. */
  provider?: ImageProviderId;
  /** The other service, when it is set up: the admin may try it with the next press. */
  other?: ImageProviderId | null;
};

/** One image of the answer: named by id and read through its own admin-only route. Never bytes. */
export interface AnswerImage {
  /** "concept": kept with the Custom request. "temp": a temporary image of this admin. */
  kind: "concept" | "temp";
  id: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface GenerateSuccess {
  ok: true;
  images: AnswerImage[];
  /** How many of them were kept as concepts of the request. */
  stored: number;
  /** True when this run belongs to an open Custom request, whose concepts are kept. */
  keeps: boolean;
  /** One sentence for each thing the admin should know: images left out, images not stored. */
  notes: string[];
  runsLeft: number;
  dailyRuns: number;
  /** The image service and model that made them, and Google's size when it was Google. */
  provider: ImageProviderId;
  providerLabel: string;
  model: string;
  imageSize: GoogleImageSize | null;
}

const refusal = (
  status: GenerateRefusal["status"],
  code: GenerateRefusal["code"],
  message: string,
  counted: { runsLeft: number } | null = null,
  used: { provider: ImageProviderId; other: ImageProviderId | null } | null = null
): GenerateRefusal => ({
  ok: false,
  status,
  code,
  message,
  counted: counted !== null,
  ...(counted ? { runsLeft: counted.runsLeft } : {}),
  ...(used ? { provider: used.provider, other: used.other } : {}),
});

/**
 * A run that was given back, with the service's name and what it answered (status class, its
 * error code and its sentence; never a key or a whole answer).
 */
export function generationFailedText(label: string, outcome: Extract<BackgroundSetOutcome, { reached: false }>): string {
  if (outcome.why === "refused") {
    return `${label} refused the call${outcome.detail ? ` (${outcome.detail})` : outcome.statusClass ? ` (${outcome.statusClass})` : ""}. This run was not counted. A 4xx usually means the key, the model name or a setting is wrong; a 5xx means the service is having trouble.`;
  }
  return `${label} could not be reached. This run was not counted. Try again.`;
}

export const SETTINGS_UNREADABLE_TEXT =
  "The image service settings could not be read just now, so nothing was sent. Try again. Nothing was counted.";

export const GENERATION_BUSY_TEXT = "A set of backgrounds is still being made. Wait for it to finish.";
export const GENERATION_TOO_FAST_TEXT = "That was too quick after the last run. Wait a moment and try again.";
export const REQUEST_CLOSED_TEXT =
  "This request is closed, so backgrounds are not made or kept for it. Reopen the request first, or open the editor without a request.";

/** A counted run that gave nothing: says so, and why. */
export function countedNothingText(reason: string): string {
  return `This run is counted, because the image service accepted it and may have charged for it, but nothing usable came back: ${reason}.`;
}

/** True for a request whose concepts are kept: a Custom request (decision D5). */
export function keepsConcepts(tier: string | null | undefined): boolean {
  return tier === "CUSTOM";
}

/** What is written on the request's history: the fields of the prompt, never an image. */
export function conceptEventDetail(
  fields: BackgroundRequest,
  model: string,
  made: number,
  stored: number,
  used: { provider: ImageProviderId; imageSize: GoogleImageSize | null; callsAccepted: number } = { provider: "fal", imageSize: null, callsAccepted: 1 }
): Record<string, unknown> {
  return {
    provider: used.provider,
    model,
    imageSize: used.imageSize,
    callsAccepted: used.callsAccepted,
    style: fields.style,
    mood: fields.mood,
    palette: fields.palette,
    pieceWmm: fields.pieceWmm,
    pieceHmm: fields.pieceHmm,
    made,
    stored,
  };
}

/** `work`, or "late" once `ms` have passed; a result that lands after that goes to `onLate`. */
async function within<T>(work: Promise<T>, ms: number, onLate: (value: T) => void): Promise<T | "late"> {
  if (ms <= 0) {
    void work.then(onLate, () => undefined);
    return "late";
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let late = false;
  const limit = new Promise<"late">((resolve) => {
    timer = setTimeout(() => {
      late = true;
      resolve("late");
    }, ms);
  });
  void work.then(
    (value) => {
      if (late) onLate(value);
    },
    () => undefined
  );
  try {
    return await Promise.race([work, limit]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function generateBackgrounds(
  deps: GenerateDeps,
  admin: { id: string },
  rawBody: unknown
): Promise<GenerateSuccess | GenerateRefusal> {
  // With no key at all nothing else is looked at.
  const none = resolveProvider("auto", deps.keys);
  if (!none.ok) return refusal(503, "not-configured", none.message);
  const parsed = parseBackgroundRequest(rawBody);
  if (!parsed.ok) return refusal(400, "bad-input", parsed.message);
  const fields = parsed.value;
  const startedAt = deps.now().getTime();
  const elapsed = () => deps.now().getTime() - startedAt;

  let keeps = false;
  if (fields.requestId) {
    const request = await deps.findRequest(fields.requestId);
    if (!request) return refusal(404, "not-found", "That request was not found.");
    // A closed request's files are being, or have been, deleted: nothing new is made for it.
    if (isClosedStatus(request.status as DesignRequestStatus)) return refusal(409, "closed", REQUEST_CLOSED_TEXT);
    keeps = keepsConcepts(request.tier);
  }

  // One service for this run: the admin's choice for this press, else the setting.
  // A setting that could not be read is never taken to be "Automatic".
  const read = await deps.loadImageSettings();
  if (!read.ok) return refusal(503, "settings-unreadable", SETTINGS_UNREADABLE_TEXT);
  const settings = read.settings;
  const choice = resolveProvider(settings.provider, deps.keys, fields.provider);
  if (!choice.ok) return refusal(503, choice.reason === "none" ? "not-configured" : "provider-not-set-up", choice.message);
  if (choice.provider === "google" && deps.googleBlocked) return refusal(503, "provider-not-set-up", deps.googleBlocked);
  // Images that belong to no Custom request need their own table; said before anything is charged.
  if (!keeps && !(await deps.tempAvailable())) return refusal(503, "migration", TEMP_MIGRATION_NEEDED_TEXT);
  const used = { provider: choice.provider, other: choice.other };
  const imageSize = choice.provider === "google" ? settings.imageSize : null;

  if (!(await deps.allowNow(admin.id))) return refusal(429, "too-fast", GENERATION_TOO_FAST_TEXT);
  if (!deps.begin(admin.id)) return refusal(409, "busy", GENERATION_BUSY_TEXT);
  try {
    const dailyRuns = await deps.loadDailyRuns();
    const reserved = await deps.reserveRun({
      adminId: admin.id,
      day: chicagoDay(deps.now()),
      requestId: fields.requestId,
      cap: dailyRuns,
    });
    if (!reserved.ok) {
      return reserved.reason === "limit"
        ? refusal(429, "limit", limitReachedText(dailyRuns))
        : refusal(503, "migration", MIGRATION_NEEDED_TEXT);
    }
    const left = { runsLeft: runsLeft(dailyRuns, reserved.usedToday) };

    let outcome: BackgroundSetOutcome;
    try {
      outcome = await deps.generate({
        provider: choice.provider,
        prompt: buildBackgroundPrompt(fields),
        size: chooseImageSize(fields.pieceWmm, fields.pieceHmm),
        google: { aspect: nearestGoogleAspect(fields.pieceWmm, fields.pieceHmm), imageSize: settings.imageSize },
        count: IMAGES_PER_RUN,
        deadlineAt: startedAt + RUN_TIME_MS.service,
        retryNeedsMs: RUN_TIME_MS.retryNeeds,
      });
    } catch {
      // The provider reports every case itself; an escape means the call was never made.
      outcome = { reached: false, why: "network", statusClass: null };
    }
    if (!outcome.reached) {
      await deps.cancelRun(reserved.runId);
      return refusal(502, "failed", generationFailedText(providerInfo(choice.provider).label, outcome), null, used);
    }
    // From here the run stays counted: the service accepted the call.
    const callsAccepted = outcome.callsAccepted ?? 1;
    await deps
      .recordRun(reserved.runId, {
        provider: choice.provider,
        model: outcome.model,
        imageSize,
        callsAccepted,
        callsTimedOut: outcome.callsTimedOut ?? (outcome.problem === "deadline" ? 1 : 0),
        imagesMade: outcome.images.length,
      })
      .catch(() => undefined);
    if (outcome.images.length === 0) {
      return outcome.problem === "deadline"
        ? refusal(504, "deadline", countedNothingText(nothingUsableReason(outcome)), left, used)
        : refusal(502, "counted-nothing", countedNothingText(nothingUsableReason(outcome)), left, used);
    }

    // Every image is stored once and named in the answer by id. Storing starts only while
    // there is time for the write and its row, and a write still going at the end is given up.
    const kind: AnswerImage["kind"] = keeps && fields.requestId ? "concept" : "temp";
    const images: AnswerImage[] = [];
    const lost = { tooLargeToShow: 0, notStored: 0, unreadable: 0 };
    let reencoded = 0;
    for (const image of outcome.images.slice(0, IMAGES_PER_RUN)) {
      if (elapsed() >= RUN_TIME_MS.storeStartBy) {
        lost.notStored += 1;
        continue;
      }
      const prepared = await prepareForStore(image, { encode: deps.encodeJpeg, msLeft: RUN_TIME_MS.storeEndBy - elapsed() });
      if (!prepared.ok) {
        if (prepared.why === "too-large") lost.tooLargeToShow += 1;
        else if (prepared.why === "unreadable") lost.unreadable += 1;
        else lost.notStored += 1;
        continue;
      }
      const objectKey = await within(
        deps.storeImage(kind, prepared.image).catch(() => null),
        RUN_TIME_MS.storeEndBy - elapsed(),
        // The write landed after we stopped waiting: its file has no row, so it goes.
        (late) => void (late ? deps.removeFile(late).catch(() => undefined) : undefined)
      );
      if (!objectKey || objectKey === "late") {
        lost.notStored += 1;
        continue;
      }
      const file: StoredImage = {
        objectKey,
        mimeType: prepared.image.mimeType,
        width: prepared.image.width,
        height: prepared.image.height,
        sizeBytes: prepared.image.bytes.byteLength,
      };
      const id =
        kind === "concept"
          ? await deps.saveConcept({ ...file, requestId: fields.requestId!, runId: reserved.runId })
          : await deps.saveTempImage({ ...file, adminId: admin.id, runId: reserved.runId });
      if (!id) {
        // A stored file with no row would never be listed or deleted: take it back.
        await deps.removeFile(objectKey).catch(() => undefined);
        lost.notStored += 1;
        continue;
      }
      if (prepared.image.reencoded) reencoded += 1;
      images.push({ kind, id, mimeType: file.mimeType, width: file.width, height: file.height, sizeBytes: file.sizeBytes });
    }
    const stored = kind === "concept" ? images.length : 0;
    const dropped = {
      flagged: outcome.flagged,
      tooLarge: outcome.tooLarge,
      links: outcome.links,
      unreadable: outcome.unreadable + lost.unreadable,
      overBudget: 0,
      callsTimedOut: outcome.callsTimedOut,
      callsUnsure: outcome.callsUnsure,
      callsRefused: outcome.callsRefused,
      notStarted: outcome.notStarted,
      noImage: outcome.noImage,
      noImageStatus: outcome.noImageStatus,
      detail: outcome.detail,
    };
    const storeNotes = [
      lost.tooLargeToShow > 0
        ? `${lost.tooLargeToShow} ${lost.tooLargeToShow === 1 ? "image is" : "images are"} too large to show, even after one JPEG encode at full pixel size. Choose a smaller image size in Custom Orders, Settings. The run is counted.`
        : "",
      lost.notStored > 0
        ? `${lost.notStored} ${lost.notStored === 1 ? "image" : "images"} could not be stored (storage was unavailable or the time ran out), so ${lost.notStored === 1 ? "it" : "they"} cannot be shown. The run is counted.`
        : "",
      reencoded > 0
        ? `${reencoded} ${reencoded === 1 ? "image was" : "images were"} re-written once as JPEG to fit the size one stored image may be. The pixel size is unchanged.`
        : "",
    ].filter(Boolean);
    if (images.length === 0) {
      const why =
        lost.tooLargeToShow > 0 && lost.notStored === 0
          ? "every image was too large to show; choose a smaller image size in Custom Orders, Settings"
          : "the images could not be stored, so they cannot be shown";
      return refusal(502, "counted-nothing", countedNothingText(why), left, used);
    }
    if (keeps && fields.requestId) {
      await deps
        .addEvent(
          fields.requestId,
          conceptEventDetail(fields, outcome.model, images.length, stored, { provider: choice.provider, imageSize, callsAccepted })
        )
        .catch(() => undefined);
    }
    // A new set replaces this admin's earlier temporary images; the tab already holds the
    // ones it showed. Bounded, and never the reason a run fails.
    if (kind === "temp") {
      await within(deps.dropEarlierTemp(admin.id, reserved.runId).catch(() => undefined), 3_000, () => undefined);
    }
    const notes = [...droppedNotes(dropped), ...storeNotes];
    return {
      ok: true,
      images,
      stored,
      keeps,
      notes,
      runsLeft: left.runsLeft,
      dailyRuns,
      provider: choice.provider,
      providerLabel: choice.label,
      model: outcome.model,
      imageSize,
    };
  } finally {
    deps.end(admin.id);
  }
}
