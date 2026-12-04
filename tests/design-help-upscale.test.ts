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
import path from "node:path";
import test from "node:test";
import { designHelpAccess, type DesignHelpDb } from "@/lib/design-help/access";
import { backgroundPpi } from "@/lib/design-help/background-request";
import { enlargeOnce } from "@/lib/design-help/enlarge.server";
import { imagePixelSize } from "@/lib/design-help/image-data";
import { STORED_IMAGE_MAX_BYTES, STORED_JPEG_QUALITY } from "@/lib/design-help/prepare";
import { UPSCALE_ROUTE } from "@/lib/design-help/routes";
import {
  DEFAULT_DAILY_AI_UPSCALES,
  FAL_MEDIA_HOSTS,
  UPSCALE_ENOUGH_PPI,
  UPSCALE_MAX_SIDE_PX,
  UPSCALE_MIGRATION_TEXT,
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
  parseUpscaleRequest,
  readFalUpscaleAnswer,
  upscaleBackground,
  upscaleRequestBody,
  type FalUpscaleOutcome,
  type FetchedImage,
  type UpscaleDeps,
  type UpscaleSource,
} from "@/lib/design-help/upscale";
import { initialEditorState, reduce, reduceEditor } from "@/lib/keepsake-editor/reducer";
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
  assert.equal(checkUpscale(4096, 3000, 2000, 1500).ok, true);
  assert.equal(checkUpscale(0, 0, 100, 100).ok, false);
});

// ─────────────────────────────────────────────────────────── what leaves for fal

test("what is sent to fal: the image itself as a data address and the factor, nothing else", () => {
  const uri = imageDataUri(SOURCE, "image/jpeg");
  assert.equal(uri, `data:image/jpeg;base64,${Buffer.from(SOURCE).toString("base64")}`);
  assert.deepEqual(falUpscaleBody(uri), { image_url: uri, scale: 2 });
  // A faithful upscaler, not one that invents detail.
  assert.equal(UPSCALE_MODEL, "fal-ai/esrgan");
  assert.equal(/clarity|creative|generative|aura/i.test(UPSCALE_MODEL), false);
  // A rate, said as listed and to be checked; never a price per image.
  assert.match(UPSCALE_RATE_TEXT, /\$0\.00111 per compute second, as listed on 4 Dec 2026, to be checked/);
  assert.equal(/per image/.test(UPSCALE_RATE_TEXT), false);

  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  const call = runtime.slice(runtime.indexOf("async function callFalUpscale"), runtime.indexOf("const upscaling = new Set"));
  assert.match(call, /fetch\(`https:\/\/fal\.run\/\$\{UPSCALE_MODEL\}`, \{/);
  assert.match(call, /body: JSON\.stringify\(body\),/);
  assert.equal((call.match(/\bfetch\(/g) ?? []).length, 1, "one address is called: the upscaler");
  assert.match(call, /redirect: "error"/);
  assert.match(call, /if \(!imageKeyUsable\(key\)\) return \{ reached: false/);
  // The key is in a header only and never logged; fal's body is never logged either.
  assert.equal(/console\.\w+\([^)]*(?:key|text|body)/i.test(call), false);
  assert.match(call, /console\.warn\("\[DesignHelp\] Upscale: refused,", statusClass\(response\.status\)\);/);
  // A time limit after the call was sent is counted; a refusal or no connection is not.
  assert.match(call, /return timedOut \? \{ reached: true, answer: null, problem: "deadline" \} : \{ reached: false, why: "network"/);
  assert.match(call, /return \{ reached: false, why: "refused", statusClass: statusClass\(response\.status\), detail: text \? falErrorDetail\(text\) : null \};/);
  // No copy is left in fal's own storage, and no address to our private store is ever made.
  for (const file of listFiles("src/lib/design-help")) {
    const source = withoutComments(read(file));
    assert.equal(/fal\.storage|storage\.upload|@fal-ai\/client|getDownloadUrl|generatePresignedUrl|access: "public"|signedUrl/i.test(source), false, file);
  }
  // The body the orchestrator hands over is built by falUpscaleBody from the stored bytes.
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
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
    fal: { image_url: string; scale: number }[];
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
    dailyAi?: number;
    allow?: boolean;
  } = {}
): Harness {
  const calls: Harness["calls"] = {
    found: [], read: [], started: [], cancelled: [], finished: [], enlarged: [], fal: [], falDeadlines: [], fetched: [], encoded: 0,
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
    loadDailyAi: async () => options.dailyAi ?? 10,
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
    encodeJpeg: async () => {
      calls.encoded += 1;
      return jpegOf(3276, 4096, 2_000_000);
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
  assert.deepEqual(Object.keys(calls.fal[0]!).sort(), ["image_url", "scale"]);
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
  for (const problem of ["deadline", "unexpected", "answer-too-large"] as const) {
    const late = harness({ fal: { reached: true, answer: null, problem } });
    const result = await upscaleBackground(late.deps, ADMIN, tempBody("ai"));
    assert.deepEqual([!result.ok && result.code, !result.ok && result.counted, !result.ok && result.aiLeft, late.calls.cancelled.length], ["counted-nothing", true, 7, 0], problem);
    assert.match(!result.ok ? result.message : "", /The upscale was counted, because fal accepted it\./);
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
  assert.equal(DEFAULT_DAILY_AI_UPSCALES, 10);
  assert.deepEqual([isValidDailyAiUpscales(0), isValidDailyAiUpscales(100), isValidDailyAiUpscales(101), isValidDailyAiUpscales(1.5), dailyAiUpscalesOrDefault("7")], [true, true, false, false, 10]);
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
  assert.equal(await access.loadDailyAiUpscales(), 10);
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
  assert.equal(await missing.loadDailyAiUpscales(), 10);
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
  assert.equal(await unmigrated.loadDailyAiUpscales(), 10);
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
  assert.match(controls, /aria-label=\{`Upscale \$\{name\} 2x with AI, sent to fal`\}/);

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
  assert.match(panel, /const placeUpscaled = \(item: Made\) => void \(hasGenerated && onSwap \? onSwap\(item\.file\) : onUse\(item\.file\)\);/);
  // The editor hands the panel no file to send; it gets a file back to place.
  const editor = withoutComments(read("src/components/keepsake-editor/KeepsakeEditor.tsx"));
  assert.match(editor, /hasGenerated=\{hasGeneratedBackground\}\s+onSwap=\{swapBackground\}/);
  assert.match(editor, /dispatch\(\{ type: "swapBackground", id, fileName: file\.name \}\);/);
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

test("Use upscaled version: the same block in the same place, size, crop and layer, still a generated background; one undo", () => {
  const start: Scene = { ...emptyScene(203, 254, 3), blocks: [image("i-photo", { isCustomerPhoto: true })] };
  const placed = reduce(start, { type: "setBackground", id: "i-bg1", fileName: "ai-background-ab12.jpg", sourceAspect: 2048 / 1638 });
  // The admin moved and trimmed it by hand since.
  const moved = reduce(placed, { type: "update", id: "i-bg1", patch: { xMm: 2, yMm: -3, widthMm: 180, rotationDeg: 4, crop: { x: 0.1, y: 0.05, w: 0.8, h: 0.9 } } });
  const before = moved.blocks[0] as ImageBlock;
  const swapped = reduce(moved, { type: "swapBackground", id: "i-bg2", fileName: "ai-background-cd34.jpg" });
  const after = swapped.blocks[0] as ImageBlock;
  assert.equal(swapped.blocks.length, 2);
  assert.deepEqual(after, { ...before, id: "i-bg2", fileName: "ai-background-cd34.jpg" });
  assert.deepEqual([after.xMm, after.yMm, after.widthMm, after.rotationDeg, after.layer], [2, -3, 180, 4, "back"]);
  assert.deepEqual(after.crop, { x: 0.1, y: 0.05, w: 0.8, h: 0.9 });
  assert.equal(isGeneratedBackground(after), true);
  assert.deepEqual(swapped.blocks[1], moved.blocks[1], "the customer photo is untouched");
  // Kept in the project file.
  assert.equal(isGeneratedBackground(parseProjectFile(serializeProject(swapped)).blocks[0]!), true);
  // One undo brings back the earlier file with the earlier block.
  const editor = reduceEditor(initialEditorState(moved), { type: "swapBackground", id: "i-bg2", fileName: "ai-background-cd34.jpg" });
  assert.equal((editor.scene.blocks[0] as ImageBlock).id, "i-bg2");
  assert.deepEqual(reduceEditor(editor, { type: "undo" }).scene, moved);
  // No generated background in the design: nothing changes, and a picture added by hand
  // (whatever its name or layer) is never the one that is swapped.
  const byHand: Scene = { ...start, blocks: [image("i-own", { layer: "back", fileName: "ai-background-mine.jpg" }), image("i-photo", { isCustomerPhoto: true })] };
  assert.equal(reduce(byHand, { type: "swapBackground", id: "i-new", fileName: "x.jpg" }), byHand);
  // An id already in use, a bad id, or no file name: nothing changes.
  assert.equal(reduce(moved, { type: "swapBackground", id: "i-photo", fileName: "x.jpg" }), moved);
  assert.equal(reduce(moved, { type: "swapBackground", id: "Not An Id", fileName: "x.jpg" }), moved);
  assert.equal(reduce(moved, { type: "swapBackground", id: "i-new", fileName: "" }), moved);
  // A file of his own attached to the block afterwards makes it his: it can no longer be swapped.
  const own = reduce(swapped, { type: "update", id: "i-bg2", patch: { fileName: "my-own.jpg" } });
  assert.equal(isGeneratedBackground(own.blocks[0]!), false);
  assert.equal(reduce(own, { type: "swapBackground", id: "i-bg3", fileName: "x.jpg" }), own);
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
  assert.match(enlarge, /limitInputPixels: 40_000_000/);
  // The use case asks for it once, and only in the free mode.
  const upscale = withoutComments(read("src/lib/design-help/upscale.ts"));
  assert.equal((upscale.match(/deps\.enlarge\(/g) ?? []).length, 1);
  assert.ok(upscale.indexOf("if (!ai) {") < upscale.indexOf("deps.enlarge(") && upscale.indexOf("deps.enlarge(") < upscale.indexOf("deps.callFal("));
  assert.equal(/\bfor \(;;\)|\bwhile \(/.test(upscale.slice(upscale.indexOf("export async function upscaleBackground"))), false);
  // The background generator's own rule is unchanged: it never follows a returned link.
  const generator = withoutComments(read("src/lib/ai/visual-provider.ts"));
  assert.equal(/allowedFalMediaUrl|fetchAllowedImage|fal\.media/.test(generator), false);
  assert.equal(/allowedFalMediaUrl|fetchAllowedImage|fetchResult/.test(withoutComments(read("src/lib/design-help/generate.ts"))), false);
  assert.equal(/allowedFalMediaUrl|fetchAllowedImage/.test(withoutComments(read("src/lib/design-help/google-set.ts"))), false);
});
