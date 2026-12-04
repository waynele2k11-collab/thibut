/**
 * Design help, AU-3b (docs/ORDER_AUTOMATION_PLAN.md): Google's Nano Banana beside fal as the
 * image service of "Generate background".
 *
 * What these tests hold: which service a run uses and that the admin is told; what a call to
 * Google carries (a prompt this server wrote, a shape, a size; never a picture, a link or a
 * customer's words); how a set of three calls is counted; and that a database without
 * migration 0014 behaves as "Automatic, 2K". Nothing here calls Google or fal.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { designHelpAccess, type DesignHelpDb } from "@/lib/design-help/access";
import {
  NO_LETTERING_RULE,
  NO_PEOPLE_RULE,
  NO_TEXT_RULE,
  buildBackgroundPrompt,
} from "@/lib/design-help/background-request";
import { NOT_CONFIGURED_TEXT, imageKeyUsable } from "@/lib/design-help/config";
import { ANSWER_IMAGE_BUDGET_BYTES, generateBackgrounds, generationFailedText, type GenerateCall, type GenerateDeps } from "@/lib/design-help/generate";
import {
  GOOGLE_IMAGE_MAX_BYTES,
  classifyGoogleError,
  generateGoogleSet,
  readGoogleAnswer,
  type GoogleCreate,
} from "@/lib/design-help/google-set";
import { decodeBase64Image } from "@/lib/design-help/image-data";
import { droppedNotes, nothingUsableReason, notReached, safeProviderCode, safeProviderMessage, type BackgroundSetOutcome } from "@/lib/design-help/outcome";
import {
  DEFAULT_GOOGLE_IMAGE_SIZE,
  DEFAULT_PROVIDER_SETTING,
  FAL_IMAGE_MODEL,
  GOOGLE_ASPECTS,
  GOOGLE_IMAGE_MODEL,
  GOOGLE_IMAGE_SIZES,
  GOOGLE_LISTED_PRICE_TEN_THOUSANDTHS,
  NO_PROVIDER_TEXT,
  googleImageSizeOrDefault,
  googleInteractionParams,
  googleListedCostText,
  nearestGoogleAspect,
  providerNotSetUpText,
  providerSettingOrDefault,
  resolveProvider,
} from "@/lib/design-help/providers";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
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
  for (const good of GOOGLE_IMAGE_SIZES) assert.equal(googleImageSizeOrDefault(good), good);
});

test("without migration 0014: Automatic and 2K, nothing throws, and a run is still counted", async () => {
  const lines: string[] = [];
  const missing = designHelpAccess(() => ({}) as DesignHelpDb, (line) => lines.push(line));
  assert.deepEqual(await missing.loadImageSettings(), { provider: "auto", imageSize: "2K" });
  assert.equal(await missing.saveImageSettings({ provider: "google", imageSize: "4K" }), false);
  await missing.recordRun("run-1", { provider: "google", model: "m", imageSize: "2K", callsAccepted: 3, callsTimedOut: 0, imagesMade: 3 });
  assert.equal(lines.length, 0);

  // A client that knows the tables on a database that does not have them.
  const gone = () => Promise.reject(Object.assign(new Error("relation does not exist"), { code: "P2021" }));
  const throwing = designHelpAccess(
    () => ({ designHelpImageSettings: { findUnique: gone, upsert: gone }, designHelpRunDetail: { create: gone } }) as DesignHelpDb,
    (line) => lines.push(line)
  );
  assert.deepEqual(await throwing.loadImageSettings(), { provider: "auto", imageSize: "2K" });
  assert.equal(await throwing.saveImageSettings({ provider: "fal", imageSize: "1K" }), false);
  await throwing.recordRun("run-2", { provider: "fal", model: "m", imageSize: null, callsAccepted: 1, callsTimedOut: 0, imagesMade: 3 });
  assert.equal(lines.length, 3);
  for (const line of lines) assert.match(line, /^\[DesignHelp\] .+ failed: P2021$/);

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
  assert.equal(await stored.saveImageSettings({ provider: "fal", imageSize: "4K" }), true);
  assert.deepEqual(await stored.loadImageSettings(), { provider: "fal", imageSize: "4K" });
  for (const bad of [{ provider: "openai", imageSize: "2K" }, { provider: "google", imageSize: "2k" }, { provider: null, imageSize: "2K" }]) {
    assert.equal(await stored.saveImageSettings(bad), false);
  }
  rows[0] = { provider: "somebody", imageSize: "9K" };
  assert.deepEqual(await stored.loadImageSettings(), { provider: "auto", imageSize: "2K" });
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

  // The prompt for Google: the same fields as for fal, plus one more rule against writing.
  const fields = { mood: "calm, warm light", style: "lotus" as const, palette: ["#c8a96e"] };
  const google = buildBackgroundPrompt(fields, "google");
  const fal = buildBackgroundPrompt(fields, "fal");
  assert.equal(buildBackgroundPrompt(fields), fal, "fal's prompt is unchanged");
  assert.equal(fal.includes(NO_LETTERING_RULE), false);
  for (const rule of [NO_TEXT_RULE, NO_LETTERING_RULE, NO_PEOPLE_RULE]) assert.ok(google.includes(rule));
  assert.equal(google.replace(` ${NO_LETTERING_RULE}`, ""), fal);
  assert.match(NO_LETTERING_RULE, /No lettering of any script .* no calligraphy, no seals or stamps with characters, no borders, banners, scrolls or plaques with writing\./);
  assert.equal(/#[0-9a-f]{6}/i.test(google), false);

  // The server file hands Google only those params, with no retry, no redirect and no cache.
  const runtime = withoutComments(read("src/lib/design-help/runtime.server.ts"));
  assert.match(runtime, /ai\.interactions\.create\(params, \{\s*timeout: timeoutMs,\s*maxRetries: 0,\s*fetchOptions: \{ signal: AbortSignal\.timeout\(Math\.max\(1, timeoutMs\)\), cache: "no-store", redirect: "error" \},\s*\}\)/);
  assert.match(runtime, /new GoogleGenAI\(\{ apiKey: \(process\.env\.GEMINI_API_KEY \?\? ""\)\.trim\(\) \}\)/);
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

  // No status: cut off by time (it may be working, and charging), or never got there.
  for (const name of ["APIConnectionTimeoutError", "TimeoutError", "AbortError", "APIUserAbortError"]) {
    assert.deepEqual(classifyGoogleError(Object.assign(new Error("x"), { name })), { kind: "timeout" });
  }
  for (const other of [new Error("ECONNRESET"), Object.assign(new Error("x"), { name: "APIConnectionError" }), null, "text"]) {
    assert.deepEqual(classifyGoogleError(other), { kind: "network" });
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
  // Never got there.
  const unreachable = await generateGoogleSet({ ...SET, deadlineAt: far() }, scripted([new Error("ECONNRESET"), new Error("ECONNRESET"), new Error("ECONNRESET")]).create);
  assert.deepEqual(unreachable, notReached("network"));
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
  fit?: boolean | "fails";
} = {}) {
  const calls = { generate: [] as GenerateCall[], recorded: [] as Record<string, unknown>[], events: [] as Record<string, unknown>[], runs: 0, cancelled: 0, fitted: [] as number[] };
  const deps: GenerateDeps = {
    keys: options.keys ?? { google: true, fal: true },
    loadImageSettings: async () => ({ provider: options.setting ?? "auto", imageSize: options.imageSize ?? "2K" }),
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
      const bytes = options.imageBytes ? new Uint8Array(options.imageBytes).fill(7) : JPEG;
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
    ...(options.fit
      ? {
          fitForAnswer: async (bytes: Uint8Array, maxBytes: number) => {
            calls.fitted.push(maxBytes);
            return options.fit === "fails" ? null : { bytes: bytes.slice(0, Math.min(1000, maxBytes)), mimeType: "image/jpeg" as const };
          },
        }
      : {}),
    storeConcept: async () => ({ objectKey: `k-${Math.random()}`, mimeType: "image/webp", width: 1365, height: 2048, sizeBytes: 8 }),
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
  assert.ok(call.prompt.includes(NO_LETTERING_RULE) && call.prompt.includes(NO_TEXT_RULE) && call.prompt.includes(NO_PEOPLE_RULE));
  assert.deepEqual(Object.keys(call).sort(), ["count", "deadlineAt", "google", "prompt", "provider", "retryNeedsMs", "size"]);
  assert.deepEqual(calls.recorded, [{ runId: "run-1", provider: "google", model: GOOGLE_IMAGE_MODEL, imageSize: "2K", callsAccepted: 3, callsTimedOut: 0, imagesMade: 3 }]);

  // The size setting is passed on; for fal there is none.
  const four = setup({ imageSize: "4K" });
  await generateBackgrounds(four.deps, { id: "admin" }, VALID);
  assert.equal(four.calls.generate[0]!.google.imageSize, "4K");
  const fal = setup({ setting: "fal", imageSize: "4K" });
  const viaFal = await generateBackgrounds(fal.deps, { id: "admin" }, VALID);
  assert.ok(viaFal.ok);
  assert.deepEqual([viaFal.provider, viaFal.model, viaFal.imageSize], ["fal", FAL_IMAGE_MODEL, null]);
  assert.equal(fal.calls.generate[0]!.prompt.includes(NO_LETTERING_RULE), false);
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

test("large images that are not kept are re-written to share one answer; kept ones are stored whole", async () => {
  const share = Math.floor(ANSWER_IMAGE_BUDGET_BYTES / 3);
  const big = setup({ imageBytes: 2_000_000, fit: true });
  const result = await generateBackgrounds(big.deps, { id: "admin" }, VALID);
  assert.ok(result.ok);
  assert.equal(result.images.length, 3);
  assert.deepEqual(big.calls.fitted, [share, share, share]);
  for (const image of result.images) assert.equal(Buffer.from(image.base64!, "base64").byteLength, 1000);
  assert.ok(result.notes.some((line) => /3 images were compressed to travel in the answer/.test(line)));
  // When it cannot be re-written, the old rule holds: what does not fit is left out, and said.
  const stuck = setup({ imageBytes: 2_000_000, fit: "fails" });
  const partial = await generateBackgrounds(stuck.deps, { id: "admin" }, VALID);
  assert.ok(partial.ok);
  assert.equal(partial.images.length, 1);
  assert.ok(partial.notes.some((line) => /2 images were left out for size/.test(line)));
  // Small images are not touched, and kept concepts never go through it.
  const small = setup({ fit: true });
  await generateBackgrounds(small.deps, { id: "admin" }, VALID);
  assert.deepEqual(small.calls.fitted, []);
  const kept = setup({ imageBytes: 2_000_000, fit: true });
  const custom = await generateBackgrounds(kept.deps, { id: "admin" }, { ...VALID, requestId: REQUEST_ID });
  assert.ok(custom.ok);
  assert.equal(custom.stored, 3);
  assert.deepEqual(kept.calls.fitted, []);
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
  assert.match(action, /GOOGLE_IMAGE_SIZES as readonly unknown\[\]\)\.includes\(imageSize\)/);
  assert.match(action, /migration 0014 \(design help provider\) may not be applied yet\. Until it is, Automatic and 2K are used\./);
  const page = read("src/app/adm/admin/(panel)/custom-orders/settings/page.tsx");
  assert.match(page, /Image provider/);
  assert.match(page, /Image size \(Google only\)/);
  assert.match(page, /A provider chosen by name is never swapped for the other one/);
  assert.match(page, /A failed run is never sent to the other service by itself/);
  assert.match(page, /invisible SynthID watermark/);
  assert.match(page, /images\.keys\[provider\.id\] \? "key set on this site" : `no key \(\$\{provider\.keyName\}\)`/);
  assert.equal(/process\.env/.test(page), false, "the page shows whether a key is set, never the key");
  // The route passes the service's name back, so the panel can say what made the images.
  const route = withoutComments(read("src/app/api/admin/design-help/backgrounds/route.ts"));
  assert.match(route, /provider: result\.provider,\s*providerLabel: result\.providerLabel,\s*model: result\.model,\s*imageSize: result\.imageSize,/);
});
