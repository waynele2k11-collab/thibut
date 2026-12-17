/**
 * Counting a view of the customer's private page once (review B-L4). Pure.
 *
 * The page limits how often one connection may open a private address (the guard against
 * guessing links), and it counts BEFORE it asks the database, so a wrong guess always costs.
 * A Vietnamese request opened at its bare address is sent on to the same address with
 * `?lang=vi`: one view by a person, two requests, and it used to cost two.
 *
 * Now the redirect carries a pass: a keyed fingerprint of this link, this connection and
 * the current minute. The request that arrives with a pass that holds is not counted
 * against the connection, once: the pass itself is counted in a bucket of its own with a
 * limit of one, so a second use is counted like any other request.
 *
 * Why this weakens nothing: a pass exists only after a request that WAS counted and whose
 * link was real, it cannot be made without the server's key, and each pass frees exactly one
 * request. So the free requests are never more than the counted ones that opened a real
 * link, and a wrong guess is counted exactly as before. Without a server secret there is
 * no pass and both requests are counted, as before.
 */
import crypto from "node:crypto";

export const VIEW_PASS_SLOT_MS = 60_000;
/** Longer than a pass can hold (two slots), so a used pass stays used for its whole life. */
export const VIEW_PASS_BUCKET_MS = 3 * VIEW_PASS_SLOT_MS;
export const VIEW_PASS_PARAM = "v";
const PASS_SHAPE = /^[A-Za-z0-9_-]{32}$/;

/** A key of its own, never the receipt's or the upload ticket's. */
export function deriveViewPassKey(serverSecret: string): Buffer {
  const secret = typeof serverSecret === "string" ? serverSecret.trim() : "";
  if (secret.length < 32) {
    throw new Error("The server secret for view passes is missing or shorter than 32 characters");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.from("thibut-custom-orders", "utf8"),
      Buffer.from("private-page-language-redirect-pass", "utf8"),
      32
    )
  );
}

function passFor(token: string, connection: string, key: Uint8Array, slot: number): string {
  return crypto
    .createHmac("sha256", key)
    .update(JSON.stringify([token, connection, slot]), "utf8")
    .digest("base64url")
    .slice(0, 32);
}

/** The pass the language redirect carries. */
export function issueViewPass(token: string, connection: string, key: Uint8Array, now: number): string {
  return passFor(token, connection, key, Math.floor(now / VIEW_PASS_SLOT_MS));
}

/** True for a pass made for this link and this connection in this minute or the one before. */
export function viewPassHolds(
  pass: unknown,
  token: string,
  connection: string,
  key: Uint8Array,
  now: number
): pass is string {
  const one = Array.isArray(pass) ? pass[0] : pass;
  if (typeof one !== "string" || !PASS_SHAPE.test(one)) return false;
  const slot = Math.floor(now / VIEW_PASS_SLOT_MS);
  const given = Buffer.from(one, "utf8");
  return [slot, slot - 1].some((s) => {
    const expected = Buffer.from(passFor(token, connection, key, s), "utf8");
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  });
}

export interface ViewLimit {
  bucket: string;
  key: string;
  limit: number;
  windowMs: number;
}

/**
 * Counts one request for the private page. `consume` takes one from a limit and answers
 * whether there was one to take (the site's rate limiter). Answers false when the
 * connection is over its limit.
 */
export async function countPrivatePageView(
  input: {
    token: string;
    connection: string;
    pass: unknown;
    key: Uint8Array | null;
    now: number;
    /** The connection's own limit, exactly as before. */
    viewLimit: ViewLimit;
  },
  consume: (limit: ViewLimit) => Promise<boolean>
): Promise<boolean> {
  const { token, connection, pass, key, now, viewLimit } = input;
  if (key && viewPassHolds(pass, token, connection, key, now)) {
    const one = Array.isArray(pass) ? (pass[0] as string) : pass;
    const firstUse = await consume({
      bucket: "custom-request-link-view-pass",
      key: one,
      limit: 1,
      windowMs: VIEW_PASS_BUCKET_MS,
    });
    if (firstUse) return true;
  }
  return consume(viewLimit);
}
