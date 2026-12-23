/**
 * Design help, AU-3b (docs/ORDER_AUTOMATION_PLAN.md): Google's Nano Banana beside fal as the
 * image service of "Generate background".
 *
 * What these tests hold: which service a run uses and that the admin is told; what a call to
 * Google carries (a prompt this server wrote, a shape, a size; never a picture, a link or a
 * customer's words); how a set of three calls is counted; and that a database without
 * migration 0014 behaves as "Automatic, 2K". Nothing here calls Google or fal.
 *
 * After the independent review (docs/DESIGN_HELP_AU3B_REVIEW.md): no picture travels in a
 * run's answer; images of a run without a Custom request are temporary, private to the admin
 * who made them; one encode at most, never a smaller picture; 4K is not offered; the Google
 * client is pinned to the public Gemini address; and a setting that cannot be read is not
 * "Automatic".
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { designHelpAccess, type DesignHelpDb } from "@/lib/design-help/access";
import { BACKGROUND_NEGATIVE_RULE, CALM_MIDDLE_RULE, buildBackgroundPrompt, chooseImageSize } from "@/lib/design-help/background-request";
import { NOT_CONFIGURED_TEXT, imageKeyUsable } from "@/lib/design-help/config";
import { encodeJpegOnce } from "@/lib/design-help/encode.server";
import {
  SETTINGS_UNREADABLE_TEXT,
  generateBackgrounds,
  generationFailedText,
  type GenerateCall,
  type GenerateDeps,
} from "@/lib/design-help/generate";
import {
  GOOGLE_API_VERSION,
  GOOGLE_BASE_URL,
  GOOGLE_DEBUG_REFUSAL_TEXT,
  GOOGLE_DEBUG_VARIABLE,
  googleClientOptions,
  googleDebugOn,
  makeGoogleCreate,
} from "@/lib/design-help/google-client";
import {
  GOOGLE_IMAGE_MAX_BYTES,
  classifyGoogleError,
  generateGoogleSet,
  readGoogleAnswer,
  type GoogleCreate,
} from "@/lib/design-help/google-set";
import { decodeBase64Image, imagePixelSize } from "@/lib/design-help/image-data";
import { STORED_IMAGE_MAX_BYTES, STORED_JPEG_QUALITY, prepareForStore } from "@/lib/design-help/prepare";
import { TEMP_IMAGE_KEEP_HOURS, TEMP_SWEEP_MAX_PAGES, sweepOldTempImages, tempImageCutoff } from "@/lib/design-help/temp-images";
import { droppedNotes, nothingUsableReason, notReached, safeProviderCode, safeProviderMessage, type BackgroundSetOutcome } from "@/lib/design-help/outcome";
import {
  DEFAULT_GOOGLE_IMAGE_SIZE,
  DEFAULT_PROVIDER_SETTING,
  FAL_IMAGE_MODEL,
  GOOGLE_4K_ENABLED,
  GOOGLE_ASPECTS,
  GOOGLE_IMAGE_MODEL,
  GOOGLE_IMAGE_SIZES,
  GOOGLE_LISTED_PRICE_TEN_THOUSANDTHS,
  GOOGLE_OFFERED_SIZES,
  NO_PROVIDER_TEXT,
  TRIM_NOTE_BELOW,
  googleAspectRatio,
  googleImageSizeOrDefault,
  googleInteractionParams,
  googleListedCostText,
  googleListedDailyCostText,
  keptShare,
  nearestGoogleAspect,
  trimNote,
  providerNotSetUpText,
  providerSettingOrDefault,
  resolveProvider,
} from "@/lib/design-help/providers";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** The start of a JPEG with a frame header of that pixel size, padded to `bytes` long. */
function jpegOf(width: number, height: number, bytes = 0): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const out = new Uint8Array(Math.max(bytes, head.length)).fill(7);
  out.set(head);
  return out;
}
/** The start of a PNG with a header of that pixel size, padded to `bytes` long. */
function pngOf(width: number, height: number, bytes = 0): Uint8Array {
  const out = new Uint8Array(Math.max(bytes, 33)).fill(7);
  out.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(out.buffer).setUint32(16, width);
  new DataView(out.buffer).setUint32(20, height);
  return out;
}
const JPEG = jpegOf(1365, 2048);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 5, 6, 7, 8]);
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const imageAnswer = (bytes: Uint8Array = JPEG) => ({ status: "completed", output_image: { type: "image", data: b64(bytes), mime_type: "image/jpeg" } });

// ─────────────────────────────────────────────────────────── which service

test("Automatic is Google when its key is set, else fal; a named service is never swapped", () => {
  const both = { google: true, fal: true };
  const onlyFal = { google: false, fal: true };
  const onlyGoogle = { google: true, fal: false };
  const none = { google: false, fal: false };

  assert.deepEqual(resolveProvider("auto", both), { ok: true, provider: "google", label: "Google Nano Banana", model: GOOGLE_IMAGE_MODEL, by: "automatic", other: "fal" });
  assert.deepEqual(resolveProvider("auto", onlyFal), { ok: true, provider: "fal", label: "fal Flux", model: FAL_IMAGE_MODEL, by: "automatic", other: null });
  assert.deepEqual(resolveProvider("auto", onlyGoogle), { ok: true, provider: "google", label: "Google Nano Banana", model: GOOGLE_IMAGE_MODEL, by: "automatic", other: null });
  assert.deepEqual(resolveProvider("google", both), { ok: true, provider: "google", label: "Google Nano Banana", model: GOOGLE_IMAGE_MODEL, by: "setting", other: "fal" });
  assert.deepEqual(resolveProvider("fal", both), { ok: true, provider: "fal", label: "fal Flux", model: FAL_IMAGE_MODEL, by: "setting", other: "google" });

  // Chosen by name with no key: not set up. It does not quietly become the other service.
  assert.deepEqual(resolveProvider("google", onlyFal), { ok: false, reason: "not-set-up", provider: "google", message: providerNotSetUpText("google") });
  assert.deepEqual(resolveProvider("fal", onlyGoogle), { ok: false, reason: "not-set-up", provider: "fal", message: providerNotSetUpText("fal") });
  assert.match(providerNotSetUpText("google"), /not set up for Google Nano Banana.*GEMINI_API_KEY/);
  assert.match(providerNotSetUpText("fal"), /not set up for fal Flux.*FAL_KEY/);

  // No key at all, whatever the setting or the press.
  for (const setting of ["auto", "google", "fal"] as const) {
    for (const press of [null, "google", "fal"] as const) {
      assert.deepEqual(resolveProvider(setting, none, press), { ok: false, reason: "none", provider: null, message: NO_PROVIDER_TEXT });
    }
  }
  assert.equal(NOT_CONFIGURED_TEXT, NO_PROVIDER_TEXT);
  assert.match(NO_PROVIDER_TEXT, /GEMINI_API_KEY for Google, or FAL_KEY for fal/);

  // The admin's own choice for one press wins over the setting, and is held to the same rule.
  assert.deepEqual(resolveProvider("google", both, "fal"), { ok: true, provider: "fal", label: "fal Flux", model: FAL_IMAGE_MODEL, by: "press", other: "google" });
  assert.deepEqual(resolveProvider("auto", onlyGoogle, "fal"), { ok: false, reason: "not-set-up", provider: "fal", message: providerNotSetUpText("fal") });

  assert.equal(GOOGLE_IMAGE_MODEL, "gemini-nano-banana-2.1");
  assert.equal(FAL_IMAGE_MODEL, "fal-ai/flux/schnell");
});

test("a placeholder is not a key for either service; settings fall back to Automatic and 2K", () => {
  for (const placeholder of ["", "   ", "your-gemini-api-key-here", "replace-with-your-key", "changeme-changeme-changeme", "xxxxxxxxxxxxxxxxxxxx", "short", "has a space in the middle of it"]) {
    assert.equal(imageKeyUsable(placeholder), false, placeholder);
  }
  assert.equal(imageKeyUsable("AQ.Ab8RN6exampleexampleexampleexample"), true);
  // The keys are read in one server file and nowhere else in design help; never logged or returned.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /google: imageKeyUsable\(process\.env\.GEMINI_API_KEY\), fal: imageKeyUsable\(process\.env\.FAL_KEY\)/);
  assert.equal((runtime.match(/process\.env\.GEMINI_API_KEY/g) ?? []).length, 2);
  assert.equal(/console\.[a-z]+\([^)]*(?:GEMINI_API_KEY|FAL_KEY|apiKey)/.test(runtime), false);
  for (const file of fs.readdirSync(path.join(ROOT, "src/lib/design-help"))) {
    if (file === "runtime.server.ts") continue;
    assert.equal(/process\.env/.test(read(`src/lib/design-help/${file}`)), false, file);
  }
  assert.equal(/process\.env|GEMINI_API_KEY|FAL_KEY/.test(read("src/components/admin/BackgroundGenerator.tsx")), false);

  assert.equal(DEFAULT_PROVIDER_SETTING, "auto");
  assert.equal(DEFAULT_GOOGLE_IMAGE_SIZE, "2K");
  for (const bad of [undefined, null, "", "Google", "openai", 1]) assert.equal(providerSettingOrDefault(bad), "auto");
  for (const good of ["auto", "google", "fal"] as const) assert.equal(providerSettingOrDefault(good), good);
  // Lower case is refused by the service, so it is never stored or sent.
  for (const bad of [undefined, null, "", "2k", "8K", "512", 2]) assert.equal(googleImageSizeOrDefault(bad), "2K");
  for (const good of GOOGLE_OFFERED_SIZES) assert.equal(googleImageSizeOrDefault(good), good);
  // Review Q4 (changed on purpose: 4K used to be accepted). 4K is behind one constant, off:
  // it is not offered, not saved, and a 4K left in the database reads as 2K.
  assert.equal(GOOGLE_4K_ENABLED, false);
  assert.deepEqual([...GOOGLE_OFFERED_SIZES], ["1K", "2K"]);
  assert.deepEqual([...GOOGLE_IMAGE_SIZES], ["1K", "2K", "4K"], "the service's own list is unchanged");
  assert.equal(googleImageSizeOrDefault("4K"), "2K");
  assert.match(read("src/lib/design-help/providers.ts"), /GOOGLE_IMAGE_SIZES\.filter\(\(size\) => size !== "4K" \|\| GOOGLE_4K_ENABLED\)/);
});

test("without migration 0014: Automatic and 2K, nothing throws, and a run is still counted", async () => {
  const lines: string[] = [];
  const missing = designHelpAccess(() => ({}) as DesignHelpDb, (line) => lines.push(line));
  const DEFAULTS = { ok: true, settings: { provider: "auto", imageSize: "2K" } };
  assert.deepEqual(await missing.loadImageSettings(), DEFAULTS);
  assert.equal(await missing.saveImageSettings({ provider: "google", imageSize: "1K" }), false);
  await missing.recordRun("run-1", { provider: "google", model: "m", imageSize: "2K", callsAccepted: 3, callsTimedOut: 0, imagesMade: 3 });
  assert.equal(lines.length, 0);

  // A client that knows the tables on a database that does not have them.
  const gone = () => Promise.reject(Object.assign(new Error("relation does not exist"), { code: "P2021" }));
  const throwing = designHelpAccess(
    () => ({ designHelpImageSettings: { findUnique: gone, upsert: gone }, designHelpRunDetail: { create: gone } }) as DesignHelpDb,
    (line) => lines.push(line)
  );
  assert.deepEqual(await throwing.loadImageSettings(), DEFAULTS);
  assert.equal(lines.length, 0, "a missing table is the expected case before 0014: defaults, and no log line");
  assert.equal(await throwing.saveImageSettings({ provider: "fal", imageSize: "1K" }), false);
  await throwing.recordRun("run-2", { provider: "fal", model: "m", imageSize: null, callsAccepted: 1, callsTimedOut: 0, imagesMade: 3 });
  assert.equal(lines.length, 2);
  for (const line of lines) assert.match(line, /^\[DesignHelp\] .+ failed: P2021$/);

  // Review L2 (changed on purpose: every failed read used to mean "Automatic"). Only "the
  // table is not there" means Automatic at 2K. Any other failure is "could not be read".
  for (const failure of [Object.assign(new Error("timed out"), { code: "P1001" }), Object.assign(new Error("pool"), { code: "P2024" }), new Error("anything")]) {
    const logged: string[] = [];
    const flaky = designHelpAccess(
      () => ({ designHelpImageSettings: { findUnique: () => Promise.reject(failure), upsert: gone } }) as DesignHelpDb,
      (line) => logged.push(line)
    );
    assert.deepEqual(await flaky.loadImageSettings(), { ok: false });
    assert.equal(logged.length, 1);
    assert.match(logged[0]!, /^\[DesignHelp\] reading the image service setting failed: \w+$/);
  }

  // Stored values are read; anything else stored reads as the default.
  const rows: Record<string, unknown>[] = [];
  const stored = designHelpAccess(
    () =>
      ({
        designHelpImageSettings: {
          findUnique: async () => rows[0] ?? null,
          upsert: async (args: Record<string, unknown>) => void (rows[0] = args.update as Record<string, unknown>),
        },
        designHelpRunDetail: { create: async (args: Record<string, unknown>) => (rows.push(args.data as Record<string, unknown>), {}) },
      }) as DesignHelpDb,
    () => undefined
  );
  assert.equal(await stored.saveImageSettings({ provider: "fal", imageSize: "1K" }), true);
  assert.deepEqual(await stored.loadImageSettings(), { ok: true, settings: { provider: "fal", imageSize: "1K" } });
  for (const bad of [{ provider: "openai", imageSize: "2K" }, { provider: "google", imageSize: "2k" }, { provider: null, imageSize: "2K" }, { provider: "google", imageSize: "4K" }]) {
    assert.equal(await stored.saveImageSettings(bad), false);
  }
  rows[0] = { provider: "somebody", imageSize: "9K" };
  assert.deepEqual(await stored.loadImageSettings(), DEFAULTS);
  rows[0] = { provider: "google", imageSize: "4K" };
  assert.deepEqual(await stored.loadImageSettings(), { ok: true, settings: { provider: "google", imageSize: "2K" } });
  await stored.recordRun("run-3", { provider: "google", model: "m", imageSize: "2K", callsAccepted: 2, callsTimedOut: 1, imagesMade: 2 });
  assert.deepEqual(rows.at(-1), { runId: "run-3", provider: "google", model: "m", imageSize: "2K", callsAccepted: 2, callsTimedOut: 1, imagesMade: 2 });
});

// ─────────────────────────────────────────────────────────── the shape and the size

test("the shape asked of Google is the accepted one nearest the piece's", () => {
  const cases: [number, number, string][] = [
    [102, 102, "1:1"],
    [102, 152, "2:3"], // 4 x 6 in
    [152, 102, "3:2"],
    [152, 203, "3:4"], // 6 x 8 in
    [203, 254, "4:5"], // 8 x 10 in
    [254, 203, "5:4"],
    [90, 160, "9:16"],
    [160, 90, "16:9"],
    [300, 100, "21:9"],
    [100, 300, "9:16"],
    [100, 104, "1:1"],
  ];
  for (const [w, h, want] of cases) assert.equal(nearestGoogleAspect(w, h), want, `${w} x ${h}`);
  for (const bad of [[0, 100], [100, 0], [Number.NaN, 100], [-5, 10]] as const) assert.equal(nearestGoogleAspect(bad[0], bad[1]), "1:1");
  assert.deepEqual([...GOOGLE_ASPECTS], ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"]);
  assert.deepEqual([...GOOGLE_IMAGE_SIZES], ["1K", "2K", "4K"]);
  // The cost sentence says where the price was listed and that it must be checked.
  assert.deepEqual(GOOGLE_LISTED_PRICE_TEN_THOUSANDTHS, { "1K": 336, "2K": 504, "4K": 1130 });
  assert.match(googleListedCostText("1K", 3), /about \$0\.10 for 3 images at 1K \(\$0\.0336 each/);
  assert.match(googleListedCostText("4K", 3), /about \$0\.34 for 3 images at 4K \(\$0\.113 each/);
  assert.match(googleListedCostText("2K", 3), /about \$0\.15 for 3 images at 2K \(\$0\.0504 each, as listed on Google's pricing page on 4 Dec 2026; check it there/);
});

// ─────────────────────────────────────────────────────────── what a call carries

test("one call to Google carries the prompt, the shape, the size and four fixed settings; nothing else", () => {
  const params = googleInteractionParams("PROMPT", "2:3", "2K");
  assert.deepEqual(params, {
    model: "gemini-nano-banana-2.1",
    input: "PROMPT",
    store: false,
    response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: "2:3", image_size: "2K", delivery: "inline" },
    generation_config: { thinking_level: "minimal" },
  });
  // No picture, link, tool, reference image, earlier conversation, label or system line.
  const flat = JSON.stringify(params);
  for (const banned of ["image_url", "uri", "file", "tools", "previous_interaction_id", "system_instruction", "labels", "reference", "data:", "http"]) {
    assert.equal(flat.includes(banned), false, banned);
  }
  assert.equal(typeof params.input, "string", "the input is text, never a list that could hold a picture");

  // Review L6 (changed on purpose: Google used to get one more rule, which named scripts,
  // seals, scrolls and banners, and the prompt said lettering would be placed over it). The
  // wording is the same for both services, and nothing in it invites what it forbids.
  const fields = { mood: "calm, warm light", style: "lotus" as const, palette: ["#c8a96e"] };
  const prompt = buildBackgroundPrompt(fields);
  assert.equal(buildBackgroundPrompt.length, 1, "one prompt, whichever service makes the image");
  assert.ok(prompt.endsWith(`${CALM_MIDDLE_RULE} ${BACKGROUND_NEGATIVE_RULE}`) || prompt.endsWith(`${BACKGROUND_NEGATIVE_RULE} ${CALM_MIDDLE_RULE}`));
  assert.equal((BACKGROUND_NEGATIVE_RULE.match(/\bno\b/gi) ?? []).length, 5, "one short negative line: five things, each named once");
  for (const invites of [/portrait/i, /lettering/i, /calligraph/i, /script/i, /seal/i, /stamp/i, /scroll/i, /banner/i, /plaque/i, /placed over/i, /later/i, /Chinese|Vietnamese|Latin/i]) {
    assert.equal(invites.test(prompt), false, String(invites));
  }
  assert.equal(/#[0-9a-f]{6}/i.test(prompt), false);

  // Review L1, L4, L10: the server file builds the client from pinned options and hands the
  // call to makeGoogleCreate (tested below against a stand-in client). No `timeout` option.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /const googleCreate = makeGoogleCreate\(async \(\) => \{\s*const \{ GoogleGenAI \} = await import\("@google\/genai"\);\s*return new GoogleGenAI\(googleClientOptions\(\(process\.env\.GEMINI_API_KEY \?\? ""\)\.trim\(\)\)\) as unknown as GoogleInteractionsClient;\s*\}\);/);
  assert.equal(/new GoogleGenAI\(\{/.test(runtime), false, "the client is never built from options written in place");
  assert.equal(/\btimeout:/.test(runtime), false);
  assert.match(runtime, /generateGoogleSet\(\s*\{ prompt: input\.prompt, aspect: input\.google\.aspect, size: input\.google\.imageSize, count: input\.count, deadlineAt: input\.deadlineAt \},\s*googleCreate\s*\)/);
  // fal is handed what it was handed before: the prompt, the size, the count and the two times.
  assert.match(runtime, /visualAI\.generateTextFreeBackgroundSet\(\{\s*prompt: input\.prompt,\s*size: input\.size,\s*count: input\.count,\s*deadlineAt: input\.deadlineAt,\s*retryNeedsMs: input\.retryNeedsMs,\s*\}\)/);
  // The rules of a set make no request of their own and hold no key.
  const set = withoutComments(read("src/lib/design-help/google-set.ts"));
  assert.equal(/\bfetch\(|process\.env|@google\/genai|server-only/.test(set), false);
  assert.equal(/\.uri\b[^;]*fetch|fetch\([^)]*uri/.test(set), false);
});

test("three images are three calls with the same params, at most three at a time", async () => {
  const seen: unknown[] = [];
  let running = 0;
  let most = 0;
  const create: GoogleCreate = async (params, options) => {
    seen.push({ params, timeoutMs: options.timeoutMs });
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running -= 1;
    return imageAnswer();
  };
  const outcome = await generateGoogleSet({ prompt: "P", aspect: "2:3", size: "2K", count: 3, deadlineAt: Date.now() + 30_000 }, create);
  assert.equal(seen.length, 3);
  for (const call of seen as { params: unknown; timeoutMs: number }[]) {
    assert.deepEqual(call.params, googleInteractionParams("P", "2:3", "2K"));
    assert.ok(call.timeoutMs > 25_000 && call.timeoutMs <= 30_000);
  }
  assert.ok(most <= 3 && most >= 2, String(most));
  assert.ok(outcome.reached);
  assert.deepEqual(
    [outcome.model, outcome.images.length, outcome.callsAccepted, outcome.callsTimedOut, outcome.callsRefused, outcome.notStarted, outcome.noImage, outcome.problem],
    ["gemini-nano-banana-2.1", 3, 3, 0, 0, 0, 0, null]
  );
  assert.deepEqual(outcome.images[0], { bytes: JPEG, mimeType: "image/jpeg" });
  // The count is bounded whatever is asked.
  let calls = 0;
  await generateGoogleSet({ prompt: "P", aspect: "1:1", size: "1K", count: 99, deadlineAt: Date.now() + 30_000 }, async () => (calls += 1, imageAnswer()));
  assert.equal(calls, 4);
});

// ─────────────────────────────────────────────────────────── reading an answer

test("an image is taken only from the answer itself; a link is never fetched", () => {
  assert.deepEqual(readGoogleAnswer(imageAnswer()), { kind: "image", image: { bytes: JPEG, mimeType: "image/jpeg" } });
  assert.deepEqual(readGoogleAnswer(imageAnswer(PNG)), { kind: "image", image: { bytes: PNG, mimeType: "image/png" } });
  // Without the SDK's shortcut: the last image of the model's last output (earlier ones are drafts).
  const steps = {
    status: "completed",
    steps: [
      { type: "user_input", content: [{ type: "image", data: b64(PNG) }] },
      { type: "model_output", content: [{ type: "image", data: b64(PNG) }, { type: "text", text: "x" }, { type: "image", data: b64(JPEG) }] },
    ],
  };
  assert.deepEqual(readGoogleAnswer(steps), { kind: "image", image: { bytes: JPEG, mimeType: "image/jpeg" } });
  // A picture in the input is not an output.
  assert.deepEqual(readGoogleAnswer({ status: "completed", steps: [{ type: "model_output", content: [] }, { type: "user_input", content: [{ type: "image", data: b64(JPEG) }] }] }), { kind: "none", status: "completed" });

  assert.deepEqual(readGoogleAnswer({ output_image: { type: "image", uri: "https://example.com/a.jpg" } }), { kind: "link" });
  assert.deepEqual(readGoogleAnswer({ status: "incomplete" }), { kind: "none", status: "incomplete" });
  assert.deepEqual(readGoogleAnswer({ status: "Something <b>odd</b>" }), { kind: "none", status: null });
  assert.deepEqual(readGoogleAnswer({ output_image: { type: "image" } }), { kind: "unreadable" });
  assert.deepEqual(readGoogleAnswer({ output_image: { type: "image", data: "not base64 !!" } }), { kind: "unreadable" });
  // WebP, GIF or anything else is not taken.
  assert.deepEqual(readGoogleAnswer({ output_image: { type: "image", data: b64(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2])) } }), { kind: "unreadable" });
  assert.deepEqual(readGoogleAnswer(imageAnswer(new Uint8Array(40).fill(0xff)), 16), { kind: "too-large" });
  for (const bad of [null, "text", 5, []]) assert.deepEqual(readGoogleAnswer(bad), { kind: "unreadable" });
  assert.equal(GOOGLE_IMAGE_MAX_BYTES, 8_000_000);

  assert.deepEqual(decodeBase64Image(b64(JPEG), 100), { ok: true, image: { bytes: JPEG, mimeType: "image/jpeg" } });
  assert.deepEqual(decodeBase64Image("", 100), { ok: false, why: "unreadable" });
  assert.deepEqual(decodeBase64Image(`data:image/jpeg;base64,${b64(JPEG)}`, 100), { ok: false, why: "unreadable" });
  assert.deepEqual(decodeBase64Image(b64(new Uint8Array(200).fill(0xff)), 100), { ok: false, why: "too-large" });
});

test("a failed call: a status is a refusal with the service's own code and sentence; never a key or a body", () => {
  const refused = classifyGoogleError(
    Object.assign(new Error('400 {"error":{"message":"whole body here"}}'), {
      status: 400,
      error: { error: { code: 400, status: "INVALID_ARGUMENT", message: "Unknown name \"delivery\" at 'response_format': Cannot find field." } },
    })
  );
  assert.deepEqual(refused, { kind: "refused", statusClass: "4xx", detail: "4xx, INVALID_ARGUMENT: Unknown name \"delivery\" at 'response_format': Cannot find field." });
  // No payload: the status class alone. The SDK's summary line is not used.
  assert.deepEqual(classifyGoogleError(Object.assign(new Error("503 secret body"), { status: 503 })), { kind: "refused", statusClass: "5xx", detail: "5xx" });
  assert.deepEqual(classifyGoogleError({ statusCode: 429, error: { status: "RESOURCE_EXHAUSTED" } }), { kind: "refused", statusClass: "4xx", detail: "4xx, RESOURCE_EXHAUSTED" });
  // A key, a token or an address inside the service's sentence is taken out; the rest is bounded.
  const leaky = classifyGoogleError({ status: 403, error: { status: "PERMISSION_DENIED", message: `API key AQ.Ab8RN6LgOwl4tySUb_AGBPwGGXpWEvMi8Ei_U2P4Bgnn7CiuQ is not valid, see https://example.com/help?key=abc ${"x".repeat(400)}` } });
  assert.equal(leaky.kind, "refused");
  const detail = (leaky as { detail: string }).detail;
  assert.equal(/AQ\.Ab8|example\.com|https?:/.test(detail), false);
  assert.match(detail, /^4xx, PERMISSION_DENIED: API key \[removed\] is not valid, see \[address\]/);
  assert.ok(detail.length <= 230);
  assert.equal(safeProviderCode("<script>"), null);
  assert.equal(safeProviderCode(400), null);
  assert.equal(safeProviderMessage("response_format.image_size must be one of 1K, 2K, 4K"), "response_format.image_size must be one of 1K, 2K, 4K");
  assert.equal(safeProviderMessage("line one\nline two\u0007"), "line one line two");
  assert.equal(safeProviderMessage(7), null);

  // No status: cut off by time (it may be working, and charging).
  for (const name of ["APIConnectionTimeoutError", "TimeoutError", "AbortError", "APIUserAbortError"]) {
    assert.deepEqual(classifyGoogleError(Object.assign(new Error("x"), { name })), { kind: "timeout" });
  }
  // Review L3 (changed on purpose: all of these used to be "network", which gave the run
  // back). A status under 400 means the service accepted the call and the way back failed
  // (an unexpected content type, a body that could not be read): accepted, and counted.
  for (const status of [200, 201, 204, 302]) {
    assert.deepEqual(classifyGoogleError(Object.assign(new Error("Unexpected token < in JSON"), { status })), { kind: "accepted-unusable" });
  }
  // Nothing can have been sent: no address, no connection, no trusted certificate.
  for (const code of ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT", "CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "ERR_INVALID_URL"]) {
    assert.deepEqual(classifyGoogleError(Object.assign(new Error("x"), { code })), { kind: "not-sent" }, code);
    assert.deepEqual(classifyGoogleError(Object.assign(new Error("Connection error."), { name: "APIConnectionError", cause: Object.assign(new TypeError("fetch failed"), { cause: { code } }) })), { kind: "not-sent" }, code);
  }
  // Anything else may have been sent (a connection dropped after the request left): counted.
  for (const other of [new Error("ECONNRESET"), Object.assign(new Error("x"), { code: "ECONNRESET" }), Object.assign(new Error("x"), { code: "UND_ERR_SOCKET" }), Object.assign(new Error("x"), { name: "APIConnectionError" }), Object.assign(new Error("x"), { name: "t" }), null, "text"]) {
    assert.deepEqual(classifyGoogleError(other), { kind: "unsure" });
  }
  // The server logs none of this: only what the rules above return reaches the admin's answer.
  assert.equal(/console\./.test(withoutComments(read("src/lib/design-help/google-set.ts"))), false);
});

// ─────────────────────────────────────────────────────────── counting a set

const refusedError = (status: number, code: string) => Object.assign(new Error("refused"), { status, error: { status: code, message: "No." } });
const timeoutError = () => Object.assign(new Error("timed out"), { name: "APIConnectionTimeoutError" });

function scripted(answers: (unknown | (() => Promise<unknown>))[]): { create: GoogleCreate; calls: number } {
  const state = { calls: 0 };
  const create: GoogleCreate = async () => {
    const next = answers[state.calls];
    state.calls += 1;
    if (typeof next === "function") return (next as () => Promise<unknown>)();
    if (next instanceof Error) throw next;
    return next;
  };
  return {
    create,
    get calls() {
      return state.calls;
    },
  };
}
const far = () => Date.now() + 30_000;
const SET = { prompt: "P", aspect: "2:3" as const, size: "2K" as const, count: 3 };

test("a set is counted when a call was accepted or cut off by time; refused or unreachable gives the run back", async () => {
  // Every call refused: not reached, with the service's answer for the admin.
  const allRefused = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([refusedError(400, "INVALID_ARGUMENT"), refusedError(400, "INVALID_ARGUMENT"), refusedError(400, "INVALID_ARGUMENT")]).create);
  assert.deepEqual(allRefused, notReached("refused", "4xx", "4xx, INVALID_ARGUMENT: No."));
  assert.match(generationFailedText("Google Nano Banana", allRefused as Extract<BackgroundSetOutcome, { reached: false }>), /^Google Nano Banana refused the call \(4xx, INVALID_ARGUMENT: No\.\)\. This run was not counted\./);
  // Never got there: nothing can have been sent, so the run is given back.
  const noRoute = () => Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } });
  const unreachable = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([noRoute(), noRoute(), noRoute()]).create);
  assert.deepEqual(unreachable, notReached("network"));
  // Review L3: a connection dropped after the request was sent, and a 2xx whose body could
  // not be read, are counted. (Changed on purpose: a bare ECONNRESET used to give the run back.)
  const dropped = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([new Error("ECONNRESET"), new Error("ECONNRESET"), new Error("ECONNRESET")]).create);
  assert.ok(dropped.reached);
  assert.deepEqual([dropped.images.length, dropped.callsAccepted, dropped.callsUnsure, dropped.callsTimedOut], [0, 0, 3, 0]);
  assert.match(nothingUsableReason(dropped), /sent/);
  const badBody = () => Object.assign(new Error("Unexpected end of JSON input"), { status: 200 });
  const garbled = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([badBody(), imageAnswer(), noRoute()]).create);
  assert.ok(garbled.reached);
  assert.deepEqual([garbled.images.length, garbled.callsAccepted, garbled.unreadable, garbled.callsUnsure], [1, 2, 1, 0]);
  // The time-out is decided by this site's own clock, not by what the failure is called
  // (a bundler may rename the SDK's error classes).
  let tick = 0;
  const renamed = await generateGoogleSet(
    { ...SET, count: 1, deadlineAt: 30_000 },
    async () => {
      tick = 30_000;
      throw Object.assign(new Error("x"), { name: "t" });
    },
    () => tick
  );
  assert.ok(renamed.reached);
  assert.deepEqual([renamed.callsTimedOut, renamed.callsUnsure, renamed.problem], [1, 0, "deadline"]);
  assert.match(generationFailedText("Google Nano Banana", unreachable as Extract<BackgroundSetOutcome, { reached: false }>), /^Google Nano Banana could not be reached\. This run was not counted\./);
  // The time had already run out: no call is made at all.
  const none = scripted([imageAnswer(), imageAnswer(), imageAnswer()]);
  assert.deepEqual(await generateGoogleSet({ ...SET, deadlineAt: Date.now() + 500 }, none.create), notReached("network"));
  assert.equal(none.calls, 0);

  // One accepted among refusals and a time-out: counted, one image, and each case is said.
  const mixed = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([imageAnswer(), refusedError(429, "RESOURCE_EXHAUSTED"), timeoutError()]).create);
  assert.ok(mixed.reached);
  assert.deepEqual([mixed.images.length, mixed.callsAccepted, mixed.callsRefused, mixed.callsTimedOut, mixed.problem, mixed.detail], [1, 1, 1, 1, null, "4xx, RESOURCE_EXHAUSTED: No."]);
  const notes = droppedNotes({ ...mixed, overBudget: 0 });
  assert.deepEqual(notes, [
    "1 image was not finished at the time limit. A call that was already sent may still be charged.",
    "1 call was refused by the provider (4xx, RESOURCE_EXHAUSTED: No.).",
  ]);

  // Every call cut off: counted (they may be charged), nothing usable, said as the time limit.
  const cutOff = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([timeoutError(), timeoutError(), timeoutError()]).create);
  assert.ok(cutOff.reached);
  assert.deepEqual([cutOff.images.length, cutOff.callsAccepted, cutOff.callsTimedOut, cutOff.problem], [0, 0, 3, "deadline"]);
  assert.match(nothingUsableReason(cutOff), /took too long and was stopped at the time limit/);

  // Accepted, but no image (the service may have declined), a link, and one too large.
  const declined = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([{ status: "incomplete" }, { status: "incomplete" }, { status: "incomplete" }]).create);
  assert.ok(declined.reached);
  assert.deepEqual([declined.images.length, declined.callsAccepted, declined.noImage, declined.noImageStatus, declined.problem], [0, 3, 3, "incomplete", null]);
  assert.equal(nothingUsableReason(declined), "the provider answered without an image (it reported “incomplete”); it may have declined the prompt");
  const odd = await generateGoogleSet(
    { ...SET, deadlineAt: far() },
    scripted([{ output_image: { type: "image", uri: "https://example.com/x.jpg" } }, { output_image: { type: "image", data: "@@" } }, imageAnswer()]).create
  );
  assert.ok(odd.reached);
  assert.deepEqual([odd.images.length, odd.links, odd.unreadable, odd.callsAccepted], [1, 1, 1, 3]);
});

test("the time limit: what finished is kept, the rest is reported, and nothing runs past it", async () => {
  const never = () => new Promise<unknown>(() => undefined);
  const started = Date.now();
  const partial = await generateGoogleSet(
    { ...SET, deadlineAt: started + 80, minCallMs: 10 },
    scripted([imageAnswer(), never, never]).create
  );
  const took = Date.now() - started;
  assert.ok(took >= 60 && took < 2_000, String(took));
  assert.ok(partial.reached);
  assert.deepEqual([partial.images.length, partial.callsAccepted, partial.callsTimedOut, partial.problem], [1, 1, 2, null]);

  // A call is handed only the time that is left, and is not started when too little is.
  // A stand-in clock: starting a call moves it on by 20 s of a 36 s limit.
  let clock = 0;
  const slow: GoogleCreate = async () => {
    clock += 20_000;
    return imageAnswer();
  };
  const times: number[] = [];
  const outcome = await generateGoogleSet({ ...SET, deadlineAt: 36_000 }, async (params, options) => (times.push(options.timeoutMs), slow(params, options)), () => clock);
  assert.deepEqual(times, [36_000, 16_000]);
  assert.ok(outcome.reached);
  assert.deepEqual([outcome.images.length, outcome.callsAccepted, outcome.notStarted, outcome.callsTimedOut], [2, 2, 1, 0]);
  assert.deepEqual(droppedNotes({ ...outcome, overBudget: 0 }), ["1 image was not started: the time had run out."]);
  clock = 34_000;
  const late = await generateGoogleSet({ ...SET, count: 1, deadlineAt: 36_000 }, slow, () => clock);
  assert.deepEqual(late, notReached("network"));
});

// ─────────────────────────────────────────────────────────── the use case with two services

type Reached = Extract<BackgroundSetOutcome, { reached: true }>;
const VALID = { mood: "soft gold lotus, calm, warm light", style: "lotus", palette: ["#C8A96E"], pieceWmm: 102, pieceHmm: 152, requestId: null, provider: null };
const REQUEST_ID = "11111111-2222-4333-8444-555555555555";

function setup(options: {
  keys?: { google: boolean; fal: boolean };
  setting?: "auto" | "google" | "fal";
  imageSize?: "1K" | "2K" | "4K";
  outcome?: (call: GenerateCall) => BackgroundSetOutcome;
  imageBytes?: number;
  /** False: the stored setting could not be read. */
  settingsRead?: boolean;
  googleBlocked?: string | null;
} = {}) {
  const calls = {
    generate: [] as GenerateCall[],
    recorded: [] as Record<string, unknown>[],
    events: [] as Record<string, unknown>[],
    runs: 0,
    cancelled: 0,
    encoded: 0,
    stored: [] as { kind: string; bytes: number; mimeType: string }[],
    temp: [] as Record<string, unknown>[],
    droppedEarlier: [] as [string, string][],
  };
  const deps: GenerateDeps = {
    keys: options.keys ?? { google: true, fal: true },
    loadImageSettings: async () =>
      options.settingsRead === false ? { ok: false as const } : { ok: true as const, settings: { provider: options.setting ?? "auto", imageSize: options.imageSize ?? "2K" } },
    googleBlocked: options.googleBlocked ?? null,
    tempAvailable: async () => true,
    encodeJpeg: async (bytes) => {
      calls.encoded += 1;
      const size = imagePixelSize(bytes)!;
      return jpegOf(size.width, size.height, 1000);
    },
    begin: () => true,
    end: () => undefined,
    allowNow: async () => true,
    loadDailyRuns: async () => 10,
    reserveRun: async () => ((calls.runs += 1), { ok: true as const, runId: `run-${calls.runs}`, usedToday: calls.runs }),
    cancelRun: async () => void (calls.cancelled += 1),
    findRequest: async (id) => ({ id, tier: "CUSTOM", status: "IN_DESIGN" }),
    generate: async (input) => {
      calls.generate.push(input);
      if (options.outcome) return options.outcome(input);
      const bytes = options.imageBytes ? jpegOf(1365, 2048, options.imageBytes) : JPEG;
      const made: Reached = {
        reached: true,
        model: input.provider === "google" ? GOOGLE_IMAGE_MODEL : FAL_IMAGE_MODEL,
        images: Array.from({ length: 3 }, () => ({ bytes, mimeType: "image/jpeg" as const })),
        flagged: 0,
        tooLarge: 0,
        links: 0,
        unreadable: 0,
        problem: null,
        ...(input.provider === "google" ? { callsAccepted: 3, callsTimedOut: 0 } : {}),
      };
      return made;
    },
    recordRun: async (runId, detail) => void calls.recorded.push({ runId, ...detail }),
    storeImage: async (kind, image) => {
      calls.stored.push({ kind, bytes: image.bytes.byteLength, mimeType: image.mimeType });
      return `k-${calls.stored.length}`;
    },
    saveTempImage: async (input) => {
      calls.temp.push({ ...input });
      return `temp-${calls.temp.length}`;
    },
    dropEarlierTemp: async (adminId, exceptRunId) => void calls.droppedEarlier.push([adminId, exceptRunId]),
    removeFile: async () => undefined,
    saveConcept: async () => `concept-${Math.random()}`,
    addEvent: async (_id, detail) => void calls.events.push(detail),
    now: () => new Date("2026-12-04T18:00:00Z"),
  };
  return { deps, calls };
}

test("Automatic with both keys: Google makes the set, with its own prompt, shape and size, and the run says so", async () => {
  const { deps, calls } = setup();
  const result = await generateBackgrounds(deps, { id: "admin" }, VALID);
  assert.ok(result.ok);
  assert.deepEqual([result.provider, result.providerLabel, result.model, result.imageSize], ["google", "Google Nano Banana", GOOGLE_IMAGE_MODEL, "2K"]);
  assert.equal(calls.generate.length, 1);
  const call = calls.generate[0]!;
  assert.equal(call.provider, "google");
  assert.deepEqual(call.google, { aspect: "2:3", imageSize: "2K" });
  assert.equal(call.count, 3);
  assert.ok(call.prompt.includes(BACKGROUND_NEGATIVE_RULE) && call.prompt.includes(CALM_MIDDLE_RULE));
  assert.deepEqual(Object.keys(call).sort(), ["count", "deadlineAt", "google", "prompt", "provider", "retryNeedsMs", "size"]);
  assert.deepEqual(calls.recorded, [{ runId: "run-1", provider: "google", model: GOOGLE_IMAGE_MODEL, imageSize: "2K", callsAccepted: 3, callsTimedOut: 0, imagesMade: 3 }]);

  // The size setting is passed on; for fal there is none.
  const one = setup({ imageSize: "1K" });
  await generateBackgrounds(one.deps, { id: "admin" }, VALID);
  assert.equal(one.calls.generate[0]!.google.imageSize, "1K");
  const fal = setup({ setting: "fal", imageSize: "1K" });
  const viaFal = await generateBackgrounds(fal.deps, { id: "admin" }, VALID);
  assert.ok(viaFal.ok);
  assert.deepEqual([viaFal.provider, viaFal.model, viaFal.imageSize], ["fal", FAL_IMAGE_MODEL, null]);
  assert.equal(fal.calls.generate[0]!.prompt, one.calls.generate[0]!.prompt, "the same wording for both services");
  assert.deepEqual(fal.calls.recorded[0], { runId: "run-1", provider: "fal", model: FAL_IMAGE_MODEL, imageSize: null, callsAccepted: 1, callsTimedOut: 0, imagesMade: 3 });

  // A Custom request's history says which service, the size and how many calls were accepted.
  const kept = setup();
  const custom = await generateBackgrounds(kept.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(custom.ok);
  assert.deepEqual(
    [kept.calls.events[0]!.provider, kept.calls.events[0]!.model, kept.calls.events[0]!.imageSize, kept.calls.events[0]!.callsAccepted],
    ["google", GOOGLE_IMAGE_MODEL, "2K", 3]
  );
  assert.equal(JSON.stringify(kept.calls.events[0]).includes("base64"), false);
});

test("nothing a customer wrote and no picture reaches either service's prompt", async () => {
  for (const setting of ["google", "fal"] as const) {
    const { deps, calls } = setup({ setting });
    for (const extra of [{ verseText: "Nghĩa mẹ như nước trong nguồn chảy ra" }, { names: "Lan" }, { notes: "for my mother" }, { image: "data:image/png;base64,AAAA" }, { image_url: "https://example.com/p.jpg" }, { reference_images: ["x"] }, { prompt: "draw the customer" }]) {
      const refused = await generateBackgrounds(deps, { id: "admin" }, { ...VALID, ...extra });
      assert.equal(refused.ok, false, JSON.stringify(extra));
    }
    assert.equal(calls.generate.length, 0, "refused before any service is called");
    // What does go: the cleaned mood line, with an email and a long number taken out.
    const sent = await generateBackgrounds(deps, { id: "admin" }, { ...VALID, mood: "calm lan@mail 0903123456 gold", requestId: REQUEST_ID });
    assert.ok(sent.ok);
    const prompt = calls.generate[0]!.prompt;
    assert.equal(/lan@mail|0903123456|@/.test(prompt), false);
    assert.equal(prompt.includes(REQUEST_ID), false, "the request id is not part of the prompt");
    assert.match(prompt, /Mood: calm gold\./);
    // The call object holds text and numbers only: no bytes, no address.
    assert.equal(/https?:|data:|base64/i.test(JSON.stringify(calls.generate[0])), false);
  }
});

test("a chosen service without its key says so; a failed run is never sent to the other service by itself", async () => {
  // Google chosen by name, only fal has a key: refused before anything is counted or called.
  const missing = setup({ setting: "google", keys: { google: false, fal: true } });
  const notSetUp = await generateBackgrounds(missing.deps, { id: "admin" }, VALID);
  assert.deepEqual(notSetUp, { ok: false, status: 503, code: "provider-not-set-up", message: providerNotSetUpText("google"), counted: false });
  assert.deepEqual([missing.calls.generate.length, missing.calls.runs], [0, 0]);
  // No key at all.
  const none = setup({ keys: { google: false, fal: false } });
  assert.deepEqual(await generateBackgrounds(none.deps, { id: "admin" }, VALID), { ok: false, status: 503, code: "not-configured", message: NO_PROVIDER_TEXT, counted: false });

  // Google refuses: one call, the run is given back, and fal is offered, not used.
  const failing = setup({ outcome: () => notReached("refused", "4xx", "4xx, INVALID_ARGUMENT: No.") });
  const failed = await generateBackgrounds(failing.deps, { id: "admin" }, VALID);
  assert.deepEqual(failed, {
    ok: false,
    status: 502,
    code: "failed",
    message: "Google Nano Banana refused the call (4xx, INVALID_ARGUMENT: No.). This run was not counted. A 4xx usually means the key, the model name or a setting is wrong; a 5xx means the service is having trouble.",
    counted: false,
    provider: "google",
    other: "fal",
  });
  assert.deepEqual(failing.calls.generate.map((call) => call.provider), ["google"]);
  assert.deepEqual([failing.calls.cancelled, failing.calls.recorded.length], [1, 0]);
  // A counted run that gave nothing also names the service and offers the other.
  const empty = setup({ outcome: () => ({ reached: true, model: GOOGLE_IMAGE_MODEL, images: [], flagged: 0, tooLarge: 0, links: 0, unreadable: 0, problem: null, callsAccepted: 3, noImage: 3, noImageStatus: "incomplete" }) });
  const counted = await generateBackgrounds(empty.deps, { id: "admin" }, VALID);
  assert.equal(counted.ok, false);
  const refused = counted as { code: string; counted: boolean; provider?: string; other?: string | null; message: string };
  assert.deepEqual([refused.code, refused.counted, refused.provider, refused.other], ["counted-nothing", true, "google", "fal"]);
  assert.match(refused.message, /answered without an image \(it reported “incomplete”\)/);
  assert.deepEqual(empty.calls.generate.map((call) => call.provider), ["google"]);
  assert.deepEqual(empty.calls.recorded[0], { runId: "run-1", provider: "google", model: GOOGLE_IMAGE_MODEL, imageSize: "2K", callsAccepted: 3, callsTimedOut: 0, imagesMade: 0 });

  // "Try with fal" is the admin's next press: a run of its own, on fal only.
  const next = setup({ setting: "google" });
  const viaFal = await generateBackgrounds(next.deps, { id: "admin" }, { ...VALID, provider: "fal" });
  assert.ok(viaFal.ok);
  assert.equal(viaFal.provider, "fal");
  assert.deepEqual(next.calls.generate.map((call) => call.provider), ["fal"]);
  // The panel offers it only after a failure, and only as a button.
  const panel = withoutComments(read("src/components/admin/BackgroundGenerator.tsx"));
  assert.match(panel, /\{offerOther && info\.provider\?\.other && canGenerate && \(left \?\? 0\) > 0 && \(/);
  assert.match(panel, /Try with \{info\.provider\.other\.label\}/);
  assert.match(panel, /setOfferOther\(press === null && answer\?\.provider === info\.provider\?\.id/);
  assert.match(panel, /Nothing was sent there yet\./);
  // And it names the service and model before the press.
  assert.match(panel, /`Image service: \$\{info\.provider\.label\}, model \$\{info\.provider\.model\}\$\{info\.provider\.imageSize \? `, size \$\{info\.provider\.imageSize\}` : ""\}\. It is chosen in Custom Orders, Settings\.`/);
  // The use case never calls a second service: one `deps.generate(` in the file.
  assert.equal((withoutComments(read("src/lib/design-help/generate.ts")).match(/deps\.generate\(/g) ?? []).length, 1);
});

// Changed on purpose after the review (M1 to M3). This test used to hold that large images
// which were not kept were re-written, in a loop of smaller sizes, to share one answer. That
// path is gone: no picture travels in the answer, nothing is made smaller, and every image is
// stored once and read by its own GET.
test("review M1/M2: every image is stored once as the service made it; the answer names it by id", async () => {
  // No request: temporary images, the service's own bytes, no encode.
  const big = setup({ imageBytes: 2_000_000 });
  const result = await generateBackgrounds(big.deps, { id: "admin" }, VALID);
  assert.ok(result.ok);
  assert.deepEqual(result.images, [1, 2, 3].map((n) => ({ kind: "temp", id: `temp-${n}`, mimeType: "image/jpeg", width: 1365, height: 2048, sizeBytes: 2_000_000 })));
  assert.deepEqual(big.calls.stored, Array(3).fill({ kind: "temp", bytes: 2_000_000, mimeType: "image/jpeg" }));
  assert.equal(big.calls.encoded, 0, "under the cap: the service's own bytes, no re-encode");
  assert.deepEqual(result.notes, []);
  assert.equal(result.stored, 0, "nothing is kept with a request");
  assert.deepEqual(big.calls.droppedEarlier, [["admin", "run-1"]]);
  assert.equal(JSON.stringify(result).length < 2_000, true, "the answer is a few hundred bytes whatever the images weigh");
  assert.equal(/base64/.test(JSON.stringify(result)), false);
  for (const row of big.calls.temp) assert.deepEqual([row.adminId, row.runId, row.width, row.height, row.sizeBytes], ["admin", "run-1", 1365, 2048, 2_000_000]);
  assert.equal(big.calls.events.length, 0);

  // A Custom request: the same, as concepts; temporary images are not touched.
  const kept = setup({ imageBytes: 2_000_000 });
  const custom = await generateBackgrounds(kept.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(custom.ok);
  assert.equal(custom.stored, 3);
  assert.deepEqual(custom.images.map((i) => [i.kind, i.width, i.height, i.sizeBytes]), Array(3).fill(["concept", 1365, 2048, 2_000_000]));
  assert.deepEqual(kept.calls.stored.map((file) => file.kind), ["concept", "concept", "concept"]);
  assert.deepEqual([kept.calls.encoded, kept.calls.temp.length, kept.calls.droppedEarlier.length], [0, 0, 0]);

  // Over the cap: one encode each, the same pixel size, and it is said.
  const over = setup({ imageBytes: STORED_IMAGE_MAX_BYTES + 1 });
  const fitted = await generateBackgrounds(over.deps, { id: "admin" }, VALID);
  assert.ok(fitted.ok);
  assert.equal(over.calls.encoded, 3);
  assert.deepEqual(fitted.images.map((i) => [i.width, i.height, i.sizeBytes]), Array(3).fill([1365, 2048, 1000]));
  assert.ok(fitted.notes.some((line) => /3 images were re-written once as JPEG .* The pixel size is unchanged\./.test(line)));

  // The wiring: one write, as the bytes are, into one of two fixed private folders.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /storeImage: \(kind, image\) =>\s*writePrivateImage\(kind === "concept" \? "custom-request-concepts" : "design-help-temp", image\.bytes, image\.mimeType, \{/);
  assert.match(runtime, /encodeJpeg: encodeJpegOnce,/);
  const store = withoutComments(read("src/lib/design-help/image-store.server.ts"));
  assert.match(store, /access: "private"/);
  assert.equal(/sharp|access: "public"|resize/.test(store), false);
  assert.match(store, /folder: "custom-request-concepts" \| "design-help-temp"/);
});

test("review L2: a setting that cannot be read refuses the run; it is never taken to be Automatic", async () => {
  for (const body of [VALID, { ...VALID, provider: "fal" }, { ...VALID, requestId: REQUEST_ID }]) {
    const unread = setup({ settingsRead: false });
    const result = await generateBackgrounds(unread.deps, { id: "admin" }, body);
    assert.deepEqual(result, { ok: false, status: 503, code: "settings-unreadable", message: SETTINGS_UNREADABLE_TEXT, counted: false });
    assert.deepEqual([unread.calls.generate.length, unread.calls.runs], [0, 0]);
  }
  assert.match(SETTINGS_UNREADABLE_TEXT, /settings could not be read/i);
  assert.match(SETTINGS_UNREADABLE_TEXT, /try again/i);
  // The settings page and the panel are told the same, not "Automatic".
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /if \(!read\.ok\) \{\s*return \{ keys, setting: "auto", imageSize: "2K", inUse: null, problem: SETTINGS_UNREADABLE_TEXT, settingsRead: false \};/);
});

test("review L1: Google is not called while the SDK's debug printing is on; fal still is", async () => {
  const blocked = setup({ googleBlocked: GOOGLE_DEBUG_REFUSAL_TEXT });
  const refused = await generateBackgrounds(blocked.deps, { id: "admin" }, VALID);
  assert.deepEqual(refused, { ok: false, status: 503, code: "provider-not-set-up", message: GOOGLE_DEBUG_REFUSAL_TEXT, counted: false });
  assert.deepEqual([blocked.calls.generate.length, blocked.calls.runs], [0, 0]);
  assert.match(GOOGLE_DEBUG_REFUSAL_TEXT, /GOOGLE_GENAI_DEBUG/);
  assert.match(GOOGLE_DEBUG_REFUSAL_TEXT, /prints the secret key into the logs/);
  // fal by setting, or by the admin's own press, is not held back by Google's variable.
  for (const [options, body] of [[{ setting: "fal" as const }, VALID], [{}, { ...VALID, provider: "fal" }]] as const) {
    const viaFal = setup({ ...options, googleBlocked: GOOGLE_DEBUG_REFUSAL_TEXT });
    const made = await generateBackgrounds(viaFal.deps, { id: "admin" }, body);
    assert.ok(made.ok);
    assert.equal(made.provider, "fal");
  }
  assert.equal(GOOGLE_DEBUG_VARIABLE, "GOOGLE_GENAI_DEBUG");
  for (const off of [undefined, null, ""]) assert.equal(googleDebugOn(off), false);
  for (const on of ["1", "true", "0", "false", " ", "anything"]) assert.equal(googleDebugOn(on), true, "the SDK prints for any value that is set");
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /return googleDebugOn\(process\.env\.GOOGLE_GENAI_DEBUG\) \? GOOGLE_DEBUG_REFUSAL_TEXT : null;/);
  assert.match(runtime, /googleBlocked: googleBlockedText\(\),/);
  // The installed SDK does read that variable (the reason for the rule).
  const sdk = path.join(ROOT, "node_modules/@google/genai/dist/node/index.mjs");
  if (fs.existsSync(sdk)) assert.ok(fs.readFileSync(sdk, "utf8").includes("GOOGLE_GENAI_DEBUG"));
});

// ─────────────────────────────────────────────────────────── settings and the database

test("migration 0014 adds two tables and alters nothing; names match the schema", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0013_design_help") + 1], "0014_design_help_provider");
  const sql = read("prisma/migrations/0014_design_help_provider/migration.sql").replace(/^\s*--.*$/gm, "");
  const tables = ["DesignHelpImageSettings", "DesignHelpRunDetail"];
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), tables);
  assert.equal(/ALTER TABLE|DROP |UPDATE "|INSERT |DELETE FROM|ALTER COLUMN|ADD COLUMN|FOREIGN KEY/i.test(sql), false);
  assert.match(sql, /CHECK \("provider" IN \('auto', 'google', 'fal'\)\)/);
  assert.match(sql, /CHECK \("imageSize" IN \('1K', '2K', '4K'\)\)/);
  assert.match(sql, /"provider" TEXT NOT NULL DEFAULT 'auto'/);
  assert.match(sql, /"imageSize" TEXT NOT NULL DEFAULT '2K'/);
  const schema = read("prisma/schema.prisma");
  for (const table of tables) {
    const create = new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`).exec(sql);
    assert.ok(create, table);
    const columns = [...create[1]!.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]);
    const model = new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(model, table);
    const fields = [...model[1]!.replace(/^\s*\/\/\/.*$/gm, "").matchAll(/^\s+(\w+)\s+(\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(fields, columns, table);
  }
  // The 0013 tables are as they were: the settings and run tables gained no column.
  assert.equal(/provider|imageSize/.test(/model DesignHelpSettings \{([\s\S]*?)\n\}/.exec(schema)![1]!), false);
  assert.equal(/provider|callsAccepted/.test(/model DesignHelpRun \{([\s\S]*?)\n\}/.exec(schema)![1]!), false);
  assert.equal(read("prisma/migrations/0013_design_help/migration.sql").includes("DesignHelpImageSettings"), false);
});

test("settings: the provider and size are chosen by the admin, saved behind the admin check, and shown with what is in use", () => {
  const actions = withoutComments(read("src/app/adm/admin/(panel)/custom-orders/actions.ts"));
  const action = actions.slice(actions.indexOf("export async function saveImageServiceAction"));
  assert.ok(action.indexOf("await requireAdmin()") > 0 && action.indexOf("await requireAdmin()") < action.indexOf("saveImageSettings"));
  assert.match(action, /PROVIDER_SETTINGS as readonly unknown\[\]\)\.includes\(provider\)/);
  // Review Q4: only the offered sizes can be saved (4K is not one of them).
  assert.match(action, /GOOGLE_OFFERED_SIZES as readonly unknown\[\]\)\.includes\(imageSize\)/);
  assert.match(action, /migration 0014 \(design help provider\) may not be applied yet\. Until it is, Automatic and 2K are used\./);
  const page = read("src/app/adm/admin/(panel)/custom-orders/settings/page.tsx");
  assert.match(page, /Image provider/);
  assert.match(page, /Image size \(Google only\)/);
  assert.match(page, /A provider chosen by name is never swapped for the other one/);
  assert.match(page, /a failed run is never sent to the other\s+service by itself/);
  assert.match(page, /\{GOOGLE_OFFERED_SIZES\.map\(\(value\) => \(/);
  assert.equal(/GOOGLE_IMAGE_SIZES/.test(page), false);
  // Review L7/Q5: the saved provider is a default, and the page says so.
  assert.match(page, /The provider saved here is the default: it is used unless you press &quot;Try with …&quot; after a\s+failed run/);
  assert.match(page, /To switch a service off\s+for certain, remove its key\./);
  // Review L9: what a day can come to at the chosen size and limit, with its date and where to check.
  assert.match(page, /With Google: \{googleListedDailyCostText\(images\.imageSize, IMAGES_PER_RUN, dailyRuns\)\}/);
  assert.equal(
    googleListedDailyCostText("2K", 3, 10),
    "up to about $1.51 a day at this size and limit, as listed by Google on 4 Dec 2026; check Google's pricing page (thinking is billed on top)"
  );
  assert.match(googleListedDailyCostText("1K", 3, 100), /^up to about \$10\.08 a day/);
  assert.match(googleListedDailyCostText("2K", 3, 0), /^up to about \$0\.00 a day/);
  // The pixel figures are what is expected, not measured.
  assert.match(page, /\(expected: about \{GOOGLE_LONG_SIDE_PX\[value\]\} px on the long side\)/);
  // "Delete expired files" (and the daily retention job, Wave 0b SEC-M2) also removes temporary
  // images older than a day: the button runs the shared pass.
  assert.match(actions, /await runRetentionSweep\(\);/);
  assert.match(read("src/lib/retention/retentionSweep.ts"), /const temp = await deleteExpiredTempImages\(\);\s*result\.files \+= temp\.deleted;\s*result\.failed \+= temp\.failed;/);
  assert.match(page, /invisible SynthID watermark/);
  assert.match(page, /images\.keys\[provider\.id\] \? "key set on this site" : `no key \(\$\{provider\.keyName\}\)`/);
  assert.equal(/process\.env/.test(page), false, "the page shows whether a key is set, never the key");
  // The route passes the service's name back, so the panel can say what made the images.
  const route = withoutComments(read("src/app/api/admin/design-help/backgrounds/route.ts"));
  assert.match(route, /provider: result\.provider,\s*providerLabel: result\.providerLabel,\s*model: result\.model,\s*imageSize: result\.imageSize,/);
});

// ─────────────────────────────────────────────────────────── fixes after the review

test("review L10: one call hands the SDK exactly the params and these options, and nothing else", async () => {
  const seen: { params: unknown; options: Record<string, unknown> }[] = [];
  let built = 0;
  const create = makeGoogleCreate(async () => {
    built += 1;
    return {
      interactions: {
        create: async (params: never, options: never) => {
          seen.push({ params, options: options as Record<string, unknown> });
          return imageAnswer();
        },
      },
    };
  });
  const params = googleInteractionParams("PROMPT", "2:3", "2K");
  assert.deepEqual(await create(params, { timeoutMs: 12_345 }), imageAnswer());
  assert.equal(built, 1);
  assert.equal(seen.length, 1);
  // The params are passed through untouched: the same object, the same five keys.
  assert.equal(seen[0]!.params, params);
  assert.deepEqual(Object.keys(seen[0]!.params as object).sort(), ["generation_config", "input", "model", "response_format", "store"]);
  // The options: no retry, and three fetch settings. Nothing else, and no `timeout` (review
  // L4: the SDK ignores it when a signal is given; the signal is the time limit).
  const options = seen[0]!.options;
  assert.deepEqual(Object.keys(options).sort(), ["fetchOptions", "maxRetries"]);
  assert.equal(options.maxRetries, 0);
  const fetchOptions = options.fetchOptions as Record<string, unknown>;
  assert.deepEqual(Object.keys(fetchOptions).sort(), ["cache", "redirect", "signal"]);
  assert.deepEqual([fetchOptions.cache, fetchOptions.redirect], ["no-store", "error"]);
  assert.ok(fetchOptions.signal instanceof AbortSignal);
  assert.equal((fetchOptions.signal as AbortSignal).aborted, false);
  // The signal ends the wait at the time it was given.
  const quick: AbortSignal[] = [];
  const hang = makeGoogleCreate(async () => ({
    interactions: {
      create: (_params: never, opts: never) =>
        new Promise((_resolve, reject) => {
          const signal = (opts as { fetchOptions: { signal: AbortSignal } }).fetchOptions.signal;
          quick.push(signal);
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    },
  }));
  // (AbortSignal.timeout does not keep a process alive by itself, so this test holds a timer.)
  const alive = setTimeout(() => undefined, 5_000);
  const started = Date.now();
  await assert.rejects(hang(params, { timeoutMs: 30 }));
  assert.ok(Date.now() - started < 1_500);
  assert.equal(quick[0]!.aborted, true);
  // A time of zero or less still gives a valid signal.
  await assert.rejects(hang(params, { timeoutMs: 0 }));
  clearTimeout(alive);
  // A failure of the SDK reaches the caller as it is, to be classified there.
  const failing = makeGoogleCreate(async () => ({ interactions: { create: async () => Promise.reject(Object.assign(new Error("no"), { status: 400 })) } }));
  await assert.rejects(failing(params, { timeoutMs: 1_000 }), (error: unknown) => classifyGoogleError(error).kind === "refused");

  // Review L1: the client's options are written out, so no environment variable can turn the
  // call to Vertex or to another address.
  assert.deepEqual(googleClientOptions("KEY"), { apiKey: "KEY", vertexai: false, apiVersion: "v1beta", httpOptions: { baseUrl: "https://generativelanguage.googleapis.com" } });
  assert.deepEqual([GOOGLE_BASE_URL, GOOGLE_API_VERSION], ["https://generativelanguage.googleapis.com", "v1beta"]);
  const client = withoutComments(read("src/lib/design-help/google-client.ts"));
  assert.equal(/process\.env|\bfetch\(|@google\/genai|console\./.test(client), false);
  assert.equal(/\btimeout:/.test(client), false);
});

test("review L5: the image string is measured before any work is done on it", () => {
  // Far over the limit: refused by length, without decoding or copying it.
  const huge = { status: "completed", output_image: { type: "image", data: "A".repeat(200), mime_type: "image/jpeg" } };
  assert.deepEqual(readGoogleAnswer(huge, 16), { kind: "too-large" });
  const set = withoutComments(read("src/lib/design-help/google-set.ts"));
  const reader = set.slice(set.indexOf("export function readGoogleAnswer"));
  const lengthCheck = reader.search(/\.length > /);
  const firstStringWork = reader.search(/\.replace\(|decodeBase64Image\(/);
  assert.ok(lengthCheck > 0 && firstStringWork > lengthCheck, "the length is checked before the string is worked on");
});

test("review M2: getting an image ready is one pass; the picture is never made smaller", async () => {
  const never = async () => {
    throw new Error("the encoder must not be called");
  };
  // The service's own bytes, when they are a JPEG or PNG under the cap: stored untouched.
  const own = jpegOf(1365, 2048, 3_000_000);
  const kept = await prepareForStore({ bytes: own, mimeType: "image/jpeg" }, { encode: never, msLeft: 1_000 });
  assert.ok(kept.ok);
  assert.equal(kept.image.bytes, own, "the same bytes, not a copy and not a re-encode");
  assert.deepEqual([kept.image.mimeType, kept.image.width, kept.image.height, kept.image.reencoded], ["image/jpeg", 1365, 2048, false]);
  const png = await prepareForStore({ bytes: pngOf(2048, 1365, 500), mimeType: "image/png" }, { encode: never, msLeft: 1_000 });
  assert.ok(png.ok);
  assert.deepEqual([png.image.mimeType, png.image.width, png.image.height, png.image.reencoded], ["image/png", 2048, 1365, false]);
  // Exactly at the cap is under it.
  assert.equal((await prepareForStore({ bytes: jpegOf(8, 8, STORED_IMAGE_MAX_BYTES), mimeType: "image/jpeg" }, { encode: never, msLeft: 1_000 })).ok, true);
  assert.equal(STORED_IMAGE_MAX_BYTES, 4_000_000);
  assert.equal(STORED_JPEG_QUALITY, 88);

  // Over the cap: ONE JPEG encode at the fixed quality, at the same pixel size.
  const calls: number[] = [];
  const over = pngOf(2048, 3072, STORED_IMAGE_MAX_BYTES + 1);
  const once = await prepareForStore(
    { bytes: over, mimeType: "image/png" },
    { encode: async (bytes, quality) => (calls.push(quality), assert.equal(bytes, over), jpegOf(2048, 3072, 1_200_000)), msLeft: 1_000 }
  );
  assert.ok(once.ok);
  assert.deepEqual(calls, [88]);
  assert.deepEqual([once.image.mimeType, once.image.width, once.image.height, once.image.bytes.byteLength, once.image.reencoded], ["image/jpeg", 2048, 3072, 1_200_000, true]);

  // Still over the cap: said, and not tried again at a lower quality or a smaller size.
  let tries = 0;
  const still = await prepareForStore({ bytes: over, mimeType: "image/png" }, { encode: async () => ((tries += 1), jpegOf(2048, 3072, STORED_IMAGE_MAX_BYTES + 1)), msLeft: 1_000 });
  assert.deepEqual(still, { ok: false, why: "too-large" });
  assert.equal(tries, 1);
  // An encode that came back smaller in pixels, or not as a JPEG, is not used.
  assert.deepEqual(await prepareForStore({ bytes: over, mimeType: "image/png" }, { encode: async () => jpegOf(1024, 1536, 900), msLeft: 1_000 }), { ok: false, why: "encode-failed" });
  assert.deepEqual(await prepareForStore({ bytes: over, mimeType: "image/png" }, { encode: async () => pngOf(2048, 3072, 900), msLeft: 1_000 }), { ok: false, why: "encode-failed" });
  assert.deepEqual(await prepareForStore({ bytes: over, mimeType: "image/png" }, { encode: async () => null, msLeft: 1_000 }), { ok: false, why: "encode-failed" });
  assert.deepEqual(await prepareForStore({ bytes: over, mimeType: "image/png" }, { encode: never, msLeft: 1_000 }), { ok: false, why: "encode-failed" });
  // Inside the time: no encode is started with none left, and one that hangs is given up.
  assert.deepEqual(await prepareForStore({ bytes: over, mimeType: "image/png" }, { encode: never, msLeft: 0 }), { ok: false, why: "no-time" });
  const started = Date.now();
  assert.deepEqual(await prepareForStore({ bytes: over, mimeType: "image/png" }, { encode: () => new Promise(() => undefined), msLeft: 30 }), { ok: false, why: "no-time" });
  assert.ok(Date.now() - started < 1_500);
  // Bytes whose pixel size cannot be read are not stored.
  assert.deepEqual(await prepareForStore({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), mimeType: "image/jpeg" }, { encode: never, msLeft: 1_000 }), { ok: false, why: "unreadable" });

  // No loop anywhere in the two files, no resize, and no second format.
  const prepare = withoutComments(read("src/lib/design-help/prepare.ts"));
  const encode = withoutComments(read("src/lib/design-help/encode.server.ts"));
  for (const source of [prepare, encode]) assert.equal(/\bfor \(|\bwhile \(|\.resize\(|\.webp\(|\.png\(|quality -|quality \*/.test(source), false);
  assert.equal((encode.match(/\.jpeg\(/g) ?? []).length, 1);
  assert.equal((prepare.match(/options\.encode\(/g) ?? []).length, 1);
});

test("review M2: the real encoder makes one JPEG of the same pixel size (runs where sharp loads)", async (t) => {
  let sharp: typeof import("sharp") | null = null;
  try {
    sharp = (await import("sharp")).default;
    await sharp({ create: { width: 2, height: 2, channels: 3, background: "#fff" } }).png().toBuffer();
  } catch {
    sharp = null;
  }
  if (!sharp) {
    t.skip("sharp cannot be loaded on this machine, so the real encode is NOT tested here");
    return;
  }
  // A noisy picture with transparency, as a PNG.
  const width = 320;
  const height = 480;
  const raw = Buffer.alloc(width * height * 4);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 2654435761) >>> 24;
  const png = new Uint8Array(await sharp(raw, { raw: { width, height, channels: 4 } }).png().toBuffer());
  const jpeg = await encodeJpegOnce(png, STORED_JPEG_QUALITY);
  assert.ok(jpeg);
  assert.deepEqual([jpeg[0], jpeg[1], jpeg[2]], [0xff, 0xd8, 0xff]);
  assert.deepEqual(imagePixelSize(jpeg), { width, height }, "the same pixel size: never a smaller picture");
  const meta = await sharp(jpeg).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height, meta.hasAlpha], ["jpeg", width, height, false]);
  // Through the whole rule, with a small cap so this picture is over it.
  const prepared = await prepareForStore({ bytes: png, mimeType: "image/png" }, { encode: encodeJpegOnce, msLeft: 20_000, capBytes: png.byteLength - 1 });
  if (prepared.ok) assert.deepEqual([prepared.image.width, prepared.image.height, prepared.image.mimeType, prepared.image.reencoded], [width, height, "image/jpeg", true]);
  else assert.equal(prepared.why, "too-large");
  // Bytes that are not a picture: null, never a throw.
  assert.equal(await encodeJpegOnce(new Uint8Array([1, 2, 3, 4]), STORED_JPEG_QUALITY), null);
});

test("the pixel size is read from the file's own header", () => {
  assert.deepEqual(imagePixelSize(jpegOf(1365, 2048)), { width: 1365, height: 2048 });
  assert.deepEqual(imagePixelSize(pngOf(4096, 2304)), { width: 4096, height: 2304 });
  // A JPEG with other segments before its frame header.
  const withApp = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 9, 9, 0xff, 0xdb, 0, 3, 9, ...jpegOf(640, 480).slice(2)]);
  assert.deepEqual(imagePixelSize(withApp), { width: 640, height: 480 });
  for (const bad of [new Uint8Array(0), new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), PNG, jpegOf(0, 10), pngOf(10, 0), pngOf(30_000, 10), new Uint8Array(64).fill(0x41)]) {
    assert.equal(imagePixelSize(bad), null);
  }
});

// ─────────────────────────────────────────────────────────── temporary images (migration 0015)

function tempDb() {
  const rows: Record<string, unknown>[] = [];
  const matches = (row: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, value]) => {
      if (value && typeof value === "object" && "not" in value) return row[key] !== (value as { not: unknown }).not;
      if (value && typeof value === "object" && "lt" in value) return (row[key] as Date) < (value as { lt: Date }).lt;
      return row[key] === value;
    });
  const wheres: Record<string, unknown>[] = [];
  const table = {
    findFirst: async (args: Record<string, unknown>) => {
      wheres.push(args.where as Record<string, unknown>);
      return rows.find((row) => matches(row, args.where as Record<string, unknown>)) ?? null;
    },
    findMany: async (args: Record<string, unknown>) => {
      wheres.push(args.where as Record<string, unknown>);
      const all = rows.filter((row) => matches(row, args.where as Record<string, unknown>));
      return all.slice(Number(args.skip ?? 0), Number(args.skip ?? 0) + Number(args.take ?? all.length));
    },
    create: async (args: Record<string, unknown>) => {
      const row = { id: `t-${rows.length + 1}`, deletedAt: null, createdAt: new Date("2026-12-04T10:00:00Z"), ...(args.data as object) };
      rows.push(row);
      return row;
    },
    update: async (args: Record<string, unknown>) => {
      const row = rows.find((r) => r.id === (args.where as { id: string }).id)!;
      Object.assign(row, args.data as object);
      return row;
    },
  };
  const lines: string[] = [];
  return { access: designHelpAccess(() => ({ designHelpTempImage: table }) as unknown as DesignHelpDb, (line) => lines.push(line)), rows, wheres, lines };
}

test("review M1: a temporary image is read only by the admin who made it, and never after it is deleted", async () => {
  const { access, rows, wheres } = tempDb();
  const file = { objectKey: "local-private://design-help-temp/a.jpg", mimeType: "image/jpeg", width: 1365, height: 2048, sizeBytes: 9 };
  assert.equal(await access.tempImagesAvailable(), true);
  const mine = await access.saveTempImage({ ...file, adminId: "admin-a", runId: "run-1" });
  const mine2 = await access.saveTempImage({ ...file, objectKey: "local-private://design-help-temp/b.jpg", adminId: "admin-a", runId: "run-2" });
  const theirs = await access.saveTempImage({ ...file, objectKey: "local-private://design-help-temp/c.jpg", adminId: "admin-b", runId: "run-3" });
  assert.deepEqual([mine, mine2, theirs], ["t-1", "t-2", "t-3"]);
  // What is written: the file, who made it and in which run. Nothing of a request or a customer.
  assert.deepEqual(Object.keys(rows[0]!).sort(), ["adminId", "createdAt", "deletedAt", "height", "id", "mimeType", "objectKey", "runId", "sizeBytes", "width"]);

  assert.deepEqual(await access.findTempImage("admin-a", "t-1"), { id: "t-1", adminId: "admin-a", objectKey: file.objectKey, mimeType: "image/jpeg" });
  assert.deepEqual(wheres.at(-1), { id: "t-1", adminId: "admin-a", deletedAt: null });
  assert.equal(await access.findTempImage("admin-b", "t-1"), null, "another admin gets nothing");
  assert.equal(await access.findTempImage("admin-a", "t-3"), null);
  // A new set replaces the same admin's earlier ones only.
  assert.deepEqual((await access.listEarlierTempImages("admin-a", "run-2")).map((image) => image.id), ["t-1"]);
  assert.deepEqual(wheres.at(-1), { adminId: "admin-a", runId: { not: "run-2" }, deletedAt: null });
  // Deleted: not served and not listed again.
  assert.equal(await access.markTempDeleted("t-1", new Date("2026-12-04T11:00:00Z")), true);
  assert.equal(await access.findTempImage("admin-a", "t-1"), null);
  assert.deepEqual(await access.listEarlierTempImages("admin-a", "run-2"), []);
  // Older than the cut-off, whoever made them.
  assert.deepEqual((await access.listOldTempImages(new Date("2026-12-04T10:00:01Z"), 0, 10)).map((image) => image.id), ["t-2", "t-3"]);
  assert.deepEqual(await access.listOldTempImages(new Date("2026-12-04T09:00:00Z"), 0, 10), []);

  // Without migration 0015: not available, nothing throws, and "not there" leaves no log line.
  const lines: string[] = [];
  const missing = designHelpAccess(() => ({}) as DesignHelpDb, (line) => lines.push(line));
  assert.equal(await missing.tempImagesAvailable(), false);
  assert.equal(await missing.saveTempImage({ ...file, adminId: "a", runId: "r" }), null);
  assert.equal(await missing.findTempImage("a", "t-1"), null);
  assert.equal(await missing.markTempDeleted("t-1", new Date()), false);
  assert.deepEqual(await missing.listOldTempImages(new Date(), 0, 10), []);
  const gone = () => Promise.reject(Object.assign(new Error("relation does not exist"), { code: "P2021" }));
  const unmigrated = designHelpAccess(
    () => ({ designHelpTempImage: { findFirst: gone, findMany: gone, create: gone, update: gone } }) as unknown as DesignHelpDb,
    (line) => lines.push(line)
  );
  assert.equal(await unmigrated.tempImagesAvailable(), false);
  assert.deepEqual(await unmigrated.listEarlierTempImages("a", "r"), []);
  assert.equal(lines.length, 0);
  assert.equal(await unmigrated.saveTempImage({ ...file, adminId: "a", runId: "r" }), null);
  assert.equal(lines.length, 1);

  // The server's read and discard both go through the maker check, and the row is marked
  // before its file is deleted.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  const reader = runtime.slice(runtime.indexOf("export async function readTempImage"), runtime.indexOf("export async function discardTempImage"));
  assert.match(reader, /const image = await access\.findTempImage\(adminId, imageId\);\s*if \(!image \|\| !\/\^image\\\/\(\?:jpeg\|png\)\$\/\.test\(image\.mimeType\)\) return null;/);
  const discard = runtime.slice(runtime.indexOf("export async function discardTempImage"), runtime.indexOf("async function dropEarlierTempImages"));
  assert.match(discard, /const image = await access\.findTempImage\(adminId, imageId\);\s*if \(!image\) return false;/);
  assert.ok(discard.indexOf("markTempDeleted") < discard.indexOf("removeStoredFile"));
});

test("review M1: the temporary-image route is admin only, serves only the maker, and is never cached", () => {
  const route = withoutComments(read("src/app/api/admin/design-help/images/[imageId]/route.ts"));
  assert.deepEqual([...route.matchAll(/export async function (\w+)/g)].map((m) => m[1]), ["GET", "DELETE"]);
  for (const handler of [route.slice(route.indexOf("export async function GET"), route.indexOf("export async function DELETE")), route.slice(route.indexOf("export async function DELETE"))]) {
    // The admin check comes before anything is read, and a visitor gets the same 404 as a wrong id.
    const check = handler.indexOf("admin = await assertAdminApi();");
    assert.ok(check > 0);
    for (const later of ["UUID.test(imageId)", "TempImage(admin.id, imageId)"]) assert.ok(handler.indexOf(later) > check, later);
    assert.match(handler, /if \(error instanceof AdminAuthError\) return NOT_FOUND\(\);/);
  }
  assert.match(route, /const file = await readTempImage\(admin\.id, imageId\);\s*if \(!file\) return NOT_FOUND\(\);/);
  assert.match(route, /if \(!UUID\.test\(imageId\) \|\| !sentFromThisSite\(request\.headers\)\) return NOT_FOUND\(\);\s*const done = await discardTempImage\(admin\.id, imageId\);/);
  // The same headers as the concept route.
  for (const header of [/"Cache-Control": "private, no-store"/, /"X-Content-Type-Options": "nosniff"/, /"X-Robots-Tag": "noindex, nofollow"/, /"Content-Type": file\.mimeType/, /"Content-Length": String\(body\.byteLength\)/]) {
    assert.match(route, header);
  }
  const concept = withoutComments(read("src/app/api/admin/custom-orders/[id]/concepts/[conceptId]/route.ts"));
  for (const header of [/"Cache-Control": "private, no-store"/, /"X-Content-Type-Options": "nosniff"/]) assert.match(concept, header);
  assert.equal(/request\.json\(|request\.formData\(|request\.text\(/.test(route), false, "neither handler reads a body");

  // Nothing outside the admin's own pages and routes knows the table, the folder or the address.
  const walk = (dir: string): string[] =>
    fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      return entry.isDirectory() ? walk(rel) : /\.(?:ts|tsx)$/.test(entry.name) ? [rel] : [];
    });
  const allowed = (file: string) =>
    file.startsWith("src/lib/design-help/") ||
    file.startsWith("src/app/api/admin/") ||
    file.startsWith("src/app/adm/admin/") ||
    file === "src/components/admin/BackgroundGenerator.tsx";
  for (const file of walk("src").filter((name) => !allowed(name))) {
    assert.equal(/designHelpTempImage|DesignHelpTempImage|tempImageUrl|design-help-temp|design-help\/images/.test(read(file)), false, file);
  }
});

test("review M1: \"Delete expired files\" removes temporary images older than 24 hours, page by page", async () => {
  const now = new Date("2026-12-04T18:00:00Z");
  assert.equal(TEMP_IMAGE_KEEP_HOURS, 24);
  assert.equal(tempImageCutoff(now).toISOString(), "2026-12-03T18:00:00.000Z");
  const files = Array.from({ length: 7 }, (_, i) => ({ id: `t-${i + 1}`, adminId: "a", objectKey: `k-${i + 1}`, mimeType: "image/jpeg" }));
  const deletedIds = new Set<string>();
  const removed: string[] = [];
  const asked: [string, number, number][] = [];
  const result = await sweepOldTempImages(
    {
      listOld: async (before, skip, take) => {
        asked.push([before.toISOString(), skip, take]);
        return files.filter((file) => !deletedIds.has(file.id)).slice(skip, skip + take);
      },
      // One row cannot be marked: it stays in the list and is stepped past.
      markDeleted: async (id) => (id === "t-2" ? false : (deletedIds.add(id), true)),
      removeFile: async (key) => (removed.push(key), key !== "k-5"),
      now: () => now,
      keepHours: TEMP_IMAGE_KEEP_HOURS,
    },
    3
  );
  assert.deepEqual(result, { deleted: 6, failed: 1, remaining: false });
  assert.deepEqual(removed, ["k-1", "k-3", "k-4", "k-5", "k-6", "k-7"], "a row is marked before its file is removed; an unmarked row keeps its file");
  assert.deepEqual(asked.map(([before]) => before), Array(asked.length).fill("2026-12-03T18:00:00.000Z"));
  assert.deepEqual(asked.map(([, skip, take]) => [skip, take]), [[0, 3], [1, 3], [1, 3]]);
  // A press is bounded: more than the page limit is left for the next press, and said.
  const endless = await sweepOldTempImages({ listOld: async () => [files[0]!], markDeleted: async () => true, removeFile: async () => true, now: () => now, keepHours: 24 }, 1);
  assert.deepEqual(endless, { deleted: TEMP_SWEEP_MAX_PAGES, failed: 0, remaining: true });
});

test("migration 0015 adds one table and alters nothing; names match the schema", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0014_design_help_provider") + 1], "0015_design_help_temp_images");
  const sql = read("prisma/migrations/0015_design_help_temp_images/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["DesignHelpTempImage"]);
  assert.equal(/ALTER TABLE|DROP |UPDATE "|INSERT |DELETE FROM|ALTER COLUMN|ADD COLUMN|FOREIGN KEY|REFERENCES/i.test(sql), false);
  assert.deepEqual([...sql.matchAll(/CREATE (UNIQUE )?INDEX "(\w+)"/g)].map((m) => m[2]), [
    "DesignHelpTempImage_objectKey_key",
    "DesignHelpTempImage_adminId_createdAt_idx",
    "DesignHelpTempImage_createdAt_idx",
  ]);
  const schema = read("prisma/schema.prisma");
  const columns = [...new RegExp(`CREATE TABLE "DesignHelpTempImage" \\(([\\s\\S]*?)\\n\\);`).exec(sql)![1]!.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]);
  const model = /model DesignHelpTempImage \{([\s\S]*?)\n\}/.exec(schema)![1]!;
  const fields = [...model.replace(/^\s*\/\/\/.*$/gm, "").matchAll(/^\s+(\w+)\s+(\w+)/gm)].map((m) => m[1]);
  assert.deepEqual(fields, columns);
  // Nothing of a request or a customer: no such column, and no relation to another table.
  assert.deepEqual(columns, ["id", "adminId", "runId", "objectKey", "mimeType", "width", "height", "sizeBytes", "deletedAt", "createdAt"]);
  assert.equal(/@relation|requestId|customer|email/i.test(model), false);
  // The earlier design help migrations are as they were.
  for (const earlier of ["0013_design_help", "0014_design_help_provider"]) {
    assert.equal(read(`prisma/migrations/${earlier}/migration.sql`).includes("DesignHelpTempImage"), false);
  }
});

test("review L8: how much \"Fill the film\" will trim is worked out before the press", () => {
  assert.equal(keptShare(2 / 3, 2 / 3), 1);
  assert.equal(keptShare(0.5, 1), 0.5);
  assert.equal(keptShare(1, 0.5), 0.5);
  for (const bad of [0, -1, Number.NaN]) assert.equal(keptShare(bad, 1), 1);
  assert.equal(TRIM_NOTE_BELOW, 0.8);
  assert.equal(trimNote(1), null);
  assert.equal(trimNote(0.8), null);
  assert.equal(
    trimNote(0.75),
    "This piece's shape is far from any shape the image service makes: about 25% of each image will be trimmed away to fill the film, and decoration near the edges may be lost."
  );
  // A usual piece (102 × 152 mm): nothing is said, for either service.
  const usual = 102 / 152;
  assert.equal(trimNote(keptShare(googleAspectRatio(nearestGoogleAspect(102, 152)), usual)), null);
  const falUsual = chooseImageSize(102, 152).custom;
  assert.equal(trimNote(keptShare(falUsual.width / falUsual.height, usual)), null);
  // A long narrow piece (50 × 200 mm): Google's nearest shape is 9:16, fal stops at 1:3.
  const narrow = 50 / 200;
  assert.equal(nearestGoogleAspect(50, 200), "9:16");
  assert.match(trimNote(keptShare(googleAspectRatio("9:16"), narrow))!, /about 56% of each image will be trimmed away/);
  const falNarrow = chooseImageSize(50, 200).custom;
  assert.match(trimNote(keptShare(falNarrow.width / falNarrow.height, narrow))!, /about 2[45]% of each image/);
  // The panel says it for the service the next press uses.
  const panel = withoutComments(read("src/components/admin/BackgroundGenerator.tsx"));
  assert.match(panel, /keptShare\(info\.provider\?\.id === "google" \? googleAspectRatio\(nearestGoogleAspect\(pieceWmm, pieceHmm\)\) : fal\.width \/ fal\.height, pieceRatio\)/);
});
