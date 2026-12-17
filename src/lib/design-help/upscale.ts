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
 *  - Nothing is paid for that would be thrown away: before the call to fal this server makes
 *    the plain enlargement itself and looks at its size as a file. Over what one stored image
 *    may be, the upscale is refused before anything is sent or counted.
 *  - An AI upscale is counted against its own daily limit unless fal refused it outright (a
 *    4xx answer) or was never reached. A server error, a time limit or a lost connection
 *    stays counted, because fal may have started the work.
 *  - The result is stored beside its source, never over it, at no more than the size one
 *    stored image may be. fal's own bytes are kept when they fit; otherwise one JPEG encode,
 *    and for a paid result only, one more at a lower fixed quality. Never a smaller picture.
 *  - A link in fal's answer is fetched only from a fixed list of fal's own media hosts (see
 *    `allowedFalMediaUrl`). This is the one place in design help where a returned link is
 *    followed; the background generator still never does.
 */
import { backgroundPpi } from "./background-request";
import { decodeImageDataUri, imagePixelSize, type DecodedImage } from "./image-data";
import { chicagoDay } from "./limits";
import { providerDetail, safeProviderMessage, statusClass } from "./outcome";
import {
  IMAGE_ENCODER_MAX_PIXELS,
  STORED_IMAGE_MAX_BYTES,
  STORED_JPEG_QUALITY,
  prepareForStore,
  type EncodeJpegOnce,
  type PreparedImage,
} from "./prepare";
import { isClosedStatus, type DesignRequestStatus } from "@/lib/custom-orders/status";

export const UPSCALE_FACTOR = 2;
/** fal's faithful upscaler: it enlarges what is there and is not asked to invent anything. */
export const UPSCALE_MODEL = "fal-ai/esrgan";
export const UPSCALE_SERVICE_LABEL = "fal";
/** As listed on fal's page for this model on 4 Dec 2026. A rate, not a price per image. */
export const UPSCALE_LISTED_RATE = "$0.00111 per compute second";
export const UPSCALE_RATE_TEXT = `fal bills this model by processing time: ${UPSCALE_LISTED_RATE}, as listed on 4 Dec 2026, to be checked on fal's pricing page.`;
export const UPSCALE_MAX_SIDE_PX = 8192;
/** The largest result, in pixels: what the encoder reads (one number, kept in prepare.ts). */
export const UPSCALE_MAX_PIXELS = IMAGE_ENCODER_MAX_PIXELS;
/** A paid result still over the cap after the usual encode is tried once more at this quality. */
export const UPSCALE_SECOND_QUALITY = 80;
/** At or above this many pixels per inch for the piece, there is nothing to gain. */
export const UPSCALE_ENOUGH_PPI = 300;
/** A source larger than this is not read or sent (it is the size one stored image may be). */
export const UPSCALE_SOURCE_MAX_BYTES = STORED_IMAGE_MAX_BYTES;
/** The most that is read of an upscaled image before it is re-written for storage. */
export const UPSCALE_RESULT_MAX_BYTES = 40_000_000;
export const UPSCALE_REQUEST_MAX_BYTES = 512;

/** Kept low until a real bill shows what one upscale costs. */
export const DEFAULT_DAILY_AI_UPSCALES = 5;
export const DAILY_AI_UPSCALES_MIN = 0;
export const DAILY_AI_UPSCALES_MAX = 100;

export const UPSCALE_MIGRATION_TEXT =
  "Upscaling needs database migration 0016 (design help upscale). Apply it, then try again. Nothing was sent or counted.";
export const UPSCALE_NO_KEY_TEXT =
  "AI upscaling is not set up: FAL_KEY is missing on this site. “Enlarge 2x (free)” works without it.";
export const UPSCALE_LIMIT_UNREADABLE_TEXT =
  "The daily limit on AI upscales could not be read, so no AI upscale is made. Try again in a moment. “Enlarge 2x (free)” still works. Nothing was sent or counted.";
export const UPSCALE_TOO_LARGE_TEXT =
  "The upscale is too large for this picture: at twice the size its file would be over 4 MB, which this site cannot store. Crop it or use a smaller piece size. Nothing was sent or counted.";
/** Said beside the AI button, before the press. */
export const UPSCALE_SIZE_NOTE =
  "A result too large to store (a file over 4 MB) cannot be kept. This site checks for that first, on its own server, and stops before anything is sent or counted.";

/** Where generated images are stored, by kind. A source's storage key must lie in its own folder. */
export const GENERATED_FOLDERS = { concept: "custom-request-concepts", temp: "design-help-temp" } as const;

/**
 * fal's media hosts, exactly. A link in fal's answer is fetched only when its host is one of
 * these, over https, with no user name, no port and no redirect. UNVERIFIED against a real
 * answer: if fal serves results from another host the upscale says so and names the host.
 */
export const FAL_MEDIA_HOSTS = ["fal.media", "v2.fal.media", "v3.fal.media", "v3b.fal.media"] as const;

/** Time limits of one upscale, counted from its start; the route may run for 60 seconds. */
export const UPSCALE_TIME_MS = {
  /** The size check before an AI upscale (the plain enlargement, made here) must be done by here. */
  preflightBy: 8_000,
  /** fal's answer must be in by here. */
  service: 38_000,
  /** Reading a linked result must be done by here. */
  fetchBy: 44_000,
  /** Enlarging here (free mode), or re-writing fal's result, must be done by here... */
  encodeBy: 50_000,
  /** ...and a write to storage still going here is given up... */
  storeEndBy: 54_000,
  /** ...then waited for until here, only so that a file landing late can be removed. */
  cleanUpBy: 57_000,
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
  if (w * h > UPSCALE_MAX_PIXELS) {
    return {
      ok: false,
      why: "too-big",
      ppiBefore,
      message: `Twice this image would be ${w} × ${h} px, about ${Math.round((w * h) / 1_000_000)} million pixels. The most this site can re-write is ${UPSCALE_MAX_PIXELS / 1_000_000} million.`,
    };
  }
  return { ok: true, ppiBefore, ppiAfter: backgroundPpi(w, h, filmWmm, filmHmm), width: w, height: h };
}

/** The image as a `data:` address, for the one request to fal. Never stored or logged. */
export function imageDataUri(bytes: Uint8Array, mimeType: "image/jpeg" | "image/png"): string {
  return `data:${mimeType};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")}`;
}

export interface FalUpscaleBody {
  image_url: string;
  scale: number;
  /** A JPEG back, not the model's default PNG: several times smaller for the same picture. */
  output_format: "jpeg";
}

/**
 * Everything that is sent to fal for an upscale: the image itself, the factor, and the wish
 * for a JPEG back. `output_format` is in the model's input as the fal client on disk
 * describes it; UNVERIFIED against a real call.
 */
export function falUpscaleBody(dataUri: string): FalUpscaleBody {
  return { image_url: dataUri, scale: UPSCALE_FACTOR, output_format: "jpeg" };
}

/**
 * True when a stored image's key lies in the folder generated images of its kind are written
 * to (image-store.server.ts): the private store's address or the local private one, one file
 * directly inside that folder. Anything else is not read as a source.
 */
export function keyInGeneratedFolder(objectKey: unknown, kind: UpscaleSourceKind): boolean {
  if (typeof objectKey !== "string" || objectKey.length === 0 || objectKey.length > 1024) return false;
  if (/[\s\\%\u0000-\u001f]|\.\./.test(objectKey)) return false;
  const folder = GENERATED_FOLDERS[kind];
  const fileIn = (path: string) => path.startsWith(`${folder}/`) && /^[A-Za-z0-9._-]{1,200}$/.test(path.slice(folder.length + 1));
  const local = "local-private://";
  if (objectKey.startsWith(local)) return fileIn(objectKey.slice(local.length));
  let url: URL;
  try {
    url = new URL(objectKey);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") return false;
  return url.pathname.startsWith("/") && fileIn(url.pathname.slice(1));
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
  if (typeof raw !== "string" || raw.length > 2048 || /[\s\\\u0000-\u001f\u007f]/.test(raw)) return null;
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

/**
 * How the call to fal went. `reached` is the line that matters for counting: false only when
 * fal refused outright (a 4xx answer), was never connected to, or was not called at all.
 * Everything else is `reached`, because fal may have started the work.
 */
export type FalUpscaleOutcome =
  | { reached: false; why: "network" | "refused" | "no-time"; statusClass: string | null; detail: string | null }
  | {
      reached: true;
      answer: unknown;
      problem: null | "deadline" | "unexpected" | "answer-too-large" | "server-error" | "connection-lost";
      statusClass?: string | null;
      detail?: string | null;
    };

/** Failures that mean no connection was ever made, so fal cannot have started anything. */
const NEVER_CONNECTED = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

function neverConnected(error: unknown): boolean {
  const code = (error as { cause?: { code?: unknown }; code?: unknown } | null)?.cause?.code ?? (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && NEVER_CONNECTED.has(code);
}

interface FalAnswer {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<unknown> } } | null;
}

export interface FalFetch {
  (
    url: string,
    init: { method: "POST"; headers: Record<string, string>; body: string; redirect: "error"; cache: "no-store"; signal: AbortSignal }
  ): Promise<FalAnswer>;
}

/** Reads at most `max` bytes of an answer as text; null when it is longer or unreadable. */
async function readAnswerCapped(response: FalAnswer, max: number): Promise<string | null> {
  const declared = Number.parseInt(response.headers.get("content-length") ?? "", 10);
  const reader = response.body?.getReader();
  if (!reader) return null;
  if (Number.isFinite(declared) && declared > max) {
    await reader.cancel().catch(() => undefined);
    return null;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  let part = await reader.read();
  while (!part.done) {
    if (part.value) {
      total += part.value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(part.value);
    }
    part = await reader.read();
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * The one call to fal's upscaler, and what its answer means for counting. The body is exactly
 * what `falUpscaleBody` built. The key goes in a header and is never logged; fal's own error
 * sentence is cleaned before it is passed on; no redirect is followed. Never throws.
 *
 *  - Not called (no time left), never connected, or refused with a 4xx: not reached.
 *  - A 5xx or any other answer that is not a success, the time limit, a connection lost after
 *    the request went out: reached, because fal may have started (and may charge).
 */
export async function sendToFal(options: {
  fetchFn: FalFetch;
  key: string;
  body: FalUpscaleBody;
  deadlineAt: number;
  nowMs: number;
  log?: (line: string) => void;
}): Promise<FalUpscaleOutcome> {
  const remaining = options.deadlineAt - options.nowMs;
  // The time for the call had already passed: nothing was sent.
  if (remaining <= 0) return { reached: false, why: "no-time", statusClass: null, detail: null };
  const signal = AbortSignal.timeout(Math.max(1, remaining));
  let response: FalAnswer;
  try {
    response = await options.fetchFn(`https://fal.run/${UPSCALE_MODEL}`, {
      method: "POST",
      headers: { Authorization: `Key ${options.key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(options.body),
      redirect: "error",
      cache: "no-store",
      signal,
    });
  } catch (error: unknown) {
    const timedOut = signal.aborted || (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"));
    if (timedOut) {
      options.log?.("no answer, time limit");
      return { reached: true, answer: null, problem: "deadline" };
    }
    if (neverConnected(error)) {
      options.log?.("no connection");
      return { reached: false, why: "network", statusClass: null, detail: null };
    }
    // The request may have gone out before the connection broke: fal may be working.
    options.log?.("connection lost");
    return { reached: true, answer: null, problem: "connection-lost" };
  }
  if (!response.ok) {
    const klass = statusClass(response.status);
    options.log?.(`not accepted, ${klass}`);
    const text = await readAnswerCapped(response, 4_000).catch(() => null);
    const detail = text ? falErrorDetail(text) : null;
    // Only a 4xx is a plain refusal: fal says it will not do this, so nothing was started.
    if (response.status >= 400 && response.status <= 499) return { reached: false, why: "refused", statusClass: klass, detail };
    return { reached: true, answer: null, problem: "server-error", statusClass: klass, detail };
  }
  try {
    // A data address holds the image as base64 (four characters for three bytes), plus a little JSON.
    const text = await readAnswerCapped(response, Math.ceil(UPSCALE_RESULT_MAX_BYTES / 3) * 4 + 4_096);
    if (text === null) return { reached: true, answer: null, problem: "answer-too-large" };
    return { reached: true, answer: JSON.parse(text) as unknown, problem: null };
  } catch {
    return { reached: true, answer: null, problem: signal.aborted ? "deadline" : "unexpected" };
  }
}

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
  /** The daily limit on AI upscales (0 means off); null when it could not be read. */
  loadDailyAi(): Promise<number | null>;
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
  callFal(body: FalUpscaleBody, deadlineAt: number): Promise<FalUpscaleOutcome>;
  /** Reads a result from an address that passed `allowedFalMediaUrl`. */
  fetchResult(url: URL, msLeft: number): Promise<FetchedImage>;
  encodeJpeg: EncodeJpegOnce;
  storeImage(kind: UpscaleSourceKind, image: PreparedImage): Promise<string | null>;
  saveConcept(input: { requestId: string; runId: string; objectKey: string; mimeType: string; width: number; height: number; sizeBytes: number }): Promise<string | null>;
  saveTempImage(input: { adminId: string; runId: string; objectKey: string; mimeType: string; width: number; height: number; sizeBytes: number }): Promise<string | null>;
  /** Deletes a stored file; one that will not go is written down for "Delete expired files" to try again. */
  removeFile(objectKey: string): Promise<void>;
  /** Runs clean-up after the answer was sent, kept alive by the host where it can be. */
  afterAnswer(work: () => Promise<void>): void;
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
    | "too-large"
    | "limit"
    | "limit-unreadable"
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
  /** Null only for a free enlargement made while the limit could not be read. */
  dailyAi: number | null;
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

    // The row's key must point into the folder generated images of this kind are written to.
    if (!keyInGeneratedFolder(source.objectKey, source.kind)) {
      return refuse(404, "not-found", "That background is not stored where generated backgrounds are kept, so it was not read. Nothing was counted.");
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

    const ai = fields.mode === "ai";
    const dailyAi = await deps.loadDailyAi();
    // An AI upscale is never made against a limit that could not be read.
    if (ai && dailyAi === null) return refuse(503, "limit-unreadable", UPSCALE_LIMIT_UNREADABLE_TEXT);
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
      cap: ai ? dailyAi : null,
    });
    if (!started.ok) {
      return started.reason === "limit"
        ? refuse(429, "limit", aiLimitReachedText(dailyAi ?? 0), false, 0)
        : refuse(503, "migration", UPSCALE_MIGRATION_TEXT);
    }
    const aiLeftNow = ai && dailyAi !== null ? Math.max(0, dailyAi - started.usedToday) : null;
    let counted = false;
    /** Nothing came of it: an AI upscale fal accepted stays counted, anything else is taken back. */
    const nothing = async (status: UpscaleRefusal["status"], message: string): Promise<UpscaleRefusal> => {
      if (!counted) await deps.cancel(started.upscaleId);
      return counted
        ? refuse(status, "counted-nothing", `${message} The upscale was counted, because fal may have started the work.`, true, aiLeftNow ?? undefined)
        : refuse(status, "failed", `${message} Nothing was counted.`, false);
    };

    // The plain enlargement, made here once. In the free mode it is the result. Before an AI
    // upscale it is the size check: its file at the stored quality stands for what fal's
    // result will weigh, so a result that could not be kept is never paid for.
    const enlarged = await within(
      deps.enlarge(bytes, check.width, check.height, STORED_JPEG_QUALITY).catch(() => null),
      left(ai ? UPSCALE_TIME_MS.preflightBy : UPSCALE_TIME_MS.encodeBy),
      () => null
    );
    const enlargedSize = enlarged ? imagePixelSize(enlarged) : null;
    const enlargedOk = enlarged !== null && twice(real, enlargedSize) && enlarged[0] === 0xff && enlarged[1] === 0xd8;

    let prepared: PreparedImage;
    let secondPass = false;
    if (!ai) {
      if (!enlarged || !enlargedOk) return nothing(500, "The image could not be enlarged on this server.");
      if (enlarged.byteLength > STORED_IMAGE_MAX_BYTES) {
        return nothing(409, "Twice the size, this image is too large a file to show (over 4 MB). Use it as it is, or generate at a smaller size.");
      }
      prepared = { bytes: enlarged, mimeType: "image/jpeg", width: enlargedSize!.width, height: enlargedSize!.height, reencoded: true };
    } else {
      if (!enlarged || !enlargedOk) {
        await deps.cancel(started.upscaleId);
        return refuse(500, "failed", "The size of the result could not be checked on this server, so nothing was sent to fal. “Enlarge 2x (free)” would fail the same way; tell the developer. Nothing was sent or counted.");
      }
      if (enlarged.byteLength > STORED_IMAGE_MAX_BYTES) {
        await deps.cancel(started.upscaleId);
        return refuse(409, "too-large", UPSCALE_TOO_LARGE_TEXT);
      }
      const outcome = await deps.callFal(falUpscaleBody(imageDataUri(bytes, source.mimeType)), startedAt + UPSCALE_TIME_MS.service);
      if (!outcome.reached) {
        const detail = providerDetail(outcome.statusClass, null, outcome.detail);
        return nothing(
          outcome.why === "no-time" ? 504 : 502,
          outcome.why === "no-time"
            ? "There was no time left to call fal, so nothing was sent."
            : outcome.why === "network"
              ? "fal could not be reached."
              : `fal refused the upscale${detail ? ` (${detail})` : ""}. If it says the image address is not accepted, tell the developer: sending the image inline is not confirmed for this model.`
        );
      }
      // fal was reached and did not refuse outright: it may have started, and may charge.
      counted = true;
      if (outcome.problem === "deadline") return nothing(504, "fal took too long and was stopped at the time limit.");
      if (outcome.problem === "server-error") {
        const detail = providerDetail(outcome.statusClass ?? null, null, outcome.detail ?? null);
        return nothing(502, `fal answered with an error of its own${detail ? ` (${detail})` : ""}, not a refusal.`);
      }
      if (outcome.problem === "connection-lost") return nothing(502, "The connection to fal was lost after the image was sent.");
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
      let ready = await prepareForStore(image, { encode: deps.encodeJpeg, msLeft: left(UPSCALE_TIME_MS.encodeBy) });
      if (!ready.ok && ready.why === "too-large") {
        // Paid work is in hand: one more encode at a lower fixed quality, the same pixel size. No third.
        secondPass = true;
        ready = await prepareForStore(image, { encode: deps.encodeJpeg, msLeft: left(UPSCALE_TIME_MS.encodeBy), quality: UPSCALE_SECOND_QUALITY });
      }
      if (!ready.ok) {
        return nothing(
          ready.why === "too-large" ? 409 : 502,
          ready.why === "too-large"
            ? `The upscaled image is still a file over 4 MB after two JPEG encodes (quality ${STORED_JPEG_QUALITY}, then ${UPSCALE_SECOND_QUALITY}), so it could not be kept.`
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
    const objectKey = await within<string | null | undefined>(storing, left(UPSCALE_TIME_MS.storeEndBy), () => undefined);
    if (!objectKey) {
      if (objectKey === undefined) {
        // Given up on while still going. A file that lands late has no row, so it must go:
        // waited for a little longer and removed here; if it is later still, removed after the
        // answer. A removal that fails is written down by `removeFile` and tried again by
        // "Delete expired files".
        const late = await within<string | null | undefined>(storing, left(UPSCALE_TIME_MS.cleanUpBy), () => undefined);
        if (late) await deps.removeFile(late).catch(() => undefined);
        else if (late === undefined) {
          deps.afterAnswer(async () => {
            const landed = await storing;
            if (landed) await deps.removeFile(landed).catch(() => undefined);
          });
        }
        return nothing(504, "Storing the result took too long and was given up, so it cannot be shown.");
      }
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
        ai && prepared.reencoded && !secondPass ? "fal's file was over 4 MB, so it was re-written once as a JPEG at the same pixel size." : "",
        ai && secondPass ? `fal's file was still over 4 MB at quality ${STORED_JPEG_QUALITY}, so it was re-written at quality ${UPSCALE_SECOND_QUALITY}, the same pixel size.` : "",
      ].filter(Boolean),
    };
  } finally {
    deps.end(admin.id);
  }
}

