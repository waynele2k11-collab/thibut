/**
 * What one call to the image service came to. Pure types and sentences.
 *
 * The line that matters for money: `reached` is true once the service accepted the call
 * (it answered 200, or the answer was cut off by our time limit, in which case it may have
 * charged). Such a run is counted against the daily limit whatever could be used from it. It
 * is false only when the call never got there or was refused with another status.
 */
import type { DecodedImage } from "./image-data";

export type BackgroundSetOutcome =
  | {
      reached: false;
      why: "no-key" | "network" | "refused";
      statusClass: string | null;
      /** The service's own error code and sentence, cleaned: never a key, never a whole body. */
      detail?: string | null;
    }
  | {
      reached: true;
      model: string;
      images: DecodedImage[];
      /** Held back by the service's safety check. */
      flagged: number;
      /** Larger than one image may be. */
      tooLarge: number;
      /** Returned as a link instead of the image itself. Links are never fetched. */
      links: number;
      unreadable: number;
      /** Set when the whole answer could not be used. */
      problem: null | "deadline" | "unexpected" | "answer-too-large";
      /**
       * For a service that is called once per image (Google): how the calls went. A call that
       * was accepted, or cut off by our time limit after it was sent, may have been charged.
       */
      callsAccepted?: number;
      callsTimedOut?: number;
      /** Calls that failed after they may have been sent (a dropped connection): may be charged. */
      callsUnsure?: number;
      /** Calls the service refused (another status); not charged as far as we can tell. */
      callsRefused?: number;
      /** Images that were never asked for because the time had run out. */
      notStarted?: number;
      /** Accepted calls whose answer held no image; the service may have declined the prompt. */
      noImage?: number;
      noImageStatus?: string | null;
      detail?: string | null;
    };

export const notReached = (
  why: "no-key" | "network" | "refused",
  statusClass: string | null = null,
  detail: string | null = null
): BackgroundSetOutcome => ({
  reached: false,
  why,
  statusClass,
  ...(detail ? { detail } : {}),
});

/** A service's error code, if it is one ("INVALID_ARGUMENT"); anything else is dropped. */
export function safeProviderCode(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z][A-Za-z0-9_.-]{1,48}$/.test(value) ? value : null;
}

/**
 * A service's error sentence as it may be shown to the admin: one line, bounded, and with
 * anything shaped like a key, a token or an address taken out.
 */
export function safeProviderMessage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[address]")
    // Long runs of letters and digits together: a key or a token, never a sentence.
    .replace(/[A-Za-z0-9_\-.~+/=]{32,}/g, (run) => (/\d/.test(run) && /[A-Za-z]/.test(run) ? "[removed]" : run))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)
    .trim();
  return cleaned || null;
}

/** "4xx, INVALID_ARGUMENT: the sentence" from the parts that are present. */
export function providerDetail(statusClass: string | null, code: string | null, message: string | null): string | null {
  const head = [statusClass, code].filter(Boolean).join(", ");
  const text = [head, message].filter(Boolean).join(": ");
  return text || null;
}

/** "4xx", "5xx": enough to tell a wrong key or size from an outage, and never the body. */
export function statusClass(status: number): string {
  return Number.isInteger(status) && status >= 100 && status <= 599 ? `${Math.floor(status / 100)}xx` : "other";
}

/** Why a counted run gave nothing, in one sentence. */
export function nothingUsableReason(outcome: Extract<BackgroundSetOutcome, { reached: true }>): string {
  if (outcome.problem === "deadline") return "the run took too long and was stopped at the time limit";
  if (outcome.problem === "answer-too-large") return "the answer was larger than this site accepts";
  if (outcome.problem === "unexpected") return "the answer was not in the expected form";
  if (outcome.links > 0) return "the provider returned links, not the images themselves; that is not supported";
  if ((outcome.callsUnsure ?? 0) > 0 && (outcome.callsAccepted ?? 0) === 0) {
    return "the calls ended without an answer after they were sent (the connection dropped, or the answer could not be read)";
  }
  if ((outcome.noImage ?? 0) > 0 && outcome.flagged + outcome.tooLarge + outcome.unreadable === 0) {
    return `the provider answered without an image${outcome.noImageStatus ? ` (it reported “${outcome.noImageStatus}”)` : ""}; it may have declined the prompt`;
  }
  if (outcome.flagged > 0 && outcome.tooLarge + outcome.unreadable === 0) return "the service's safety check held back every image";
  if (outcome.tooLarge > 0 && outcome.flagged + outcome.unreadable === 0) return "every image was larger than this site accepts";
  return "no image in the answer could be read";
}

/** What was left out of a run that did give images, one sentence each. */
export function droppedNotes(parts: {
  flagged: number;
  tooLarge: number;
  links: number;
  unreadable: number;
  overBudget: number;
  callsTimedOut?: number;
  callsUnsure?: number;
  callsRefused?: number;
  notStarted?: number;
  noImage?: number;
  noImageStatus?: string | null;
  detail?: string | null;
}): string[] {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  return [
    parts.flagged > 0 ? `${n(parts.flagged, "image was", "images were")} held back by the service's safety check.` : "",
    parts.tooLarge + parts.overBudget > 0
      ? `${n(parts.tooLarge + parts.overBudget, "image was", "images were")} left out for size. The run is counted in full.`
      : "",
    parts.links > 0 ? `${n(parts.links, "image came", "images came")} as a link, which is not supported, and was left out.` : "",
    parts.unreadable > 0 ? `${n(parts.unreadable, "image", "images")} could not be read.` : "",
    (parts.noImage ?? 0) > 0
      ? `${n(parts.noImage!, "call came", "calls came")} back without an image${parts.noImageStatus ? ` (the provider reported “${parts.noImageStatus}”)` : ""}; the provider may have declined the prompt, and may still have charged.`
      : "",
    (parts.callsTimedOut ?? 0) > 0
      ? `${n(parts.callsTimedOut!, "image was", "images were")} not finished at the time limit. A call that was already sent may still be charged.`
      : "",
    (parts.callsUnsure ?? 0) > 0
      ? `${n(parts.callsUnsure!, "call", "calls")} ended without an answer after being sent. It may still be charged.`
      : "",
    (parts.notStarted ?? 0) > 0 ? `${n(parts.notStarted!, "image was", "images were")} not started: the time had run out.` : "",
    (parts.callsRefused ?? 0) > 0
      ? `${n(parts.callsRefused!, "call was", "calls were")} refused by the provider${parts.detail ? ` (${parts.detail})` : ""}.`
      : "",
  ].filter(Boolean);
}
