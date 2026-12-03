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
  NO_PEOPLE_RULE,
  NO_TEXT_RULE,
  backgroundPpi,
  backgroundRequestBody,
  buildBackgroundPrompt,
  chooseImageSize,
  cleanMood,
  describeColour,
  lowPpiNote,
  paletteWords,
  parseBackgroundRequest,
} from "@/lib/design-help/background-request";
import { MIGRATION_NEEDED_TEXT, NOT_CONFIGURED_TEXT, imageKeyUsable } from "@/lib/design-help/config";
import {
  ANSWER_IMAGE_BUDGET_BYTES,
  GENERATION_BUSY_TEXT,
  GENERATION_FAILED_TEXT,
  conceptEventDetail,
  generateBackgrounds,
  keepsConcepts,
  type GenerateDeps,
} from "@/lib/design-help/generate";
import { decodeImageDataUri } from "@/lib/design-help/image-data";
import {
  DEFAULT_DAILY_RUNS,
  chicagoDay,
  dailyRunsOrDefault,
  isValidDailyRuns,
  limitReachedText,
  runsLeft,
} from "@/lib/design-help/limits";
import { paletteFromPixels } from "@/lib/design-help/palette";
import { BACKGROUNDS_ROUTE, conceptUrl, isJsonBody, sentFromThisSite } from "@/lib/design-help/routes";
import { initialEditorState, reduce, reduceEditor } from "@/lib/keepsake-editor/reducer";
import {
  GENERATED_BACKGROUND_PREFIX,
  MAX_IMAGE_BLOCKS,
  canSetBackground,
  emptyScene,
  isGeneratedBackground,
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
const VALID = { mood: "soft gold lotus, calm, warm light", style: "lotus", palette: ["#C8A96E", "#3a2a12"], pieceWmm: 102, pieceHmm: 152, requestId: null };

// ─────────────────────────────────────────────────────────── what may be sent

test("a generate request is six named fields; anything else refuses the whole request", () => {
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
});

test("the mood line: one bounded line of letters and plain punctuation, never an address or a file", () => {
  assert.equal(cleanMood("  soft   gold lotus,\tcalm  "), "soft gold lotus, calm");
  assert.equal(cleanMood("sen vàng dịu, ấm áp"), "sen vàng dịu, ấm áp");
  assert.equal(cleanMood("calm" + String.fromCharCode(0, 7, 27, 0x200b, 0x202e) + "light"), "calm light");
  assert.equal(cleanMood("gold <script>alert(1)</script> {x} `y` \"z\""), "gold script alert 1 script x y z");
  assert.ok((cleanMood("m".repeat(500)) ?? "").length <= MOOD_MAX_CHARS);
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
  assert.deepEqual(Object.keys(body).sort(), ["mood", "palette", "pieceHmm", "pieceWmm", "requestId", "style"]);
  assert.ok(backgroundRequestBody(parsed.value).length < BACKGROUND_REQUEST_MAX_BYTES);
  // The longest allowed request still fits the route's body limit.
  const longest = backgroundRequestBody({
    mood: "à".repeat(MOOD_MAX_CHARS),
    style: "warm-light",
    palette: Array(6).fill("#ffffff"),
    pieceWmm: 1000,
    pieceHmm: 1000,
    requestId: REQUEST_ID,
  });
  assert.ok(Buffer.byteLength(longest) < BACKGROUND_REQUEST_MAX_BYTES);
});

// ─────────────────────────────────────────────────────────── the prompt

test("the prompt is the fixed style, the mood, colour words and the two rules", () => {
  const prompt = buildBackgroundPrompt({ mood: "calm, warm light", style: "lotus", palette: ["#c8a96e", "#3a2a12", "#c8a96e"] });
  assert.ok(prompt.includes(BACKGROUND_STYLES.find((s) => s.id === "lotus")!.prompt));
  assert.ok(prompt.includes("Mood: calm, warm light."));
  assert.ok(prompt.includes(NO_TEXT_RULE));
  assert.ok(prompt.includes(NO_PEOPLE_RULE));
  assert.match(NO_TEXT_RULE, /letters, words, numbers, characters, calligraphy strokes, signatures, seals, logos or watermarks/);
  assert.match(NO_PEOPLE_RULE, /No people, no faces/);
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

test("the daily limit is taken before the service is called, and two presses cannot both slip under it", async () => {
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
  assert.deepEqual(await access.listFilesOfClosed(new Date(), 10), []);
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

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function setup(options: {
  key?: boolean;
  tier?: string | null;
  cap?: number;
  made?: number | "fail" | "throw";
  storage?: boolean;
  imageBytes?: number;
} = {}) {
  const db = fakeDb({ cap: options.cap ?? 10 });
  const calls = { generate: [] as { prompt: string; count: number }[], stored: 0, removed: [] as string[], events: [] as Record<string, unknown>[], found: [] as string[] };
  const running = new Set<string>();
  const deps: GenerateDeps = {
    keyUsable: options.key ?? true,
    begin: (id) => (running.has(id) ? false : (running.add(id), true)),
    end: (id) => void running.delete(id),
    allowNow: async () => true,
    loadDailyRuns: () => db.access.loadDailyRuns(),
    reserveRun: (input) => db.access.reserveRun(input),
    cancelRun: (id) => db.access.cancelRun(id),
    findRequest: async (id) => {
      calls.found.push(id);
      return options.tier === null ? null : { id, tier: options.tier ?? "CUSTOM" };
    },
    generate: async (input) => {
      calls.generate.push({ prompt: input.prompt, count: input.count });
      if (options.made === "throw") throw new Error("boom");
      if (options.made === "fail") return null;
      const bytes = options.imageBytes ? new Uint8Array(options.imageBytes).fill(7) : JPEG;
      return { images: Array.from({ length: options.made ?? 3 }, () => ({ bytes, mimeType: "image/jpeg" as const })), model: "test-model" };
    },
    storeConcept: async () => {
      if (options.storage === false) return null;
      calls.stored += 1;
      return { objectKey: `local-private://custom-request-concepts/${calls.stored}.png`, mimeType: "image/png", width: 1024, height: 1536, sizeBytes: 8 };
    },
    removeFile: async (key) => void calls.removed.push(key),
    saveConcept: (input) => db.access.saveConcept(input),
    addEvent: async (_requestId, detail) => void calls.events.push(detail),
    now: () => new Date("2026-12-03T18:00:00Z"),
  };
  return { deps, db, calls, running };
}

test("no key: generation says it is not set up, and nothing is counted or called", async () => {
  const { deps, db, calls } = setup({ key: false });
  const result = await generateBackgrounds(deps, { id: "admin" }, VALID);
  assert.deepEqual(result, { ok: false, status: 503, code: "not-configured", message: NOT_CONFIGURED_TEXT });
  assert.match(NOT_CONFIGURED_TEXT, /not set up.*FAL_KEY/);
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
  assert.equal(calls.generate[0]!.prompt, buildBackgroundPrompt({ mood: VALID.mood, style: "lotus", palette: ["#c8a96e", "#3a2a12"] }));
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /designRequest\.findUnique\(\{ where: \{ id: requestId \}, select: \{ id: true, tier: true \} \}\)/);
  for (const file of listFiles("src/lib/design-help")) {
    assert.equal(/verseText|customerName|internalNotes|\bnotes\b|\bnames\b|\bemail\b|\bphone\b/.test(withoutComments(read(file))), false, file);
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
  assert.deepEqual(result.images.map((i) => [i.base64, typeof i.conceptId]), [[null, "string"], [null, "string"], [null, "string"]]);
  assert.equal(custom.db.concepts.length, 3);
  assert.equal(custom.db.concepts[0]!.requestId, REQUEST_ID);
  assert.equal(custom.calls.events.length, 1);
  const detail = custom.calls.events[0]!;
  assert.deepEqual(Object.keys(detail).sort(), ["made", "model", "mood", "palette", "pieceHmm", "pieceWmm", "stored", "style"]);
  assert.equal(JSON.stringify(detail).includes("base64"), false);
  assert.deepEqual(conceptEventDetail({ ...VALID, style: "lotus" }, "m", 3, 2), { model: "m", style: "lotus", mood: VALID.mood, palette: VALID.palette, pieceWmm: 102, pieceHmm: 152, made: 3, stored: 2 });

  assert.equal(keepsConcepts("CUSTOM"), true);
  for (const tier of ["PERSONALIZED", "", null, undefined, "custom"]) assert.equal(keepsConcepts(tier), false);
  for (const options of [{ tier: "PERSONALIZED" }, {}] as const) {
    const other = setup(options);
    const body = "tier" in options ? { ...VALID, requestId: REQUEST_ID } : VALID;
    const made = await generateBackgrounds(other.deps, { id: "admin" }, body);
    assert.ok(made.ok);
    assert.equal(made.keeps, false);
    assert.equal(made.stored, 0);
    assert.equal(other.calls.stored, 0);
    assert.equal(other.db.concepts.length, 0);
    assert.equal(other.calls.events.length, 0);
    assert.deepEqual(made.images.map((i) => [i.base64, i.conceptId]), Array(3).fill([Buffer.from(JPEG).toString("base64"), null]));
  }

  // An unknown request is refused before anything is counted.
  const unknown = setup({ tier: null });
  const refused = await generateBackgrounds(unknown.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.equal((refused as { status: number }).status, 404);
  assert.equal(unknown.db.runs.length, 0);
});

test("storage down: the images still come back in the answer, and no file is left without a row", async () => {
  const down = setup({ tier: "CUSTOM", storage: false });
  const result = await generateBackgrounds(down.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(result.ok);
  assert.equal(result.stored, 0);
  assert.equal(result.images.every((i) => typeof i.base64 === "string" && i.conceptId === null), true);

  // Stored, but the row could not be written (no migration): the file is taken back.
  const noRow = setup({ tier: "CUSTOM" });
  noRow.deps.saveConcept = async () => null;
  const second = await generateBackgrounds(noRow.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(second.ok);
  assert.equal(second.stored, 0);
  assert.equal(noRow.calls.removed.length, 3);

  // Images that are not kept share one answer of bounded size.
  const large = setup({ imageBytes: 1_500_000 });
  const bounded = await generateBackgrounds(large.deps, { id: "admin" }, VALID);
  assert.ok(bounded.ok);
  assert.equal(bounded.images.length, 2);
  assert.ok(1_500_000 * 2 <= ANSWER_IMAGE_BUDGET_BYTES && 1_500_000 * 3 > ANSWER_IMAGE_BUDGET_BYTES);
});

test("the limit, a failure, and one run at a time", async () => {
  const limited = setup({ cap: 1 });
  assert.ok((await generateBackgrounds(limited.deps, { id: "admin" }, VALID)).ok);
  const over = await generateBackgrounds(limited.deps, { id: "admin" }, VALID);
  assert.deepEqual(over, { ok: false, status: 429, code: "limit", message: limitReachedText(1) });
  assert.equal(limited.calls.generate.length, 1, "the service is not called past the limit");

  for (const made of ["fail", "throw", 0] as const) {
    const failing = setup({ made });
    const result = await generateBackgrounds(failing.deps, { id: "admin" }, VALID);
    assert.deepEqual(result, { ok: false, status: 502, code: "failed", message: GENERATION_FAILED_TEXT });
    assert.equal(failing.db.runs.length, 0, "a run that made nothing is not counted");
    assert.equal(failing.running.size, 0, "the admin can press again");
  }

  const busy = setup();
  busy.running.add("admin");
  assert.deepEqual(await generateBackgrounds(busy.deps, { id: "admin" }, VALID), { ok: false, status: 409, code: "busy", message: GENERATION_BUSY_TEXT });
  assert.equal(busy.db.runs.length, 0);
  const fast = setup();
  fast.deps.allowNow = async () => false;
  assert.equal(((await generateBackgrounds(fast.deps, { id: "admin" }, VALID)) as { code: string }).code, "too-fast");

  const unmigrated = setup();
  unmigrated.deps.reserveRun = async () => ({ ok: false, reason: "unavailable" });
  assert.deepEqual(await generateBackgrounds(unmigrated.deps, { id: "admin" }, VALID), { ok: false, status: 503, code: "migration", message: MIGRATION_NEEDED_TEXT });
  assert.equal(unmigrated.calls.generate.length, 0);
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
  assert.equal(/image_url|imageUrl|\.url\b(?!,)/.test(method.replace("decodeImageDataUri(image.url", "")), false, "no link is sent, fetched or returned");
  assert.equal((method.match(/fetch\(/g) ?? []).length, 1, "one address is called: the image service");
  assert.match(method, /if \(!imageKeyUsable\(key\)\) return null;/);
  assert.match(method, /AbortSignal\.timeout\(BACKGROUND_SET_TIMEOUT_MS\)/);
  assert.match(method, /redirect: "error"/);
  assert.match(method, /has_nsfw_concepts\?\.\[index\]\) return;/);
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
  const customerSide = [
    ...listFiles("src/app/r"),
    ...listFiles("src/app/custom"),
    ...listFiles("src/app/design"),
    ...listFiles("src/app/api/custom-requests"),
    ...listFiles("src/app/cart"),
    ...listFiles("src/app/checkout"),
    ...listFiles("src/app/orders"),
    ...listFiles("src/i18n"),
  ];
  assert.ok(customerSide.length > 20);
  for (const file of customerSide) {
    assert.equal(/designRequestConcept|DesignRequestConcept|design-help|conceptUrl|\/concepts\//.test(read(file)), false, file);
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
  assert.ok(actions.indexOf("await deleteExpiredConceptFiles()") > actions.indexOf("await deleteExpiredFiles(workflowDeps())"));
  const runtime = read("src/lib/design-help/runtime.server.ts");
  assert.match(runtime, /if \(!isPastRetention\(concept\.status as DesignRequestStatus, concept\.closedAt, now\)\) continue;/);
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
  assert.equal((next.blocks[1] as ImageBlock).isCustomerPhoto, true, "the customer photo is untouched");
  // A name without the prefix is given it, so the block is recognised later.
  const named = reduce(scene, { type: "setBackground", id: "i-bg2", fileName: "picture.jpg", sourceAspect: 1 }).blocks[0] as ImageBlock;
  assert.equal(named.fileName, `${GENERATED_BACKGROUND_PREFIX}picture.jpg`);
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
  const handNamed = image("i-named", { layer: "middle", fileName: `${GENERATED_BACKGROUND_PREFIX}kept-as-overlay.png` });
  const start: Scene = { ...emptyScene(102, 152, 3), blocks: [handBack, handNamed] };
  assert.equal(isGeneratedBackground(handBack), false);
  assert.equal(isGeneratedBackground(handNamed), false, "only a Back-layer block with the prefix counts");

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
  assert.equal(calls.length, 2);
  // The one POST: the background route, with the body built by backgroundRequestBody.
  const post = /fetch\(BACKGROUNDS_ROUTE, \{([\s\S]*?)\}\);/.exec(panel);
  assert.ok(post);
  assert.match(post[1]!, /method: "POST"/);
  assert.match(post[1]!, /body: backgroundRequestBody\(\{ mood: cleanMood\(mood\) \?\? "", style, palette, pieceWmm, pieceHmm, requestId: info\.requestId \}\)/);
  assert.equal((panel.match(/body:/g) ?? []).length, 1, "nothing else is ever sent as a body");
  // The one DELETE names a concept in its address and carries nothing.
  const del = /fetch\(conceptUrl\(info\.requestId, conceptId\), \{([\s\S]*?)\}\);/.exec(panel);
  assert.ok(del);
  assert.match(del[1]!, /method: "DELETE"/);
  assert.equal(/body/.test(del[1]!), false);
  assert.equal(/FormData|\.toDataURL\(|toBlob\(|sendBeacon|XMLHttpRequest|WebSocket|"use server"|@\/app\/actions|localStorage|sessionStorage/.test(panel), false);
  // The colours are found in this tab from a small copy of the picture; only they are sent.
  assert.match(panel, /paletteFromPixels\(ctx\.getImageData\(0, 0, SAMPLE_SIDE_PX, SAMPLE_SIDE_PX\)\.data\)/);
  assert.match(panel, /const palette = matchColours && paletteSource \? coloursOf\(paletteSource\) : \[\];/);
  // The four states the admin can meet.
  assert.match(panel, /\{NOT_CONFIGURED_TEXT\}/);
  assert.match(panel, /\{MIGRATION_NEEDED_TEXT\}/);
  assert.match(panel, /"Regenerate background" : "Generate background"/);
  assert.match(panel, /Making three backgrounds/);
  assert.match(panel, /Use as background/);
  assert.match(panel, /Discard/);
  assert.match(panel, /lowPpiNote\(backgroundPpi\(item\.w, item\.h, filmWmm, filmHmm\)\)/);
  // With no key the button is not drawn at all.
  assert.ok(panel.indexOf("{!info.configured ? (") < panel.indexOf("void generate()"));
});
