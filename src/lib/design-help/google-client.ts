/**
 * How this site calls Google's image model through the installed SDK (@google/genai, the
 * Interactions API). Pure: the SDK client is passed in, so a test can stand in for it and see
 * exactly what is handed to it.
 */
import type { GoogleCreate } from "./google-set";

/** The public Gemini API. Written here so no environment variable can send calls elsewhere. */
export const GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com";
export const GOOGLE_API_VERSION = "v1beta";

/**
 * With this variable set, the SDK prints every request to the console: its headers (the key
 * included, in clear) and the bodies. Google is not called while it is set.
 */
export const GOOGLE_DEBUG_VARIABLE = "GOOGLE_GENAI_DEBUG";
export const GOOGLE_DEBUG_REFUSAL_TEXT =
  "Google is not called while the GOOGLE_GENAI_DEBUG variable is set on this site: with it, Google's software prints the secret key into the logs. Remove that variable and restart, or choose fal in Custom Orders, Settings.";

/** True when the SDK's debug printing is switched on by the environment. */
export function googleDebugOn(value: string | undefined | null): boolean {
  return typeof value === "string" && value !== "";
}

/**
 * The client's options. Each explicit value wins over the SDK's environment variables
 * (GOOGLE_GENAI_USE_VERTEXAI, GOOGLE_GENAI_USE_ENTERPRISE, GOOGLE_GEMINI_BASE_URL,
 * GOOGLE_GENAI_API_VERSION), read in the SDK's constructor.
 */
export function googleClientOptions(apiKey: string) {
  return { apiKey, vertexai: false, apiVersion: GOOGLE_API_VERSION, httpOptions: { baseUrl: GOOGLE_BASE_URL } } as const;
}

/** The part of the SDK client that is used. */
export interface GoogleInteractionsClient {
  interactions: { create(params: never, options: never): Promise<unknown> };
}

/**
 * One call. No retry (a retried call could be charged twice and would outlast the run's time
 * limit), no redirect, nothing cached. The abort signal is the only time limit inside the
 * SDK: when a signal is given the SDK ignores its own `timeout` option, so none is passed.
 * Aborting stops our wait; it does not tell Google to stop, so a cut-off call may be charged.
 */
export function makeGoogleCreate(getClient: () => Promise<GoogleInteractionsClient>): GoogleCreate {
  return async (params, { timeoutMs }) => {
    const client = await getClient();
    return client.interactions.create(
      params as never,
      { maxRetries: 0, fetchOptions: { signal: AbortSignal.timeout(Math.max(1, timeoutMs)), cache: "no-store", redirect: "error" } } as never
    );
  };
}
