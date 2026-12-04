/**
 * A set of text-free backgrounds from Google's image model (docs/ORDER_AUTOMATION_PLAN.md,
 * AU-3b). Pure: the call itself is passed in, so the rules here are tested without a network.
 *
 * Google makes one image per call, so a set is `count` calls, at most GOOGLE_CONCURRENCY at a
 * time, all inside the run's one time limit. What comes back in time is kept; the rest is
 * reported, never retried and never sent to another service.
 *
 * Counting: the run is "reached" (and so counted against the daily limit) when at least one
 * call was accepted (any answer under status 400, readable or not), was cut off by our time
 * limit after it was sent, or failed after it may have been sent, because each of those may
 * have been charged. It is given back only when every call was refused with a status of 400
 * or more, or could not be sent at all.
 *
 * What a call sends is `googleInteractionParams` and nothing else. An image is taken only
 * from the answer itself; an address in the answer is never fetched.
 */
import { decodeBase64Image, type DecodedImage } from "./image-data";
import {
  notReached,
  providerDetail,
  safeProviderCode,
  safeProviderMessage,
  statusClass,
  type BackgroundSetOutcome,
} from "./outcome";
import {
  GOOGLE_IMAGE_MODEL,
  googleInteractionParams,
  type GoogleAspect,
  type GoogleImageSize,
  type GoogleInteractionParams,
} from "./providers";

/** One image may be this large; the same as the largest file private storage takes. */
export const GOOGLE_IMAGE_MAX_BYTES = 8_000_000;
export const GOOGLE_CONCURRENCY = 3;
/** A call is not started with less than this left of the run's time. */
export const GOOGLE_MIN_CALL_MS = 3_000;

/** Makes one call. Must reject (not hang) on failure; `timeoutMs` is all the time it has. */
export type GoogleCreate = (params: GoogleInteractionParams, options: { timeoutMs: number }) => Promise<unknown>;

type Obj = Record<string, unknown>;
const isObj = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);

export type GoogleAnswer =
  | { kind: "image"; image: DecodedImage }
  | { kind: "link" }
  | { kind: "too-large" }
  | { kind: "unreadable" }
  | { kind: "none"; status: string | null };

/** The last image the model put out: the SDK's `output_image`, or the same found in `steps`. */
function lastImageOf(answer: Obj): Obj | null {
  if (isObj(answer.output_image) && answer.output_image.type === "image") return answer.output_image;
  const steps = Array.isArray(answer.steps) ? answer.steps : [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (!isObj(step)) continue;
    if (step.type === "user_input") break;
    if (step.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (let j = step.content.length - 1; j >= 0; j -= 1) {
      const content = step.content[j];
      if (isObj(content) && content.type === "image") return content;
    }
  }
  return null;
}

/** Reads one answer. An image is used only when its bytes are in the answer and are a JPEG or PNG. */
export function readGoogleAnswer(answer: unknown, maxBytes: number = GOOGLE_IMAGE_MAX_BYTES): GoogleAnswer {
  if (!isObj(answer)) return { kind: "unreadable" };
  const image = lastImageOf(answer);
  if (!image) {
    const status = typeof answer.status === "string" && /^[a-z_]{1,32}$/.test(answer.status) ? answer.status : null;
    return { kind: "none", status };
  }
  if (typeof image.data === "string" && image.data.length > 0) {
    // The length is checked before any work on the string (line breaks add a little).
    if (image.data.length > Math.ceil(maxBytes / 3) * 4 + Math.ceil(maxBytes / 48) + 1024) return { kind: "too-large" };
    const decoded = decodeBase64Image(image.data.replace(/\s+/g, ""), maxBytes);
    return decoded.ok ? { kind: "image", image: decoded.image } : { kind: decoded.why };
  }
  // An address is never fetched: the image must be in the answer.
  if (typeof image.uri === "string" && image.uri.length > 0) return { kind: "link" };
  return { kind: "unreadable" };
}

export type GoogleFailure =
  /** The service answered with a status of 400 or more: not charged as far as we can tell. */
  | { kind: "refused"; statusClass: string; detail: string | null }
  /** The service answered under 400 but the answer could not be read: it may have charged. */
  | { kind: "accepted-unusable" }
  /** The name of the failure says the call was cut off by time. */
  | { kind: "timeout" }
  /** The connection could not be made, so nothing was sent. */
  | { kind: "not-sent" }
  /** It failed after it may have been sent (a dropped connection, an unreadable body). */
  | { kind: "unsure" };

/** Failures that happen before a request can leave: no address, no route, no connection, no trust. */
const NOT_SENT_CODE = /^(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|EADDRNOTAVAIL|UND_ERR_CONNECT_TIMEOUT|CERT_|ERR_TLS_|UNABLE_TO_|DEPTH_ZERO_|SELF_SIGNED_|ERR_INVALID_URL)/;

function failureCodes(error: unknown): string[] {
  const codes: string[] = [];
  let at: unknown = error;
  for (let depth = 0; depth < 5 && isObj(at); depth += 1) {
    if (typeof at.code === "string") codes.push(at.code);
    at = at.cause;
  }
  return codes;
}

/**
 * What a failed call was. A status of 400 or more means the service refused; a status under
 * 400 means it accepted and something on the way back went wrong; a failure to connect means
 * nothing was sent. Everything else may have been sent, and is counted. Only the status
 * class, the service's error code and its cleaned sentence are kept.
 */
export function classifyGoogleError(error: unknown): GoogleFailure {
  const e = (isObj(error) ? error : {}) as Obj;
  const status = typeof e.status === "number" ? e.status : typeof e.statusCode === "number" ? e.statusCode : null;
  if (status !== null && status >= 400) {
    const payload = isObj(e.error) ? (isObj(e.error.error) ? e.error.error : e.error) : {};
    const code = safeProviderCode(payload.status) ?? safeProviderCode(payload.code) ?? safeProviderCode(e.code);
    // The service's own sentence when it gave one. The SDK's summary line is not used: it can
    // hold the whole answer.
    const message = safeProviderMessage(payload.message);
    return { kind: "refused", statusClass: statusClass(status), detail: providerDetail(statusClass(status), code, message) };
  }
  if (status !== null) return { kind: "accepted-unusable" };
  // A hint only: the set's own clock decides a time-out (a bundler may rename error classes).
  if (typeof e.name === "string" && /timeout|abort/i.test(e.name)) return { kind: "timeout" };
  if (failureCodes(error).some((code) => NOT_SENT_CODE.test(code))) return { kind: "not-sent" };
  return { kind: "unsure" };
}

const TIMED_OUT = Symbol("timed-out");

export async function generateGoogleSet(
  input: { prompt: string; aspect: GoogleAspect; size: GoogleImageSize; count: number; deadlineAt: number; minCallMs?: number },
  create: GoogleCreate,
  now: () => number = () => Date.now()
): Promise<BackgroundSetOutcome> {
  const count = Math.max(1, Math.min(4, Math.floor(input.count)));
  const params = googleInteractionParams(input.prompt, input.aspect, input.size);
  const images: DecodedImage[] = [];
  const tally = { accepted: 0, timedOut: 0, unsure: 0, refused: 0, notSent: 0, notStarted: 0, tooLarge: 0, links: 0, unreadable: 0, noImage: 0 };
  let noImageStatus: string | null = null;
  let refusedDetail: string | null = null;
  let refusedClass: string | null = null;

  const one = async (): Promise<void> => {
    const left = input.deadlineAt - now();
    if (left < (input.minCallMs ?? GOOGLE_MIN_CALL_MS)) {
      tally.notStarted += 1;
      return;
    }
    const callEndsAt = now() + left;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let answer: unknown;
    try {
      const call = create(params, { timeoutMs: left });
      // The caller's own clock too, in case the call does not honour its time limit.
      const limit = new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), left);
      });
      void call.catch(() => undefined);
      answer = await Promise.race([call, limit]);
    } catch (error: unknown) {
      const failure = classifyGoogleError(error);
      if (failure.kind === "refused") {
        tally.refused += 1;
        refusedClass ??= failure.statusClass;
        refusedDetail ??= failure.detail;
      } else if (failure.kind === "accepted-unusable") {
        tally.accepted += 1;
        tally.unreadable += 1;
      } else if (failure.kind === "timeout" || now() >= callEndsAt) {
        // Our own clock decides: whatever the failure is called, the time was up.
        tally.timedOut += 1;
      } else if (failure.kind === "not-sent") {
        tally.notSent += 1;
      } else {
        tally.unsure += 1;
      }
      return;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (answer === TIMED_OUT) {
      tally.timedOut += 1;
      return;
    }
    tally.accepted += 1;
    const read = readGoogleAnswer(answer);
    if (read.kind === "image") images.push(read.image);
    else if (read.kind === "link") tally.links += 1;
    else if (read.kind === "too-large") tally.tooLarge += 1;
    else if (read.kind === "unreadable") tally.unreadable += 1;
    else {
      tally.noImage += 1;
      noImageStatus ??= read.status;
    }
  };

  // At most GOOGLE_CONCURRENCY calls at a time.
  let next = 0;
  const worker = async () => {
    while (next < count) {
      next += 1;
      await one();
    }
  };
  await Promise.all(Array.from({ length: Math.min(GOOGLE_CONCURRENCY, count) }, worker));

  if (tally.accepted === 0 && tally.timedOut === 0 && tally.unsure === 0) {
    // Nothing was accepted and nothing may have been sent: the run is given back.
    return tally.refused > 0 ? notReached("refused", refusedClass, refusedDetail) : notReached("network");
  }
  return {
    reached: true,
    model: GOOGLE_IMAGE_MODEL,
    images,
    flagged: 0,
    tooLarge: tally.tooLarge,
    links: tally.links,
    unreadable: tally.unreadable,
    problem: images.length === 0 && tally.accepted === 0 && tally.timedOut > 0 ? "deadline" : null,
    callsAccepted: tally.accepted,
    callsTimedOut: tally.timedOut,
    callsUnsure: tally.unsure,
    callsRefused: tally.refused,
    notStarted: tally.notStarted,
    noImage: tally.noImage,
    noImageStatus,
    detail: refusedDetail,
  };
}
