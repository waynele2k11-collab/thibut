/**
 * "Upscale" for a generated background (docs/ORDER_AUTOMATION_PLAN.md, AU-3c). The use case
 * and its rules, free of I/O: the database, storage, the encoder and the outside service are
 * passed in.
 *
 * What it guarantees:
 *  - Only an image the background generator made can be upscaled: a concept of an open Custom
 *    request, or a temporary image of the admin who asks. The browser names it by id; the
 *    server reads the bytes from private storage itself. A picture, a data address or a link
 *    in the request is refused, so a customer's photo can never be sent through here.
 *  - "Enlarge 2x (free)" stays on this server. "Upscale 2x with AI" sends that ONE AI-made
 *    background to fal, inline in the request; no public or signed address to our storage is
 *    ever made.
 *  - An AI upscale is counted against its own daily limit once fal accepted the call (it has
 *    probably charged), whatever could be used from its answer. A call that never got there,
 *    or was refused, is not counted.
 *  - The result is stored beside its source, never over it, at no more than the size one
 *    stored image may be: one JPEG encode at most, no loop, never a smaller picture.
 *  - A link in fal's answer is fetched only from a fixed list of fal's own media hosts (see
 *    `allowedFalMediaUrl`). This is the one place in design help where a returned link is
 *    followed; the background generator still never does.
 */
import { backgroundPpi } from "./background-request";
import { decodeImageDataUri, imagePixelSize, type DecodedImage } from "./image-data";
import { chicagoDay } from "./limits";
import { providerDetail, safeProviderMessage } from "./outcome";
import { STORED_IMAGE_MAX_BYTES, STORED_JPEG_QUALITY, prepareForStore, type EncodeJpegOnce, type PreparedImage } from "./prepare";
import { isClosedStatus, type DesignRequestStatus } from "@/lib/custom-orders/status";

export const UPSCALE_FACTOR = 2;
/** fal's faithful upscaler: it enlarges what is there and is not asked to invent anything. */
export const UPSCALE_MODEL = "fal-ai/esrgan";
export const UPSCALE_SERVICE_LABEL = "fal";
/** As listed on fal's page for this model on 4 Dec 2026. A rate, not a price per image. */
export const UPSCALE_LISTED_RATE = "$0.00111 per compute second";
export const UPSCALE_RATE_TEXT = `fal bills this model by processing time: ${UPSCALE_LISTED_RATE}, as listed on 4 Dec 2026, to be checked on fal's pricing page.`;
export const UPSCALE_MAX_SIDE_PX = 8192;
/** At or above this many pixels per inch for the piece, there is nothing to gain. */
export const UPSCALE_ENOUGH_PPI = 300;
/** A source larger than this is not read or sent (it is the size one stored image may be). */
export const UPSCALE_SOURCE_MAX_BYTES = STORED_IMAGE_MAX_BYTES;
/** The most that is read of an upscaled image before it is re-written for storage. */
export const UPSCALE_RESULT_MAX_BYTES = 40_000_000;
export const UPSCALE_REQUEST_MAX_BYTES = 512;

export const DEFAULT_DAILY_AI_UPSCALES = 10;
export const DAILY_AI_UPSCALES_MIN = 0;
export const DAILY_AI_UPSCALES_MAX = 100;

export const UPSCALE_MIGRATION_TEXT =
  "Upscaling needs database migration 0016 (design help upscale). Apply it, then try again. Nothing was sent or counted.";
export const UPSCALE_NO_KEY_TEXT =
  "AI upscaling is not set up: FAL_KEY is missing on this site. “Enlarge 2x (free)” works without it.";

/**
 * fal's media hosts, exactly. A link in fal's answer is fetched only when its host is one of
 * these, over https, with no user name, no port and no redirect. UNVERIFIED against a real
 * answer: if fal serves results from another host the upscale says so and names the host.
 */
export const FAL_MEDIA_HOSTS = ["fal.media", "v2.fal.media", "v3.fal.media", "v3b.fal.media"] as const;

/** Time limits of one upscale, counted from its start; the route may run for 60 seconds. */
export const UPSCALE_TIME_MS = {
  /** fal's answer must be in by here. */
  service: 34_000,
  /** Reading a linked result must be done by here. */
  fetchBy: 42_000,
  /** Enlarging here, or re-writing fal's result, must be done by here... */
  encodeBy: 48_000,
  /** ...and a write to storage still going here is given up. */
  storeEndBy: 52_000,
} as const;

export type UpscaleMode = "free" | "ai";
export type UpscaleSourceKind = "concept" | "temp";

export interface UpscaleRequest {
  source: UpscaleSourceKind;
  id: string;
  /** The Custom request a concept belongs to; null for a temporary image. */
  requestId: string | null;
  mode: UpscaleMode;
  filmWmm: number;
  filmHmm: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_KEYS = ["source", "id", "requestId", "mode", "filmWmm", "filmHmm"] as const;
const FILM_MIN_MM = 5;
const FILM_MAX_MM = 1000;

export function isValidDailyAiUpscales(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= DAILY_AI_UPSCALES_MIN && value <= DAILY_AI_UPSCALES_MAX;
}

export function dailyAiUpscalesOrDefault(value: unknown): number {
  return isValidDailyAiUpscales(value) ? value : DEFAULT_DAILY_AI_UPSCALES;
}

/**
 * The request as the server accepts it: an id, where it is kept, a mode and the film's size.
 * Any other field refuses it, and so does any value that is not exactly one of those, so a
 * picture, a data address or a link cannot be carried in.
 */
export function parseUpscaleRequest(raw: unknown): UpscaleRequest | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  for (const key of Object.keys(body)) {
    if (!(REQUEST_KEYS as readonly string[]).includes(key)) return null;
  }
  const { source, id, mode, filmWmm, filmHmm } = body;
  const requestId = body.requestId ?? null;
  if (source !== "concept" && source !== "temp") return null;
  if (mode !== "free" && mode !== "ai") return null;
  if (typeof id !== "string" || !UUID.test(id)) return null;
  if (source === "concept" ? typeof requestId !== "string" || !UUID.test(requestId) : requestId !== null) return null;
  const film = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= FILM_MIN_MM && value <= FILM_MAX_MM;
  if (!film(filmWmm) || !film(filmHmm)) return null;
  return { source, id: id.toLowerCase(), requestId: typeof requestId === "string" ? requestId.toLowerCase() : null, mode, filmWmm, filmHmm };
}

/** The body the panel posts: these six fields and nothing else. Never a file. */
export function upscaleRequestBody(fields: UpscaleRequest): string {
  return JSON.stringify({
    source: fields.source,
    id: fields.id,
    ...(fields.requestId ? { requestId: fields.requestId } : {}),
    mode: fields.mode,
    filmWmm: fields.filmWmm,
    filmHmm: fields.filmHmm,
  });
}

export type UpscaleCheck =
  | { ok: true; ppiBefore: number; ppiAfter: number; width: number; height: number }
  | { ok: false; why: "sharp-enough" | "too-big"; ppiBefore: number; message: string };

/** Whether doubling this image makes sense for this piece, and what it would give. */
export function checkUpscale(width: number, height: number, filmWmm: number, filmHmm: number): UpscaleCheck {
  const ppiBefore = backgroundPpi(width, height, filmWmm, filmHmm);
  if (ppiBefore >= UPSCALE_ENOUGH_PPI) {
    return {
      ok: false,
      why: "sharp-enough",
      ppiBefore,
      message: `This image already has about ${ppiBefore} pixels per inch at this piece size. ${UPSCALE_ENOUGH_PPI} is enough for print, so it is not enlarged.`,
    };
  }
  const w = width * UPSCALE_FACTOR;
  const h = height * UPSCALE_FACTOR;
  if (!(width > 0 && height > 0) || w > UPSCALE_MAX_SIDE_PX || h > UPSCALE_MAX_SIDE_PX) {
    return {
      ok: false,
      why: "too-big",
      ppiBefore,
      message: `Twice this image would be ${w} × ${h} px. The most this site makes is ${UPSCALE_MAX_SIDE_PX} px on a side.`,
    };
  }
  return { ok: true, ppiBefore, ppiAfter: backgroundPpi(w, h, filmWmm, filmHmm), width: w, height: h };
}

/** The image as a `data:` address, for the one request to fal. Never stored or logged. */
export function imageDataUri(bytes: Uint8Array, mimeType: "image/jpeg" | "image/png"): string {
  return `data:${mimeType};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")}`;
}

/** Everything that is sent to fal for an upscale: the image itself and the factor. */
export function falUpscaleBody(dataUri: string): { image_url: string; scale: number } {
  return { image_url: dataUri, scale: UPSCALE_FACTOR };
}

/** What fal answered with: the image itself, a link to it, or nothing usable. */
export type FalUpscaleImage = { kind: "data"; image: DecodedImage } | { kind: "link"; url: string } | { kind: "none" };

export function readFalUpscaleAnswer(answer: unknown): FalUpscaleImage {
  const image = (answer as { image?: unknown } | null)?.image;
  const url = (image as { url?: unknown } | null)?.url;
  if (typeof url !== "string" || url.length === 0) return { kind: "none" };
  if (url.startsWith("data:")) {
    const decoded = decodeImageDataUri(url, UPSCALE_RESULT_MAX_BYTES);
    return decoded ? { kind: "data", image: decoded } : { kind: "none" };
  }
  return { kind: "link", url };
}

/** fal's own error sentence from a refused call's body, cleaned; null when there is none. */
export function falErrorDetail(bodyText: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return null;
  }
  const detail = (parsed as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return safeProviderMessage(detail);
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: unknown } | undefined;
    return safeProviderMessage(first?.msg);
  }
  return safeProviderMessage((parsed as { message?: unknown } | null)?.message);
}

/**
 * The link as a URL when it may be fetched, else null: https only, a host on the list
 * exactly (no look-alike, no trailing dot), no user name or password, no port.
 */
export function allowedFalMediaUrl(raw: string): URL | null {
  if (typeof raw !== "string" || raw.length > 2048 || /[\s\\]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
  // The host as it was written must be the listed name, so "fal.media." or an IDN look-alike is refused.
  const written = /^https:\/\/([^/?#]+)/i.exec(raw)?.[1];
  if (!written || written.toLowerCase() !== url.hostname) return null;
  return (FAL_MEDIA_HOSTS as readonly string[]).includes(url.hostname) ? url : null;
}

/** A host name as it may be shown to the admin; never a path or a query. */
export function shownHost(raw: string): string {
  try {
    const host = new URL(raw).hostname;
    return /^[a-z0-9.-]{1,80}$/i.test(host) ? host : "an unreadable host";
  } catch {
    return "an unreadable address";
  }
}

export type FetchedImage =
  | { ok: true; image: DecodedImage }
  | { ok: false; why: "redirect" | "status" | "type" | "too-large" | "unreadable" | "network" | "deadline" };

interface FetchLike {
  (url: string, init: { method: "GET"; redirect: "manual"; cache: "no-store"; credentials: "omit"; signal: AbortSignal }): Promise<{
    status: number;
    headers: { get(name: string): string | null };
    body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<unknown> } } | null;
  }>;
}

/**
 * Reads an image from an address that `allowedFalMediaUrl` passed. No redirect is followed,
 * nothing of ours is sent (no cookie, no key), the type must be a JPEG or PNG, and reading
 * stops at `maxBytes`.
 */
export async function fetchAllowedImage(url: URL, options: { fetchFn: FetchLike; maxBytes: number; msLeft: number }): Promise<FetchedImage> {
  if (options.msLeft <= 0) return { ok: false, why: "deadline" };
  const signal = AbortSignal.timeout(Math.max(1, options.msLeft));
  try {
    const response = await options.fetchFn(url.href, { method: "GET", redirect: "manual", cache: "no-store", credentials: "omit", signal });
    const release = () => response.body?.getReader().cancel().catch(() => undefined);
    if (response.status >= 300 && response.status < 400) {
      await release();
      return { ok: false, why: "redirect" };
    }
    if (response.status !== 200) {
      await release();
      return { ok: false, why: "status" };
    }
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "image/jpeg" && type !== "image/png") {
      await release();
      return { ok: false, why: "type" };
    }
    const declared = Number.parseInt(response.headers.get("content-length") ?? "", 10);
    if (Number.isFinite(declared) && declared > options.maxBytes) {
      await release();
      return { ok: false, why: "too-large" };
    }
    const reader = response.body?.getReader();
    if (!reader) return { ok: false, why: "unreadable" };
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > options.maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, why: "too-large" };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.byteLength;
    }
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    // The bytes must be what the type says they are.
    if (type === "image/jpeg" ? !jpeg : !png) return { ok: false, why: "unreadable" };
    return { ok: true, image: { bytes, mimeType: type } };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return { ok: false, why: timedOut || signal.aborted ? "deadline" : "network" };
  }
}

/** How the call to fal went. `reached` is the line that matters for counting. */
export type FalUpscaleOutcome =
  | { reached: false; why: "network" | "refused"; statusClass: string | null; detail: string | null }
  | { reached: true; answer: unknown; problem: null | "deadline" | "unexpected" | "answer-too-large" };

export interface UpscaleSource {
  kind: UpscaleSourceKind;
  id: string;
  requestId: string | null;
  runId: string;
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export type StartUpscale = { ok: true; upscaleId: string; usedToday: number } | { ok: false; reason: "limit" | "unavailable" };

export interface UpscaleDeps {
  /** True when FAL_KEY is one that could work. Never the key. */
  falKeyUsable: boolean;
  /** True when migration 0016 is applied. */
  available(): Promise<boolean>;
  begin(adminId: string): boolean;
  end(adminId: string): void;
  allowNow(adminId: string): Promise<boolean>;
  loadDailyAi(): Promise<number>;
  /** A generated image this admin may read: a live concept of that request, or his own temporary image. */
  findSource(kind: UpscaleSourceKind, id: string, adminId: string, requestId: string | null): Promise<UpscaleSource | null>;
  /** The request's id, tier and status only. */
  findRequest(requestId: string): Promise<{ id: string; tier: string; status: string } | null>;
  readFile(objectKey: string): Promise<Uint8Array | null>;
  /** Writes the upscale down before anything is made; an AI one only while under the day's limit. */
  start(input: {
    adminId: string;
    day: string;
    mode: UpscaleMode;
    sourceKind: UpscaleSourceKind;
    sourceId: string;
    requestId: string | null;
    sourceWidth: number;
    sourceHeight: number;
    model: string | null;
    cap: number | null;
  }): Promise<StartUpscale>;
  /** Takes it back: nothing was made and, for an AI one, fal did not accept the call. */
  cancel(upscaleId: string): Promise<void>;
  finish(upscaleId: string, result: { resultKind: UpscaleSourceKind; resultId: string; resultWidth: number; resultHeight: number }): Promise<void>;
  /** Plain resampling to exactly this size and one JPEG encode, on this server; null when it fails. */
  enlarge(bytes: Uint8Array, width: number, height: number, quality: number): Promise<Uint8Array | null>;
  /** The one call to fal. It must answer by `deadlineAt` (milliseconds since 1970). Never throws. */
  callFal(body: { image_url: string; scale: number }, deadlineAt: number): Promise<FalUpscaleOutcome>;
  /** Reads a result from an address that passed `allowedFalMediaUrl`. */
  fetchResult(url: URL, msLeft: number): Promise<FetchedImage>;
  encodeJpeg: EncodeJpegOnce;
  storeImage(kind: UpscaleSourceKind, image: PreparedImage): Promise<string | null>;
  saveConcept(input: { requestId: string; runId: string; objectKey: string; mimeType: string; width: number; height: number; sizeBytes: number }): Promise<string | null>;
  saveTempImage(input: { adminId: string; runId: string; objectKey: string; mimeType: string; width: number; height: number; sizeBytes: number }): Promise<string | null>;
  removeFile(objectKey: string): Promise<void>;
  addEvent(requestId: string, detail: Record<string, unknown>): Promise<void>;
  now(): Date;
}

export type UpscaleRefusal = {
  ok: false;
  status: 400 | 404 | 409 | 429 | 500 | 502 | 503 | 504;
  code:
    | "bad-input"
    | "migration"
    | "not-configured"
    | "busy"
    | "too-fast"
    | "not-found"
    | "closed"
    | "not-eligible"
    | "limit"
    | "failed"
    | "counted-nothing";
  message: string;
  /** True when an AI upscale was counted although nothing came of it. */
  counted: boolean;
  aiLeft?: number;
};

export type UpscaleSuccess = {
  ok: true;
  mode: UpscaleMode;
  /** Where the browser reads the result from: never the picture itself. */
  image: { kind: UpscaleSourceKind; id: string; mimeType: string; width: number; height: number; sizeBytes: number };
  ppiBefore: number;
  ppiAfter: number;
  counted: boolean;
  aiLeft: number | null;
  dailyAi: number;
  notes: string[];
};

export type UpscaleResult = UpscaleRefusal | UpscaleSuccess;

function refuse(status: UpscaleRefusal["status"], code: UpscaleRefusal["code"], message: string, counted = false, aiLeft?: number): UpscaleRefusal {
  return { ok: false, status, code, message, counted, ...(aiLeft === undefined ? {} : { aiLeft }) };
}

export function aiLimitReachedText(cap: number): string {
  return cap === 0
    ? "AI upscaling is switched off: its daily limit is set to 0 in Custom Orders, Settings. “Enlarge 2x (free)” still works."
    : `Today's limit of ${cap} AI upscale${cap === 1 ? "" : "s"} is used. It starts again at midnight, Central time. “Enlarge 2x (free)” still works.`;
}

/** What is written in a Custom request's history for an AI upscale. Sizes and names only. */
export function upscaleEventDetail(source: UpscaleSource, result: { width: number; height: number }): Record<string, unknown> {
  return {
    service: UPSCALE_SERVICE_LABEL,
    model: UPSCALE_MODEL,
    factor: UPSCALE_FACTOR,
    sourceWidth: source.width,
    sourceHeight: source.height,
    resultWidth: result.width,
    resultHeight: result.height,
  };
}

async function within<T>(work: Promise<T>, ms: number, late: () => T): Promise<T> {
  if (ms <= 0) return late();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(late()), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const twice = (source: { width: number; height: number }, size: { width: number; height: number } | null): boolean =>
  size !== null && Math.abs(size.width - source.width * UPSCALE_FACTOR) <= 1 && Math.abs(size.height - source.height * UPSCALE_FACTOR) <= 1;

export async function upscaleBackground(deps: UpscaleDeps, admin: { id: string }, raw: unknown): Promise<UpscaleResult> {
  const fields = parseUpscaleRequest(raw);
  if (!fields) {
    return refuse(400, "bad-input", "Only a generated background's id, a mode and the piece size can be sent. Pictures and addresses are not accepted.");
  }
  if (!(await deps.available())) return refuse(503, "migration", UPSCALE_MIGRATION_TEXT);
  if (fields.mode === "ai" && !deps.falKeyUsable) return refuse(503, "not-configured", UPSCALE_NO_KEY_TEXT);
  if (!deps.begin(admin.id)) return refuse(409, "busy", "An upscale is already running. Wait for it to finish. Nothing was counted.");
  try {
    if (!(await deps.allowNow(admin.id))) return refuse(429, "too-fast", "Too many presses in a minute. Wait a moment and try again. Nothing was counted.");
    const startedAt = deps.now().getTime();
    const left = (by: number) => startedAt + by - deps.now().getTime();

    const notFound = () => refuse(404, "not-found", "That background could not be found. It may have been discarded or replaced by a newer set. Nothing was counted.");
    const source = await deps.findSource(fields.source, fields.id, admin.id, fields.requestId);
    if (!source || source.kind !== fields.source) return notFound();
    if (source.kind === "concept") {
      // A concept is only ever upscaled inside its own open Custom request.
      if (!source.requestId || source.requestId !== fields.requestId) return notFound();
      const request = await deps.findRequest(source.requestId);
      if (!request || request.tier !== "CUSTOM") return notFound();
      if (isClosedStatus(request.status as DesignRequestStatus)) {
        return refuse(409, "closed", "This request is closed, so nothing is made or kept for it. Nothing was counted.");
      }
    } else if (source.requestId !== null) {
      return notFound();
    }
    if (source.mimeType !== "image/jpeg" && source.mimeType !== "image/png") {
      return refuse(409, "not-eligible", "This older concept is stored in a format that is not upscaled. Generate a new background and upscale that one. Nothing was counted.");
    }
    if (source.sizeBytes > UPSCALE_SOURCE_MAX_BYTES) {
      return refuse(409, "not-eligible", "This image is too large a file to upscale. Nothing was counted.");
    }

    const bytes = await deps.readFile(source.objectKey);
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > UPSCALE_SOURCE_MAX_BYTES) {
      return refuse(404, "not-found", "That background's file could not be read. Nothing was counted.");
    }
    // The file's own header decides the size, not the row.
    const real = imagePixelSize(bytes);
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    if (!real || (source.mimeType === "image/jpeg" ? !jpeg : !png)) {
      return refuse(409, "not-eligible", "That background's file is not a readable JPEG or PNG. Nothing was counted.");
    }
    const check = checkUpscale(real.width, real.height, fields.filmWmm, fields.filmHmm);
    if (!check.ok) return refuse(409, "not-eligible", `${check.message} Nothing was counted.`);

    const dailyAi = await deps.loadDailyAi();
    const started = await deps.start({
      adminId: admin.id,
      day: chicagoDay(deps.now()),
      mode: fields.mode,
      sourceKind: source.kind,
      sourceId: source.id,
      requestId: source.requestId,
      sourceWidth: real.width,
      sourceHeight: real.height,
      model: fields.mode === "ai" ? UPSCALE_MODEL : null,
      cap: fields.mode === "ai" ? dailyAi : null,
    });
    if (!started.ok) {
      return started.reason === "limit"
        ? refuse(429, "limit", aiLimitReachedText(dailyAi), false, 0)
        : refuse(503, "migration", UPSCALE_MIGRATION_TEXT);
    }
    const ai = fields.mode === "ai";
    const aiLeftNow = ai ? Math.max(0, dailyAi - started.usedToday) : null;
    let counted = false;
    /** Nothing came of it: an AI upscale fal accepted stays counted, anything else is taken back. */
    const nothing = async (status: UpscaleRefusal["status"], message: string): Promise<UpscaleRefusal> => {
      if (!counted) await deps.cancel(started.upscaleId);
      return counted
        ? refuse(status, "counted-nothing", `${message} The upscale was counted, because fal accepted it.`, true, aiLeftNow ?? undefined)
        : refuse(status, "failed", `${message} Nothing was counted.`, false);
    };

    let prepared: PreparedImage;
    if (!ai) {
      const enlarged = await within(
        deps.enlarge(bytes, check.width, check.height, STORED_JPEG_QUALITY).catch(() => null),
        left(UPSCALE_TIME_MS.encodeBy),
        () => null
      );
      if (!enlarged) return nothing(500, "The image could not be enlarged on this server.");
      const size = imagePixelSize(enlarged);
      if (!twice(real, size) || enlarged[0] !== 0xff || enlarged[1] !== 0xd8) return nothing(500, "The image could not be enlarged on this server.");
      if (enlarged.byteLength > STORED_IMAGE_MAX_BYTES) {
        return nothing(409, "Twice the size, this image is too large a file to show (over 4 MB). Use it as it is, or generate at a smaller size.");
      }
      prepared = { bytes: enlarged, mimeType: "image/jpeg", width: size!.width, height: size!.height, reencoded: true };
    } else {
      const outcome = await deps.callFal(falUpscaleBody(imageDataUri(bytes, source.mimeType)), startedAt + UPSCALE_TIME_MS.service);
      if (!outcome.reached) {
        const detail = providerDetail(outcome.statusClass, null, outcome.detail);
        return nothing(
          502,
          outcome.why === "network"
            ? "fal could not be reached."
            : `fal refused the upscale${detail ? ` (${detail})` : ""}. If it says the image address is not accepted, tell the developer: sending the image inline is not confirmed for this model.`
        );
      }
      // fal accepted the call: it has probably charged, whatever comes of the answer.
      counted = true;
      if (outcome.problem === "deadline") return nothing(504, "fal took too long and was stopped at the time limit.");
      if (outcome.problem !== null) return nothing(502, outcome.problem === "answer-too-large" ? "fal's answer was larger than this site accepts." : "fal's answer was not in the expected form.");
      const answered = readFalUpscaleAnswer(outcome.answer);
      let image: DecodedImage;
      if (answered.kind === "data") {
        image = answered.image;
      } else if (answered.kind === "link") {
        const url = allowedFalMediaUrl(answered.url);
        if (!url) {
          return nothing(502, `fal returned a link on a host that is not on this site's list of fal's media hosts (${shownHost(answered.url)}). It was not fetched. Tell the developer the host name.`);
        }
        const fetched = await deps.fetchResult(url, left(UPSCALE_TIME_MS.fetchBy));
        if (!fetched.ok) {
          const why: Record<Exclude<FetchedImage, { ok: true }>["why"], string> = {
            redirect: "the link redirected elsewhere, which is not followed",
            status: "the link did not answer with the file",
            type: "the file was not a JPEG or PNG",
            "too-large": "the file was larger than this site reads",
            unreadable: "the file could not be read as an image",
            network: "the connection failed",
            deadline: "it took too long",
          };
          return nothing(502, `The upscaled image could not be read from fal: ${why[fetched.why]}.`);
        }
        image = fetched.image;
      } else {
        return nothing(502, "fal answered without an image.");
      }
      const size = imagePixelSize(image.bytes);
      if (!twice(real, size)) {
        return nothing(502, `fal's image is not twice the size of the source (${size ? `${size.width} × ${size.height}` : "unreadable"} px), so it was not kept.`);
      }
      const ready = await prepareForStore(image, { encode: deps.encodeJpeg, msLeft: left(UPSCALE_TIME_MS.encodeBy) });
      if (!ready.ok) {
        return nothing(
          ready.why === "too-large" ? 409 : 502,
          ready.why === "too-large"
            ? "The upscaled image is too large a file to show (over 4 MB after one JPEG encode)."
            : ready.why === "no-time"
              ? "There was no time left to re-write the upscaled image for storage."
              : "The upscaled image could not be re-written for storage."
        );
      }
      prepared = ready.image;
    }

    // Stored beside its source, in the same kind of place, never over it.
    if (left(UPSCALE_TIME_MS.storeEndBy) <= 0) return nothing(504, "There was no time left to store the result.");
    const storing = deps.storeImage(source.kind, prepared).catch(() => null);
    const objectKey = await within(storing, left(UPSCALE_TIME_MS.storeEndBy), () => null);
    if (!objectKey) {
      // Given up on: if the write still lands, its file is removed, so none is left without a row.
      void storing.then((late) => (late ? deps.removeFile(late).catch(() => undefined) : undefined));
      return nothing(502, "The result could not be stored, so it cannot be shown.");
    }
    const stored = { objectKey, mimeType: prepared.mimeType, width: prepared.width, height: prepared.height, sizeBytes: prepared.bytes.byteLength };
    const resultId =
      source.kind === "concept"
        ? await deps.saveConcept({ ...stored, requestId: source.requestId!, runId: source.runId }).catch(() => null)
        : await deps.saveTempImage({ ...stored, adminId: admin.id, runId: source.runId }).catch(() => null);
    if (!resultId) {
      // No row, so no way to read it: the file must not be left behind.
      await deps.removeFile(objectKey).catch(() => undefined);
      return nothing(502, "The result could not be recorded, so it cannot be shown.");
    }
    await deps.finish(started.upscaleId, { resultKind: source.kind, resultId, resultWidth: prepared.width, resultHeight: prepared.height }).catch(() => undefined);
    if (ai && source.kind === "concept" && source.requestId) {
      await deps.addEvent(source.requestId, upscaleEventDetail({ ...source, width: real.width, height: real.height }, prepared)).catch(() => undefined);
    }
    return {
      ok: true,
      mode: fields.mode,
      image: { kind: source.kind, id: resultId, mimeType: prepared.mimeType, width: prepared.width, height: prepared.height, sizeBytes: prepared.bytes.byteLength },
      ppiBefore: check.ppiBefore,
      ppiAfter: backgroundPpi(prepared.width, prepared.height, fields.filmWmm, fields.filmHmm),
      counted: ai,
      aiLeft: aiLeftNow,
      dailyAi,
      notes: [
        ai ? `Upscaled by ${UPSCALE_SERVICE_LABEL} (${UPSCALE_MODEL}). Counted against today's AI upscales.` : "Enlarged on this server by plain resampling. Nothing was sent anywhere and nothing was counted. It adds pixels, not detail.",
        ai && prepared.reencoded ? "fal's file was over 4 MB, so it was re-written once as a JPEG at the same pixel size." : "",
      ].filter(Boolean),
    };
  } finally {
    deps.end(admin.id);
  }
}

