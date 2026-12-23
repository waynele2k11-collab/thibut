/**
 * Design help, AU-3c (docs/ORDER_AUTOMATION_PLAN.md): "Upscale" on a generated background in
 * the keepsake editor.
 *
 * What these tests hold: only an image the generator made can be upscaled, named by id and
 * read by the server itself; a picture, a data address or a link in the request is refused;
 * the free mode calls nobody; the AI mode sends one AI-made background to fal and nothing
 * else, and is counted once fal accepted it; a link in fal's answer is fetched only from the
 * fixed list of fal's media hosts; the result is stored beside its source; and "Use upscaled
 * version" keeps the block's place, size and crop. Nothing here calls fal.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { designHelpAccess, type DesignHelpDb } from "@/lib/design-help/access";
import { backgroundPpi } from "@/lib/design-help/background-request";
import { enlargeOnce } from "@/lib/design-help/enlarge.server";
import { imagePixelSize } from "@/lib/design-help/image-data";
import { IMAGE_ENCODER_MAX_PIXELS, STORED_IMAGE_MAX_BYTES, STORED_JPEG_QUALITY } from "@/lib/design-help/prepare";
import { UPSCALE_ROUTE } from "@/lib/design-help/routes";
import {
  DEFAULT_DAILY_AI_UPSCALES,
  FAL_MEDIA_HOSTS,
  GENERATED_FOLDERS,
  UPSCALE_ENOUGH_PPI,
  UPSCALE_LIMIT_UNREADABLE_TEXT,
  UPSCALE_MAX_PIXELS,
  UPSCALE_MAX_SIDE_PX,
  UPSCALE_MIGRATION_TEXT,
  UPSCALE_SECOND_QUALITY,
  UPSCALE_SIZE_NOTE,
  UPSCALE_TOO_LARGE_TEXT,
  UPSCALE_MODEL,
  UPSCALE_NO_KEY_TEXT,
  UPSCALE_RATE_TEXT,
  UPSCALE_REQUEST_MAX_BYTES,
  UPSCALE_RESULT_MAX_BYTES,
  UPSCALE_TIME_MS,
  aiLimitReachedText,
  allowedFalMediaUrl,
  checkUpscale,
  dailyAiUpscalesOrDefault,
  falErrorDetail,
  falUpscaleBody,
  fetchAllowedImage,
  imageDataUri,
  isValidDailyAiUpscales,
  keyInGeneratedFolder,
  parseUpscaleRequest,
  readFalUpscaleAnswer,
  sendToFal,
  upscaleBackground,
  upscaleRequestBody,
  type FalFetch,
  type FalUpscaleBody,
  type FalUpscaleOutcome,
  type FetchedImage,
  type UpscaleDeps,
  type UpscaleSource,
} from "@/lib/design-help/upscale";
import { SAME_ASPECT_MARGIN, initialEditorState, reduce, reduceEditor, sameAspect } from "@/lib/keepsake-editor/reducer";
import { emptyScene, isGeneratedBackground, parseProjectFile, serializeProject, type ImageBlock, type Scene } from "@/lib/keepsake-editor/scene";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...listFiles(rel));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

/** The start of a JPEG with a frame header of that pixel size, padded to `bytes` long. */
function jpegOf(width: number, height: number, bytes = 0): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const out = new Uint8Array(Math.max(bytes, head.length)).fill(7);
  out.set(head);
  return out;
}
function pngOf(width: number, height: number, bytes = 0): Uint8Array {
  const out = new Uint8Array(Math.max(bytes, 33)).fill(7);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
}

const REQUEST_ID = "11111111-2222-4333-8444-555555555555";
const OTHER_REQUEST = "99999999-2222-4333-8444-555555555555";
const TEMP_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const CONCEPT_ID = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
// An 8 × 10 inch piece (film 203.2 × 254 mm): 2K gives about 205 pixels per inch there.
const FILM = { filmWmm: 203.2, filmHmm: 254 };
const SOURCE = jpegOf(1638, 2048, 5_000);

// ─────────────────────────────────────────────────────────── what may be sent in

test("the request is an id, where it is kept, a mode and the film's size; anything else refuses it", () => {
  const temp = { source: "temp", id: TEMP_ID, mode: "free", ...FILM };
  assert.deepEqual(parseUpscaleRequest(temp), { source: "temp", id: TEMP_ID, requestId: null, mode: "free", ...FILM });
  const concept = { source: "concept", id: CONCEPT_ID.toUpperCase(), requestId: REQUEST_ID, mode: "ai", ...FILM };
  assert.deepEqual(parseUpscaleRequest(concept), { source: "concept", id: CONCEPT_ID, requestId: REQUEST_ID, mode: "ai", ...FILM });

  const dataUri = `data:image/jpeg;base64,${Buffer.from(SOURCE.slice(0, 60)).toString("base64")}`;
  for (const [why, body] of [
    ["a picture as a field", { ...temp, image: dataUri }],
    ["a link as a field", { ...temp, imageUrl: "https://example.com/photo.jpg" }],
    ["a link as a field named url", { ...temp, url: "https://fal.media/files/x.png" }],
    ["a file id of a customer photo", { ...temp, fileId: TEMP_ID }],
    ["bytes", { ...temp, bytes: [255, 216] }],
    ["a data address as the id", { ...temp, id: dataUri }],
    ["a link as the id", { ...temp, id: "https://example.com/photo.jpg" }],
    ["a path as the id", { ...temp, id: "../custom-request-files/photo.jpg" }],
    ["a storage key as the id", { ...temp, id: "local-private://custom-request-files/a.jpg" }],
    ["a link as the request id", { ...concept, requestId: "https://example.com" }],
    ["a concept with no request", { source: "concept", id: CONCEPT_ID, mode: "free", ...FILM }],
    ["a temporary image with a request", { ...temp, requestId: REQUEST_ID }],
    ["another kind of source", { ...temp, source: "photo" }],
    ["another kind of source: a proof", { ...temp, source: "proof" }],
    ["another mode", { ...temp, mode: "creative" }],
    ["a size that is not a number", { ...temp, filmWmm: "203" }],
    ["a size that is not finite", { ...temp, filmHmm: Number.POSITIVE_INFINITY }],
    ["a size of nothing", { ...temp, filmWmm: 0 }],
    ["an array", [temp]],
    ["a string", JSON.stringify(temp)],
    ["nothing", null],
  ] as [string, unknown][]) {
    assert.equal(parseUpscaleRequest(body), null, why);
  }
  // What the panel posts is exactly those fields, and it fits the route's small limit.
  const posted = upscaleRequestBody({ source: "concept", id: CONCEPT_ID, requestId: REQUEST_ID, mode: "ai", ...FILM });
  assert.deepEqual(Object.keys(JSON.parse(posted)).sort(), ["filmHmm", "filmWmm", "id", "mode", "requestId", "source"]);
  assert.deepEqual(Object.keys(JSON.parse(upscaleRequestBody({ source: "temp", id: TEMP_ID, requestId: null, mode: "free", ...FILM }))).sort(), ["filmHmm", "filmWmm", "id", "mode", "source"]);
  assert.ok(Buffer.byteLength(posted) < UPSCALE_REQUEST_MAX_BYTES);
  assert.equal(UPSCALE_REQUEST_MAX_BYTES, 512);
  assert.notEqual(parseUpscaleRequest(JSON.parse(posted)), null);
});

test("pixels per inch before and after; nothing to gain at 300, nothing over 8192 px", () => {
  // 2K on an 8 × 10 inch piece: about 205, and twice that after.
  const large = checkUpscale(1638, 2048, 203.2, 254);
  assert.deepEqual(large, { ok: true, ppiBefore: 204, ppiAfter: 409, width: 3276, height: 4096 });
  assert.equal(large.ok && large.ppiBefore, backgroundPpi(1638, 2048, 203.2, 254));
  // 2K on a 4 × 6 inch piece is already about 340: refused, with the reason.
  const small = checkUpscale(1365, 2048, 101.6, 152.4);
  assert.equal(small.ok, false);
  assert.equal(!small.ok && small.why, "sharp-enough");
  assert.match(!small.ok ? small.message : "", /already has about 341 pixels per inch at this piece size\. 300 is enough for print/);
  assert.equal(UPSCALE_ENOUGH_PPI, 300);
  // Twice a 4K image would pass the most this site makes.
  const big = checkUpscale(4097, 3000, 2000, 1500);
  assert.equal(!big.ok && big.why, "too-big");
  assert.match(!big.ok ? big.message : "", /8194 × 6000 px\. The most this site makes is 8192 px on a side\./);
  assert.equal(UPSCALE_MAX_SIDE_PX, 8192);
  // (Changed with review L1: 8192 × 6000 is under the side limit but over the encoder's pixel limit.)
  assert.equal(checkUpscale(4096, 2400, 2000, 1500).ok, true);
  const many = checkUpscale(4096, 3000, 2000, 1500);
  assert.equal(!many.ok && many.why, "too-big");
  assert.match(!many.ok ? many.message : "", /8192 × 6000 px, about 49 million pixels\. The most this site can re-write is 40 million\./);
  assert.equal(checkUpscale(0, 0, 100, 100).ok, false);
});

// ─────────────────────────────────────────────────────────── what leaves for fal

test("what is sent to fal: the image itself as a data address and the factor, nothing else", () => {
  const uri = imageDataUri(SOURCE, "image/jpeg");
  assert.equal(uri, `data:image/jpeg;base64,${Buffer.from(SOURCE).toString("base64")}`);
  // (Changed with review M1: a JPEG is asked for, so the result is small enough to keep.)
  assert.deepEqual(falUpscaleBody(uri), { image_url: uri, scale: 2, output_format: "jpeg" });
  // A faithful upscaler, not one that invents detail.
  assert.equal(UPSCALE_MODEL, "fal-ai/esrgan");
  assert.equal(/clarity|creative|generative|aura/i.test(UPSCALE_MODEL), false);
  // A rate, said as listed and to be checked; never a price per image.
  assert.match(UPSCALE_RATE_TEXT, /\$0\.00111 per compute second, as listed on 4 Dec 2026, to be checked/);
  assert.equal(/per image/.test(UPSCALE_RATE_TEXT), false);

  // (Changed with review M2: the call itself moved to `sendToFal` in upscale.ts so that what
  // each answer means for counting can be tested; the site's file only reads the key.)
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  const call = runtime.slice(runtime.indexOf("async function callFalUpscale"), runtime.indexOf("const upscaling = new Set"));
  assert.match(call, /if \(!key \|\| !imageKeyUsable\(key\)\) return \{ reached: false/);
  assert.match(call, /return sendToFal\(\{\s+fetchFn: \(address, init\) => fetch\(address, init\),\s+key,\s+body,\s+deadlineAt,/);
  assert.equal((call.match(/\bfetch\(/g) ?? []).length, 1, "one address is called: the upscaler");
  assert.equal(/console\.\w+\([^)]*(?:key|text|body)/i.test(call), false);
  const upscaleSource = withoutComments(read("src/lib/design-help/upscale.ts"));
  const send = upscaleSource.slice(upscaleSource.indexOf("export async function sendToFal"), upscaleSource.indexOf("export interface UpscaleSource"));
  assert.match(send, /options\.fetchFn\(`https:\/\/fal\.run\/\$\{UPSCALE_MODEL\}`, \{/);
  assert.match(send, /body: JSON\.stringify\(options\.body\),/);
  assert.equal((send.match(/fetchFn\(/g) ?? []).length, 1);
  assert.match(send, /redirect: "error"/);
  // The key is in a header only and never logged; fal's body is never logged either.
  assert.equal(/log\?\.\([^)]*(?:key|text|detail|body)/i.test(send), false);
  // No copy is left in fal's own storage, and no address to our private store is ever made.
  for (const file of listFiles("src/lib/design-help")) {
    const source = withoutComments(read(file));
    assert.equal(/fal\.storage|storage\.upload|@fal-ai\/client|getDownloadUrl|generatePresignedUrl|access: "public"|signedUrl/i.test(source), false, file);
  }
  // The body the orchestrator hands over is built by falUpscaleBody from the stored bytes.
  const upscale = upscaleSource;
  assert.match(upscale, /deps\.callFal\(falUpscaleBody\(imageDataUri\(bytes, source\.mimeType\)\), startedAt \+ UPSCALE_TIME_MS\.service\)/);
  assert.equal((upscale.match(/deps\.callFal\(/g) ?? []).length, 1);
});

test("fal's answer: a data address is used, a link is only named, anything else is nothing", () => {
  const big = jpegOf(3276, 4096, 300);
  const uri = `data:image/jpeg;base64,${Buffer.from(big).toString("base64")}`;
  const data = readFalUpscaleAnswer({ image: { url: uri, content_type: "image/jpeg" } });
  assert.equal(data.kind, "data");
  assert.deepEqual(data.kind === "data" && imagePixelSize(data.image.bytes), { width: 3276, height: 4096 });
  assert.deepEqual(readFalUpscaleAnswer({ image: { url: "https://v3.fal.media/files/a/b.png" } }), { kind: "link", url: "https://v3.fal.media/files/a/b.png" });
  for (const no of [null, {}, { image: null }, { image: { url: "" } }, { image: { url: 7 } }, { image: { url: "data:text/html;base64,PGI+" } }, { images: [{ url: uri }] }]) {
    assert.deepEqual(readFalUpscaleAnswer(no), { kind: "none" });
  }
  // fal's own error sentence, cleaned; never a whole body, a key or an address.
  assert.equal(falErrorDetail(JSON.stringify({ detail: "image_url must be a valid URL" })), "image_url must be a valid URL");
  assert.equal(falErrorDetail(JSON.stringify({ detail: [{ loc: ["body", "image_url"], msg: "Invalid image", type: "value_error" }] })), "Invalid image");
  assert.equal(falErrorDetail("<html>502</html>"), null);
  assert.equal(falErrorDetail(JSON.stringify({ detail: "see https://fal.ai/docs?key=abc for more" })), "see [address] for more");
  assert.equal(falErrorDetail(JSON.stringify({ detail: `bad ${"A1".repeat(40)}` })), "bad [removed]");
  assert.ok((falErrorDetail(JSON.stringify({ detail: "x ".repeat(500) })) ?? "").length <= 200);
});

test("a link is fetched only from fal's own media hosts: https, the exact name, no user, no port", () => {
  assert.deepEqual([...FAL_MEDIA_HOSTS], ["fal.media", "v2.fal.media", "v3.fal.media", "v3b.fal.media"]);
  for (const host of FAL_MEDIA_HOSTS) {
    assert.equal(allowedFalMediaUrl(`https://${host}/files/monkey/abc.png`)?.hostname, host);
  }
  for (const no of [
    "http://fal.media/files/a.png", // not https
    "https://fal.media.evil.example/files/a.png", // look-alike: the name continues
    "https://evilfal.media/files/a.png", // look-alike: the name starts earlier
    "https://fal.media.example/files/a.png",
    "https://fal-media.example/a.png",
    "https://v4.fal.media/files/a.png", // not on the list
    "https://cdn.fal.media/files/a.png",
    "https://fal.run/files/a.png", // fal's API host is not a media host
    "https://fal.ai/files/a.png",
    "https://storage.googleapis.com/falserverless/a.png", // a shared host: anyone's files
    "https://fal.media./files/a.png", // trailing dot
    "https://user@fal.media/files/a.png", // user name
    "https://user:pass@fal.media/files/a.png",
    "https://fal.media@evil.example/files/a.png", // the real host is evil.example
    "https://fal.media:8443/files/a.png", // a port
    "https://fal.media:443/files/a.png", // even the usual one, written out
    "https://fаl.media/files/a.png", // a Cyrillic letter
    "https://169.254.169.254/latest/meta-data", // an internal address
    "https://localhost/files/a.png",
    "https://[::1]/files/a.png",
    "//fal.media/files/a.png",
    "fal.media/files/a.png",
    "https:\\\\fal.media\\files\\a.png",
    "https://fal.media\\@evil.example/a.png",
    "ftp://fal.media/files/a.png",
    "file:///etc/passwd",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    " https://fal.media/files/a.png",
    "https://fal.media/files/a b.png",
    `https://fal.media/${"a".repeat(2100)}`,
    "",
  ]) {
    assert.equal(allowedFalMediaUrl(no), null, no.slice(0, 60));
  }
});

test("reading a linked result: no redirect is followed, nothing of ours is sent, the type and the size are checked", async () => {
  const url = allowedFalMediaUrl("https://v3.fal.media/files/a/b.jpg")!;
  const result = jpegOf(3276, 4096, 900);
  const inits: Record<string, unknown>[] = [];
  const serve = (status: number, headers: Record<string, string>, chunks: Uint8Array[]) =>
    (async (address: string, init: Record<string, unknown>) => {
      inits.push({ address, ...init });
      let at = 0;
      return {
        status,
        headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
        body: {
          getReader: () => ({
            read: async () => (at < chunks.length ? { done: false, value: chunks[at++]! } : { done: true }),
            cancel: async () => undefined,
          }),
        },
      };
    }) as unknown as Parameters<typeof fetchAllowedImage>[1]["fetchFn"];
  const go = (fetchFn: Parameters<typeof fetchAllowedImage>[1]["fetchFn"], maxBytes = 5_000, msLeft = 1_000) => fetchAllowedImage(url, { fetchFn, maxBytes, msLeft });

  const ok = await go(serve(200, { "content-type": "image/jpeg" }, [result.slice(0, 400), result.slice(400)]));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.ok && [ok.image.mimeType, ok.image.bytes.byteLength, imagePixelSize(ok.image.bytes)], ["image/jpeg", 900, { width: 3276, height: 4096 }]);
  // How it is asked for: a plain GET, redirects not followed, no cookie, no cache, with a time limit.
  const { signal, ...sent } = inits[0]!;
  assert.deepEqual(sent, { address: "https://v3.fal.media/files/a/b.jpg", method: "GET", redirect: "manual", cache: "no-store", credentials: "omit" });
  assert.ok(signal instanceof AbortSignal);
  const fetcher = withoutComments(read("src/lib/design-help/upscale.ts"));
  const body = fetcher.slice(fetcher.indexOf("export async function fetchAllowedImage"), fetcher.indexOf("export type FalUpscaleOutcome"));
  assert.equal(/headers:|Authorization|cookie/i.test(body.replace(/response\.headers\.get/g, "")), false, "no header of ours is sent");

  for (const status of [301, 302, 303, 307, 308]) {
    assert.deepEqual(await go(serve(status, { location: "https://evil.example/x.jpg", "content-type": "image/jpeg" }, [result])), { ok: false, why: "redirect" });
  }
  for (const status of [204, 206, 400, 403, 404, 500]) {
    assert.deepEqual(await go(serve(status, { "content-type": "image/jpeg" }, [result])), { ok: false, why: "status" });
  }
  for (const type of ["text/html", "image/svg+xml", "image/webp", "application/octet-stream", ""]) {
    assert.deepEqual(await go(serve(200, { "content-type": type }, [result])), { ok: false, why: "type" });
  }
  // Too large: by what it says, and by what actually arrives when it says nothing or lies.
  assert.deepEqual(await go(serve(200, { "content-type": "image/jpeg", "content-length": "6000" }, [result])), { ok: false, why: "too-large" });
  assert.deepEqual(await go(serve(200, { "content-type": "image/jpeg", "content-length": "10" }, [jpegOf(10, 10, 3_000), new Uint8Array(3_000)])), { ok: false, why: "too-large" });
  // The bytes must be what the type says.
  assert.deepEqual(await go(serve(200, { "content-type": "image/png" }, [result])), { ok: false, why: "unreadable" });
  assert.deepEqual(await go(serve(200, { "content-type": "image/jpeg" }, [new TextEncoder().encode("<html>")])), { ok: false, why: "unreadable" });
  assert.equal((await go(serve(200, { "content-type": "image/png" }, [pngOf(3276, 4096, 500)]))).ok, true);
  // Out of time before it starts, a dropped connection, and a read that never ends.
  assert.deepEqual(await go(serve(200, { "content-type": "image/jpeg" }, [result]), 5_000, 0), { ok: false, why: "deadline" });
  const broken = (async () => {
    throw new Error("socket hang up");
  }) as unknown as Parameters<typeof fetchAllowedImage>[1]["fetchFn"];
  assert.deepEqual(await go(broken), { ok: false, why: "network" });
  const hangs = ((_: string, init: { signal: AbortSignal }) =>
    new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)))) as unknown as Parameters<typeof fetchAllowedImage>[1]["fetchFn"];
  // (AbortSignal.timeout does not hold the process open by itself; a server always is.)
  const keepAlive = setTimeout(() => undefined, 2_000);
  assert.deepEqual(await go(hangs, 5_000, 30), { ok: false, why: "deadline" });
  clearTimeout(keepAlive);
  assert.equal(UPSCALE_RESULT_MAX_BYTES, 40_000_000);

  // The site's own fetch is only ever handed an address that passed the list.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /fetchResult: \(url, msLeft\) => fetchAllowedImage\(url, \{ fetchFn: \(address, init\) => fetch\(address, init\), maxBytes: UPSCALE_RESULT_MAX_BYTES, msLeft \}\),/);
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  assert.match(upscale, /const url = allowedFalMediaUrl\(answered\.url\);\s+if \(!url\) \{/);
  assert.equal((upscale.match(/deps\.fetchResult\(/g) ?? []).length, 1);
  assert.ok(upscale.indexOf("const url = allowedFalMediaUrl(answered.url);") < upscale.indexOf("deps.fetchResult(url"));
});

// ─────────────────────────────────────────────────────────── the use case

interface Harness {
  deps: UpscaleDeps;
  calls: {
    found: [string, string, string, string | null][];
    read: string[];
    started: Record<string, unknown>[];
    cancelled: string[];
    finished: Record<string, unknown>[];
    enlarged: [number, number, number][];
    fal: FalUpscaleBody[];
    qualities: number[];
    later: (() => Promise<void>)[];
    falDeadlines: number[];
    fetched: string[];
    encoded: number;
    stored: [string, string, number, number][];
    concepts: Record<string, unknown>[];
    temps: Record<string, unknown>[];
    removed: string[];
    events: [string, Record<string, unknown>][];
  };
}

function harness(
  options: {
    source?: UpscaleSource | null;
    request?: { id: string; tier: string; status: string } | null;
    bytes?: Uint8Array | null;
    falKey?: boolean;
    available?: boolean;
    fal?: FalUpscaleOutcome;
    fetched?: FetchedImage;
    enlarge?: (bytes: Uint8Array, width: number, height: number) => Uint8Array | null;
    start?: Awaited<ReturnType<UpscaleDeps["start"]>>;
    storeKey?: string | null;
    saveId?: string | null;
    dailyAi?: number | null;
    allow?: boolean;
    encode?: (quality: number) => Uint8Array | null;
  } = {}
): Harness {
  const calls: Harness["calls"] = {
    found: [], read: [], started: [], cancelled: [], finished: [], enlarged: [], fal: [], qualities: [], later: [], falDeadlines: [], fetched: [], encoded: 0,
    stored: [], concepts: [], temps: [], removed: [], events: [],
  };
  const tempSource: UpscaleSource = {
    kind: "temp", id: TEMP_ID, requestId: null, runId: "run-7", objectKey: "local-private://design-help-temp/a.jpg",
    mimeType: "image/jpeg", width: 1638, height: 2048, sizeBytes: SOURCE.byteLength,
  };
  const running = new Set<string>();
  const clock = new Date("2026-12-04T18:00:00Z");
  const deps: UpscaleDeps = {
    falKeyUsable: options.falKey ?? true,
    available: async () => options.available ?? true,
    begin: (adminId) => (running.has(adminId) ? false : (running.add(adminId), true)),
    end: (adminId) => void running.delete(adminId),
    allowNow: async () => options.allow ?? true,
    loadDailyAi: async () => (options.dailyAi === undefined ? 10 : options.dailyAi),
    findSource: async (kind, id, adminId, requestId) => {
      calls.found.push([kind, id, adminId, requestId]);
      return options.source === undefined ? tempSource : options.source;
    },
    findRequest: async () => (options.request === undefined ? { id: REQUEST_ID, tier: "CUSTOM", status: "IN_DESIGN" } : options.request),
    readFile: async (objectKey) => {
      calls.read.push(objectKey);
      return options.bytes === undefined ? SOURCE : options.bytes;
    },
    start: async (input) => {
      calls.started.push(input);
      return options.start ?? { ok: true, upscaleId: "up-1", usedToday: input.mode === "ai" ? 3 : 0 };
    },
    cancel: async (upscaleId) => void calls.cancelled.push(upscaleId),
    finish: async (upscaleId, result) => void calls.finished.push({ upscaleId, ...result }),
    enlarge: async (bytes, width, height, quality) => {
      calls.enlarged.push([width, height, quality]);
      return options.enlarge ? options.enlarge(bytes, width, height) : jpegOf(width, height, 9_000);
    },
    callFal: async (body, deadlineAt) => {
      calls.fal.push(body);
      calls.falDeadlines.push(deadlineAt);
      return options.fal ?? { reached: true, problem: null, answer: { image: { url: `data:image/jpeg;base64,${Buffer.from(jpegOf(3276, 4096, 7_000)).toString("base64")}` } } };
    },
    fetchResult: async (url) => {
      calls.fetched.push(url.href);
      return options.fetched ?? { ok: true, image: { bytes: pngOf(3276, 4096, 8_000), mimeType: "image/png" } };
    },
    encodeJpeg: async (_bytes, quality) => {
      calls.encoded += 1;
      calls.qualities.push(quality);
      return options.encode ? options.encode(quality) : jpegOf(3276, 4096, 2_000_000);
    },
    storeImage: async (kind, image) => {
      calls.stored.push([kind, image.mimeType, image.width, image.height]);
      return options.storeKey === undefined ? `local-private://${kind}/result.jpg` : options.storeKey;
    },
    saveConcept: async (input) => {
      calls.concepts.push(input);
      return options.saveId === undefined ? "concept-new" : options.saveId;
    },
    saveTempImage: async (input) => {
      calls.temps.push(input);
      return options.saveId === undefined ? "temp-new" : options.saveId;
    },
    removeFile: async (objectKey) => void calls.removed.push(objectKey),
    afterAnswer: (work) => void calls.later.push(work),
    addEvent: async (requestId, detail) => void calls.events.push([requestId, detail]),
    now: () => clock,
  };
  return { deps, calls };
}

const ADMIN = { id: "admin-a" };
const tempBody = (mode: "free" | "ai") => ({ source: "temp", id: TEMP_ID, mode, ...FILM });
const conceptBody = (mode: "free" | "ai") => ({ source: "concept", id: CONCEPT_ID, requestId: REQUEST_ID, mode, ...FILM });
const conceptSource: UpscaleSource = {
  kind: "concept", id: CONCEPT_ID, requestId: REQUEST_ID, runId: "run-3", objectKey: "local-private://custom-request-concepts/c.jpg",
  mimeType: "image/jpeg", width: 1638, height: 2048, sizeBytes: SOURCE.byteLength,
};

test("Enlarge 2x (free): done on this server, nobody is called, nothing is counted, and it is stored beside its source", async () => {
  const { deps, calls } = harness();
  const result = await upscaleBackground(deps, ADMIN, tempBody("free"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  // No outside call of any kind.
  assert.deepEqual([calls.fal.length, calls.fetched.length, calls.encoded], [0, 0, 0]);
  assert.deepEqual(calls.enlarged, [[3276, 4096, STORED_JPEG_QUALITY]]);
  // Written down, never counted: no cap is passed, and no model.
  assert.equal(calls.started.length, 1);
  assert.deepEqual(
    { ...calls.started[0] },
    { adminId: "admin-a", day: "2026-12-04", mode: "free", sourceKind: "temp", sourceId: TEMP_ID, requestId: null, sourceWidth: 1638, sourceHeight: 2048, model: null, cap: null }
  );
  assert.deepEqual([result.counted, result.aiLeft, result.mode], [false, null, "free"]);
  // The server read the image itself, by the id it was given, for this admin.
  assert.deepEqual(calls.found, [["temp", TEMP_ID, "admin-a", null]]);
  assert.deepEqual(calls.read, ["local-private://design-help-temp/a.jpg"]);
  // A new temporary image of the same admin and the same run; the source is untouched.
  assert.deepEqual(calls.stored, [["temp", "image/jpeg", 3276, 4096]]);
  assert.deepEqual(calls.temps, [{ objectKey: "local-private://temp/result.jpg", mimeType: "image/jpeg", width: 3276, height: 4096, sizeBytes: 9_000, adminId: "admin-a", runId: "run-7" }]);
  assert.deepEqual(calls.concepts, []);
  assert.deepEqual(calls.removed, []);
  assert.deepEqual(calls.finished, [{ upscaleId: "up-1", resultKind: "temp", resultId: "temp-new", resultWidth: 3276, resultHeight: 4096 }]);
  // The answer names the result; it holds no picture.
  assert.deepEqual(result.image, { kind: "temp", id: "temp-new", mimeType: "image/jpeg", width: 3276, height: 4096, sizeBytes: 9_000 });
  assert.deepEqual([result.ppiBefore, result.ppiAfter], [204, 409]);
  assert.equal(/base64|data:/.test(JSON.stringify(result)), false);
  assert.match(result.notes[0]!, /Nothing was sent anywhere and nothing was counted\. It adds pixels, not detail\./);
  // It needs no fal key.
  const noKey = harness({ falKey: false });
  assert.equal((await upscaleBackground(noKey.deps, ADMIN, tempBody("free"))).ok, true);
  assert.equal(noKey.calls.fal.length, 0);
  // No event in a request's history for a free enlargement.
  const onConcept = harness({ source: conceptSource });
  assert.equal((await upscaleBackground(onConcept.deps, ADMIN, conceptBody("free"))).ok, true);
  assert.deepEqual(onConcept.calls.events, []);
  assert.equal(onConcept.calls.concepts.length, 1);
});

test("Enlarge 2x (free): a failed or oversized result is said, and nothing is left behind", async () => {
  const failed = harness({ enlarge: () => null });
  const one = await upscaleBackground(failed.deps, ADMIN, tempBody("free"));
  assert.deepEqual([one.ok, !one.ok && one.code, !one.ok && one.counted], [false, "failed", false]);
  assert.deepEqual(failed.calls.cancelled, ["up-1"]);
  assert.deepEqual(failed.calls.stored, []);
  // Not twice the size, or not a JPEG: not kept.
  for (const enlarge of [() => jpegOf(1638, 2048, 100), () => pngOf(3276, 4096, 100)]) {
    const wrong = harness({ enlarge });
    assert.equal((await upscaleBackground(wrong.deps, ADMIN, tempBody("free"))).ok, false);
    assert.deepEqual(wrong.calls.stored, []);
  }
  // Over the size one stored image may be: said, with no second try at a lower quality.
  const heavy = harness({ enlarge: (_bytes, width, height) => jpegOf(width, height, STORED_IMAGE_MAX_BYTES + 1) });
  const two = await upscaleBackground(heavy.deps, ADMIN, tempBody("free"));
  assert.match(!two.ok ? two.message : "", /too large a file to show \(over 4 MB\)/);
  assert.equal(heavy.calls.enlarged.length, 1, "one pass, no loop");
  assert.deepEqual(heavy.calls.cancelled, ["up-1"]);
});

test("Upscale 2x with AI: one AI-made background goes to fal, it is counted once fal accepts, and the result is kept beside the source", async () => {
  const { deps, calls } = harness({ source: conceptSource });
  const result = await upscaleBackground(deps, ADMIN, conceptBody("ai"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  // Exactly what left for fal: the stored bytes of that one image, and the factor.
  assert.equal(calls.fal.length, 1);
  assert.deepEqual(Object.keys(calls.fal[0]!).sort(), ["image_url", "output_format", "scale"]);
  assert.equal(calls.fal[0]!.output_format, "jpeg");
  assert.equal(calls.fal[0]!.image_url, `data:image/jpeg;base64,${Buffer.from(SOURCE).toString("base64")}`);
  assert.equal(calls.fal[0]!.scale, 2);
  assert.equal(calls.falDeadlines[0], new Date("2026-12-04T18:00:00Z").getTime() + UPSCALE_TIME_MS.service);
  // Reserved against the day's limit before the call (cap passed), with the model's name.
  assert.deepEqual({ ...calls.started[0] }, {
    adminId: "admin-a", day: "2026-12-04", mode: "ai", sourceKind: "concept", sourceId: CONCEPT_ID, requestId: REQUEST_ID,
    sourceWidth: 1638, sourceHeight: 2048, model: "fal-ai/esrgan", cap: 10,
  });
  assert.deepEqual([result.counted, result.aiLeft, result.dailyAi], [true, 7, 10]);
  assert.deepEqual(calls.cancelled, []);
  // fal's own bytes are kept as they are (under the cap): no encode, no fetch.
  assert.deepEqual([calls.encoded, calls.fetched.length], [0, 0]);
  // A new concept of the same request and run; never a DesignRequestFile, never over the source.
  assert.deepEqual(calls.stored, [["concept", "image/jpeg", 3276, 4096]]);
  assert.deepEqual(calls.concepts, [{ objectKey: "local-private://concept/result.jpg", mimeType: "image/jpeg", width: 3276, height: 4096, sizeBytes: 7_000, requestId: REQUEST_ID, runId: "run-3" }]);
  assert.deepEqual(calls.temps, []);
  assert.deepEqual(result.image, { kind: "concept", id: "concept-new", mimeType: "image/jpeg", width: 3276, height: 4096, sizeBytes: 7_000 });
  // The request's history: who (ADMIN, set by the store), the model and the sizes. No picture.
  assert.deepEqual(calls.events, [[REQUEST_ID, { service: "fal", model: "fal-ai/esrgan", factor: 2, sourceWidth: 1638, sourceHeight: 2048, resultWidth: 3276, resultHeight: 4096 }]]);
  assert.equal(/base64|data:|objectKey|local-private/.test(JSON.stringify([result, calls.events])), false);
  // A temporary image's AI upscale writes no request event.
  const temp = harness();
  assert.equal((await upscaleBackground(temp.deps, ADMIN, tempBody("ai"))).ok, true);
  assert.deepEqual(temp.calls.events, []);
  assert.equal(temp.calls.temps.length, 1);
});

test("AI upscale: a link is fetched only from fal's media hosts; anything else is named and left alone", async () => {
  const allowed = harness({ fal: { reached: true, problem: null, answer: { image: { url: "https://v3.fal.media/files/zebra/out.png" } } } });
  const ok = await upscaleBackground(allowed.deps, ADMIN, tempBody("ai"));
  assert.equal(ok.ok, true);
  assert.deepEqual(allowed.calls.fetched, ["https://v3.fal.media/files/zebra/out.png"]);
  // A PNG under the cap is kept as it is.
  assert.deepEqual(allowed.calls.stored, [["temp", "image/png", 3276, 4096]]);

  for (const link of ["https://evil.example/out.png", "http://fal.media/out.png", "https://fal.media.evil.example/out.png", "https://fal.media@evil.example/x.png", "https://169.254.169.254/latest"]) {
    const refused = harness({ fal: { reached: true, problem: null, answer: { image: { url: link } } } });
    const result = await upscaleBackground(refused.deps, ADMIN, tempBody("ai"));
    assert.equal(result.ok, false, link);
    assert.deepEqual(refused.calls.fetched, [], `${link} must not be fetched`);
    assert.deepEqual(refused.calls.stored, []);
    // fal accepted the call, so it stays counted; the admin is told which host it was.
    assert.deepEqual([!result.ok && result.code, !result.ok && result.counted], ["counted-nothing", true]);
    assert.match(!result.ok ? result.message : "", /not on this site's list of fal's media hosts \([a-z0-9.-]+\)\. It was not fetched\./);
    assert.deepEqual(refused.calls.cancelled, []);
  }
  // A link that redirects, or serves something else, is not kept either.
  for (const fetched of [{ ok: false, why: "redirect" }, { ok: false, why: "type" }, { ok: false, why: "too-large" }] as FetchedImage[]) {
    const bad = harness({ fal: { reached: true, problem: null, answer: { image: { url: "https://fal.media/files/a.png" } } }, fetched });
    const result = await upscaleBackground(bad.deps, ADMIN, tempBody("ai"));
    assert.deepEqual([result.ok, !result.ok && result.counted, bad.calls.stored.length], [false, true, 0]);
  }
  // The result must be twice the source, or it is not kept.
  const wrong = harness({ fal: { reached: true, problem: null, answer: { image: { url: `data:image/jpeg;base64,${Buffer.from(jpegOf(6552, 8192, 400)).toString("base64")}` } } } });
  const four = await upscaleBackground(wrong.deps, ADMIN, tempBody("ai"));
  assert.match(!four.ok ? four.message : "", /not twice the size of the source \(6552 × 8192 px\), so it was not kept/);
  assert.deepEqual(wrong.calls.stored, []);
  // Over the cap: ONE JPEG encode at the same pixel size, and said.
  const heavy = harness({ fetched: { ok: true, image: { bytes: pngOf(3276, 4096, STORED_IMAGE_MAX_BYTES + 5), mimeType: "image/png" } }, fal: { reached: true, problem: null, answer: { image: { url: "https://fal.media/files/a.png" } } } });
  const five = await upscaleBackground(heavy.deps, ADMIN, tempBody("ai"));
  assert.equal(five.ok, true);
  assert.equal(heavy.calls.encoded, 1);
  assert.deepEqual(heavy.calls.stored, [["temp", "image/jpeg", 3276, 4096]]);
  assert.match(five.ok ? five.notes.join(" ") : "", /re-written once as a JPEG at the same pixel size/);
});

test("AI upscale counting: counted once fal accepted the call; a refusal or no connection is taken back", async () => {
  // Refused: taken back, with fal's status class and its own sentence, and the hint about the inline image.
  const refused = harness({ fal: { reached: false, why: "refused", statusClass: "4xx", detail: "image_url must be a valid URL" } });
  const one = await upscaleBackground(refused.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([one.ok, !one.ok && one.code, !one.ok && one.counted, !one.ok && one.status], [false, "failed", false, 502]);
  assert.match(!one.ok ? one.message : "", /fal refused the upscale \(4xx: image_url must be a valid URL\)\..*sending the image inline is not confirmed for this model\. Nothing was counted\./);
  assert.deepEqual(refused.calls.cancelled, ["up-1"]);
  // Never reached: taken back.
  const down = harness({ fal: { reached: false, why: "network", statusClass: null, detail: null } });
  const two = await upscaleBackground(down.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!two.ok && two.counted, down.calls.cancelled], [false, ["up-1"]]);
  // Cut off by the time limit after it was sent, or an answer that cannot be used: counted.
  for (const problem of ["deadline", "unexpected", "answer-too-large", "server-error", "connection-lost"] as const) {
    const late = harness({ fal: { reached: true, answer: null, problem } });
    const result = await upscaleBackground(late.deps, ADMIN, tempBody("ai"));
    assert.deepEqual([!result.ok && result.code, !result.ok && result.counted, !result.ok && result.aiLeft, late.calls.cancelled.length], ["counted-nothing", true, 7, 0], problem);
    // (Wording changed with review M2: counted because fal may have started, not because it "accepted".)
    assert.match(!result.ok ? result.message : "", /The upscale was counted, because fal may have started the work\./);
  }
  const empty = harness({ fal: { reached: true, problem: null, answer: { image: {} } } });
  const three = await upscaleBackground(empty.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!three.ok && three.counted, !three.ok && /fal answered without an image/.test(three.message)], [true, true]);
  // Storage down after fal did the work: counted, said, and no file is left without a row.
  const noStore = harness({ storeKey: null });
  const four = await upscaleBackground(noStore.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!four.ok && four.counted, noStore.calls.temps.length], [true, 0]);
  const noRow = harness({ saveId: null });
  const five = await upscaleBackground(noRow.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!five.ok && five.counted, noRow.calls.removed], [true, ["local-private://temp/result.jpg"]]);
  // The day's limit: refused before fal is called; free enlarging still works.
  const full = harness({ start: { ok: false, reason: "limit" }, dailyAi: 2 });
  const six = await upscaleBackground(full.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!six.ok && six.code, !six.ok && six.status, !six.ok && six.message, full.calls.fal.length], ["limit", 429, aiLimitReachedText(2), 0]);
  assert.match(aiLimitReachedText(0), /switched off.*“Enlarge 2x \(free\)” still works/);
  // (Changed with review Q9: the default is 5 a day until a real bill shows the cost.)
  assert.equal(DEFAULT_DAILY_AI_UPSCALES, 5);
  assert.deepEqual([isValidDailyAiUpscales(0), isValidDailyAiUpscales(100), isValidDailyAiUpscales(101), isValidDailyAiUpscales(1.5), dailyAiUpscalesOrDefault("7")], [true, true, false, false, 5]);
});

test("one time limit covers an upscale: when it has run out nothing more is started, and an accepted AI upscale stays counted", async () => {
  const start = new Date("2026-12-04T18:00:00Z").getTime();
  // Free: the time for enlarging is gone (the source took too long to read), so it is not waited for.
  const slowRead = harness();
  let at = start;
  slowRead.deps.now = () => new Date(at);
  const read = slowRead.deps.readFile;
  slowRead.deps.readFile = async (key) => {
    at = start + UPSCALE_TIME_MS.encodeBy + 1;
    return read(key);
  };
  const one = await upscaleBackground(slowRead.deps, ADMIN, tempBody("free"));
  assert.deepEqual([!one.ok && one.code, !one.ok && one.counted, slowRead.calls.stored.length, slowRead.calls.cancelled], ["failed", false, 0, ["up-1"]]);
  // AI: fal answered late with a link; there is no time left to read it, and it is counted.
  const lateLink = harness({ fal: { reached: true, problem: null, answer: { image: { url: "https://fal.media/files/a.png" } } } });
  let now = start;
  lateLink.deps.now = () => new Date(now);
  const callFal = lateLink.deps.callFal;
  lateLink.deps.callFal = async (body, deadlineAt) => {
    now = start + UPSCALE_TIME_MS.fetchBy + 1;
    return callFal(body, deadlineAt);
  };
  let msLeftSeen = 1;
  lateLink.deps.fetchResult = async (url, msLeft) => {
    msLeftSeen = msLeft;
    return fetchAllowedImage(url, { fetchFn: (() => Promise.reject(new Error("must not be called"))) as never, maxBytes: 10, msLeft });
  };
  const two = await upscaleBackground(lateLink.deps, ADMIN, tempBody("ai"));
  assert.ok(msLeftSeen <= 0);
  assert.deepEqual([!two.ok && two.code, !two.ok && two.counted, lateLink.calls.stored.length, lateLink.calls.cancelled.length], ["counted-nothing", true, 0, 0]);
  assert.match(!two.ok ? two.message : "", /could not be read from fal: it took too long\. The upscale was counted/);
  // AI: the result is in but the time to store it has passed; no file is written.
  const lateStore = harness();
  let clock = start;
  lateStore.deps.now = () => new Date(clock);
  const call = lateStore.deps.callFal;
  lateStore.deps.callFal = async (body, deadlineAt) => {
    clock = start + UPSCALE_TIME_MS.storeEndBy + 1;
    return call(body, deadlineAt);
  };
  const three = await upscaleBackground(lateStore.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!three.ok && three.counted, lateStore.calls.stored.length, lateStore.calls.temps.length], [true, 0, 0]);
  assert.match(!three.ok ? three.message : "", /no time left to store the result/);
});

test("only a generated image this admin may read can be a source, and everything is checked before anything is sent", async () => {
  const sent = (h: Harness) => h.calls.fal.length + h.calls.enlarged.length + h.calls.started.length;
  // A picture or a link in the body: refused before the database is even asked.
  for (const body of [{ ...tempBody("ai"), image_url: "https://example.com/customer.jpg" }, { ...tempBody("ai"), image: "data:image/jpeg;base64,AAAA" }, { ...tempBody("free"), id: "https://example.com/a.jpg" }]) {
    const h = harness();
    const result = await upscaleBackground(h.deps, ADMIN, body);
    assert.deepEqual([!result.ok && result.code, !result.ok && result.status, h.calls.found.length, sent(h)], ["bad-input", 400, 0, 0]);
  }
  // An id that is not a generated image he may read (a customer photo's id, a proof's, another
  // admin's temporary image, a discarded one): the two tables answer nothing, so 404.
  const none = harness({ source: null });
  const one = await upscaleBackground(none.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!one.ok && one.code, !one.ok && one.status, none.calls.read.length, sent(none)], ["not-found", 404, 0, 0]);
  // A concept that belongs to another request than the one named.
  const crossed = harness({ source: { ...conceptSource, requestId: OTHER_REQUEST } });
  const two = await upscaleBackground(crossed.deps, ADMIN, conceptBody("ai"));
  assert.deepEqual([!two.ok && two.code, crossed.calls.read.length, sent(crossed)], ["not-found", 0, 0]);
  // The kinds must agree, and a temporary image never carries a request.
  const mixed = harness({ source: conceptSource });
  assert.equal(((await upscaleBackground(mixed.deps, ADMIN, tempBody("ai"))) as { code: string }).code, "not-found");
  const tempWithRequest = harness({ source: { ...conceptSource, kind: "temp" } });
  assert.equal(((await upscaleBackground(tempWithRequest.deps, ADMIN, tempBody("ai"))) as { code: string }).code, "not-found");
  // A concept only inside its own open Custom request.
  for (const request of [null, { id: REQUEST_ID, tier: "PERSONALIZED", status: "IN_DESIGN" }]) {
    const h = harness({ source: conceptSource, request });
    assert.deepEqual([((await upscaleBackground(h.deps, ADMIN, conceptBody("ai"))) as { code: string }).code, sent(h)], ["not-found", 0]);
  }
  for (const status of ["CANCELLED", "DECLINED", "EXPIRED", "DELIVERED"]) {
    const h = harness({ source: conceptSource, request: { id: REQUEST_ID, tier: "CUSTOM", status } });
    assert.deepEqual([((await upscaleBackground(h.deps, ADMIN, conceptBody("free"))) as { code: string }).code, sent(h)], ["closed", 0], status);
  }
  // An older WebP concept, a file that is too large, a file that is not what its row says.
  const webp = harness({ source: { ...conceptSource, mimeType: "image/webp" } });
  assert.deepEqual([((await upscaleBackground(webp.deps, ADMIN, conceptBody("ai"))) as { code: string }).code, webp.calls.read.length], ["not-eligible", 0]);
  const heavy = harness({ source: { ...conceptSource, sizeBytes: STORED_IMAGE_MAX_BYTES + 1 } });
  assert.deepEqual([((await upscaleBackground(heavy.deps, ADMIN, conceptBody("ai"))) as { code: string }).code, heavy.calls.read.length], ["not-eligible", 0]);
  for (const bytes of [null, new Uint8Array(0), new Uint8Array(STORED_IMAGE_MAX_BYTES + 1)]) {
    const h = harness({ bytes });
    assert.deepEqual([((await upscaleBackground(h.deps, ADMIN, tempBody("ai"))) as { code: string }).code, sent(h)], ["not-found", 0]);
  }
  for (const bytes of [pngOf(1638, 2048, 200), new TextEncoder().encode("<svg onload=alert(1)>")]) {
    const h = harness({ bytes });
    assert.deepEqual([((await upscaleBackground(h.deps, ADMIN, tempBody("ai"))) as { code: string }).code, sent(h)], ["not-eligible", 0]);
  }
  // The file's own header decides: already sharp enough at this piece size, or too big to double.
  const sharpEnough = harness({ bytes: jpegOf(2731, 4096, 500) });
  const three = await upscaleBackground(sharpEnough.deps, ADMIN, tempBody("free"));
  assert.match(!three.ok ? three.message : "", /already has about 341 pixels per inch at this piece size.*Nothing was counted\./);
  assert.equal(sent(sharpEnough), 0);
  const tooBig = harness({ bytes: jpegOf(4200, 5000, 500) });
  const four = await upscaleBackground(tooBig.deps, ADMIN, { ...tempBody("free"), filmWmm: 900, filmHmm: 1000 });
  assert.deepEqual([!four.ok && four.code, sent(tooBig)], ["not-eligible", 0]);
  // Not set up, not migrated, pressing too fast, already running.
  const noKey = harness({ falKey: false });
  const five = await upscaleBackground(noKey.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!five.ok && five.message, !five.ok && five.status, noKey.calls.found.length], [UPSCALE_NO_KEY_TEXT, 503, 0]);
  for (const mode of ["free", "ai"] as const) {
    const unmigrated = harness({ available: false });
    const result = await upscaleBackground(unmigrated.deps, ADMIN, tempBody(mode));
    assert.deepEqual([!result.ok && result.message, !result.ok && result.status, unmigrated.calls.found.length], [UPSCALE_MIGRATION_TEXT, 503, 0]);
  }
  const lateMigration = harness({ start: { ok: false, reason: "unavailable" } });
  assert.equal(((await upscaleBackground(lateMigration.deps, ADMIN, tempBody("free"))) as { message: string }).message, UPSCALE_MIGRATION_TEXT);
  const fast = harness({ allow: false });
  assert.deepEqual([((await upscaleBackground(fast.deps, ADMIN, tempBody("ai"))) as { code: string }).code, sent(fast)], ["too-fast", 0]);
  const busy = harness();
  busy.deps.begin("admin-a");
  assert.equal(((await upscaleBackground(busy.deps, ADMIN, tempBody("ai"))) as { code: string }).code, "busy");
  // ...and the lock is always given back afterwards.
  const again = harness({ source: null });
  await upscaleBackground(again.deps, ADMIN, tempBody("ai"));
  assert.equal(again.deps.begin("admin-a"), true);
});

// ─────────────────────────────────────────────────────────── the database

function upscaleDb() {
  const upscales: Record<string, unknown>[] = [];
  const wheres: Record<string, unknown>[] = [];
  const tables: string[] = [];
  let settings: Record<string, unknown> | null = null;
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) => Object.entries(where).every(([key, value]) => row[key] === value);
  const concepts: Record<string, unknown>[] = [
    { id: CONCEPT_ID, requestId: REQUEST_ID, runId: "run-3", objectKey: "k-concept", mimeType: "image/jpeg", width: 1638, height: 2048, sizeBytes: 900, discardedAt: null, deletedAt: null },
    { id: "gone", requestId: REQUEST_ID, runId: "run-3", objectKey: "k-gone", mimeType: "image/jpeg", width: 10, height: 10, sizeBytes: 9, discardedAt: new Date(), deletedAt: null },
  ];
  const temps: Record<string, unknown>[] = [
    { id: TEMP_ID, adminId: "admin-a", runId: "run-7", objectKey: "k-temp", mimeType: "image/png", width: 1024, height: 1536, sizeBytes: 800, deletedAt: null },
    { id: "theirs", adminId: "admin-b", runId: "run-8", objectKey: "k-theirs", mimeType: "image/png", width: 1024, height: 1536, sizeBytes: 800, deletedAt: null },
  ];
  const db = {
    designHelpUpscaleSettings: {
      findUnique: async () => settings,
      upsert: async (args: { create: Record<string, unknown> }) => void (settings = { ...args.create }),
    },
    designHelpUpscale: {
      count: async (args: { where: Record<string, unknown> }) => upscales.filter((row) => matches(row, args.where)).length,
      create: async (args: { data: Record<string, unknown> }) => {
        const row = { id: `up-${upscales.length + 1}`, ...args.data };
        upscales.push(row);
        return { id: row.id };
      },
      delete: async (args: { where: { id: string } }) => void upscales.splice(upscales.findIndex((row) => row.id === args.where.id), 1),
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => void Object.assign(upscales.find((row) => row.id === args.where.id)!, args.data),
    },
    designRequestConcept: {
      findFirst: async (args: { where: Record<string, unknown> }) => {
        tables.push("designRequestConcept");
        wheres.push(args.where);
        return concepts.find((row) => matches(row, args.where)) ?? null;
      },
    },
    designHelpTempImage: {
      findFirst: async (args: { where: Record<string, unknown> }) => {
        tables.push("designHelpTempImage");
        wheres.push(args.where);
        return temps.find((row) => matches(row, args.where)) ?? null;
      },
    },
  };
  const lines: string[] = [];
  return { access: designHelpAccess(() => db as unknown as DesignHelpDb, (line) => lines.push(line)), upscales, wheres, tables, lines };
}

test("a source is looked up in the two tables of generated images only, inside its own request or for its own admin", async () => {
  const { access, wheres, tables } = upscaleDb();
  assert.deepEqual(await access.findUpscaleSource("concept", CONCEPT_ID, "admin-a", REQUEST_ID), {
    kind: "concept", id: CONCEPT_ID, requestId: REQUEST_ID, runId: "run-3", objectKey: "k-concept", mimeType: "image/jpeg", width: 1638, height: 2048, sizeBytes: 900,
  });
  assert.deepEqual(wheres.at(-1), { id: CONCEPT_ID, requestId: REQUEST_ID, discardedAt: null, deletedAt: null });
  // Another request's id, a discarded concept, a concept asked for with no request: nothing.
  assert.equal(await access.findUpscaleSource("concept", CONCEPT_ID, "admin-a", OTHER_REQUEST), null);
  assert.equal(await access.findUpscaleSource("concept", "gone", "admin-a", REQUEST_ID), null);
  assert.equal(await access.findUpscaleSource("concept", CONCEPT_ID, "admin-a", null), null);
  // A temporary image: only its maker's, and never a concept's id.
  assert.deepEqual(await access.findUpscaleSource("temp", TEMP_ID, "admin-a", null), {
    kind: "temp", id: TEMP_ID, requestId: null, runId: "run-7", objectKey: "k-temp", mimeType: "image/png", width: 1024, height: 1536, sizeBytes: 800,
  });
  assert.deepEqual(wheres.at(-1), { id: TEMP_ID, adminId: "admin-a", deletedAt: null });
  assert.equal(await access.findUpscaleSource("temp", "theirs", "admin-a", null), null, "another admin's temporary image");
  assert.equal(await access.findUpscaleSource("temp", CONCEPT_ID, "admin-a", null), null);
  assert.equal(await access.findUpscaleSource("concept", TEMP_ID, "admin-a", REQUEST_ID), null);
  assert.deepEqual([...new Set(tables)].sort(), ["designHelpTempImage", "designRequestConcept"]);

  // In the source: the lookup names those two tables and no other, so a customer's photo, a
  // cutout or a proof (rows of DesignRequestFile and the proof tables) can never be a source.
  const access2 = withoutComments(read("src/lib/design-help/access.ts"));
  const lookup = access2.slice(access2.indexOf("async findUpscaleSource("), access2.indexOf("async usedOn("));
  assert.deepEqual([...lookup.matchAll(/getDb\(\)\.(\w+)/g)].map((m) => m[1]).sort(), ["designHelpTempImage", "designRequestConcept"]);
  for (const file of [...listFiles("src/lib/design-help"), "src/app/api/admin/design-help/upscale/route.ts", "src/components/admin/BackgroundUpscale.tsx"]) {
    assert.equal(/designRequestFile|DesignRequestFile|designRequestProof|proofImage|custom-request-files|requestFileUrl/.test(withoutComments(read(file))), false, file);
  }
  // The use case reads the bytes itself, from the key of the row it found.
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  assert.match(upscale, /const bytes = await deps\.readFile\(source\.objectKey\);/);
  assert.match(read("src/lib/design-help/runtime.server.ts"), /findSource: \(kind, id, adminId, requestId\) => access\.findUpscaleSource\(kind, id, adminId, requestId\),/);
});

test("AI upscales are counted per Chicago day and capped; free ones are written down and never counted", async () => {
  const { access, upscales } = upscaleDb();
  assert.equal(await access.upscaleAvailable(), true);
  assert.equal(await access.loadDailyAiUpscales(), 5);
  assert.equal(await access.saveDailyAiUpscales(2), true);
  assert.equal(await access.saveDailyAiUpscales(101), false);
  assert.equal(await access.loadDailyAiUpscales(), 2);
  const base = { adminId: "admin-a", day: "2026-12-04", sourceKind: "temp" as const, sourceId: TEMP_ID, requestId: null, sourceWidth: 1024, sourceHeight: 1536 };
  // Free: any number, never counted.
  for (let i = 0; i < 4; i += 1) {
    assert.deepEqual(await access.startUpscale({ ...base, mode: "free", model: null, cap: null }), { ok: true, upscaleId: `up-${i + 1}`, usedToday: 0 });
  }
  assert.equal(await access.aiUpscalesUsedOn("2026-12-04"), 0);
  // AI: two fit under the limit of 2, the third is refused and leaves no row.
  assert.deepEqual(await access.startUpscale({ ...base, mode: "ai", model: UPSCALE_MODEL, cap: 2 }), { ok: true, upscaleId: "up-5", usedToday: 1 });
  assert.deepEqual(await access.startUpscale({ ...base, mode: "ai", model: UPSCALE_MODEL, cap: 2 }), { ok: true, upscaleId: "up-6", usedToday: 2 });
  assert.deepEqual(await access.startUpscale({ ...base, mode: "ai", model: UPSCALE_MODEL, cap: 2 }), { ok: false, reason: "limit" });
  assert.equal(upscales.length, 6);
  assert.equal(await access.aiUpscalesUsedOn("2026-12-04"), 2);
  // What is written: ids, sizes and names. Never a picture, a storage key or a customer field.
  assert.deepEqual(Object.keys(upscales[4]!).sort(), ["adminId", "day", "id", "mode", "model", "requestId", "sourceHeight", "sourceId", "sourceKind", "sourceWidth"]);
  // Another day starts again; a cancelled one gives its place back; 0 switches AI off.
  assert.equal((await access.startUpscale({ ...base, day: "2026-12-05", mode: "ai", model: UPSCALE_MODEL, cap: 2 })).ok, true);
  await access.cancelUpscale("up-6");
  assert.equal(await access.aiUpscalesUsedOn("2026-12-04"), 1);
  assert.equal((await access.startUpscale({ ...base, mode: "ai", model: UPSCALE_MODEL, cap: 2 })).ok, true);
  assert.deepEqual(await access.startUpscale({ ...base, day: "2026-12-06", mode: "ai", model: UPSCALE_MODEL, cap: 0 }), { ok: false, reason: "limit" });
  await access.finishUpscale("up-5", { resultKind: "temp", resultId: "temp-new", resultWidth: 2048, resultHeight: 3072 });
  assert.deepEqual([upscales[4]!.resultId, upscales[4]!.resultWidth], ["temp-new", 2048]);
  // Two presses at once for the last place: written first, counted after, so never both.
  const racing: Record<string, unknown>[] = [];
  const slow = designHelpAccess(
    () =>
      ({
        designHelpUpscale: {
          count: async () => {
            const seen = racing.length;
            await new Promise((resolve) => setTimeout(resolve, 5));
            return Math.max(seen, racing.length);
          },
          create: async (args: { data: Record<string, unknown> }) => {
            const row = { id: `r-${racing.length + 1}`, ...args.data };
            racing.push(row);
            return { id: row.id };
          },
          delete: async (args: { where: { id: string } }) => void racing.splice(racing.findIndex((row) => row.id === args.where.id), 1),
        },
      }) as unknown as DesignHelpDb,
    () => undefined
  );
  const both = await Promise.all([1, 2].map(() => slow.startUpscale({ ...base, mode: "ai", model: UPSCALE_MODEL, cap: 1 })));
  assert.ok(both.filter((result) => result.ok).length <= 1);
  assert.ok(racing.length <= 1);
});

test("without migration 0016 nothing throws: upscaling says what is missing and everything else is as before", async () => {
  const lines: string[] = [];
  const missing = designHelpAccess(() => ({}) as DesignHelpDb, (line) => lines.push(line));
  assert.equal(await missing.upscaleAvailable(), false);
  assert.equal(await missing.loadDailyAiUpscales(), 5);
  assert.equal(await missing.saveDailyAiUpscales(5), false);
  assert.equal(await missing.aiUpscalesUsedOn("2026-12-04"), null);
  const start = { adminId: "a", day: "2026-12-04", mode: "free" as const, sourceKind: "temp" as const, sourceId: TEMP_ID, requestId: null, sourceWidth: 1, sourceHeight: 1, model: null, cap: null };
  assert.deepEqual(await missing.startUpscale(start), { ok: false, reason: "unavailable" });
  await missing.cancelUpscale("x");
  await missing.finishUpscale("x", { resultKind: "temp", resultId: "y", resultWidth: 1, resultHeight: 1 });
  const gone = () => Promise.reject(Object.assign(new Error("relation does not exist"), { code: "P2021" }));
  const unmigrated = designHelpAccess(
    () => ({ designHelpUpscale: { count: gone, create: gone, delete: gone, update: gone }, designHelpUpscaleSettings: { findUnique: gone, upsert: gone } }) as unknown as DesignHelpDb,
    (line) => lines.push(line)
  );
  assert.equal(await unmigrated.upscaleAvailable(), false);
  assert.equal(await unmigrated.loadDailyAiUpscales(), 5);
  assert.equal(await unmigrated.aiUpscalesUsedOn("2026-12-04"), null);
  assert.equal(lines.length, 0, "a table that is not there yet is not an error to log on every page");
  assert.deepEqual(await unmigrated.startUpscale(start), { ok: false, reason: "unavailable" });
  // The panel is told, and shows the sentence in place of the two buttons.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /const ready = await access\.upscaleAvailable\(\);/);
  assert.match(runtime, /upscale: await loadUpscalePanelInfo\(\),/);
  const controls = withoutComments(read("src/components/admin/BackgroundUpscale.tsx"));
  assert.match(controls, /\{!info\.ready \? \(\s*<p className=\{HELP\}>\{UPSCALE_MIGRATION_TEXT\}<\/p>/);
  assert.match(UPSCALE_MIGRATION_TEXT, /needs database migration 0016 .*Nothing was sent or counted\./);
  // Nothing of the new tables is read inside another write's transaction, or by the generator.
  const access = withoutComments(read("src/lib/design-help/access.ts"));
  assert.equal(/\$transaction/.test(access), false);
  assert.equal(/designHelpUpscale|upscale/i.test(withoutComments(read("src/lib/design-help/generate.ts"))), false);
});

test("migration 0016 adds two tables and alters nothing; names match the schema", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0015_design_help_temp_images") + 1], "0016_design_help_upscale");
  const sql = read("prisma/migrations/0016_design_help_upscale/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["DesignHelpUpscaleSettings", "DesignHelpUpscale"]);
  assert.equal(/ALTER TABLE|DROP |UPDATE |DELETE |INSERT |REFERENCES/.test(sql), false);
  const schema = read("prisma/schema.prisma");
  for (const table of ["DesignHelpUpscaleSettings", "DesignHelpUpscale"]) {
    const create = new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`).exec(sql);
    assert.ok(create, table);
    const columns = [...create[1]!.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]);
    const model = new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(model, table);
    const fields = [...model[1]!.replace(/^\s*\/\/\/.*$/gm, "").matchAll(/^\s+(\w+)\s+(\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(fields, columns, table);
  }
  assert.match(sql, /CHECK \("mode" IN \('ai', 'free'\)\)/);
  assert.match(sql, /CHECK \("sourceKind" IN \('concept', 'temp'\)\)/);
  assert.match(sql, /CHECK \("dailyAiUpscales" >= 0 AND "dailyAiUpscales" <= 100\)/);
  assert.match(sql, /CREATE INDEX "DesignHelpUpscale_day_mode_idx" ON "DesignHelpUpscale"\("day", "mode"\);/);
  assert.match(schema, /@@index\(\[day, mode\]\)\n\s+@@index\(\[sourceId\]\)/);
  // The earlier design-help tables gained no column.
  for (const [table, added] of [["DesignRequestConcept", /source|upscale/i], ["DesignHelpTempImage", /source|upscale/i], ["DesignHelpSettings", /upscale/i]] as [string, RegExp][]) {
    assert.equal(added.test(new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema)![1]!), false, table);
  }
});

// ─────────────────────────────────────────────────────────── the route, the panel, the editor

test("the route: admin first, same site, a 512-byte JSON body, never a form or a file", () => {
  const route = withoutComments(read("src/app/api/admin/design-help/upscale/route.ts"));
  const post = route.slice(route.indexOf("export async function POST"));
  const guard = post.indexOf("await assertAdminApi()");
  assert.ok(guard > 0);
  for (const later of ["sentFromThisSite(request.headers)", "isJsonBody(request.headers)", "readTextCapped(request", "upscaleBackground("]) {
    assert.ok(post.indexOf(later) > guard, later);
  }
  assert.match(post, /if \(error instanceof AdminAuthError\) return NOT_FOUND\(\);/);
  assert.match(post, /if \(!sentFromThisSite\(request\.headers\)\) return NOT_FOUND\(\);/);
  assert.equal(/formData\(|FormData|arrayBuffer\(|request\.json\(|request\.text\(|blob\(/.test(route), false);
  assert.match(route, /readTextCapped\(request, UPSCALE_REQUEST_MAX_BYTES\)/);
  assert.match(route, /export const maxDuration = 60;/);
  assert.ok(UPSCALE_TIME_MS.service < UPSCALE_TIME_MS.fetchBy && UPSCALE_TIME_MS.fetchBy < UPSCALE_TIME_MS.encodeBy && UPSCALE_TIME_MS.encodeBy < UPSCALE_TIME_MS.storeEndBy && UPSCALE_TIME_MS.storeEndBy < 60_000);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.equal(route.includes("upscaleBackground(upscaleDeps(), { id: admin.id }, body)"), true);
  assert.deepEqual([...route.matchAll(/export async function (\w+)/g)].map((m) => m[1]), ["POST"]);
  assert.equal(UPSCALE_ROUTE, "/api/admin/design-help/upscale");
  assert.ok(fs.existsSync(path.join(ROOT, "src/app", UPSCALE_ROUTE, "route.ts")));
  // The answer names the stored result; it never carries the picture.
  assert.equal(/bytes|base64|objectKey/.test(post), false);
});

test("the Upscale controls post six fields to one address and never a file; the panel offers them only for generated images", () => {
  const controls = withoutComments(read("src/components/admin/BackgroundUpscale.tsx"));
  assert.equal((controls.match(/\bfetch\(/g) ?? []).length, 1);
  const post = /fetch\(UPSCALE_ROUTE, \{([\s\S]*?)\}\);/.exec(controls);
  assert.ok(post);
  assert.match(post[1]!, /method: "POST"/);
  assert.match(post[1]!, /body: upscaleRequestBody\(\{ source: source\.kind, id: source\.id, requestId: source\.kind === "concept" \? source\.requestId : null, mode, filmWmm, filmHmm \}\)/);
  assert.equal((controls.match(/body:/g) ?? []).length, 1, "nothing else is ever sent as a body");
  assert.equal(/FormData|\.toDataURL\(|toBlob\(|sendBeacon|XMLHttpRequest|WebSocket|"use server"|@\/app\/actions|localStorage|sessionStorage|atob\(|base64|createObjectURL|File\b/.test(controls), false);
  assert.deepEqual([...controls.matchAll(/from "([^"]+)";/g)].map((m) => m[1]).sort(), [
    "@/components/keepsake-editor/fields",
    "@/lib/design-help/routes",
    "@/lib/design-help/upscale",
    "react",
  ]);
  // Said before the press: what is sent, to whom, the model, and how it is billed.
  assert.match(controls, /Sends this one image to fal \(model \$\{UPSCALE_MODEL\}\)\. It is an AI-made background with no customer content; no photo and nothing a customer wrote is sent\. \$\{UPSCALE_RATE_TEXT\}/);
  assert.match(controls, /\$\{aiLeft\} of \$\{info\.dailyAi\} AI upscales left today\./);
  assert.match(controls, /Plain resampling on this server\. Nothing is sent anywhere and nothing is counted\. It adds pixels, not detail\./);
  // Pixels per inch before and after, for this piece.
  assert.match(controls, /about \{check\.ppiBefore\} pixels per inch\. Twice the size \(\{check\.width\} × \{check\.height\} px\)\s+gives about \{check\.ppiAfter\}\./);
  assert.match(controls, /\) : !check\.ok \? \(\s*<p className=\{HELP\}>\{check\.message\}<\/p>/);
  assert.match(controls, /Enlarge 2x \(free\)/);
  assert.match(controls, /Upscale 2x with AI \(fal\)/);
  assert.match(controls, /disabled=\{disabled \|\| aiProblem !== null\}/);
  assert.match(controls, /const aiProblem = !info\.aiConfigured\s+\? UPSCALE_NO_KEY_TEXT/);
  assert.match(controls, /aria-expanded=\{open\}/);
  // (Changed with review L6: the name a screen reader says starts with the words on the button.)
  assert.match(controls, /aria-label=\{`Upscale 2x with AI \(fal\): \$\{name\}`\}/);

  // The panel: a source is only ever a stored generated image (a concept of this request, or
  // a temporary image), named by id. Nothing else in the editor can reach the controls.
  const panel = withoutComments(read("src/components/admin/BackgroundGenerator.tsx"));
  assert.match(panel, /item\.conceptId && info\.requestId\s+\? \{ kind: "concept", id: item\.conceptId, requestId: info\.requestId \}\s+: item\.tempId\s+\? \{ kind: "temp", id: item\.tempId, requestId: null \}\s+: null;/);
  assert.equal((panel.match(/<UpscaleControls/g) ?? []).length, 1);
  assert.deepEqual([...panel.matchAll(/upscaleOf\(([^;]*?)\)\}/g)].map((m) => m[1]), [
    "sourceOf(item), name, item.w, item.h",
    '{ kind: "concept", id: concept.id, requestId: info.requestId! }, name, concept.width, concept.height',
  ]);
  assert.match(panel, /info\.upscale && source && !info\.requestClosed \? \(/);
  // The result is read back by its own GET, like every generated image, and listed apart.
  assert.match(panel, /const made = await toMade\(image, info\.requestId\);/);
  assert.match(panel, /Use upscaled version/);
  // (Changed with review L5: swapped only into the background it was made from.)
  assert.match(panel, /const swaps = \(item: Made\): boolean => Boolean\(onSwap && item\.from && placedId !== null && placedId === item\.from\.id\);/);
  assert.match(panel, /\{swaps\(item\) \? "Use upscaled version" : "Use as background"\}/);
  // The editor hands the panel no file to send; it gets a file back to place.
  const editor = withoutComments(read("src/components/keepsake-editor/KeepsakeEditor.tsx"));
  assert.match(editor, /placedId=\{placedBackgroundId\}\s+onSwap=\{swapBackground\}/);
  assert.match(editor, /dispatch\(\{ type: "swapBackground", id, fileName: file\.name, sourceId: detail\.sourceId, storedId: detail\.storedId, fromAspect, toAspect \}\);/);
  assert.equal(/BackgroundUpscale|UPSCALE_ROUTE|upscaleRequestBody/.test(editor), false);
  // No customer page, route or sentence knows about upscaling.
  const customerSide = [
    ...listFiles("src/app").filter((file) => !file.startsWith("src/app/adm/") && !file.startsWith("src/app/api/admin/")),
    ...listFiles("src/i18n"),
    "src/proxy.ts",
  ];
  assert.ok(customerSide.length > 80);
  for (const file of customerSide) {
    assert.equal(/designHelpUpscale|DesignHelpUpscale|design-help|upscale/i.test(read(file)), false, file);
  }
  const users = [...listFiles("src/lib"), ...listFiles("src/app"), ...listFiles("src/components")].filter((file) => /designHelpUpscale/.test(withoutComments(read(file))));
  assert.deepEqual(users, ["src/lib/design-help/access.ts"]);
});

test("settings: the AI upscale limit is saved behind the admin check and the page says what is sent and how it is billed", () => {
  const actions = withoutComments(read("src/app/adm/admin/(panel)/custom-orders/actions.ts"));
  const action = actions.slice(actions.indexOf("export async function saveUpscaleSettingsAction"), actions.indexOf("export async function saveImageServiceAction"));
  assert.ok(action.indexOf("await requireAdmin()") > 0 && action.indexOf("await requireAdmin()") < action.indexOf("saveDailyAiUpscales"));
  assert.match(action, /if \(!isValidDailyAiUpscales\(value\)\) \{/);
  assert.match(action, /Database migration 0016 \(design help upscale\) may not be applied yet\./);
  const page = read("src/app/adm/admin/(panel)/custom-orders/settings/page.tsx");
  assert.match(page, /<form action=\{saveUpscaleSettingsAction\}/);
  assert.match(page, /AI upscales allowed per day \(0 switches them off\)/);
  assert.match(page, /sends one AI-made background \(never a customer&apos;s photo\) to fal,\s+model \{UPSCALE_MODEL\}\. \{UPSCALE_RATE_TEXT\}/);
  assert.match(page, /“Enlarge 2x \(free\)” is done on this site and is never counted\./);
});

function image(id: string, patch: Partial<ImageBlock> = {}): ImageBlock {
  return { id, kind: "image", layer: "middle", fileName: `${id}.jpg`, isCustomerPhoto: false, xMm: 5, yMm: 6, widthMm: 40, rotationDeg: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, ...patch };
}

const STORED_A = "aaaaaaaa-1111-4ccc-8ddd-eeeeeeeeeeee";
const STORED_B = "bbbbbbbb-2222-4ccc-8ddd-eeeeeeeeeeee";
const SHAPE = 2048 / 1638;

// (Rewritten with review L5: a swap now names the stored image the upscaled version was made
// from and both shapes; what it keeps of the block is asserted exactly as before.)
test("Use upscaled version: the same block in the same place, size, crop and layer, still a generated background; one undo", () => {
  const start: Scene = { ...emptyScene(203, 254, 3), blocks: [image("i-photo", { isCustomerPhoto: true })] };
  const placed = reduce(start, { type: "setBackground", id: "i-bg1", fileName: "ai-background-ab12.jpg", sourceAspect: SHAPE, storedId: STORED_A });
  assert.equal((placed.blocks[0] as ImageBlock).storedId, STORED_A);
  // The admin moved and trimmed it by hand since.
  const moved = reduce(placed, { type: "update", id: "i-bg1", patch: { xMm: 2, yMm: -3, widthMm: 180, rotationDeg: 4, crop: { x: 0.1, y: 0.05, w: 0.8, h: 0.9 } } });
  const before = moved.blocks[0] as ImageBlock;
  const swap = { type: "swapBackground", id: "i-bg2", fileName: "ai-background-cd34.jpg", sourceId: STORED_A, storedId: STORED_B, fromAspect: SHAPE, toAspect: 4096 / 3276 } as const;
  const swapped = reduce(moved, swap);
  const after = swapped.blocks[0] as ImageBlock;
  assert.equal(swapped.blocks.length, 2);
  assert.deepEqual(after, { ...before, id: "i-bg2", fileName: "ai-background-cd34.jpg", storedId: STORED_B });
  assert.deepEqual([after.xMm, after.yMm, after.widthMm, after.rotationDeg, after.layer], [2, -3, 180, 4, "back"]);
  assert.deepEqual(after.crop, { x: 0.1, y: 0.05, w: 0.8, h: 0.9 });
  assert.equal(isGeneratedBackground(after), true);
  assert.deepEqual(swapped.blocks[1], moved.blocks[1], "the customer photo is untouched");
  // Kept in the project file, with the id it was placed from.
  const reopened = parseProjectFile(serializeProject(swapped)).blocks[0] as ImageBlock;
  assert.deepEqual([isGeneratedBackground(reopened), reopened.storedId], [true, STORED_B]);
  // One undo brings back the earlier file with the earlier block.
  const editor = reduceEditor(initialEditorState(moved), swap);
  assert.equal((editor.scene.blocks[0] as ImageBlock).id, "i-bg2");
  assert.deepEqual(reduceEditor(editor, { type: "undo" }).scene, moved);
  // No generated background in the design: nothing changes, and a picture added by hand
  // (whatever its name or layer) is never the one that is swapped.
  const byHand: Scene = { ...start, blocks: [image("i-own", { layer: "back", fileName: "ai-background-mine.jpg" }), image("i-photo", { isCustomerPhoto: true })] };
  assert.equal(reduce(byHand, { ...swap, id: "i-new" }), byHand);
  // An id already in use, a bad id, or no file name: nothing changes.
  assert.equal(reduce(moved, { ...swap, id: "i-photo" }), moved);
  assert.equal(reduce(moved, { ...swap, id: "Not An Id" }), moved);
  assert.equal(reduce(moved, { ...swap, fileName: "" }), moved);
  // A file of his own attached to the block afterwards makes it his: it can no longer be swapped.
  const own = reduce(swapped, { type: "update", id: "i-bg2", patch: { fileName: "my-own.jpg" } });
  assert.deepEqual([isGeneratedBackground(own.blocks[0]!), (own.blocks[0] as ImageBlock).storedId], [false, undefined]);
  assert.equal(reduce(own, { ...swap, id: "i-bg3", sourceId: STORED_B }), own);
});

test("review L5: an upscaled version is swapped only into the background it was made from, and only when the shape is the same", () => {
  const start: Scene = { ...emptyScene(203, 254, 3), blocks: [image("i-photo", { isCustomerPhoto: true })] };
  const placedA = reduce(start, { type: "setBackground", id: "i-bg1", fileName: "ai-background-a.jpg", sourceAspect: SHAPE, storedId: STORED_A });
  const swap = { type: "swapBackground", id: "i-bg2", fileName: "up.jpg", sourceId: STORED_A, storedId: STORED_B, fromAspect: SHAPE, toAspect: SHAPE } as const;
  // Made from another image than the one in the design (the reviewer's case: A is upscaled,
  // then B is placed, then "Use upscaled version" is pressed on A's result): nothing changes.
  const placedB = reduce(placedA, { type: "setBackground", id: "i-bg9", fileName: "ai-background-b.jpg", sourceAspect: 1, storedId: STORED_B });
  assert.equal(reduce(placedB, swap), placedB);
  // A background whose stored image is not known (an older project file, or a file whose
  // stored copy was already gone) is never swapped.
  const unknown = reduce(start, { type: "setBackground", id: "i-bg1", fileName: "ai-background-a.jpg", sourceAspect: SHAPE });
  assert.equal((unknown.blocks[0] as ImageBlock).storedId, undefined);
  assert.equal(reduce(unknown, swap), unknown);
  for (const storedId of [null, "", "not-an-id", "https://example.com/a.jpg", STORED_A.toUpperCase()]) {
    const odd = reduce(start, { type: "setBackground", id: "i-bg1", fileName: "a.jpg", sourceAspect: SHAPE, storedId });
    assert.equal((odd.blocks[0] as ImageBlock).storedId, undefined, String(storedId));
  }
  for (const sourceId of ["", "nope", "../x", STORED_B]) assert.equal(reduce(placedA, { ...swap, sourceId }), placedA, sourceId);
  // Another shape would not fit the block's crop: refused. A rounding difference is fine.
  assert.equal(reduce(placedA, { ...swap, toAspect: 1 }), placedA);
  assert.equal(reduce(placedA, { ...swap, toAspect: SHAPE * 1.02 }), placedA);
  assert.equal(reduce(placedA, { ...swap, toAspect: Number.NaN }), placedA);
  assert.equal(reduce(placedA, { ...swap, fromAspect: 0 }), placedA);
  assert.notEqual(reduce(placedA, { ...swap, toAspect: 4097 / 3276 }), placedA);
  assert.deepEqual([sameAspect(1.25, 1.25), sameAspect(1.25, 1.2504), sameAspect(1.25, 1.27), sameAspect(1, 0), sameAspect(Number.NaN, 1)], [true, true, false, false, false]);
  assert.equal(SAME_ASPECT_MARGIN, 0.005);
  // The new version's own stored id is carried when it is one; otherwise none is kept.
  const noId = reduce(placedA, { ...swap, storedId: null });
  assert.deepEqual([isGeneratedBackground(noId.blocks[0]!), (noId.blocks[0] as ImageBlock).storedId], [true, undefined]);
  // The project file takes an id only in the shape of one, and no other new field.
  const file = JSON.parse(serializeProject(placedA)) as { scene: { blocks: Record<string, unknown>[] } };
  const holder = file.scene ?? (file as unknown as { blocks: Record<string, unknown>[] });
  holder.blocks[0]!.storedId = "https://example.com/a.jpg";
  assert.throws(() => parseProjectFile(JSON.stringify(file)));

  // The panel offers the swap only for a matching background; otherwise the button is the usual one.
  const panel = withoutComments(read("src/components/admin/BackgroundGenerator.tsx"));
  assert.match(panel, /made\.from = \{ id: source\.id, w, h \};/);
  assert.match(panel, /\? onSwap\(item\.file, \{ sourceId: item\.from\.id, storedId: storedIdOf\(item\), sourceW: item\.from\.w, sourceH: item\.from\.h \}\)\s+: onUse\(item\.file, storedIdOf\(item\)\)\);/);
  assert.match(panel, /aria-label=\{swaps\(item\) \? `Use upscaled version: \$\{name\}` : `Use as background: \$\{name\}`\}/);
  assert.match(panel, /await onUse\(file, conceptId\);/);
  assert.equal(/hasGenerated/.test(panel), false);
  const editor = withoutComments(read("src/components/keepsake-editor/KeepsakeEditor.tsx"));
  assert.match(editor, /if \(!placedBackground \|\| placedBackgroundId === null \|\| placedBackgroundId !== detail\.sourceId\) \{\s+await setBackground\(file, detail\.storedId\);\s+return;/);
  assert.match(editor, /if \(!sameAspect\(fromAspect, toAspect\)\) \{/);
  assert.match(editor, /sourceAspect: image\.h \/ image\.w, storedId: storedId \?\? null \}\);/);
});

test("the real free enlargement: plain resampling to exactly twice the size, one JPEG (runs where sharp loads)", async (t) => {
  let sharp: typeof import("sharp") | null = null;
  try {
    sharp = (await import("sharp")).default;
    await sharp({ create: { width: 2, height: 2, channels: 3, background: "#fff" } }).png().toBuffer();
  } catch {
    sharp = null;
  }
  if (!sharp) {
    t.skip("sharp cannot be loaded on this machine, so the real enlargement is NOT tested here");
    return;
  }
  const width = 320;
  const height = 400;
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 37 + (i >> 5)) & 255;
  const source = new Uint8Array(await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 90 }).toBuffer());
  const out = await enlargeOnce(source, width * 2, height * 2, STORED_JPEG_QUALITY);
  assert.ok(out);
  assert.deepEqual(imagePixelSize(out), { width: 640, height: 800 });
  assert.deepEqual([out[0], out[1]], [0xff, 0xd8]);
  const meta = await sharp(out).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 640, 800]);
  // Something that is not an image gives null, never a throw.
  assert.equal(await enlargeOnce(new TextEncoder().encode("not an image"), 10, 10, 88), null);
});

test("the free enlargement is one pass on this server: no outside call, no loop, kept apart from the one encode", () => {
  const enlarge = withoutComments(read("src/lib/design-help/enlarge.server.ts"));
  assert.match(enlarge, /\.resize\(width, height, \{ kernel: "lanczos3", fit: "fill" \}\)\s+\.jpeg\(\{ quality \}\)/);
  assert.equal((enlarge.match(/\.jpeg\(/g) ?? []).length, 1);
  assert.equal(/\bfor \(|\bwhile \(|\bfetch\(|https?:|quality -|quality \*/.test(enlarge), false);
  assert.match(enlarge, /limitInputPixels: IMAGE_ENCODER_MAX_PIXELS/);
  // The use case asks for it once, and only in the free mode.
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  assert.equal((upscale.match(/deps\.enlarge\(/g) ?? []).length, 1);
  // (Changed with review M1: it is also the size check before an AI upscale, so it now comes
  // before the two modes part; it is still asked for once, and always before fal is called.)
  assert.ok(upscale.indexOf("deps.enlarge(") < upscale.indexOf("if (!ai) {") && upscale.indexOf("deps.enlarge(") < upscale.indexOf("deps.callFal("));
  assert.equal(/\bfor \(;;\)|\bwhile \(/.test(upscale.slice(upscale.indexOf("export async function upscaleBackground"))), false);
  // The background generator's own rule is unchanged: it never follows a returned link.
  const generator = withoutComments(read("src/lib/ai/visual-provider.ts"));
  assert.equal(/allowedFalMediaUrl|fetchAllowedImage|fal\.media/.test(generator), false);
  assert.equal(/allowedFalMediaUrl|fetchAllowedImage|fetchResult/.test(withoutComments(read("src/lib/design-help/generate.ts"))), false);
  assert.equal(/allowedFalMediaUrl|fetchAllowedImage/.test(withoutComments(read("src/lib/design-help/google-set.ts"))), false);
});

// ─────────────────────────────────────────────────────────── fixes after the AU-3c review

test("review M1: an AI upscale whose result could not be kept is refused before anything is sent or counted", async () => {
  // The plain enlargement of the same source, at the stored quality, is over 4 MB: fal is not called.
  const heavy = harness({ enlarge: (_bytes, width, height) => jpegOf(width, height, STORED_IMAGE_MAX_BYTES + 1) });
  const one = await upscaleBackground(heavy.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([one.ok, !one.ok && one.code, !one.ok && one.status, !one.ok && one.counted], [false, "too-large", 409, false]);
  assert.equal(!one.ok && one.message, UPSCALE_TOO_LARGE_TEXT);
  assert.match(UPSCALE_TOO_LARGE_TEXT, /too large for this picture.*over 4 MB.*Crop it or use a smaller piece size\. Nothing was sent or counted\./);
  assert.deepEqual([heavy.calls.fal.length, heavy.calls.fetched.length, heavy.calls.stored.length], [0, 0, 0]);
  assert.deepEqual(heavy.calls.enlarged, [[3276, 4096, STORED_JPEG_QUALITY]], "the estimate is one enlargement at the stored quality");
  assert.deepEqual(heavy.calls.cancelled, ["up-1"], "the day's place is given back");
  // Exactly at the cap it goes ahead.
  const edge = harness({ enlarge: (_bytes, width, height) => jpegOf(width, height, STORED_IMAGE_MAX_BYTES) });
  assert.equal((await upscaleBackground(edge.deps, ADMIN, tempBody("ai"))).ok, true);
  assert.equal(edge.calls.fal.length, 1);
  // The check itself could not be made (the enlarger failed, or gave something else): nothing is sent.
  for (const enlarge of [() => null, () => jpegOf(1638, 2048, 100), () => pngOf(3276, 4096, 100)]) {
    const blind = harness({ enlarge });
    const result = await upscaleBackground(blind.deps, ADMIN, tempBody("ai"));
    assert.deepEqual([!result.ok && result.code, !result.ok && result.counted, blind.calls.fal.length, blind.calls.cancelled], ["failed", false, 0, ["up-1"]]);
    assert.match(!result.ok ? result.message : "", /could not be checked on this server, so nothing was sent to fal.*Nothing was sent or counted\./);
  }
  // The check has its own, short time limit; out of time, nothing is sent.
  const slow = harness();
  slow.deps.enlarge = () => new Promise(() => undefined);
  const start = new Date("2026-12-04T18:00:00Z").getTime();
  slow.deps.now = () => new Date(start + UPSCALE_TIME_MS.preflightBy - 20);
  const late = await upscaleBackground(slow.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!late.ok && late.code, slow.calls.fal.length], ["failed", 0]);
  assert.ok(UPSCALE_TIME_MS.preflightBy < UPSCALE_TIME_MS.service);
  // In the source: the check and its two refusals come before the one call to fal.
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  const refusal = upscale.indexOf('return refuse(409, "too-large", UPSCALE_TOO_LARGE_TEXT);');
  assert.ok(upscale.indexOf("deps.enlarge(") < refusal && refusal < upscale.indexOf("deps.callFal("));
  // A too-big pixel count never gets this far: it is refused by the eligibility check.
  const huge = harness({ bytes: jpegOf(3300, 3300, 500) });
  const two = await upscaleBackground(huge.deps, ADMIN, { ...tempBody("ai"), filmWmm: 900, filmHmm: 900 });
  assert.deepEqual([!two.ok && two.code, huge.calls.enlarged.length, huge.calls.started.length, huge.calls.fal.length], ["not-eligible", 0, 0, 0]);
  // Said beside the AI button before the press.
  const controls = withoutComments(read("src/components/admin/BackgroundUpscale.tsx"));
  assert.match(controls, /AI upscales left today\. \$\{UPSCALE_SIZE_NOTE\}`\}/);
  assert.match(UPSCALE_SIZE_NOTE, /A result too large to store \(a file over 4 MB\) cannot be kept\..*before anything is sent or counted\./);
});

test("review M1: a paid result still over the cap gets ONE more encode at quality 80, then an honest answer", async () => {
  const link = { reached: true, problem: null, answer: { image: { url: "https://fal.media/files/a.png" } } } as const;
  const fetched: FetchedImage = { ok: true, image: { bytes: pngOf(3276, 4096, STORED_IMAGE_MAX_BYTES + 5), mimeType: "image/png" } };
  // Over at 88, under at 80: kept, and said.
  const saved = harness({ fal: link, fetched, encode: (quality) => jpegOf(3276, 4096, quality === STORED_JPEG_QUALITY ? STORED_IMAGE_MAX_BYTES + 9 : 3_000_000) });
  const one = await upscaleBackground(saved.deps, ADMIN, tempBody("ai"));
  assert.equal(one.ok, true);
  assert.deepEqual(saved.calls.qualities, [STORED_JPEG_QUALITY, UPSCALE_SECOND_QUALITY]);
  assert.equal(UPSCALE_SECOND_QUALITY, 80);
  assert.deepEqual(saved.calls.stored, [["temp", "image/jpeg", 3276, 4096]]);
  assert.match(one.ok ? one.notes.join(" ") : "", /still over 4 MB at quality 88, so it was re-written at quality 80, the same pixel size\./);
  // Over at both: no third try, counted, and said as it is.
  const lost = harness({ fal: link, fetched, encode: () => jpegOf(3276, 4096, STORED_IMAGE_MAX_BYTES + 9) });
  const two = await upscaleBackground(lost.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([two.ok, !two.ok && two.code, !two.ok && two.counted, lost.calls.encoded, lost.calls.stored.length], [false, "counted-nothing", true, 2, 0]);
  assert.match(!two.ok ? two.message : "", /still a file over 4 MB after two JPEG encodes \(quality 88, then 80\), so it could not be kept\. The upscale was counted/);
  // Fine at 88: no second pass. An encode that fails is not tried again either.
  const fine = harness({ fal: link, fetched });
  await upscaleBackground(fine.deps, ADMIN, tempBody("ai"));
  assert.deepEqual(fine.calls.qualities, [STORED_JPEG_QUALITY]);
  const broken = harness({ fal: link, fetched, encode: () => null });
  await upscaleBackground(broken.deps, ADMIN, tempBody("ai"));
  assert.equal(broken.calls.encoded, 1);
  // The free mode never gets a second pass (asserted above: one enlargement, no encode).
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  assert.equal((upscale.match(/quality: UPSCALE_SECOND_QUALITY/g) ?? []).length, 1);
  assert.equal((upscale.match(/prepareForStore\(/g) ?? []).length, 2);
});

/** An answer of fal's as `sendToFal` reads it. */
function falAnswer(status: number, body: string) {
  const bytes = new TextEncoder().encode(body);
  let read = false;
  return {
    ok: status >= 200 && status <= 299,
    status,
    headers: { get: () => null },
    body: { getReader: () => ({ read: async () => (read ? { done: true } : ((read = true), { done: false, value: bytes })), cancel: async () => undefined }) },
  };
}

test("review M2: the day's place is given back only when fal refused with a 4xx or was never reached", async () => {
  const body = falUpscaleBody("data:image/jpeg;base64,AAAA");
  const sent: { url: string; init: Record<string, unknown> }[] = [];
  const lines: string[] = [];
  const send = (fetchFn: FalFetch, deadlineAt = 10_000) => sendToFal({ fetchFn, key: "test-key-not-real", body, deadlineAt, nowMs: 9_000, log: (line) => lines.push(line) });
  const answering = (status: number, text: string): FalFetch => async (url, init) => {
    sent.push({ url, init });
    return falAnswer(status, text);
  };
  // 4xx: a plain refusal. Not reached, so the orchestrator takes the place back.
  for (const status of [400, 401, 403, 404, 413, 422, 429]) {
    const outcome = await send(answering(status, JSON.stringify({ detail: "image_url must be a valid URL" })));
    assert.deepEqual(outcome, { reached: false, why: "refused", statusClass: "4xx", detail: "image_url must be a valid URL" }, String(status));
  }
  // 5xx (504 too) and any other answer that is not a success: fal may have started. Counted.
  for (const status of [500, 502, 503, 504, 529, 302, 199]) {
    const outcome = await send(answering(status, "<html>upstream</html>"));
    assert.equal(outcome.reached, true, String(status));
    assert.deepEqual(outcome.reached && [outcome.problem, outcome.answer], ["server-error", null], String(status));
  }
  assert.deepEqual((await send(answering(503, "{}"))) as unknown, { reached: true, answer: null, problem: "server-error", statusClass: "5xx", detail: null });
  // The time limit after the call went out: counted.
  const hangs: FalFetch = (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  const keepAlive = setTimeout(() => undefined, 2_000);
  assert.deepEqual(await send(hangs, 9_030), { reached: true, answer: null, problem: "deadline" });
  clearTimeout(keepAlive);
  // Never connected: not reached. A connection that broke for any other reason: counted.
  for (const code of ["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]) {
    const down: FalFetch = async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code } });
    };
    assert.deepEqual(await send(down), { reached: false, why: "network", statusClass: null, detail: null }, code);
  }
  for (const error of [Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }), new Error("socket hang up"), new TypeError("fetch failed")]) {
    const cut: FalFetch = async () => {
      throw error;
    };
    assert.deepEqual(await send(cut), { reached: true, answer: null, problem: "connection-lost" });
  }
  // The time for the call had already passed: its own answer, and nothing is sent at all.
  let called = 0;
  const counting: FalFetch = async () => ((called += 1), falAnswer(200, "{}"));
  assert.deepEqual(await send(counting, 9_000), { reached: false, why: "no-time", statusClass: null, detail: null });
  assert.deepEqual(await send(counting, 8_000), { reached: false, why: "no-time", statusClass: null, detail: null });
  assert.equal(called, 0);
  // A success: the answer as it is; one that is not JSON is counted and said.
  assert.deepEqual(await send(answering(200, JSON.stringify({ image: { url: "https://fal.media/a.jpg" } }))), { reached: true, problem: null, answer: { image: { url: "https://fal.media/a.jpg" } } });
  assert.deepEqual(await send(answering(200, "not json")), { reached: true, answer: null, problem: "unexpected" });
  // What went out: one address, the key in a header, the body as built, no redirect followed.
  const first = sent[0]!;
  assert.equal(first.url, "https://fal.run/fal-ai/esrgan");
  const { signal, ...init } = first.init;
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(init, {
    method: "POST",
    headers: { Authorization: "Key test-key-not-real", "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    cache: "no-store",
  });
  // Nothing of the key, the body or fal's answer is in a log line.
  assert.ok(lines.length > 10);
  for (const line of lines) assert.equal(/test-key|base64|upstream|image_url/.test(line), false, line);

  // The use case: a 4xx and "never reached" are taken back; a 5xx, a 504 and a lost connection stay counted.
  const refused = harness({ fal: { reached: false, why: "refused", statusClass: "4xx", detail: null } });
  const one = await upscaleBackground(refused.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!one.ok && one.counted, refused.calls.cancelled], [false, ["up-1"]]);
  const serverError = harness({ fal: { reached: true, answer: null, problem: "server-error", statusClass: "5xx", detail: "Internal error" } });
  const two = await upscaleBackground(serverError.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!two.ok && two.code, !two.ok && two.counted, !two.ok && two.aiLeft, serverError.calls.cancelled], ["counted-nothing", true, 7, []]);
  assert.match(!two.ok ? two.message : "", /fal answered with an error of its own \(5xx: Internal error\), not a refusal\. The upscale was counted, because fal may have started the work\./);
  const cut = harness({ fal: { reached: true, answer: null, problem: "connection-lost" } });
  const three = await upscaleBackground(cut.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!three.ok && three.counted, cut.calls.cancelled], [true, []]);
  assert.match(!three.ok ? three.message : "", /connection to fal was lost after the image was sent/);
  const timedOut = harness({ fal: { reached: true, answer: null, problem: "deadline" } });
  const four = await upscaleBackground(timedOut.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!four.ok && four.status, !four.ok && four.counted, timedOut.calls.cancelled], [504, true, []]);
  // Review L8: the time for the call had passed. Its own sentence, nothing sent, nothing counted.
  const noTime = harness({ fal: { reached: false, why: "no-time", statusClass: null, detail: null } });
  const five = await upscaleBackground(noTime.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!five.ok && five.status, !five.ok && five.counted, noTime.calls.cancelled], [504, false, ["up-1"]]);
  assert.equal(!five.ok && five.message, "There was no time left to call fal, so nothing was sent. Nothing was counted.");
});

test("review L1: one number is the largest picture the encoder reads, and eligibility is tied to it", () => {
  assert.equal(UPSCALE_MAX_PIXELS, IMAGE_ENCODER_MAX_PIXELS);
  assert.equal(IMAGE_ENCODER_MAX_PIXELS, 40_000_000);
  // The encoder and the enlarger are given that constant, never a number of their own.
  for (const file of ["src/lib/design-help/encode.server.ts", "src/lib/design-help/enlarge.server.ts"]) {
    const source = withoutComments(read(file));
    assert.match(source, /limitInputPixels: IMAGE_ENCODER_MAX_PIXELS \}/, file);
    assert.equal(/limitInputPixels: \d/.test(source), false, file);
    assert.equal(/40_000_000|40000000/.test(source), false, file);
  }
  assert.match(withoutComments(read("src/lib/design-help/upscale.ts")), /export const UPSCALE_MAX_PIXELS = IMAGE_ENCODER_MAX_PIXELS;/);
  // Every size the eligibility check lets through is one the encoder will read, right up to the edge.
  for (const [width, height] of [[3162, 3162], [3163, 3162], [4096, 2441], [4096, 2442], [2000, 5000], [2001, 5000], [1638, 2048], [4096, 4096]] as [number, number][]) {
    const check = checkUpscale(width, height, 2000, 2000);
    const pixels = width * 2 * height * 2;
    const sidesFit = width * 2 <= UPSCALE_MAX_SIDE_PX && height * 2 <= UPSCALE_MAX_SIDE_PX;
    assert.equal(check.ok, sidesFit && pixels <= IMAGE_ENCODER_MAX_PIXELS, `${width} × ${height}`);
    if (check.ok) assert.ok(check.width * check.height <= IMAGE_ENCODER_MAX_PIXELS);
  }
});

test("review L2: a limit that could not be read refuses the AI mode; a stored 0 means off", async () => {
  const lines: string[] = [];
  const reading = (findUnique: () => Promise<unknown>) =>
    designHelpAccess(() => ({ designHelpUpscaleSettings: { findUnique } }) as unknown as DesignHelpDb, (line) => lines.push(line));
  // No row yet: the default. A stored 0: 0, never the default.
  assert.equal(await reading(async () => null).loadDailyAiUpscales(), 5);
  assert.equal(await reading(async () => ({ dailyAiUpscales: 0 })).loadDailyAiUpscales(), 0);
  assert.equal(await reading(async () => ({ dailyAiUpscales: 37 })).loadDailyAiUpscales(), 37);
  assert.equal(lines.length, 0);
  // The database did not answer (not "table missing"): null, and it is logged. Never the default.
  const down = reading(() => Promise.reject(Object.assign(new Error("connection closed"), { code: "P1001" })));
  assert.equal(await down.loadDailyAiUpscales(), null);
  assert.equal(lines.length, 1);
  // A stored value that is not a limit is not trusted either.
  for (const stored of [500, -1, 2.5, "5", null]) assert.equal(await reading(async () => ({ dailyAiUpscales: stored })).loadDailyAiUpscales(), null, String(stored));
  // The table is not there yet: the default (no upscale can be made then anyway).
  assert.equal(await reading(() => Promise.reject(Object.assign(new Error("no table"), { code: "P2021" }))).loadDailyAiUpscales(), 5);

  // The use case: the AI mode stops before anything is written, enlarged or sent.
  const unread = harness({ dailyAi: null });
  const one = await upscaleBackground(unread.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!one.ok && one.code, !one.ok && one.status, !one.ok && one.message, !one.ok && one.counted], ["limit-unreadable", 503, UPSCALE_LIMIT_UNREADABLE_TEXT, false]);
  assert.deepEqual([unread.calls.started.length, unread.calls.enlarged.length, unread.calls.fal.length], [0, 0, 0]);
  assert.match(UPSCALE_LIMIT_UNREADABLE_TEXT, /could not be read, so no AI upscale is made.*Nothing was sent or counted\./);
  // The free mode needs no limit and still works.
  const free = harness({ dailyAi: null });
  const two = await upscaleBackground(free.deps, ADMIN, tempBody("free"));
  assert.deepEqual([two.ok, two.ok && two.dailyAi], [true, null]);
  // A stored 0: off, said as off, nothing sent.
  const off = harness({ dailyAi: 0, start: { ok: false, reason: "limit" } });
  const three = await upscaleBackground(off.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([!three.ok && three.message, off.calls.fal.length, { ...off.calls.started[0] }.cap], [aiLimitReachedText(0), 0, 0]);
  // The panel offers no AI upscale when the limit is not known.
  const controls = withoutComments(read("src/components/admin/BackgroundUpscale.tsx"));
  assert.match(controls, /: info\.dailyAi === null\s+\? LIMIT_UNREADABLE_TEXT/);
  assert.match(withoutComments(read("src/lib/design-help/runtime.server.ts")), /aiLeft: used === null \|\| dailyAi === null \? null : runsLeft\(dailyAi, used\)/);
});

test("review L3: a source is read only when its storage key lies in the folder of its own kind", async () => {
  assert.deepEqual(GENERATED_FOLDERS, { concept: "custom-request-concepts", temp: "design-help-temp" });
  for (const [key, kind] of [
    ["local-private://custom-request-concepts/2f1c.jpg", "concept"],
    ["local-private://design-help-temp/2f1c.png", "temp"],
    ["https://abc123.private.blob.vercel-storage.com/custom-request-concepts/2f1c-AbC_9.jpg", "concept"],
    ["https://abc123.private.blob.vercel-storage.com/design-help-temp/2f1c-AbC9.png", "temp"],
  ] as const) {
    assert.equal(keyInGeneratedFolder(key, kind), true, key);
    assert.equal(keyInGeneratedFolder(key, kind === "concept" ? "temp" : "concept"), false, `${key} is not a ${kind === "concept" ? "temp" : "concept"}`);
  }
  for (const key of [
    "local-private://custom-request-files/photo.jpg", // a customer's photo
    "https://abc123.private.blob.vercel-storage.com/custom-request-files/photo.jpg",
    "https://abc123.private.blob.vercel-storage.com/custom-request-proofs/p.jpg",
    "local-private://custom-request-concepts/../custom-request-files/photo.jpg",
    "local-private://custom-request-concepts/sub/photo.jpg",
    "local-private://custom-request-concepts/",
    "local-private://custom-request-concepts",
    "local-private://custom-request-concepts-old/a.jpg",
    "https://abc123.private.blob.vercel-storage.com/custom-request-concepts/..%2Fcustom-request-files%2Fphoto.jpg",
    "https://abc123.private.blob.vercel-storage.com/x/custom-request-concepts/a.jpg",
    "https://abc123.private.blob.vercel-storage.com/custom-request-concepts/a.jpg?download=1",
    "https://user@abc123.private.blob.vercel-storage.com/custom-request-concepts/a.jpg",
    "http://abc123.private.blob.vercel-storage.com/custom-request-concepts/a.jpg",
    "custom-request-concepts/a.jpg",
    "/custom-request-concepts/a.jpg",
    "local-private://custom-request-concepts/a b.jpg",
    "local-private://custom-request-concepts\\a.jpg",
    "",
  ]) {
    assert.equal(keyInGeneratedFolder(key, "concept"), false, key);
  }
  for (const key of [null, undefined, 7, {}, "x".repeat(1100)]) assert.equal(keyInGeneratedFolder(key, "temp"), false);
  // The folder names are the ones generated images are written to.
  const runtime = read("src/lib/design-help/runtime.server.ts");
  assert.equal((runtime.match(/writePrivateImage\(kind === "concept" \? "custom-request-concepts" : "design-help-temp",/g) ?? []).length, 2);
  // The use case: a row pointing anywhere else is not read, whatever the tables said.
  for (const [source, body] of [
    [{ ...conceptSource, objectKey: "local-private://custom-request-files/photo.jpg" }, conceptBody("ai")],
    [{ ...conceptSource, objectKey: "local-private://design-help-temp/a.jpg" }, conceptBody("free")],
    [{ kind: "temp", id: TEMP_ID, requestId: null, runId: "r", objectKey: "local-private://custom-request-concepts/c.jpg", mimeType: "image/jpeg", width: 1638, height: 2048, sizeBytes: 900 }, tempBody("ai")],
  ] as [UpscaleSource, Record<string, unknown>][]) {
    const h = harness({ source });
    const result = await upscaleBackground(h.deps, ADMIN, body);
    assert.deepEqual([!result.ok && result.code, !result.ok && result.status, h.calls.read.length, h.calls.started.length, h.calls.fal.length], ["not-found", 404, 0, 0, 0]);
  }
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  assert.ok(upscale.indexOf("if (!keyInGeneratedFolder(source.objectKey, source.kind)) {") < upscale.indexOf("const bytes = await deps.readFile(source.objectKey);"));
});

test("review L4: a write to storage that is given up on is waited for and its file removed; later still, after the answer", async () => {
  const start = new Date("2026-12-04T18:00:00Z").getTime();
  // Lands just after the limit: removed before the answer goes out.
  const soon = harness();
  let clock = start;
  soon.deps.now = () => new Date(clock);
  soon.deps.storeImage = () => {
    // The write starts 20 ms before its limit and lands 40 ms after it.
    clock = start + UPSCALE_TIME_MS.storeEndBy - 20;
    return new Promise((resolve) => setTimeout(() => resolve("local-private://design-help-temp/late.jpg"), 60));
  };
  const one = await upscaleBackground(soon.deps, ADMIN, tempBody("ai"));
  assert.deepEqual([one.ok, !one.ok && one.status, !one.ok && one.counted], [false, 504, true]);
  assert.match(!one.ok ? one.message : "", /Storing the result took too long and was given up/);
  assert.deepEqual(soon.calls.removed, ["local-private://design-help-temp/late.jpg"]);
  assert.deepEqual([soon.calls.later.length, soon.calls.temps.length], [0, 0], "no row, and nothing left for later");
  // Still going when the clean-up time ends: handed to the host to finish after the answer.
  const never = harness();
  let at = start;
  never.deps.now = () => new Date(at);
  let land: (key: string | null) => void = () => undefined;
  never.deps.storeImage = () => {
    at = start + UPSCALE_TIME_MS.storeEndBy - 20;
    setTimeout(() => (at = start + UPSCALE_TIME_MS.cleanUpBy - 15), 5);
    return new Promise((resolve) => (land = resolve));
  };
  const two = await upscaleBackground(never.deps, ADMIN, tempBody("free"));
  assert.deepEqual([two.ok, !two.ok && two.counted, never.calls.removed.length, never.calls.later.length], [false, false, 0, 1]);
  land("local-private://design-help-temp/very-late.jpg");
  await never.calls.later[0]!();
  assert.deepEqual(never.calls.removed, ["local-private://design-help-temp/very-late.jpg"]);
  // A write that failed outright left no file: nothing to remove, nothing for later.
  const failed = harness({ storeKey: null });
  const three = await upscaleBackground(failed.deps, ADMIN, tempBody("free"));
  assert.deepEqual([!three.ok && three.status, failed.calls.removed.length, failed.calls.later.length], [502, 0, 0]);
  assert.ok(UPSCALE_TIME_MS.storeEndBy < UPSCALE_TIME_MS.cleanUpBy && UPSCALE_TIME_MS.cleanUpBy < 60_000);
  // No removal is left detached in the use case, and a removal that fails is written down to
  // be tried again by "Delete expired files" (removeStoredFile does that), and only said by
  // folder-free words in the log: never the key.
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  assert.equal(/void storing|storing\.then\(/.test(upscale), false);
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  const deps = runtime.slice(runtime.indexOf("export function upscaleDeps"));
  assert.match(deps, /async removeFile\(objectKey\) \{\s+const gone = await removeStoredFile\(objectKey\);/);
  assert.equal(/console\.\w+\([^)]*objectKey/.test(deps), false);
  assert.match(deps, /afterAnswer\(work\) \{[\s\S]*?after\(run\);/);
  assert.match(read("src/lib/custom-orders/runtime.ts"), /if \(!gone\) await prismaCustomRequestStore\.trackOrphan\(objectKey\)/);
});

test("review L6: each button's name starts with its label, its reason is tied to it, and focus comes back", () => {
  const controls = withoutComments(read("src/components/admin/BackgroundUpscale.tsx"));
  // Label in name: what is seen on the button is what its name begins with.
  for (const [label, name] of [
    ["Upscale…", "aria-label={`Upscale… ${name}`}"],
    ["Enlarge 2x (free)", "aria-label={`Enlarge 2x (free): ${name}`}"],
    ["Upscale 2x with AI (fal)", "aria-label={`Upscale 2x with AI (fal): ${name}`}"],
  ]) {
    assert.ok(controls.includes(name), name);
    assert.ok(new RegExp(`>\\s*${label.replace(/[()…]/g, "\\$&")}\\s*</button>`).test(controls), label);
  }
  // The sentence under each button (what it does, or why it is off) is that button's description.
  assert.match(controls, /aria-describedby=\{freeHelpId\}[\s\S]*?<p id=\{freeHelpId\} className=\{HELP\}>/);
  assert.match(controls, /disabled=\{disabled \|\| aiProblem !== null\}[\s\S]*?aria-describedby=\{aiHelpId\}[\s\S]*?<p id=\{aiHelpId\} className=\{HELP\}>\s+\{aiProblem \?\?/);
  // After a press, the keyboard's place goes back to "Upscale…" once the buttons work again.
  assert.match(controls, /ref=\{toggle\}/);
  assert.match(controls, /if \(returnFocus\.current && !disabled\) \{\s+returnFocus\.current = false;\s+toggle\.current\?\.focus\(\);/);
  assert.match(controls, /\} finally \{\s+returnFocus\.current = true;\s+onBusy\(false, ""\);/);
});

test("review L7: the encoder and the enlarger stop by themselves, and the route has its time and memory on the host", () => {
  const encode = withoutComments(read("src/lib/design-help/encode.server.ts"));
  const enlarge = withoutComments(read("src/lib/design-help/enlarge.server.ts"));
  assert.match(encode, /\.jpeg\(\{ quality \}\)\s+\.timeout\(\{ seconds: ENCODE_TIMEOUT_SECONDS \}\)\s+\.toBuffer\(\)/);
  assert.match(enlarge, /\.jpeg\(\{ quality \}\)\s+\.timeout\(\{ seconds: ENLARGE_TIMEOUT_SECONDS \}\)\s+\.toBuffer\(\)/);
  const seconds = (source: string) => Number(/_TIMEOUT_SECONDS = (\d+);/.exec(source)?.[1]);
  for (const source of [encode, enlarge]) {
    assert.ok(seconds(source) >= 5 && seconds(source) * 1_000 < UPSCALE_TIME_MS.storeEndBy, "inside the run's own clock");
  }
  const vercel = JSON.parse(read("vercel.json")) as { functions: Record<string, { memory?: number; maxDuration?: number }> };
  const route = vercel.functions["src/app/api/admin/design-help/upscale/route.ts"];
  assert.deepEqual(route, { memory: 1024, maxDuration: 60 });
  assert.match(read("src/app/api/admin/design-help/upscale/route.ts"), /export const maxDuration = 60;/);
  assert.match(read("src/app/api/admin/design-help/backgrounds/route.ts"), /export const maxDuration = 60;/);
});

test("review L10: hostile addresses never reach another host", () => {
  // Written in capitals, it is still the same host and nothing else.
  assert.equal(allowedFalMediaUrl("HTTPS://FAL.MEDIA/files/a.png")?.hostname, "fal.media");
  assert.equal(allowedFalMediaUrl("https://V3.Fal.Media/files/a.png")?.hostname, "v3.fal.media");
  // An "@" after the path has started names no host.
  for (const tail of ["#@evil.example", "?@evil.example", "?next=https://evil.example", "#https://evil.example"]) {
    const url = allowedFalMediaUrl(`https://fal.media/files/a.png${tail}`);
    assert.deepEqual([url?.hostname, url?.username, url?.port], ["fal.media", "", ""], tail);
  }
  for (const no of [
    "https://fal%2emedia/files/a.png", // percent-encoded dot
    "https://fal%2Emedia/files/a.png",
    "https://fal.media%2eevil.example/files/a.png",
    "https://fal.media%2fevil.example/files/a.png",
    "https://%66al.media/files/a.png",
    "https:/fal.media/files/a.png", // one slash
    "https:fal.media/files/a.png", // no slash
    "https:///fal.media/files/a.png",
    "https://fal.media\u0000/files/a.png", // control characters
    "https://fal.media\u0000.evil.example/a.png",
    "https://fal.media/files/a\u0001.png",
    "https://fal.media/files/a\u007f.png",
    "https://fal.media\t/files/a.png",
    "https://fal.media\n.evil.example/a.png",
    "https://fal。media/files/a.png", // ideographic full stop
    "https://fal．media/files/a.png", // full-width full stop
    "https://ｆal.media/files/a.png", // full-width letter
    "https://fal­.media/files/a.png", // soft hyphen
    "https://fal​.media/files/a.png", // zero-width space
    "https://fal.media​/files/a.png",
    "https://v3.fal.media:/files/a.png", // empty port
    "https://@fal.media/files/a.png", // empty user info
    "https://:@fal.media/files/a.png",
    "https://evil.example#@fal.media/files/a.png",
    "https://evil.example?@fal.media/files/a.png",
    "https://evil.example/@fal.media/files/a.png",
    "https://0x7f.1/files/a.png", // a number that is an address
    "https://2130706433/files/a.png",
    "https://xn--fl-5ia.media/files/a.png", // punycode look-alike
    "https://xn--fal-media.example/files/a.png",
    "https://fal.media.:443/files/a.png",
    "https://FAL.MEDIA./files/a.png",
  ]) {
    assert.equal(allowedFalMediaUrl(no), null, JSON.stringify(no).slice(0, 70));
  }
});

test("review L10: a real redirect is not followed (a stand-in server on this machine only)", async (t) => {
  let targetHits = 0;
  const picture = jpegOf(64, 64, 600);
  const server = http.createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { Location: "/target", "Content-Type": "image/jpeg" });
      response.end();
    } else if (request.url === "/target") {
      targetHits += 1;
      response.writeHead(200, { "Content-Type": "image/jpeg" });
      response.end(picture);
    } else {
      response.writeHead(200, { "Content-Type": "image/jpeg", "X-Cookie-Seen": request.headers.cookie ?? "", "X-Auth-Seen": request.headers.authorization ?? "" });
      response.end(picture);
    }
  });
  const port = await new Promise<number | null>((resolve) => {
    server.once("error", () => resolve(null));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : null);
    });
  });
  if (port === null) {
    t.skip("this machine does not allow a local server, so the real redirect is NOT tested here");
    return;
  }
  try {
    // The site's own way of fetching (runtime.server.ts hands `fetch` over exactly like this).
    const seen: Response[] = [];
    const fetchFn = (async (address: string, init: RequestInit) => {
      const response = await fetch(address, init);
      seen.push(response);
      return response;
    }) as unknown as Parameters<typeof fetchAllowedImage>[1]["fetchFn"];
    const at = (path: string) => fetchAllowedImage(new URL(`http://127.0.0.1:${port}${path}`), { fetchFn, maxBytes: 5_000, msLeft: 3_000 });
    assert.deepEqual(await at("/redirect"), { ok: false, why: "redirect" });
    assert.equal(targetHits, 0, "the place the redirect points to was never asked");
    const plain = await at("/plain");
    assert.equal(plain.ok, true);
    assert.equal(plain.ok && plain.image.bytes.byteLength, 600);
    // Nothing of ours went with the request.
    assert.deepEqual([seen[1]!.headers.get("x-cookie-seen"), seen[1]!.headers.get("x-auth-seen")], ["", ""]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("review L11: old upscale notes are removed with “Delete expired files”, and a request's notes stop naming it when its files go", async () => {
  const rows: Record<string, unknown>[] = [
    { id: "u1", requestId: REQUEST_ID, sourceId: CONCEPT_ID, resultId: "c-up", createdAt: new Date("2026-08-01T00:00:00Z") },
    { id: "u2", requestId: REQUEST_ID, sourceId: "c-other", resultId: null, createdAt: new Date("2026-12-01T00:00:00Z") },
    { id: "u3", requestId: OTHER_REQUEST, sourceId: "c-third", resultId: CONCEPT_ID, createdAt: new Date("2026-12-02T00:00:00Z") },
    { id: "u4", requestId: null, sourceId: TEMP_ID, resultId: "t-up", createdAt: new Date("2026-12-03T00:00:00Z") },
  ];
  const calls: Record<string, unknown>[] = [];
  const db = {
    designHelpUpscale: {
      deleteMany: async (args: { where: { createdAt: { lt: Date } } }) => {
        calls.push(args);
        const before = rows.length;
        for (let i = rows.length - 1; i >= 0; i -= 1) if ((rows[i]!.createdAt as Date) < args.where.createdAt.lt) rows.splice(i, 1);
        return { count: before - rows.length };
      },
      updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        calls.push(args);
        let count = 0;
        for (const row of rows) {
          const either = args.where.OR as Record<string, unknown>[] | undefined;
          const hit = either ? row.requestId !== null && either.some((one) => Object.entries(one).every(([key, value]) => row[key] === value)) : row.requestId === args.where.requestId;
          if (hit) {
            Object.assign(row, args.data);
            count += 1;
          }
        }
        return { count };
      },
    },
  };
  const lines: string[] = [];
  const access = designHelpAccess(() => db as unknown as DesignHelpDb, (line) => lines.push(line));
  // A concept's file was deleted: notes made from it or as it no longer name the request.
  await access.detachUpscalesOfConcept(CONCEPT_ID);
  assert.deepEqual(rows.map((row) => row.requestId), [null, REQUEST_ID, null, null]);
  assert.deepEqual(calls[0], { where: { requestId: { not: null }, OR: [{ sourceId: CONCEPT_ID }, { resultId: CONCEPT_ID }] }, data: { requestId: null } });
  // "Delete this request's files now": every note of that request.
  await access.detachUpscalesOfRequest(REQUEST_ID);
  assert.deepEqual(rows.map((row) => row.requestId), [null, null, null, null]);
  assert.deepEqual(calls[1], { where: { requestId: REQUEST_ID }, data: { requestId: null } });
  // Older than the date given: gone. Newer ones stay (today's count needs them).
  assert.equal(await access.pruneUpscales(new Date("2026-09-05T00:00:00Z")), 1);
  assert.deepEqual(rows.map((row) => row.id), ["u2", "u3", "u4"]);
  // Without the table, or with the database down, nothing throws.
  const missing = designHelpAccess(() => ({}) as DesignHelpDb, (line) => lines.push(line));
  assert.equal(await missing.pruneUpscales(new Date()), 0);
  await missing.detachUpscalesOfRequest(REQUEST_ID);
  await missing.detachUpscalesOfConcept(CONCEPT_ID);
  const gone = () => Promise.reject(Object.assign(new Error("no table"), { code: "P2021" }));
  const unmigrated = designHelpAccess(() => ({ designHelpUpscale: { deleteMany: gone, updateMany: gone } }) as unknown as DesignHelpDb, (line) => lines.push(line));
  assert.equal(await unmigrated.pruneUpscales(new Date()), 0);
  await unmigrated.detachUpscalesOfRequest(REQUEST_ID);
  assert.equal(lines.length, 0);
  // Wired: 90 days, on the retention button; detached where a request's concept files are deleted.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /export const UPSCALE_NOTES_KEEP_DAYS = 90;/);
  assert.match(runtime, /access\.pruneUpscales\(new Date\(Date\.now\(\) - UPSCALE_NOTES_KEEP_DAYS \* 24 \* 60 \* 60 \* 1000\)\)/);
  const deleteNow = runtime.slice(runtime.indexOf("export async function deleteConceptFilesOf"), runtime.indexOf("export function deleteExpiredConceptFiles"));
  assert.match(deleteNow, /await access\.detachUpscalesOfRequest\(requestId\);/);
  const expired = runtime.slice(runtime.indexOf("export function deleteExpiredConceptFiles"), runtime.indexOf("export async function readTempImage"));
  assert.match(expired, /await access\.markDeleted\(conceptId, now\);\s+await access\.detachUpscalesOfConcept\(conceptId\);/);
  const actions = withoutComments(read("src/app/adm/admin/(panel)/custom-orders/actions.ts"));
  const button = actions.slice(actions.indexOf("export async function deleteExpiredFilesAction"));
  assert.ok(button.indexOf("await requireAdmin()") < button.indexOf("await runRetentionSweep();"));
  assert.ok(button.indexOf("await runRetentionSweep();") > 0 && button.indexOf("await runRetentionSweep();") < button.indexOf("finish("));
  // The shared retention pass (also run daily, Wave 0b SEC-M2) prunes the old upscale notes.
  assert.match(read("src/lib/retention/retentionSweep.ts"), /await pruneOldUpscaleNotes\(\);/);
});

test("review Q9: the AI limit starts at 5 a day, in the code, the migration and the schema, and the settings page says so", () => {
  assert.equal(DEFAULT_DAILY_AI_UPSCALES, 5);
  assert.match(read("prisma/migrations/0016_design_help_upscale/migration.sql"), /"dailyAiUpscales" INTEGER NOT NULL DEFAULT 5,/);
  assert.match(read("prisma/schema.prisma"), /dailyAiUpscales Int\s+@default\(5\)/);
  const page = read("src/app/adm/admin/(panel)/custom-orders/settings/page.tsx");
  assert.match(page, /The limit starts at \{DEFAULT_DAILY_AI_UPSCALES\} a day, kept low until a first bill shows what one upscale\s+costs; raise it here once you know\./);
  assert.match(page, /An upscale is counted unless fal refused it\s+outright or was never reached, even if nothing usable came back\./);
  assert.match(page, /defaultValue=\{dailyAiUpscales \?\? ""\}/);
});
