import "server-only";
import * as requestScope from "next/headers";
import { LOCALE_HEADER, type Locale } from "./locale";

/**
 * The language of the page a server action was sent from, for the sentence the action
 * answers with. It is the same mark pages read (src/i18n/server.ts): src/proxy.ts writes it
 * on every request it handles, an action's POST included, and replaces any copy a browser
 * sends. A form or a button on /vi/... posts to /vi/..., so its answer is Vietnamese.
 *
 * Never throws and never blocks an action: outside a request (a script, a unit test, a test
 * that replaces next/headers) the answer is English.
 */
export async function actionLocale(): Promise<Locale> {
  try {
    const read: unknown = requestScope.headers;
    if (typeof read !== "function") return "en";
    const marks = (await (read as () => Promise<Headers>)()) as Headers;
    return marks.get(LOCALE_HEADER) === "vi" ? "vi" : "en";
  } catch {
    return "en";
  }
}
