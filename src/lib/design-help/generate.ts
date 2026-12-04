/**
 * "Generate background" (docs/ORDER_AUTOMATION_PLAN.md, AU-3). The use case, free of I/O:
 * everything it touches is passed in.
 *
 * What it guarantees:
 *  - Only a checked request reaches the image service, as a prompt this server wrote. No
 *    picture and nothing a customer typed is sent.
 *  - Nothing reaches a customer: results go back to the admin's editor, and for a Custom
 *    request they are also kept as private concepts of that request.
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
import { MIGRATION_NEEDED_TEXT } from "./config";
import { isClosedStatus, type DesignRequestStatus } from "@/lib/custom-orders/status";
import { chicagoDay, limitReachedText, runsLeft } from "./limits";
import type { ImageSettings, ReserveResult, RunDetail } from "./access";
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
  /** The service and size chosen in settings; the defaults when none is stored. */
  loadImageSettings(): Promise<ImageSettings>;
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
  /**
   * Re-writes an image that is not kept so that it fits in the answer (smaller file, and a
   * smaller picture only if that is not enough). Null when it cannot be done.
   */
  fitForAnswer?(bytes: Uint8Array, maxBytes: number): Promise<DecodedImage | null>;
  /** Private storage; null when the image could not be stored. */
  storeConcept(bytes: Uint8Array): Promise<StoredImage | null>;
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

export interface GenerateSuccess {
  ok: true;
  /**
   * A kept concept is named by its id and read through the admin-only concept route; an image
   * that is not kept travels in this answer as base64.
   */
  images: { mimeType: string; base64: string | null; conceptId: string | null }[];
  /** How many of them were kept as concepts of the request. */
  stored: number;
  /** True when this run belongs to an open Custom request, whose concepts are kept. */
  keeps: boolean;
  /** One sentence for each thing the admin should know: images left out, images not kept. */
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

/** Images that are not kept travel in one answer; together they stay under this. */
export const ANSWER_IMAGE_BUDGET_BYTES = 3_200_000;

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
  const settings = await deps.loadImageSettings();
  const choice = resolveProvider(settings.provider, deps.keys, fields.provider);
  if (!choice.ok) return refusal(503, choice.reason === "none" ? "not-configured" : "provider-not-set-up", choice.message);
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
        prompt: buildBackgroundPrompt(fields, choice.provider),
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

    const images: GenerateSuccess["images"] = [];
    let stored = 0;
    let notKept = 0;
    let overBudget = 0;
    let fitted = 0;
    let inAnswer = 0;
    // Images that are not kept share one answer, so each has a share of it.
    const share = Math.floor(ANSWER_IMAGE_BUDGET_BYTES / IMAGES_PER_RUN);
    for (const image of outcome.images.slice(0, IMAGES_PER_RUN)) {
      let conceptId: string | null = null;
      if (keeps && fields.requestId) {
        const requestId = fields.requestId;
        // Keeping starts only while there is time for the write and its row to finish.
        if (elapsed() < RUN_TIME_MS.storeStartBy) {
          const file = await within(
            deps.storeConcept(image.bytes).catch(() => null),
            RUN_TIME_MS.storeEndBy - elapsed(),
            // The write landed after we stopped waiting: its file has no row, so it goes.
            (late) => void (late ? deps.removeFile(late.objectKey).catch(() => undefined) : undefined)
          );
          if (file && file !== "late") {
            conceptId = await deps.saveConcept({ ...file, requestId, runId: reserved.runId });
            // A stored file with no row would never be listed or deleted: take it back.
            if (!conceptId) await deps.removeFile(file.objectKey).catch(() => undefined);
          }
        }
        if (conceptId) stored += 1;
        else notKept += 1;
      }
      if (conceptId) {
        images.push({ mimeType: image.mimeType, base64: null, conceptId });
        continue;
      }
      // Not kept: sent in the answer, while the answer stays a size every host accepts. A
      // large image (Google's 2K and 4K) is re-written to fit its share first.
      let out: DecodedImage = image;
      if (image.bytes.byteLength > share && deps.fitForAnswer && elapsed() < RUN_TIME_MS.storeEndBy) {
        const smaller = await deps.fitForAnswer(image.bytes, share).catch(() => null);
        if (smaller && smaller.bytes.byteLength < image.bytes.byteLength) {
          out = smaller;
          fitted += 1;
        }
      }
      if (inAnswer + out.bytes.byteLength > ANSWER_IMAGE_BUDGET_BYTES) {
        overBudget += 1;
        continue;
      }
      inAnswer += out.bytes.byteLength;
      images.push({ mimeType: out.mimeType, base64: Buffer.from(out.bytes).toString("base64"), conceptId: null });
    }
    const dropped = {
      flagged: outcome.flagged,
      tooLarge: outcome.tooLarge,
      links: outcome.links,
      unreadable: outcome.unreadable,
      overBudget,
      callsTimedOut: outcome.callsTimedOut,
      callsRefused: outcome.callsRefused,
      notStarted: outcome.notStarted,
      noImage: outcome.noImage,
      noImageStatus: outcome.noImageStatus,
      detail: outcome.detail,
    };
    if (images.length === 0) {
      return refusal(502, "counted-nothing", countedNothingText("every image was larger than this site accepts"), left, used);
    }
    if (keeps && fields.requestId) {
      await deps
        .addEvent(
          fields.requestId,
          conceptEventDetail(fields, outcome.model, images.length, stored, { provider: choice.provider, imageSize, callsAccepted })
        )
        .catch(() => undefined);
    }
    const notes = [
      ...droppedNotes(dropped),
      keeps && notKept > 0
        ? `${notKept} of these ${notKept === 1 ? "was" : "were"} not kept with the request (storage was unavailable or the time ran out). Use ${notKept === 1 ? "it" : "them"} now, or generate again.`
        : "",
      fitted > 0
        ? `${fitted} ${fitted === 1 ? "image was" : "images were"} compressed to travel in the answer (images that are not kept with a request share one answer). The pixel size shown under each is what you have.`
        : "",
    ].filter(Boolean);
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
