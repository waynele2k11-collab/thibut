/**
 * Design help, phase AU-3 (docs/ORDER_AUTOMATION_PLAN.md): the keepsake editor's background
 * generator. What these tests hold:
 *  - only a few checked fields can be sent, never a picture and never a customer's words;
 *  - the prompt is written by the server, with the no-text and no-people rules;
 *  - the daily limit, the missing-key and the missing-migration answers;
 *  - concepts are kept for Custom requests only, in a table no customer route reads;
 *  - "Use as background" replaces a generated background and never a block added by hand.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { designHelpAccess, type DesignHelpDb } from "@/lib/design-help/access";
import {
  BACKGROUND_REQUEST_MAX_BYTES,
  BACKGROUND_STYLES,
  IMAGES_PER_RUN,
  LOW_PPI,
  MOOD_MAX_CHARS,
  BACKGROUND_NEGATIVE_RULE,
  CALM_MIDDLE_RULE,
  backgroundPpi,
  backgroundRequestBody,
  buildBackgroundPrompt,
  chooseImageSize,
  cleanMood,
  describeColour,
  imageExtension,
  lowPpiNote,
  paletteWords,
  parseBackgroundRequest,
} from "@/lib/design-help/background-request";
import { MIGRATION_NEEDED_TEXT, NOT_CONFIGURED_TEXT, TEMP_MIGRATION_NEEDED_TEXT, imageKeyUsable } from "@/lib/design-help/config";
import { CONCEPT_SWEEP_MAX_PAGES, conceptRetentionCutoffs, sweepExpiredConcepts } from "@/lib/design-help/concept-retention";
import {
  GENERATION_BUSY_TEXT,
  REQUEST_CLOSED_TEXT,
  RUN_TIME_MS,
  conceptEventDetail,
  countedNothingText,
  generateBackgrounds,
  generationFailedText,
  keepsConcepts,
  type GenerateDeps,
} from "@/lib/design-help/generate";
import { droppedNotes, nothingUsableReason, notReached, statusClass, type BackgroundSetOutcome } from "@/lib/design-help/outcome";
import { decodeImageDataUri, imagePixelSize } from "@/lib/design-help/image-data";
import {
  DEFAULT_DAILY_RUNS,
  chicagoDay,
  dailyRunsOrDefault,
  isValidDailyRuns,
  limitReachedText,
  runsLeft,
} from "@/lib/design-help/limits";
import { paletteFromPixels } from "@/lib/design-help/palette";
import { STORED_IMAGE_MAX_BYTES } from "@/lib/design-help/prepare";
import { BACKGROUNDS_ROUTE, conceptUrl, isJsonBody, sentFromThisSite, tempImageUrl } from "@/lib/design-help/routes";
import { initialEditorState, reduce, reduceEditor } from "@/lib/keepsake-editor/reducer";
import {
  GENERATED_BACKGROUND_PREFIX,
  MAX_IMAGE_BLOCKS,
  canSetBackground,
  emptyScene,
  isGeneratedBackground,
  parseProjectFile,
  serializeProject,
  type ImageBlock,
  type Scene,
} from "@/lib/keepsake-editor/scene";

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

const REQUEST_ID = "11111111-2222-4333-8444-555555555555";
// AU-3b: a seventh field, the image service for one press ("Try with ..."); null is the setting.
const VALID = { mood: "soft gold lotus, calm, warm light", style: "lotus", palette: ["#C8A96E", "#3a2a12"], pieceWmm: 102, pieceHmm: 152, requestId: null, provider: null };

// ─────────────────────────────────────────────────────────── what may be sent

test("a generate request is seven named fields; anything else refuses the whole request", () => {
  const ok = parseBackgroundRequest(VALID);
  assert.ok(ok.ok);
  assert.deepEqual(ok.value, { ...VALID, palette: ["#c8a96e", "#3a2a12"] });
  assert.ok(parseBackgroundRequest({ ...VALID, requestId: REQUEST_ID.toUpperCase() }).ok);

  // A picture in any form, a prompt of the caller's own, or a customer's words: refused.
  for (const extra of ["image", "image_url", "file", "photo", "imageBase64", "prompt", "verseText", "names", "notes", "customerName", "wording"]) {
    const refused = parseBackgroundRequest({ ...VALID, [extra]: "x" });
    assert.equal(refused.ok, false, extra);
    assert.match((refused as { message: string }).message, /Pictures and other fields are not accepted/);
  }
  for (const bad of [null, "text", 5, [], [VALID]]) assert.equal(parseBackgroundRequest(bad).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, style: "anything" }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, palette: ["red"] }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, palette: ["#fff"] }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, palette: Array(7).fill("#ffffff") }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, palette: "#ffffff" }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, pieceWmm: 5 }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, pieceHmm: "152" }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, pieceHmm: Number.NaN }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, requestId: "not-an-id" }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, requestId: 7 }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, mood: 7 }).ok, false);
  assert.equal(parseBackgroundRequest({ ...VALID, mood: "x".repeat(MOOD_MAX_CHARS * 4 + 1) }).ok, false);
  // An empty mood is allowed: the style alone makes a prompt.
  assert.ok(parseBackgroundRequest({ ...VALID, mood: "" }).ok);
  // The image service for one press is one of two fixed names, or absent; never an address.
  for (const provider of ["google", "fal", null]) {
    const chosen = parseBackgroundRequest({ ...VALID, provider });
    assert.ok(chosen.ok);
    assert.equal(chosen.value.provider, provider);
  }
  const { provider: _omitted, ...withoutProvider } = VALID;
  void _omitted;
  const absent = parseBackgroundRequest(withoutProvider);
  assert.ok(absent.ok);
  assert.equal(absent.value.provider, null);
  for (const bad of ["openai", "Google", "https://example.com", "", 1, {}, ["fal"]]) {
    assert.equal(parseBackgroundRequest({ ...VALID, provider: bad }).ok, false, JSON.stringify(bad));
  }
});

test("the mood line: one bounded line of letters and plain punctuation, never an address or a file", () => {
  assert.equal(cleanMood("  soft   gold lotus,\tcalm  "), "soft gold lotus, calm");
  assert.equal(cleanMood("sen vàng dịu, ấm áp"), "sen vàng dịu, ấm áp");
  assert.equal(cleanMood("calm" + String.fromCharCode(0, 7, 27, 0x200b, 0x202e) + "light"), "calm light");
  assert.equal(cleanMood("gold <script>alert(1)</script> {x} `y` \"z\""), "gold script alert 1 script x y z");
  assert.ok((cleanMood("m".repeat(500)) ?? "").length <= MOOD_MAX_CHARS);
  // What is plainly not a mood goes: email-shaped words, and four or more digits in a row
  // (a year, a phone or an order number), with or without separators. Short numbers stay.
  assert.equal(cleanMood("warm gold for lan.nguyen@example.net please"), null, "an address ending is refused outright");
  assert.equal(cleanMood("warm gold for lan@home please"), "warm gold for please");
  assert.equal(cleanMood("gold 1975 lotus"), "gold lotus");
  assert.equal(cleanMood("call 214-555-0199 now"), "call now");
  assert.equal(cleanMood("order TBR 12 34 56"), "order TBR");
  assert.equal(cleanMood("3 lotus flowers, 2 birds"), "3 lotus flowers, 2 birds");
  assert.equal(imageExtension("image/webp"), "webp");
  assert.equal(imageExtension("image/png"), "png");
  assert.equal(imageExtension("image/jpeg"), "jpg");
  for (const address of [
    "see https://example.com/a.png",
    "http://x",
    "www.example.org picture",
    "data:image/png;base64,AAAA",
    "blob:abc",
    "like the one on thibut.com",
    "base64 AAAA",
    "ftp://host/file",
  ]) {
    assert.equal(cleanMood(address), null, address);
    assert.equal(parseBackgroundRequest({ ...VALID, mood: address }).ok, false, address);
  }
});

test("the body the panel posts is those fields and nothing else", () => {
  const parsed = parseBackgroundRequest(VALID);
  assert.ok(parsed.ok);
  const body = JSON.parse(backgroundRequestBody({ ...parsed.value, extra: "x" } as never));
  assert.deepEqual(Object.keys(body).sort(), ["mood", "palette", "pieceHmm", "pieceWmm", "provider", "requestId", "style"]);
  assert.ok(backgroundRequestBody(parsed.value).length < BACKGROUND_REQUEST_MAX_BYTES);
  // The longest allowed request still fits the route's body limit.
  const longest = backgroundRequestBody({
    mood: "à".repeat(MOOD_MAX_CHARS),
    style: "warm-light",
    palette: Array(6).fill("#ffffff"),
    pieceWmm: 1000,
    pieceHmm: 1000,
    requestId: REQUEST_ID,
    provider: "google",
  });
  assert.ok(Buffer.byteLength(longest) < BACKGROUND_REQUEST_MAX_BYTES);
});

// ─────────────────────────────────────────────────────────── the prompt

test("the prompt is the fixed style, the mood, colour words and the two rules", () => {
  const prompt = buildBackgroundPrompt({ mood: "calm, warm light", style: "lotus", palette: ["#c8a96e", "#3a2a12", "#c8a96e"] });
  assert.ok(prompt.includes(BACKGROUND_STYLES.find((s) => s.id === "lotus")!.prompt));
  assert.ok(prompt.includes("Mood: calm, warm light."));
  // Review L6: one short negative line and a calm middle; nothing that names what it forbids
  // in detail (no list of scripts, seals or scrolls) and no mention of lettering to come.
  assert.ok(prompt.includes(BACKGROUND_NEGATIVE_RULE));
  assert.ok(prompt.includes(CALM_MIDDLE_RULE));
  assert.equal(BACKGROUND_NEGATIVE_RULE, "No writing of any kind, no symbols, no people or figures, no logos, no frames.");
  assert.equal(CALM_MIDDLE_RULE, "The middle of the image is calm, plain and empty.");
  assert.match(prompt, /^An abstract or natural decorative background: /);
  assert.equal(/portrait|lettering|calligraphy|seal|scroll|banner|signature|watermark/i.test(prompt), false);
  // Colours go as words: no hex, and each once.
  assert.equal(/#[0-9a-f]{6}/i.test(prompt), false);
  assert.match(prompt, /Colours: [a-z ]+, [a-z ]+\./);
  assert.equal(buildBackgroundPrompt({ mood: "", style: "plain", palette: [] }).includes("Mood:"), false);
  assert.equal(buildBackgroundPrompt({ mood: "", style: "plain", palette: [] }).includes("Colours:"), false);
});

test("colour words", () => {
  assert.equal(describeColour("#000000"), "black");
  assert.equal(describeColour("#ffffff"), "white");
  assert.equal(describeColour("#808080"), "grey");
  assert.equal(describeColour("#b71032"), "deep red");
  assert.equal(describeColour("#1e3a8a"), "deep blue");
  assert.equal(describeColour("#2e7d32"), "deep green");
  assert.equal(describeColour("#d4af37"), "gold");
  assert.equal(describeColour("#ffd1dc"), "very pale pink");
  assert.deepEqual(paletteWords(["#b71032", "#b81133", "not-a-colour"]), ["deep red"]);
});

test("the palette comes from pixels: most common first, apart from each other, 4 to 6", () => {
  const pixels: number[] = [];
  const add = (r: number, g: number, b: number, a: number, times: number) => {
    for (let i = 0; i < times; i += 1) pixels.push(r, g, b, a);
  };
  add(200, 30, 40, 255, 50);
  add(202, 32, 42, 255, 20);
  add(20, 40, 160, 255, 30);
  add(240, 240, 240, 255, 10);
  add(10, 200, 10, 0, 500); // see-through: ignored
  const palette = paletteFromPixels(pixels);
  assert.equal(palette.length, 3);
  assert.match(palette[0]!, /^#c[89a-f]1[e-f]2[89a]$/);
  assert.equal(describeColour(palette[1]!), "deep blue");
  for (const colour of palette) assert.match(colour, /^#[0-9a-f]{6}$/);
  assert.deepEqual(paletteFromPixels([]), []);
  assert.deepEqual(paletteFromPixels([1, 2, 3, 0]), []);
  // Never more than six, whatever is asked.
  const many: number[] = [];
  for (let i = 0; i < 8; i += 1) for (let n = 0; n < 5; n += 1) many.push(i * 32, 255 - i * 32, (i % 2) * 255, 255);
  assert.equal(paletteFromPixels(many, 99).length, 6);
  assert.equal(paletteFromPixels(many, 1).length, 4);
  // What the panel sends for a palette always passes the server's check.
  assert.ok(parseBackgroundRequest({ ...VALID, palette: paletteFromPixels(many, 6) }).ok);
});

test("image size follows the piece's shape; a soft result is said plainly", () => {
  const portrait = chooseImageSize(102, 152);
  assert.deepEqual(portrait, { custom: { width: 1024, height: 1536 }, preset: "portrait_4_3" });
  assert.deepEqual(chooseImageSize(102, 102), { custom: { width: 1536, height: 1536 }, preset: "square_hd" });
  assert.equal(chooseImageSize(254, 203).preset, "landscape_4_3");
  assert.equal(chooseImageSize(300, 100).preset, "landscape_16_9");
  assert.equal(chooseImageSize(100, 300).preset, "portrait_16_9");
  for (const [w, h] of [[20, 1000], [1000, 20], [76, 76], [203, 254]] as const) {
    const size = chooseImageSize(w, h).custom;
    assert.equal(Math.max(size.width, size.height), 1536);
    assert.ok(Math.min(size.width, size.height) >= 512);
    assert.equal(size.width % 32, 0);
    assert.equal(size.height % 32, 0);
  }
  // 1024 x 1536 on a 4 x 6 inch film: 256 ppi. On an 8 x 10 inch film the largest size gives
  // 152; on an 8 x 12 inch film it is under 150 and the panel says so.
  assert.equal(backgroundPpi(1024, 1536, 101.6, 152.4), 256);
  assert.equal(lowPpiNote(256), null);
  assert.equal(backgroundPpi(1216, 1536, 203.2, 254), 152);
  const big = backgroundPpi(1024, 1536, 203.2, 304.8);
  assert.ok(big < LOW_PPI, String(big));
  assert.match(lowPpiNote(big)!, /about 1\d\d pixels per inch.*look soft in print/);
  // A wide image on a tall film is trimmed at the sides: the height sets the resolution.
  assert.equal(backgroundPpi(3000, 1500, 101.6, 152.4), 250);
  assert.equal(backgroundPpi(0, 0, 100, 100), 0);
  assert.equal(lowPpiNote(0), null);
});

// ─────────────────────────────────────────────────────────── the key, the day, the limit

test("a placeholder is not a key", () => {
  for (const no of [undefined, null, "", "   ", "replace-with-fal-api-key", "REPLACE_ME_PLEASE_12345", "your-key-goes-here-123", "short", "has space in the middle of it"]) {
    assert.equal(imageKeyUsable(no), false, String(no));
  }
  assert.equal(imageKeyUsable("a1b2c3d4-e5f6:0123456789abcdef"), true);
  assert.match(read(".env.example"), /^FAL_KEY="replace-with-fal-api-key"$/m);
});

test("a day is a calendar day in Chicago", () => {
  assert.equal(chicagoDay(new Date("2026-12-03T05:59:00Z")), "2026-12-02");
  assert.equal(chicagoDay(new Date("2026-12-03T06:00:00Z")), "2026-12-03");
  // Summer time: midnight in Chicago is 05:00 UTC.
  assert.equal(chicagoDay(new Date("2026-07-01T04:59:00Z")), "2026-06-30");
  assert.equal(chicagoDay(new Date("2026-07-01T05:00:00Z")), "2026-07-01");
  assert.equal(DEFAULT_DAILY_RUNS, 10);
  assert.equal(IMAGES_PER_RUN, 3);
  assert.equal(dailyRunsOrDefault(undefined), 10);
  assert.equal(dailyRunsOrDefault(0), 0);
  assert.equal(dailyRunsOrDefault(101), 10);
  assert.equal(dailyRunsOrDefault(2.5), 10);
  assert.equal(isValidDailyRuns("5"), false);
  assert.equal(runsLeft(10, 3), 7);
  assert.equal(runsLeft(10, 30), 0);
  assert.match(limitReachedText(10), /limit of 10 runs is used.*midnight, Central time/);
  assert.match(limitReachedText(0), /switched off/);
});

function fakeDb(options: { cap?: number; missing?: boolean; lateRows?: number } = {}) {
  const runs: { id: string; day: string }[] = [];
  const concepts: Record<string, unknown>[] = [];
  let n = 0;
  let counts = 0;
  const db: DesignHelpDb = options.missing
    ? {}
    : {
        designHelpSettings: {
          findUnique: async () => (options.cap === undefined ? null : { dailyRuns: options.cap }),
          upsert: async () => undefined,
        },
        designHelpRun: {
          count: async (args) => {
            counts += 1;
            const day = (args.where as { day: string }).day;
            // A second press on another server, landing between this one's write and its recount.
            const late = counts % 2 === 0 ? (options.lateRows ?? 0) : 0;
            return runs.filter((run) => run.day === day).length + late;
          },
          create: async (args) => {
            const row = { id: `run-${(n += 1)}`, day: (args.data as { day: string }).day };
            runs.push(row);
            return row;
          },
          delete: async (args) => {
            const id = (args.where as { id: string }).id;
            runs.splice(runs.findIndex((run) => run.id === id), 1);
          },
        },
        designRequestConcept: {
          create: async (args) => {
            const row = { id: `concept-${concepts.length + 1}`, ...(args.data as object) };
            concepts.push(row);
            return row;
          },
        },
      };
  const lines: string[] = [];
  return { access: designHelpAccess(() => db, (line) => lines.push(line)), runs, concepts, lines };
}

test("the daily limit is taken before the service is called; two presses at once never both get past it (both may be refused)", async () => {
  const { access, runs } = fakeDb({ cap: 2 });
  assert.equal(await access.loadDailyRuns(), 2);
  const day = "2026-12-03";
  const first = await access.reserveRun({ adminId: "a", day, requestId: null, cap: 2 });
  const second = await access.reserveRun({ adminId: "a", day, requestId: null, cap: 2 });
  assert.deepEqual([first.ok, second.ok], [true, true]);
  assert.equal((second as { usedToday: number }).usedToday, 2);
  assert.deepEqual(await access.reserveRun({ adminId: "a", day, requestId: null, cap: 2 }), { ok: false, reason: "limit" });
  assert.equal(runs.length, 2);
  // Another day starts from nothing.
  assert.equal((await access.reserveRun({ adminId: "a", day: "2026-12-04", requestId: null, cap: 2 })).ok, true);
  // A run that made nothing gives its place back.
  await access.cancelRun((first as { runId: string }).runId);
  assert.equal(await access.usedOn(day), 1);
  // Limit 0: switched off.
  assert.deepEqual(await access.reserveRun({ adminId: "a", day, requestId: null, cap: 0 }), { ok: false, reason: "limit" });

  // Written, then counted: finding itself over, it removes its own row.
  const raced = fakeDb({ cap: 1, lateRows: 1 });
  assert.deepEqual(await raced.access.reserveRun({ adminId: "a", day, requestId: null, cap: 1 }), { ok: false, reason: "limit" });
  assert.equal(raced.runs.length, 0);
});

test("without migration 0013 nothing throws: the default limit, and generation says what is missing", async () => {
  const { access } = fakeDb({ missing: true });
  assert.equal(await access.loadDailyRuns(), DEFAULT_DAILY_RUNS);
  assert.equal(await access.usedOn("2026-12-03"), null);
  assert.deepEqual(await access.reserveRun({ adminId: "a", day: "2026-12-03", requestId: null, cap: 10 }), { ok: false, reason: "unavailable" });
  assert.equal(await access.saveDailyRuns(5), false);
  assert.deepEqual(await access.listConcepts(REQUEST_ID), []);
  assert.equal(await access.findConcept(REQUEST_ID, REQUEST_ID), null);
  assert.deepEqual(await access.listFilesOf(REQUEST_ID), []);
  assert.deepEqual(await access.listDueFiles(conceptRetentionCutoffs(new Date()), 0, 10), []);
  await access.cancelRun("x");
  await access.markDeleted("x", new Date());

  // A database that refuses (table missing in Postgres): the same answers, one fixed log line each.
  const refusing = { code: "P2021" };
  const lines: string[] = [];
  const thrower = new Proxy({}, { get: () => () => Promise.reject(refusing) });
  const broken = designHelpAccess(
    () => ({ designHelpSettings: thrower, designHelpRun: thrower, designRequestConcept: thrower }) as DesignHelpDb,
    (line) => lines.push(line)
  );
  assert.equal(await broken.loadDailyRuns(), DEFAULT_DAILY_RUNS);
  assert.deepEqual(await broken.reserveRun({ adminId: "a", day: "d", requestId: null, cap: 10 }), { ok: false, reason: "unavailable" });
  assert.equal(await broken.saveConcept({ requestId: "r", runId: "x", objectKey: "k", mimeType: "image/png", width: 1, height: 1, sizeBytes: 1 }), null);
  assert.ok(lines.length >= 3);
  for (const line of lines) assert.match(line, /^\[DesignHelp\] [a-z' ]+ failed: P2021$/);
  assert.equal(await access.saveDailyRuns(101), false);
});

// ─────────────────────────────────────────────────────────── the use case

/** The start of a JPEG with a frame header of that pixel size, padded to `bytes` long. */
function jpegOf(width: number, height: number, bytes = 0): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const out = new Uint8Array(Math.max(bytes, head.length)).fill(7);
  out.set(head);
  return out;
}
const JPEG = jpegOf(1024, 1536);

type Reached = Extract<BackgroundSetOutcome, { reached: true }>;
const reached = (patch: Partial<Reached> = {}): Reached => ({
  reached: true,
  model: "test-model",
  images: [],
  flagged: 0,
  tooLarge: 0,
  links: 0,
  unreadable: 0,
  problem: null,
  ...patch,
});

function setup(options: {
  key?: boolean;
  /** AU-3b: which services have a key, and the settings. By default fal only, as before. */
  keys?: { google: boolean; fal: boolean };
  setting?: "auto" | "google" | "fal";
  imageSize?: "1K" | "2K" | "4K";
  /** False: migration 0015 (temporary images) is not applied. */
  temp?: boolean;
  /** What the one JPEG encode gives back: a size in bytes, or null when it fails. */
  encodeTo?: number | null;
  tier?: string | null;
  status?: string;
  cap?: number;
  made?: number;
  outcome?: BackgroundSetOutcome | "throw";
  storage?: boolean | "never";
  imageBytes?: number;
} = {}) {
  const db = fakeDb({ cap: options.cap ?? 10 });
  const calls = {
    generate: [] as { prompt: string; count: number; deadlineAt: number; retryNeedsMs: number; provider: string; google: { aspect: string; imageSize: string } }[],
    recorded: [] as Record<string, unknown>[],
    encoded: [] as number[],
    stored: 0,
    storedKinds: [] as string[],
    temp: [] as Record<string, unknown>[],
    droppedEarlier: [] as [string, string][],
    removed: [] as string[],
    events: [] as Record<string, unknown>[],
    found: [] as string[],
  };
  const running = new Set<string>();
  const clock = { at: new Date("2026-12-03T18:00:00Z").getTime() };
  const deps: GenerateDeps = {
    keys: options.keys ?? { google: false, fal: options.key ?? true },
    loadImageSettings: async () => ({ ok: true as const, settings: { provider: options.setting ?? "auto", imageSize: options.imageSize ?? "2K" } }),
    googleBlocked: null,
    tempAvailable: async () => options.temp !== false,
    recordRun: async (runId, detail) => void calls.recorded.push({ runId, ...detail }),
    encodeJpeg: async (bytes, quality) => {
      calls.encoded.push(quality);
      const size = imagePixelSize(bytes)!;
      return options.encodeTo === null ? null : jpegOf(size.width, size.height, options.encodeTo ?? 1000);
    },
    begin: (id) => (running.has(id) ? false : (running.add(id), true)),
    end: (id) => void running.delete(id),
    allowNow: async () => true,
    loadDailyRuns: () => db.access.loadDailyRuns(),
    reserveRun: (input) => db.access.reserveRun(input),
    cancelRun: (id) => db.access.cancelRun(id),
    findRequest: async (id) => {
      calls.found.push(id);
      return options.tier === null ? null : { id, tier: options.tier ?? "CUSTOM", status: options.status ?? "IN_DESIGN" };
    },
    generate: async (input) => {
      calls.generate.push({ prompt: input.prompt, count: input.count, deadlineAt: input.deadlineAt, retryNeedsMs: input.retryNeedsMs, provider: input.provider, google: input.google });
      if (options.outcome === "throw") throw new Error("boom");
      if (options.outcome) return options.outcome;
      const bytes = options.imageBytes ? jpegOf(2048, 3072, options.imageBytes) : JPEG;
      return reached({ images: Array.from({ length: options.made ?? 3 }, () => ({ bytes, mimeType: "image/jpeg" as const })) });
    },
    storeImage: async (kind, image) => {
      if (options.storage === false) return null;
      if (options.storage === "never") return new Promise(() => undefined);
      calls.stored += 1;
      calls.storedKinds.push(kind);
      return `local-private://${kind === "concept" ? "custom-request-concepts" : "design-help-temp"}/${calls.stored}.${imageExtension(image.mimeType)}`;
    },
    saveTempImage: async (input) => {
      calls.temp.push({ ...input });
      return `temp-${calls.temp.length}`;
    },
    dropEarlierTemp: async (adminId, exceptRunId) => void calls.droppedEarlier.push([adminId, exceptRunId]),
    removeFile: async (key) => void calls.removed.push(key),
    saveConcept: (input) => db.access.saveConcept(input),
    addEvent: async (_requestId, detail) => void calls.events.push(detail),
    now: () => new Date(clock.at),
  };
  return { deps, db, calls, running, clock };
}

test("no key: generation says it is not set up, and nothing is counted or called", async () => {
  const { deps, db, calls } = setup({ key: false });
  const result = await generateBackgrounds(deps, { id: "admin" }, VALID);
  assert.deepEqual(result, { ok: false, status: 503, code: "not-configured", message: NOT_CONFIGURED_TEXT, counted: false });
  assert.match(NOT_CONFIGURED_TEXT, /not set up.*FAL_KEY/);
  assert.match(NOT_CONFIGURED_TEXT, /GEMINI_API_KEY/);
  assert.equal(db.runs.length, 0);
  assert.equal(calls.generate.length, 0);
});

test("nothing a customer wrote, and no picture, can reach the prompt", async () => {
  const { deps, calls, db } = setup();
  for (const extra of [{ verseText: "Nghĩa mẹ như nước trong nguồn chảy ra" }, { names: "Lan" }, { notes: "for my mother" }, { image: "data:image/png;base64,AAAA" }, { image_url: "https://example.com/p.jpg" }]) {
    const refused = await generateBackgrounds(deps, { id: "admin" }, { ...VALID, ...extra });
    assert.equal(refused.ok, false);
    assert.equal((refused as { code: string }).code, "bad-input");
  }
  assert.equal(calls.generate.length, 0);
  assert.equal(db.runs.length, 0);

  // A request's row is read for its id and tier only; the prompt is the admin's fields.
  const ok = await generateBackgrounds(deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(ok.ok);
  assert.deepEqual(calls.found, [REQUEST_ID]);
  assert.equal(calls.generate.length, 1);
  assert.equal(calls.generate[0]!.count, 3);
  // One time limit for the run: the service must answer inside it.
  assert.equal(calls.generate[0]!.deadlineAt, new Date("2026-12-03T18:00:00Z").getTime() + RUN_TIME_MS.service);
  assert.equal(calls.generate[0]!.retryNeedsMs, RUN_TIME_MS.retryNeeds);
  assert.equal(calls.generate[0]!.prompt, buildBackgroundPrompt({ mood: VALID.mood, style: "lotus", palette: ["#c8a96e", "#3a2a12"] }));
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /designRequest\.findUnique\(\{ where: \{ id: requestId \}, select: \{ id: true, tier: true, status: true \} \}\)/);
  // Every read of a request in design help selects named columns, and never the brief.
  const selects = [...runtime.matchAll(/designRequest\s*\.findUnique\(\{[^)]*select: \{([^}]*)\}/g)].map((m) => m[1]!.trim());
  assert.deepEqual(selects.sort(), ["id: true, tier: true, status: true", "status: true"]);
  for (const file of listFiles("src/lib/design-help")) {
    // No file of design help reads a field of the customer's brief or contact details.
    assert.equal(
      /verseText|customerName|internalNotes|eventDate|\.(?:notes|names|email|phone)\b|\b(?:notes|names|email|phone): true/.test(withoutComments(read(file))),
      false,
      file
    );
  }
});

test("a Custom request keeps its concepts and gets a line in its history; nothing else is kept", async () => {
  const custom = setup({ tier: "CUSTOM" });
  const result = await generateBackgrounds(custom.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(result.ok);
  assert.equal(result.keeps, true);
  assert.equal(result.stored, 3);
  assert.equal(result.runsLeft, 9);
  // Kept concepts are named by id and read through the admin route; no bytes in the answer.
  // Review M1: each is stored as the service made it (its own bytes, its own pixel size).
  assert.deepEqual(result.images, [1, 2, 3].map((n) => ({ kind: "concept", id: `concept-${n}`, mimeType: "image/jpeg", width: 1024, height: 1536, sizeBytes: JPEG.byteLength })));
  assert.equal(/base64|"bytes"|"data"/.test(JSON.stringify(result)), false, "no picture travels in the answer");
  assert.deepEqual(custom.calls.storedKinds, ["concept", "concept", "concept"]);
  assert.deepEqual(custom.calls.encoded, [], "bytes under the cap are stored untouched");
  assert.deepEqual([custom.calls.temp.length, custom.calls.droppedEarlier.length], [0, 0]);
  assert.equal(custom.db.concepts.length, 3);
  assert.equal(custom.db.concepts[0]!.requestId, REQUEST_ID);
  assert.equal(custom.calls.events.length, 1);
  const detail = custom.calls.events[0]!;
  // AU-3b adds which service made them, Google's size, and how many calls it accepted.
  assert.deepEqual(Object.keys(detail).sort(), ["callsAccepted", "imageSize", "made", "model", "mood", "palette", "pieceHmm", "pieceWmm", "provider", "stored", "style"]);
  assert.deepEqual([detail.provider, detail.imageSize, detail.callsAccepted], ["fal", null, 1]);
  assert.equal(JSON.stringify(detail).includes("base64"), false);
  assert.deepEqual(conceptEventDetail({ ...VALID, style: "lotus" }, "m", 3, 2), { provider: "fal", model: "m", imageSize: null, callsAccepted: 1, style: "lotus", mood: VALID.mood, palette: VALID.palette, pieceWmm: 102, pieceHmm: 152, made: 3, stored: 2 });
  assert.deepEqual(
    conceptEventDetail({ ...VALID, style: "lotus" }, "g", 2, 2, { provider: "google", imageSize: "2K", callsAccepted: 3 }),
    { provider: "google", model: "g", imageSize: "2K", callsAccepted: 3, style: "lotus", mood: VALID.mood, palette: VALID.palette, pieceWmm: 102, pieceHmm: 152, made: 2, stored: 2 }
  );

  assert.equal(keepsConcepts("CUSTOM"), true);
  for (const tier of ["PERSONALIZED", "", null, undefined, "custom"]) assert.equal(keepsConcepts(tier), false);
  for (const options of [{ tier: "PERSONALIZED" }, {}] as const) {
    const other = setup(options);
    const body = "tier" in options ? { ...VALID, requestId: REQUEST_ID } : VALID;
    const made = await generateBackgrounds(other.deps, { id: "admin" }, body);
    assert.ok(made.ok);
    assert.equal(made.keeps, false);
    assert.equal(made.stored, 0);
    assert.equal(other.db.concepts.length, 0);
    assert.equal(other.calls.events.length, 0);
    // Review M1 to M3 (changed on purpose: these used to come back as base64 in the answer).
    // They are temporary images now: stored once in their own folder, written down for the
    // admin who made them only, and named in the answer by id. Nothing of a request is attached.
    assert.deepEqual(other.calls.storedKinds, ["temp", "temp", "temp"]);
    assert.deepEqual(made.images, [1, 2, 3].map((n) => ({ kind: "temp", id: `temp-${n}`, mimeType: "image/jpeg", width: 1024, height: 1536, sizeBytes: JPEG.byteLength })));
    assert.equal(/base64/.test(JSON.stringify(made)), false);
    for (const row of other.calls.temp) {
      assert.deepEqual(Object.keys(row).sort(), ["adminId", "height", "mimeType", "objectKey", "runId", "sizeBytes", "width"]);
      assert.equal(row.adminId, "admin");
      assert.match(String(row.objectKey), /^local-private:\/\/design-help-temp\//);
    }
    // A new set replaces this admin's earlier temporary images, and only his.
    assert.deepEqual(other.calls.droppedEarlier, [["admin", other.db.runs[0]!.id]]);
  }

  // An unknown request is refused before anything is counted.
  const unknown = setup({ tier: null });
  const refused = await generateBackgrounds(unknown.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.equal((refused as { status: number }).status, 404);
  assert.equal(unknown.db.runs.length, 0);
});

// Changed on purpose after the review (M1 to M3): this test used to hold that images came
// back as bytes in the answer when storage was down. No picture travels in the answer now,
// so an image that cannot be stored cannot be shown; the run stays counted and the admin is told.
test("storage down: nothing can be shown, the run is counted, and no file is left without a row", async () => {
  for (const body of [{ ...VALID, requestId: REQUEST_ID }, VALID]) {
    const down = setup({ tier: "CUSTOM", storage: false });
    const result = await generateBackgrounds(down.deps, { id: "admin" }, body);
    assert.equal(result.ok, false);
    const refused = result as { status: number; code: string; counted: boolean; message: string };
    assert.deepEqual([refused.status, refused.code, refused.counted], [502, "counted-nothing", true]);
    assert.match(refused.message, /the images could not be stored, so they cannot be shown/);
    assert.equal(down.db.runs.length, 1, "the service was paid: the run stays counted");
    assert.equal(/base64/.test(JSON.stringify(result)), false);
  }

  // Stored, but the row could not be written: the file is taken back, for both kinds.
  const noRow = setup({ tier: "CUSTOM" });
  noRow.deps.saveConcept = async () => null;
  const second = await generateBackgrounds(noRow.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.equal(second.ok, false);
  assert.equal(noRow.calls.removed.length, 3);
  const noTempRow = setup();
  noTempRow.deps.saveTempImage = async () => null;
  assert.equal((await generateBackgrounds(noTempRow.deps, { id: "admin" }, VALID)).ok, false);
  assert.equal(noTempRow.calls.removed.length, 3);
  assert.equal(noTempRow.calls.removed.every((key) => key.startsWith("local-private://design-help-temp/")), true);
  assert.deepEqual(noTempRow.calls.droppedEarlier, [], "earlier images are replaced only by a set that exists");

  // Review M3: there is no shared budget any more. Three images of 1.5 MB each all come back,
  // untouched, because each is read by its own GET.
  const large = setup({ imageBytes: 1_500_000 });
  const all = await generateBackgrounds(large.deps, { id: "admin" }, VALID);
  assert.ok(all.ok);
  assert.deepEqual(all.images.map((i) => [i.width, i.height, i.sizeBytes]), Array(3).fill([2048, 3072, 1_500_000]));
  assert.deepEqual(large.calls.encoded, []);
  assert.deepEqual(all.notes, []);
});

test("review M1/M2: one image over the cap gets ONE encode at full pixel size; still over, it is said and nothing loops", async () => {
  // Over the cap: one JPEG encode each, same pixel size, and a sentence saying so.
  const big = setup({ imageBytes: STORED_IMAGE_MAX_BYTES + 1, encodeTo: 900_000 });
  const fitted = await generateBackgrounds(big.deps, { id: "admin" }, VALID);
  assert.ok(fitted.ok);
  assert.deepEqual(big.calls.encoded, [88, 88, 88], "one encode for each image, at the one fixed quality");
  assert.deepEqual(fitted.images.map((i) => [i.mimeType, i.width, i.height, i.sizeBytes]), Array(3).fill(["image/jpeg", 2048, 3072, 900_000]));
  assert.deepEqual(fitted.notes, ["3 images were re-written once as JPEG to fit the size one stored image may be. The pixel size is unchanged."]);

  // Still over the cap after that one encode: not stored, not tried again, and the admin is told what to do.
  const huge = setup({ imageBytes: STORED_IMAGE_MAX_BYTES + 1, encodeTo: STORED_IMAGE_MAX_BYTES + 1 });
  const tooBig = await generateBackgrounds(huge.deps, { id: "admin" }, VALID);
  assert.equal(tooBig.ok, false);
  assert.deepEqual(huge.calls.encoded, [88, 88, 88]);
  assert.equal(huge.calls.stored, 0);
  assert.match((tooBig as { message: string }).message, /every image was too large to show; choose a smaller image size in Custom Orders, Settings/);
  assert.equal((tooBig as { counted: boolean }).counted, true);

  // The encoder failing (sharp missing, say) is not a reason to shrink or to try again.
  const broken = setup({ imageBytes: STORED_IMAGE_MAX_BYTES + 1, encodeTo: null });
  const none = await generateBackgrounds(broken.deps, { id: "admin" }, VALID);
  assert.equal(none.ok, false);
  assert.deepEqual(broken.calls.encoded, [88, 88, 88]);

  // The encode is inside the run's time: one that never ends is given up at the limit.
  const stuck = setup({ imageBytes: STORED_IMAGE_MAX_BYTES + 1 });
  const startedAt = stuck.clock.at;
  stuck.deps.encodeJpeg = () => {
    stuck.calls.encoded.push(88);
    stuck.clock.at = startedAt + RUN_TIME_MS.storeEndBy - 20;
    return new Promise(() => undefined);
  };
  const gaveUp = await generateBackgrounds(stuck.deps, { id: "admin" }, VALID);
  assert.equal(gaveUp.ok, false);
  assert.deepEqual(stuck.calls.encoded, [88], "after the time ran out no other image is started");
  assert.equal(stuck.calls.stored, 0);
  const source = read("src/lib/design-help/generate.ts");
  assert.equal(/fitForAnswer|ANSWER_IMAGE_BUDGET_BYTES|base64/.test(withoutComments(source)), false);
});

test("review M1: without migration 0015 a run with no Custom request is refused before anything is sent or counted", async () => {
  for (const options of [{ tier: "PERSONALIZED" }, {}] as const) {
    const un = setup({ ...options, temp: false });
    const body = "tier" in options ? { ...VALID, requestId: REQUEST_ID } : VALID;
    const result = await generateBackgrounds(un.deps, { id: "admin" }, body);
    assert.deepEqual(result, { ok: false, status: 503, code: "migration", message: TEMP_MIGRATION_NEEDED_TEXT, counted: false });
    assert.equal(un.calls.generate.length, 0);
    assert.equal(un.db.runs.length, 0);
  }
  assert.match(TEMP_MIGRATION_NEEDED_TEXT, /needs database migration 0015/);
  assert.match(TEMP_MIGRATION_NEEDED_TEXT, /Nothing was sent or counted\./);
  // A Custom request does not need it: its concepts have had their table since 0013.
  const custom = setup({ tier: "CUSTOM", temp: false });
  const kept = await generateBackgrounds(custom.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(kept.ok);
  assert.equal(kept.stored, 3);
});

test("the limit, and one run at a time", async () => {
  const limited = setup({ cap: 1 });
  assert.ok((await generateBackgrounds(limited.deps, { id: "admin" }, VALID)).ok);
  const over = await generateBackgrounds(limited.deps, { id: "admin" }, VALID);
  assert.deepEqual(over, { ok: false, status: 429, code: "limit", message: limitReachedText(1), counted: false });
  assert.equal(limited.calls.generate.length, 1, "the service is not called past the limit");

  const busy = setup();
  busy.running.add("admin");
  assert.deepEqual(await generateBackgrounds(busy.deps, { id: "admin" }, VALID), { ok: false, status: 409, code: "busy", message: GENERATION_BUSY_TEXT, counted: false });
  assert.equal(busy.db.runs.length, 0);
  const fast = setup();
  fast.deps.allowNow = async () => false;
  assert.equal(((await generateBackgrounds(fast.deps, { id: "admin" }, VALID)) as { code: string }).code, "too-fast");

  const unmigrated = setup();
  unmigrated.deps.reserveRun = async () => ({ ok: false, reason: "unavailable" });
  assert.deepEqual(await generateBackgrounds(unmigrated.deps, { id: "admin" }, VALID), { ok: false, status: 503, code: "migration", message: MIGRATION_NEEDED_TEXT, counted: false });
  assert.equal(unmigrated.calls.generate.length, 0);
});

test("AU3-M1: a run is given back only when the service was never reached or refused the call", async () => {
  // Not reached, or refused with another status: nothing was charged, so nothing is counted.
  for (const outcome of [notReached("network"), notReached("refused", "4xx"), notReached("refused", "5xx"), notReached("no-key"), "throw"] as const) {
    const failing = setup({ outcome });
    const result = await generateBackgrounds(failing.deps, { id: "admin" }, VALID);
    // AU-3b: the sentence names the service and what it answered, and the answer says which
    // service this was (so the other is only ever offered, never tried by itself).
    const given = outcome === "throw" ? notReached("network") : outcome;
    const message = generationFailedText("fal Flux", given as Extract<BackgroundSetOutcome, { reached: false }>);
    assert.deepEqual(result, { ok: false, status: 502, code: "failed", message, counted: false, provider: "fal", other: null });
    assert.match(message, /^fal Flux (?:refused the call|could not be reached)/);
    assert.match(message, /was not counted/);
    assert.equal(failing.calls.recorded.length, 0);
    assert.equal(failing.db.runs.length, 0, "the run is given back");
    assert.equal(failing.running.size, 0, "the admin can press again");
  }

  // The service accepted the call: the run is counted whatever could be used, and the admin is told why.
  const cases: [Partial<Reached>, RegExp, number, string][] = [
    [{ flagged: 3 }, /safety check held back every image/, 502, "counted-nothing"],
    [{ tooLarge: 3 }, /every image was larger than this site accepts/, 502, "counted-nothing"],
    [{ links: 3 }, /provider returned links, not the images themselves; that is not supported/, 502, "counted-nothing"],
    [{ unreadable: 2, flagged: 1 }, /no image in the answer could be read/, 502, "counted-nothing"],
    [{ problem: "unexpected" }, /not in the expected form/, 502, "counted-nothing"],
    [{ problem: "answer-too-large" }, /answer was larger than this site accepts/, 502, "counted-nothing"],
    [{ problem: "deadline" }, /took too long and was stopped at the time limit/, 504, "deadline"],
  ];
  for (const [patch, why, status, code] of cases) {
    const counted = setup({ cap: 10, outcome: reached(patch) });
    const result = await generateBackgrounds(counted.deps, { id: "admin" }, VALID);
    assert.equal(result.ok, false);
    const refused = result as { status: number; code: string; message: string; counted: boolean; runsLeft?: number };
    assert.deepEqual([refused.status, refused.code, refused.counted, refused.runsLeft], [status, code, true, 9], JSON.stringify(patch));
    assert.match(refused.message, why);
    assert.match(refused.message, /^This run is counted, because the image service accepted it and may have charged for it/);
    assert.equal(counted.db.runs.length, 1, "the run stays counted");
    assert.equal(counted.running.size, 0);
  }
  assert.equal(countedNothingText("x").endsWith("came back: x."), true);
  assert.equal(nothingUsableReason(reached({ links: 1, flagged: 2 })).includes("links"), true);

  // With the limit at 2, two counted-but-empty runs use it up: the limit bounds what is spent.
  const spent = setup({ cap: 2, outcome: reached({ links: 3 }) });
  await generateBackgrounds(spent.deps, { id: "admin" }, VALID);
  await generateBackgrounds(spent.deps, { id: "admin" }, VALID);
  assert.equal(((await generateBackgrounds(spent.deps, { id: "admin" }, VALID)) as { code: string }).code, "limit");
  assert.equal(spent.calls.generate.length, 2);

  // Some images usable, some not: the set comes back with one sentence for each kind left out.
  const partial = setup({ outcome: reached({ images: [{ bytes: JPEG, mimeType: "image/jpeg" }], flagged: 1, links: 1 }) });
  const some = await generateBackgrounds(partial.deps, { id: "admin" }, VALID);
  assert.ok(some.ok);
  assert.equal(some.images.length, 1);
  assert.deepEqual(some.notes, ["1 image was held back by the service's safety check.", "1 image came as a link, which is not supported, and was left out."]);
  assert.deepEqual(droppedNotes({ flagged: 0, tooLarge: 1, links: 0, unreadable: 2, overBudget: 1 }), [
    "2 images were left out for size. The run is counted in full.",
    "2 images could not be read.",
  ]);
  assert.deepEqual(droppedNotes({ flagged: 0, tooLarge: 0, links: 0, unreadable: 0, overBudget: 0 }), []);
  assert.deepEqual([statusClass(401), statusClass(422), statusClass(503), statusClass(0)], ["4xx", "4xx", "5xx", "other"]);
});

test("AU3-M3: one time limit for the run; keeping stops when it runs out and no file is left without a row", async () => {
  // The times fit inside the route's own limit with room for the answer.
  const route = read("src/app/api/admin/design-help/backgrounds/route.ts");
  const maxDuration = Number(/export const maxDuration = (\d+);/.exec(route)![1]);
  assert.ok(RUN_TIME_MS.service < RUN_TIME_MS.storeStartBy && RUN_TIME_MS.storeStartBy < RUN_TIME_MS.storeEndBy);
  assert.ok(RUN_TIME_MS.storeEndBy / 1000 <= maxDuration - 8, "at least eight seconds are left for the answer");
  assert.ok(RUN_TIME_MS.retryNeeds < RUN_TIME_MS.service);

  // Changed on purpose after the review (M1 to M3): these three cases used to end with the
  // images in the answer as bytes. No picture travels in the answer now, so an image that was
  // not stored cannot be shown. What is still held: no write starts late, a stuck write is
  // given up, the run stays counted, and no file is left without a row.
  const slow = setup({ tier: "CUSTOM" });
  const generate = slow.deps.generate;
  slow.deps.generate = async (input) => {
    slow.clock.at += RUN_TIME_MS.storeStartBy;
    return generate(input);
  };
  const late = await generateBackgrounds(slow.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.equal(late.ok, false);
  assert.equal(slow.calls.stored, 0, "no write is started after the time to start one");
  assert.deepEqual([(late as { code: string }).code, (late as { counted: boolean }).counted], ["counted-nothing", true]);
  assert.match((late as { message: string }).message, /the images could not be stored, so they cannot be shown/);

  // The time runs out after the first image: that one is shown, and the admin is told about the rest.
  const partly = setup({ tier: "CUSTOM" });
  const partlyStart = partly.clock.at;
  const storeFirst = partly.deps.storeImage;
  partly.deps.storeImage = async (kind, image) => {
    const key = await storeFirst(kind, image);
    partly.clock.at = partlyStart + RUN_TIME_MS.storeStartBy;
    return key;
  };
  const one = await generateBackgrounds(partly.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(one.ok);
  assert.deepEqual([one.images.length, one.stored], [1, 1]);
  assert.deepEqual(one.notes, ["2 images could not be stored (storage was unavailable or the time ran out), so they cannot be shown. The run is counted."]);

  // A write that is still going at the end is given up. (The write itself moves the clock
  // here: 20 ms of the time is left when it starts.)
  const stuck = setup({ tier: "CUSTOM" });
  const stuckStart = stuck.clock.at;
  stuck.deps.storeImage = () => {
    stuck.calls.stored += 1;
    stuck.clock.at = stuckStart + RUN_TIME_MS.storeEndBy - 20;
    return new Promise(() => undefined);
  };
  const gaveUp = await generateBackgrounds(stuck.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.equal(gaveUp.ok, false);
  assert.equal(stuck.calls.stored, 1, "after the first write ran out the time, no other is started");
  assert.equal(stuck.db.concepts.length, 0);
  assert.equal(stuck.db.runs.length, 1);

  // A write that lands after we stopped waiting has no row: its file is removed when it lands.
  const landed = setup({ tier: "CUSTOM" });
  const landedStart = landed.clock.at;
  let release: (objectKey: string) => void = () => undefined;
  landed.deps.storeImage = () => {
    landed.clock.at = landedStart + RUN_TIME_MS.storeEndBy - 20;
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  const answered = await generateBackgrounds(landed.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.equal(answered.ok, false);
  assert.equal(landed.db.concepts.length, 0);
  release("local-private://custom-request-concepts/late.jpg");
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(landed.calls.removed, ["local-private://custom-request-concepts/late.jpg"]);
});

test("AU3-L6: nothing is made or kept for a closed request", async () => {
  for (const status of ["CANCELLED", "DECLINED", "EXPIRED", "DELIVERED"]) {
    const closed = setup({ tier: "CUSTOM", status });
    const result = await generateBackgrounds(closed.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
    assert.deepEqual(result, { ok: false, status: 409, code: "closed", message: REQUEST_CLOSED_TEXT, counted: false }, status);
    assert.equal(closed.calls.generate.length, 0);
    assert.equal(closed.db.runs.length, 0);
    assert.equal(closed.calls.stored, 0);
  }
  for (const status of ["SUBMITTED", "IN_DESIGN", "AWAITING_APPROVAL"]) {
    const open = setup({ tier: "CUSTOM", status });
    assert.ok((await generateBackgrounds(open.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID })).ok, status);
  }
  // Without a request the editor may still generate; nothing is kept.
  const none = setup({ status: "CANCELLED" });
  const made = await generateBackgrounds(none.deps, { id: "admin" }, VALID);
  assert.ok(made.ok);
  assert.equal(none.calls.found.length, 0);
  // The panel is told, and shows the sentence in place of the button.
  const runtime = read("src/lib/design-help/runtime.server.ts");
  assert.match(runtime, /requestClosed = row \? isClosedStatus\(row\.status as DesignRequestStatus\) : false;/);
  assert.match(runtime, /keeps: custom && !requestClosed,/);
  const panel = read("src/components/admin/BackgroundGenerator.tsx");
  assert.match(panel, /\) : info\.requestClosed \? \(\s*<p className=\{HELP\}>\{REQUEST_CLOSED_PANEL_TEXT\}<\/p>/);
});

test("AU3-M2: the retention sweep selects what is due in the query, page by page, and failures cannot hold up the rest", async () => {
  const now = new Date("2026-12-03T18:00:00Z");
  const cutoffs = conceptRetentionCutoffs(now);
  assert.equal(cutoffs.withoutOrderBefore.toISOString(), "2026-11-03T18:00:00.000Z");
  assert.equal(cutoffs.deliveredBefore.toISOString(), "2025-12-03T18:00:00.000Z");
  // The query itself carries the rule: closed without an order before one date, or delivered before another.
  const access = read("src/lib/design-help/access.ts");
  assert.match(access, /\{ request: \{ status: \{ in: \["CANCELLED", "DECLINED", "EXPIRED"\] \}, closedAt: \{ lt: cutoffs\.withoutOrderBefore \} \} \},/);
  assert.match(access, /\{ request: \{ status: "DELIVERED", closedAt: \{ lt: cutoffs\.deliveredBefore \} \} \},/);
  assert.match(access, /orderBy: \[\{ createdAt: "asc" \}, \{ id: "asc" \}\],\s+skip,\s+take,/);

  // 250 due files, and the three oldest will not delete. Page size 100.
  type Row = { id: string; requestId: string; objectKey: string; mimeType: string; status: string; closedAt: Date | null; deleted: boolean };
  const rows: Row[] = Array.from({ length: 250 }, (_, index) => ({
    id: `c${String(index).padStart(3, "0")}`,
    requestId: "r",
    objectKey: `key-${index}`,
    mimeType: "image/webp",
    status: index % 2 === 0 ? "CANCELLED" : "DELIVERED",
    closedAt: new Date(index % 2 === 0 ? "2026-10-01T00:00:00Z" : "2025-10-01T00:00:00Z"),
    deleted: false,
  }));
  const pages: [number, number][] = [];
  const deps = {
    listDue: async (_cutoffs: unknown, skip: number, take: number) => {
      pages.push([skip, take]);
      return rows.filter((row) => !row.deleted).slice(skip, skip + take);
    },
    removeFile: async (key: string) => !["key-0", "key-1", "key-2"].includes(key),
    markDeleted: async (id: string) => {
      rows.find((row) => row.id === id)!.deleted = true;
    },
    now: () => now,
  };
  const result = await sweepExpiredConcepts(deps, 100, CONCEPT_SWEEP_MAX_PAGES);
  assert.deepEqual(result, { deleted: 247, failed: 3, remaining: false });
  assert.deepEqual(pages, [[0, 100], [3, 100], [3, 100]], "later pages step past the files that would not go");
  assert.deepEqual(rows.filter((row) => !row.deleted).map((row) => row.id), ["c000", "c001", "c002"]);

  // A row that is not past its own date is never deleted, even if a query returned it.
  const early = {
    ...deps,
    listDue: async () => [{ id: "x", requestId: "r", objectKey: "k", mimeType: "image/webp", status: "DELIVERED", closedAt: new Date("2026-11-01T00:00:00Z") }],
    removeFile: async () => {
      throw new Error("must not be called");
    },
  };
  assert.deepEqual(await sweepExpiredConcepts(early, 100, 1), { deleted: 0, failed: 1, remaining: false });
  // The page limit stops one press; the button says there is more.
  const endless = { ...deps, listDue: async (_c: unknown, _s: number, take: number) => rows.slice(0, take).map((row) => ({ ...row })), removeFile: async () => false };
  assert.equal((await sweepExpiredConcepts(endless, 10, 2)).remaining, true);
  const actions = read("src/lib/retention/retentionSweep.ts");
  assert.match(actions, /if \(concepts\.remaining\) result\.remaining \+= 1;/);
});

test("AU3-L7: Discard marks the row first, then removes the file", () => {
  const runtime = read("src/lib/design-help/runtime.server.ts");
  const discard = runtime.slice(runtime.indexOf("export async function discardConcept"), runtime.indexOf("export async function deleteConceptFilesOf"));
  const mark = discard.indexOf("access.markDiscarded(concept.id, now, false)");
  const remove = discard.indexOf("removeStoredFile(concept.objectKey)");
  assert.ok(mark > 0 && remove > mark);
  assert.match(discard, /if \(!\(await access\.markDiscarded\(concept\.id, now, false\)\)\) return false;/);
  assert.match(discard, /if \(gone\) await access\.markDeleted\(concept\.id, now\);/);
  // A file that will not go is written down, so the retention button tries it again.
  const store = read("src/lib/custom-orders/runtime.ts");
  assert.match(store, /if \(!gone\) await prismaCustomRequestStore\.trackOrphan\(objectKey\)\.catch\(\(\) => undefined\);\s+return gone;/);
});

// ─────────────────────────────────────────────────────────── the image service call

test("an image is taken only from the answer itself: a checked data address, never a link", () => {
  const uri = `data:image/jpeg;base64,${Buffer.from(JPEG).toString("base64")}`;
  assert.deepEqual(decodeImageDataUri(uri, 100), { bytes: JPEG, mimeType: "image/jpeg" });
  for (const no of [
    "https://fal.media/files/x.jpg",
    "http://169.254.169.254/latest",
    "data:text/html;base64,PGI+",
    "data:image/svg+xml;base64,PHN2Zz4=",
    "data:image/jpeg;base64,",
    `data:image/png;base64,${Buffer.from(JPEG).toString("base64")}`, // says PNG, is JPEG
    `data:image/jpeg;base64,${Buffer.from(JPEG).toString("base64")} `,
  ]) {
    assert.equal(decodeImageDataUri(no, 100), null, no.slice(0, 40));
  }
  assert.equal(decodeImageDataUri(uri, 4), null, "over the size limit");

  const provider = withoutComments(read("src/lib/ai/visual-provider.ts"));
  const method = provider.slice(provider.indexOf("generateTextFreeBackgroundSet"), provider.indexOf("generateCreatorArtworkDerivative"));
  // What leaves for the image service: the prompt, a size, a count and fixed settings.
  const body = /body: JSON\.stringify\(\{([\s\S]*?)\}\),/.exec(method);
  assert.ok(body);
  assert.deepEqual(
    [...body[1]!.matchAll(/^\s*(\w+):/gm)].map((m) => m[1]),
    ["prompt", "image_size", "num_images", "output_format", "enable_safety_checker", "sync_mode"]
  );
  assert.match(method, /sync_mode: true/);
  assert.match(method, /enable_safety_checker: true/);
  // A link in the answer is counted and left out: it is never sent on, fetched or returned.
  const linkUses = [...method.matchAll(/image\.url/g)].length;
  assert.equal(linkUses, 3);
  assert.match(method, /else if \(\/\^https\?:\/i\.test\(image\.url\)\) outcome\.links \+= 1;/);
  assert.match(method, /const decoded = decodeImageDataUri\(image\.url, BACKGROUND_IMAGE_MAX_BYTES\);/);
  assert.equal(/image_url|imageUrl/.test(method), false);
  assert.equal((method.match(/fetch\(/g) ?? []).length, 1, "one address is called: the image service");
  assert.match(method, /fetch\(`https:\/\/fal\.run\/\$\{BACKGROUND_SET_MODEL\}`/);
  assert.match(method, /if \(!imageKeyUsable\(key\)\) return notReached\("no-key"\);/);
  assert.match(method, /redirect: "error"/);
  assert.match(method, /if \(parsed\.has_nsfw_concepts\?\.\[index\]\) outcome\.flagged \+= 1;/);
  // AU3-M3: every call ends at the run's one time limit, and a second try needs time left.
  assert.match(method, /signal: AbortSignal\.timeout\(Math\.max\(1, remaining\(\)\)\)/);
  assert.match(method, /const remaining = \(\) => input\.deadlineAt - Date\.now\(\);/);
  assert.match(method, /if \(\(response\.status === 400 \|\| response\.status === 422\) && remaining\(\) >= input\.retryNeedsMs\) \{/);
  assert.equal((method.match(/await call\(/g) ?? []).length, 2, "at most one retry");
  // AU3-M1: only "never got there" and "refused" give the run back; a time limit after the
  // call was sent, or any 200 answer, is reported as reached.
  assert.match(method, /return timedOut\(err\) \? counted\("deadline"\) : notReached\("network"\);/);
  assert.match(method, /if \(!response\.ok\) \{[\s\S]*?return notReached\("refused", statusClass\(response\.status\)\);/);
  // AU3-L9: the status class is logged, never the body or the key, and unread bodies are released.
  assert.equal((method.match(/await release\(response\)/g) ?? []).length, 3);
  assert.match(method, /console\.warn\("\[VisualAI\] Background set: refused,", statusClass\(response\.status\)\);/);
  assert.equal(/\.text\(\)|response\.json\(\)/.test(method), false);
  // The key is never logged and the paused public Studio's method is unchanged in what it sends.
  assert.equal(/console\.\w+\([^)]*key/i.test(provider), false);
  assert.match(provider, /image_size: "portrait_4_3",\s+num_images: 1,\s+seed,\s+enable_safety_checker: true,/);
});

test("the route: admin first, same site, a small JSON body, never a form or a file", () => {
  const route = withoutComments(read("src/app/api/admin/design-help/backgrounds/route.ts"));
  const post = route.slice(route.indexOf("export async function POST"));
  const guard = post.indexOf("await assertAdminApi()");
  assert.ok(guard > 0);
  for (const later of ["sentFromThisSite(request.headers)", "isJsonBody(request.headers)", "readTextCapped(request", "generateBackgrounds("]) {
    assert.ok(post.indexOf(later) > guard, later);
  }
  assert.equal(/formData\(|FormData|arrayBuffer\(|request\.json\(|request\.text\(/.test(route), false);
  assert.match(route, /readTextCapped\(request, BACKGROUND_REQUEST_MAX_BYTES\)/);
  assert.match(route, /export const maxDuration = 60;/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.equal(route.includes("generateBackgrounds(generateDeps(), { id: admin.id }, body)"), true);
  assert.equal(BACKGROUNDS_ROUTE, "/api/admin/design-help/backgrounds");
  assert.ok(fs.existsSync(path.join(ROOT, "src/app", BACKGROUNDS_ROUTE, "route.ts")));

  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });
  assert.equal(sentFromThisSite(headers({ origin: "https://thibut.com", host: "thibut.com" })), true);
  assert.equal(sentFromThisSite(headers({ origin: "https://evil.example", host: "thibut.com" })), false);
  assert.equal(sentFromThisSite(headers({ host: "thibut.com" })), false);
  assert.equal(sentFromThisSite(headers({ origin: "not a url", host: "thibut.com" })), false);
  assert.equal(sentFromThisSite(headers({ origin: "https://thibut.com", host: "internal", "x-forwarded-host": "thibut.com" })), true);
  assert.equal(isJsonBody(headers({ "content-type": "application/json; charset=utf-8" })), true);
  assert.equal(isJsonBody(headers({ "content-type": "multipart/form-data; boundary=x" })), false);
  assert.equal(isJsonBody(headers({})), false);
});

// ─────────────────────────────────────────────────────────── concepts stay with the admin

test("concepts have a table of their own, which no customer page, route or store reads", () => {
  // Everything outside the admin area and the admin API: every public page and every public
  // API folder, whatever it is called, plus the proxy and the sentences shown to customers.
  const customerSide = [
    ...listFiles("src/app").filter((file) => !file.startsWith("src/app/adm/") && !file.startsWith("src/app/api/admin/")),
    ...listFiles("src/i18n"),
    "src/proxy.ts",
  ];
  assert.ok(customerSide.length > 80, String(customerSide.length));
  for (const folder of ["src/app/r/", "src/app/api/custom-requests/", "src/app/api/download/", "src/app/catalog-image/", "src/app/shop/checkout/"]) {
    assert.ok(customerSide.some((file) => file.startsWith(folder)), folder);
  }
  for (const file of customerSide) {
    assert.equal(/designRequestConcept|DesignRequestConcept|design-help|conceptUrl|\/concepts\//.test(read(file)), false, file);
  }
  // AU3-L11: no database query anywhere pulls concepts in through the request (an
  // `include` or `select` of the relation would not name the table).
  // The two files that describe the panel's own list of kept concepts (a type, not a query)
  // are held to having no `include` at all.
  const describesPanel = ["src/lib/design-help/runtime.server.ts", "src/components/admin/BackgroundGenerator.tsx"];
  for (const file of [...listFiles("src/lib"), ...listFiles("src/app"), ...listFiles("src/components"), ...listFiles("src/utils")]) {
    const source = withoutComments(read(file));
    if (describesPanel.includes(file)) assert.equal(/\binclude\s*:/.test(source), false, file);
    else assert.equal(/\bconcepts\s*:\s*(?:true|\{)/.test(source), false, file);
  }
  // The stores behind the customer's page and the tools never name the table, and a concept
  // is never written as a "DesignRequestFile" (where it would read as a customer's photo).
  for (const file of listFiles("src/lib/custom-orders")) {
    const source = withoutComments(read(file));
    assert.equal(/designRequestConcept/.test(source), false, file);
    assert.equal(/purpose: "CONCEPT"|"CONCEPT"/.test(source), false, file);
  }
  const users = [...listFiles("src/lib"), ...listFiles("src/app"), ...listFiles("src/components")].filter((file) =>
    /designRequestConcept/.test(withoutComments(read(file)))
  );
  assert.deepEqual(users, ["src/lib/design-help/access.ts"]);

  const route = withoutComments(read("src/app/api/admin/custom-orders/[id]/concepts/[conceptId]/route.ts"));
  for (const method of ["GET", "DELETE"]) {
    const start = route.indexOf(`export async function ${method}`);
    const next = route.indexOf("export async function", start + 10);
    const body = route.slice(start, next < 0 ? undefined : next);
    const guard = body.indexOf("await assertAdminApi()");
    assert.ok(guard > 0, `${method} checks the admin itself`);
    assert.match(body, /if \(error instanceof AdminAuthError\) return NOT_FOUND\(\);/);
    for (const later of ["readConcept(", "discardConcept(", "idsOf("]) {
      const at = body.indexOf(later);
      if (at >= 0) assert.ok(at > guard, `${method}: ${later} comes after the guard`);
    }
  }
  assert.match(route, /if \(!ids \|\| !sentFromThisSite\(request\.headers\)\) return NOT_FOUND\(\);/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  assert.equal(conceptUrl("r", "c"), "/api/admin/custom-orders/r/concepts/c");
  // A concept is looked up inside its own request, and only while it can still be shown.
  const access = read("src/lib/design-help/access.ts");
  assert.match(access, /where: \{ id: conceptId, requestId, discardedAt: null, deletedAt: null \}/);
  // Concepts go with the request's other files: by hand once it is closed, and by the retention rule.
  const actions = read("src/app/adm/admin/(panel)/custom-orders/actions.ts");
  assert.ok(actions.indexOf("await deleteConceptFilesOf(id)") > actions.indexOf("await deleteRequestFilesNow(workflowDeps(), id)"));
  // The retention rule runs in the shared pass (the button and the daily job, Wave 0b SEC-M2).
  const sweep = read("src/lib/retention/retentionSweep.ts");
  assert.ok(sweep.indexOf("await deleteExpiredConceptFiles()") > sweep.indexOf("await deleteExpiredFiles(workflowDeps())"));
  const runtime = read("src/lib/design-help/runtime.server.ts");
  assert.match(runtime, /return sweepExpiredConcepts\(\{/);
  assert.match(read("src/lib/design-help/concept-retention.ts"), /if \(!isPastRetention\(concept\.status as DesignRequestStatus, concept\.closedAt, now\)\) \{/);
});

test("migration 0013 adds three tables and alters no other; names match the schema", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0012_request_locale") + 1], "0013_design_help");
  const sql = read("prisma/migrations/0013_design_help/migration.sql").replace(/^\s*--.*$/gm, "");
  const tables = ["DesignHelpSettings", "DesignHelpRun", "DesignRequestConcept"];
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), tables);
  assert.deepEqual([...sql.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]), ["DesignRequestConcept"]);
  assert.equal(/DROP |UPDATE "|INSERT |DELETE FROM|ALTER COLUMN|ADD COLUMN/i.test(sql), false);
  assert.match(sql, /FOREIGN KEY \("requestId"\) REFERENCES "DesignRequest"\("id"\) ON DELETE CASCADE/);
  assert.match(sql, /CHECK \("dailyRuns" >= 0 AND "dailyRuns" <= 100\)/);
  const schema = read("prisma/schema.prisma");
  for (const table of tables) {
    const create = new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`).exec(sql);
    assert.ok(create, table);
    const columns = [...create[1]!.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]);
    const model = new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(model, table);
    const fields = [...model[1]!.matchAll(/^\s+(\w+)\s+(\w+)/gm)].filter((m) => m[2] !== "DesignRequest").map((m) => m[1]);
    assert.deepEqual(fields, columns, table);
  }
  // The request table gained a relation only, and the settings table of custom orders nothing.
  const request = /model DesignRequest \{([\s\S]*?)\n\}/.exec(schema)![1]!;
  assert.match(request, /concepts\s+DesignRequestConcept\[\]/);
  assert.equal(/dailyRuns/.test(/model CustomOrderSettings \{([\s\S]*?)\n\}/.exec(schema)![1]!), false);
});

// ─────────────────────────────────────────────────────────── the editor

function image(id: string, patch: Partial<ImageBlock> = {}): ImageBlock {
  return { id, kind: "image", layer: "middle", fileName: `${id}.jpg`, isCustomerPhoto: false, xMm: 5, yMm: 5, widthMm: 40, rotationDeg: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, ...patch };
}

test("Use as background: on the Back layer, edge to edge, behind everything", () => {
  const scene: Scene = { ...emptyScene(102, 152, 3), blocks: [image("i-photo", { isCustomerPhoto: true })] };
  const next = reduce(scene, { type: "setBackground", id: "i-bg1", fileName: `${GENERATED_BACKGROUND_PREFIX}ab12.jpg`, sourceAspect: 1536 / 1024 });
  assert.equal(next.blocks.length, 2);
  const background = next.blocks[0] as ImageBlock;
  assert.equal(background.id, "i-bg1");
  assert.equal(background.layer, "back");
  assert.equal(background.isCustomerPhoto, false);
  assert.deepEqual([background.xMm, background.yMm, background.widthMm, background.rotationDeg], [0, 0, 96, 0]);
  // The same trim as "Fill the film".
  const filled = reduce({ ...scene, blocks: [image("i-x", { layer: "back" })] }, { type: "fillFilm", id: "i-x", sourceAspect: 1536 / 1024 }).blocks[0] as ImageBlock;
  assert.deepEqual(background.crop, filled.crop);
  assert.equal(isGeneratedBackground(background), true);
  assert.equal(background.generated, true);
  assert.equal((next.blocks[1] as ImageBlock).isCustomerPhoto, true, "the customer photo is untouched");
  // AU3-L4: the flag marks it, not its name. The name is kept as given.
  const named = reduce(scene, { type: "setBackground", id: "i-bg2", fileName: "picture.webp", sourceAspect: 1 }).blocks[0] as ImageBlock;
  assert.equal(named.fileName, "picture.webp");
  assert.equal(isGeneratedBackground(named), true);
  // The flag is kept in the project file and comes back when it is opened.
  const reopened = parseProjectFile(serializeProject(next));
  assert.equal(isGeneratedBackground(reopened.blocks[0]!), true);
  assert.equal(isGeneratedBackground(reopened.blocks[1]!), false);
  // Only `true` is a valid flag, and only on an image.
  const forged = JSON.parse(serializeProject(next));
  forged.blocks[1].generated = "yes";
  assert.throws(() => parseProjectFile(JSON.stringify(forged)));
  // Moving or resizing keeps the flag; attaching a file of his own makes the block his.
  const moved = reduce(next, { type: "update", id: "i-bg1", patch: { xMm: 4, layer: "middle" } });
  assert.equal(isGeneratedBackground(moved.blocks[0]!), true);
  const attached = reduce(next, { type: "update", id: "i-bg1", patch: { fileName: "retouched-by-hand.png" } });
  assert.equal(isGeneratedBackground(attached.blocks[0]!), false);
  assert.equal("generated" in attached.blocks[0]!, false);
  // A patch cannot set the flag.
  const patched = reduce(next, { type: "update", id: "i-photo", patch: { generated: true } as never });
  assert.equal(isGeneratedBackground(patched.blocks.find((b) => b.id === "i-photo")!), false);
  for (const bad of [
    { type: "setBackground", id: "BAD ID", fileName: "x", sourceAspect: 1 },
    { type: "setBackground", id: "i-photo", fileName: "x", sourceAspect: 1 },
    { type: "setBackground", id: "i-bg3", fileName: "x", sourceAspect: 0 },
    { type: "setBackground", id: "i-bg3", fileName: "x", sourceAspect: Number.NaN },
  ] as const) {
    assert.equal(reduce(scene, bad as never), scene);
  }
});

test("it replaces a generated background only, never a block added by hand; one undo brings back what was there", () => {
  const handBack = image("i-hand", { layer: "back", fileName: "my-own-background.png" });
  // AU3-L4: a hand-added picture on the Back layer with a generated-looking name is still his.
  const handNamed = image("i-named", { layer: "back", fileName: `${GENERATED_BACKGROUND_PREFIX}ab12.jpg` });
  const start: Scene = { ...emptyScene(102, 152, 3), blocks: [handBack, handNamed] };
  assert.equal(isGeneratedBackground(handBack), false);
  assert.equal(isGeneratedBackground(handNamed), false, "the name decides nothing; only the flag does");

  let state = initialEditorState(start);
  state = reduceEditor(state, { type: "setBackground", id: "i-bg1", fileName: `${GENERATED_BACKGROUND_PREFIX}one.jpg`, sourceAspect: 1.5 });
  assert.deepEqual(state.scene.blocks.map((b) => b.id), ["i-bg1", "i-hand", "i-named"]);
  state = reduceEditor(state, { type: "setBackground", id: "i-bg2", fileName: `${GENERATED_BACKGROUND_PREFIX}two.jpg`, sourceAspect: 1.5 });
  assert.deepEqual(state.scene.blocks.map((b) => b.id), ["i-bg2", "i-hand", "i-named"], "the earlier generated one is replaced; hand-added blocks stay");
  assert.deepEqual(state.scene.blocks.slice(1), [handBack, handNamed]);
  state = reduceEditor(state, { type: "undo" });
  assert.deepEqual(state.scene.blocks.map((b) => b.id), ["i-bg1", "i-hand", "i-named"], "one undo restores what was there");

  // Three pictures added by hand: no room, nothing changes and nothing is removed.
  const full: Scene = { ...emptyScene(102, 152, 3), blocks: [image("i-a"), image("i-b"), image("i-c", { layer: "back" })] };
  assert.equal(MAX_IMAGE_BLOCKS, 3);
  assert.equal(canSetBackground(full), false);
  assert.equal(reduce(full, { type: "setBackground", id: "i-bg", fileName: "x.jpg", sourceAspect: 1 }), full);
  // Two by hand and one generated: the generated one gives its place.
  const twoAndOne = reduce({ ...full, blocks: [image("i-a"), image("i-b")] }, { type: "setBackground", id: "i-bg", fileName: "x.jpg", sourceAspect: 1 });
  assert.equal(canSetBackground(twoAndOne), true);
  const again = reduce(twoAndOne, { type: "setBackground", id: "i-bg9", fileName: "y.jpg", sourceAspect: 1 });
  assert.deepEqual(again.blocks.map((b) => b.id), ["i-bg9", "i-a", "i-b"]);
});

test("the panel posts fields to one address and deletes by address; it never sends a file", () => {
  const panel = withoutComments(read("src/components/admin/BackgroundGenerator.tsx"));
  const calls = panel.match(/\bfetch\(/g) ?? [];
  // Still two: the one POST, and ONE delete helper that both kinds of stored image go through.
  assert.equal(calls.length, 2);
  // The one POST: the background route, with the body built by backgroundRequestBody.
  const post = /fetch\(BACKGROUNDS_ROUTE, \{([\s\S]*?)\}\);/.exec(panel);
  assert.ok(post);
  assert.match(post[1]!, /method: "POST"/);
  // AU-3b: `press` is null, or the name of the image service for this one press.
  assert.match(post[1]!, /body: backgroundRequestBody\(\{ mood: cleanMood\(mood\) \?\? "", style, palette, pieceWmm, pieceHmm, requestId: info\.requestId, provider: press \}\)/);
  assert.match(panel, /const generate = async \(press: ImageProviderId \| null = null\) => \{/);
  assert.deepEqual([...panel.matchAll(/void generate\(([^)]*)\)/g)].map((m) => m[1]), ["", "info.provider!.other!.id"]);
  assert.equal((panel.match(/body:/g) ?? []).length, 1, "nothing else is ever sent as a body");
  // The one DELETE names an image in its address and carries nothing. (Changed after the
  // review: it used to be given a concept's address only; a temporary image is now deleted
  // the same way, so the address is passed in. It is always one of this site's two routes.)
  const del = /fetch\(address, \{([\s\S]*?)\}\);/.exec(panel);
  assert.ok(del);
  assert.match(del[1]!, /method: "DELETE"/);
  assert.equal(/body/.test(del[1]!), false);
  assert.deepEqual([...panel.matchAll(/removeStored\(([^;]*?)\)(?: : false)?;/g)].map((m) => m[1]), [
    "conceptUrl(info.requestId, conceptId)",
    "tempImageUrl(item.tempId)",
  ]);
  assert.equal(tempImageUrl("abc"), "/api/admin/design-help/images/abc");
  // Review M1: no picture arrives in the answer; each is read by its own GET from an admin-only address.
  assert.equal(/atob\(|base64/.test(panel), false);
  assert.match(panel, /if \(image\.kind === "concept"\) return requestId \? conceptUrl\(requestId, image\.id\) : null;/);
  assert.match(panel, /return image\.kind === "temp" \? tempImageUrl\(image\.id\) : null;/);
  assert.match(panel, /const file = await fetchPrivateImage\(address, \(type\) => backgroundName\(key, type\)\);/);
  // Without migration 0015 and without a Custom request: the sentence, and no button.
  assert.match(panel, /const tempBlocked = !info\.keeps && !info\.tempReady;/);
  assert.match(panel, /\) : tempBlocked \? \(\s*<p className=\{HELP\}>\{TEMP_MIGRATION_NEEDED_TEXT\}<\/p>/);
  // Review L8: how much will be trimmed is said before the press.
  assert.match(panel, /\{trim && <p className=\{HELP\}>\{trim\}<\/p>\}/);
  assert.ok(panel.indexOf("{trim && <p") < panel.indexOf("void generate()"));
  assert.equal(/FormData|\.toDataURL\(|toBlob\(|sendBeacon|XMLHttpRequest|WebSocket|"use server"|@\/app\/actions|localStorage|sessionStorage/.test(panel), false);
  // The colours are found in this tab from a small copy of the picture; only they are sent.
  assert.match(panel, /paletteFromPixels\(ctx\.getImageData\(0, 0, SAMPLE_SIDE_PX, SAMPLE_SIDE_PX\)\.data\)/);
  assert.match(panel, /const palette = useMemo\(\(\) => \(matchColours && paletteSource \? coloursOf\(paletteSource\) : \[\]\), \[matchColours, paletteSource\]\);/);
  // Q4: off until ticked, and the panel says exactly what is sent and shows it first.
  assert.match(panel, /const \[matchColours, setMatchColours\] = useState\(false\);/);
  assert.match(panel, /Only colour names such as “warm gold, deep red” are sent; never the photo\./);
  assert.match(panel, /Colours that will be sent: \$\{colourWords\.join\(", "\)\}\./);
  assert.match(panel, /No usable colours were found in the picture, so none will be sent\./);
  // Q5: the mood field says what not to type.
  assert.match(panel, /Do not type customer names or details here\./);
  // AU3-L10: a status line that is read out, a busy state, names that tell the buttons apart,
  // and the error shown in every state of the panel.
  assert.match(panel, /<p role="status" aria-live="polite"/);
  assert.match(panel, /aria-busy=\{working\}/);
  assert.match(panel, /aria-label=\{`Use \$\{name\} as the background`\}/);
  assert.match(panel, /aria-label=\{`Discard \$\{name\}`\}/);
  assert.match(panel, /`background \$\{index \+ 1\} of \$\{current\.length\}`/);
  const branches = panel.indexOf("{!info.configured ? (");
  const closing = panel.indexOf("</>\n      )}", branches);
  assert.ok(closing > branches && panel.indexOf("{problem && (") > closing, "the error is drawn after, and outside, the branches");
  // AU3-L5: a file's name ends in what the file is, for kept (WebP) concepts too.
  assert.match(panel, /`\$\{GENERATED_BACKGROUND_PREFIX\}\$\{key\}\.\$\{imageExtension\(mimeType\)\}`/);
  assert.equal(/\.jpg|"jpg"|"png"/.test(panel), false);
  // AU3-L8: what was left out is said, from the server's sentences.
  assert.match(panel, /Array\.isArray\(answer\.notes\)/);
  assert.match(panel, /if \(typeof answer\?\.runsLeft === "number"\) setLeft\(answer\.runsLeft\);/);
  // AU3-L11: everything the panel imports is listed here; none of it can send anything
  // except this file's own two calls (fetchPrivateImage is a read).
  const imports = [...panel.matchAll(/from "([^"]+)";/g)].map((m) => m[1]).sort();
  // AU-3c: one more, the Upscale controls. That file makes its own single POST (an id and a
  // mode, never a file); tests/design-help-upscale.test.ts holds it to exactly that.
  assert.deepEqual(imports, [
    "@/components/admin/AdminNotice",
    "@/components/admin/BackgroundUpscale",
    "@/components/admin/RequestContextPanel",
    "@/components/keepsake-editor/fields",
    "@/lib/design-help/background-request",
    "@/lib/design-help/config",
    "@/lib/design-help/palette",
    "@/lib/design-help/providers",
    "@/lib/design-help/routes",
    "@/lib/keepsake-editor/scene",
    "next/image",
    "react",
  ]);
  assert.match(panel, /import \{ fetchPrivateImage \} from "@\/components\/admin\/RequestContextPanel";/);
  assert.match(panel, /import \{ googleAspectRatio, keptShare, nearestGoogleAspect, trimNote, type ImageProviderId \} from "@\/lib\/design-help\/providers";/);
  for (const pure of ["background-request", "config", "palette", "providers", "routes"]) {
    assert.equal(/\bfetch\(|XMLHttpRequest|sendBeacon|"use server"/.test(read(`src/lib/design-help/${pure}.ts`)), false, pure);
  }
  // The four states the admin can meet.
  // AU-3b: with no service set up it says which key is missing (the chosen one's, or both).
  assert.match(panel, /\{info\.providerProblem \?\? NOT_CONFIGURED_TEXT\}/);
  assert.match(panel, /\{MIGRATION_NEEDED_TEXT\}/);
  assert.match(panel, /"Regenerate background" : "Generate background"/);
  assert.match(panel, /Making three backgrounds/);
  assert.match(panel, /Use as background/);
  assert.match(panel, /Discard/);
  assert.match(panel, /lowPpiNote\(backgroundPpi\(item\.w, item\.h, filmWmm, filmHmm\)\)/);
  // With no key the button is not drawn at all.
  assert.ok(panel.indexOf("{!info.configured ? (") < panel.indexOf("void generate()"));
});

test("Own background: placed like a generated one, but it is the admin's picture and nothing replaces it", async () => {
  const { reduce } = await import("@/lib/keepsake-editor/reducer");
  const { emptyScene, isGeneratedBackground } = await import("@/lib/keepsake-editor/scene");
  const start = emptyScene(102, 152, 3);
  // A generated background first, then the admin's own: his takes its place.
  const generated = reduce(start, { type: "setBackground", id: "i-gen1", fileName: "ai-background-a.jpg", sourceAspect: 1.5 });
  assert.equal(generated.blocks.filter(isGeneratedBackground).length, 1);
  const own = reduce(generated, { type: "setBackground", id: "i-own1", fileName: "my-lotus.png", sourceAspect: 1.2, own: true, storedId: "00000000-0000-4000-8000-000000000001" });
  assert.equal(own.blocks.length, 1);
  const block = own.blocks[0];
  assert.ok(block && block.kind === "image");
  assert.equal(block.layer, "back");
  assert.equal(isGeneratedBackground(block), false);
  assert.equal("storedId" in block, false, "an own picture carries no stored id");
  assert.equal(block.xMm, 0);
  assert.equal(block.yMm, 0);
  // A later generated background is added beside it and never removes it.
  const again = reduce(own, { type: "setBackground", id: "i-gen2", fileName: "ai-background-b.jpg", sourceAspect: 1.5 });
  assert.equal(again.blocks.some((b) => b.id === "i-own1"), true);
  assert.equal(again.blocks.filter(isGeneratedBackground).length, 1);
  // The panel offers it with a plain file field and sends nothing for it.
  const panel = read("src/components/admin/BackgroundGenerator.tsx");
  assert.match(panel, /Add my own background/);
  assert.match(panel, /if \(file\) void onAddOwn\(file\);/);
});
