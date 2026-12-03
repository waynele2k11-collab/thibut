/**
 * "Generate background" (docs/ORDER_AUTOMATION_PLAN.md, AU-3). The use case, free of I/O:
 * everything it touches is passed in.
 *
 * What it guarantees:
 *  - Only a checked request reaches the image service, as a prompt this server wrote. No
 *    picture and nothing a customer typed is sent.
 *  - Nothing reaches a customer: results go back to the admin's editor, and for a Custom
 *    request they are also kept as private concepts of that request.
 *  - A run is counted against the daily limit only when the service returned images.
 */
import {
  IMAGES_PER_RUN,
  buildBackgroundPrompt,
  chooseImageSize,
  parseBackgroundRequest,
  type BackgroundRequest,
  type ImageSizeChoice,
} from "./background-request";
import { MIGRATION_NEEDED_TEXT, NOT_CONFIGURED_TEXT } from "./config";
import { chicagoDay, limitReachedText, runsLeft } from "./limits";
import type { ReserveResult } from "./access";

export interface GeneratedImage {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png";
}

export interface StoredImage {
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface GenerateDeps {
  /** True when an image-service key that could work is configured. */
  keyUsable: boolean;
  /** At most one run at a time for one admin; false when one is already going. */
  begin(adminId: string): boolean;
  end(adminId: string): void;
  /** False when this admin is pressing too fast. */
  allowNow(adminId: string): Promise<boolean>;
  loadDailyRuns(): Promise<number>;
  reserveRun(input: { adminId: string; day: string; requestId: string | null; cap: number }): Promise<ReserveResult>;
  cancelRun(runId: string): Promise<void>;
  /** The request's id and tier only: never its wording, names, notes or contact details. */
  findRequest(requestId: string): Promise<{ id: string; tier: string } | null>;
  /** The image service. Null when it failed or returned nothing usable. */
  generate(input: { prompt: string; size: ImageSizeChoice; count: number }): Promise<{ images: GeneratedImage[]; model: string } | null>;
  /** Private storage; null when the image could not be stored. */
  storeConcept(bytes: Uint8Array): Promise<StoredImage | null>;
  removeFile(objectKey: string): Promise<void>;
  saveConcept(input: StoredImage & { requestId: string; runId: string }): Promise<string | null>;
  addEvent(requestId: string, detail: Record<string, unknown>): Promise<void>;
  now(): Date;
}

export type GenerateRefusal = {
  ok: false;
  status: 400 | 404 | 409 | 429 | 502 | 503;
  code: "not-configured" | "bad-input" | "not-found" | "busy" | "too-fast" | "limit" | "migration" | "failed";
  message: string;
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
  /** True when this run belongs to a Custom request, whose concepts are kept. */
  keeps: boolean;
  runsLeft: number;
  dailyRuns: number;
}

const refusal = (status: GenerateRefusal["status"], code: GenerateRefusal["code"], message: string): GenerateRefusal => ({
  ok: false,
  status,
  code,
  message,
});

/** Images that are not kept travel in one answer; together they stay under this. */
export const ANSWER_IMAGE_BUDGET_BYTES = 3_200_000;

export const GENERATION_FAILED_TEXT = "The backgrounds could not be made this time. Nothing was counted. Try again.";
export const GENERATION_BUSY_TEXT = "A set of backgrounds is still being made. Wait for it to finish.";
export const GENERATION_TOO_FAST_TEXT = "That was too quick after the last run. Wait a moment and try again.";

/** True for a request whose concepts are kept: a Custom request (decision D5). */
export function keepsConcepts(tier: string | null | undefined): boolean {
  return tier === "CUSTOM";
}

/** What is written on the request's history: the fields of the prompt, never an image. */
export function conceptEventDetail(fields: BackgroundRequest, model: string, made: number, stored: number): Record<string, unknown> {
  return {
    model,
    style: fields.style,
    mood: fields.mood,
    palette: fields.palette,
    pieceWmm: fields.pieceWmm,
    pieceHmm: fields.pieceHmm,
    made,
    stored,
  };
}

export async function generateBackgrounds(
  deps: GenerateDeps,
  admin: { id: string },
  rawBody: unknown
): Promise<GenerateSuccess | GenerateRefusal> {
  if (!deps.keyUsable) return refusal(503, "not-configured", NOT_CONFIGURED_TEXT);
  const parsed = parseBackgroundRequest(rawBody);
  if (!parsed.ok) return refusal(400, "bad-input", parsed.message);
  const fields = parsed.value;

  let keeps = false;
  if (fields.requestId) {
    const request = await deps.findRequest(fields.requestId);
    if (!request) return refusal(404, "not-found", "That request was not found.");
    keeps = keepsConcepts(request.tier);
  }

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

    let made: { images: GeneratedImage[]; model: string } | null = null;
    try {
      made = await deps.generate({
        prompt: buildBackgroundPrompt(fields),
        size: chooseImageSize(fields.pieceWmm, fields.pieceHmm),
        count: IMAGES_PER_RUN,
      });
    } catch {
      made = null;
    }
    if (!made || made.images.length === 0) {
      await deps.cancelRun(reserved.runId);
      return refusal(502, "failed", GENERATION_FAILED_TEXT);
    }

    const images: GenerateSuccess["images"] = [];
    let stored = 0;
    let inAnswer = 0;
    for (const image of made.images.slice(0, IMAGES_PER_RUN)) {
      let conceptId: string | null = null;
      if (keeps && fields.requestId) {
        const file = await deps.storeConcept(image.bytes).catch(() => null);
        if (file) {
          conceptId = await deps.saveConcept({ ...file, requestId: fields.requestId, runId: reserved.runId });
          // A stored file with no row would never be listed or deleted: take it back.
          if (conceptId) stored += 1;
          else await deps.removeFile(file.objectKey).catch(() => undefined);
        }
      }
      if (conceptId) {
        images.push({ mimeType: image.mimeType, base64: null, conceptId });
        continue;
      }
      // Not kept: sent in the answer, while the answer stays a size every host accepts.
      if (inAnswer + image.bytes.byteLength > ANSWER_IMAGE_BUDGET_BYTES) continue;
      inAnswer += image.bytes.byteLength;
      images.push({ mimeType: image.mimeType, base64: Buffer.from(image.bytes).toString("base64"), conceptId: null });
    }
    if (images.length === 0) {
      await deps.cancelRun(reserved.runId);
      return refusal(502, "failed", GENERATION_FAILED_TEXT);
    }
    if (keeps && fields.requestId) {
      await deps
        .addEvent(fields.requestId, conceptEventDetail(fields, made.model, images.length, stored))
        .catch(() => undefined);
    }
    return { ok: true, images, stored, keeps, runsLeft: runsLeft(dailyRuns, reserved.usedToday), dailyRuns };
  } finally {
    deps.end(admin.id);
  }
}
