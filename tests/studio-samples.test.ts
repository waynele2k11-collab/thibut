/**
 * Admin Studio samples (CO-13, CO-14, CO-15): the piece-shaped stage's geometry, "Save as
 * sample" with fakes, the public catalog image route's rules, the hand-off project, the
 * divisions list, the hand-typed CatalogImage columns against schema.prisma and migration
 * 0006, and source checks that every new Studio feature is for administrators only.
 * (No database, no storage, no browser here.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DIVISIONS, categorySlug } from "@/lib/catalog/divisions";
import { parseCatalogImagePaths } from "@/lib/catalog/adminInput";
import {
  PRIVATE_IMAGE_CACHE,
  PUBLIC_IMAGE_CACHE,
  catalogImagePath,
  parseCatalogImageFile,
} from "@/lib/catalog/catalogImages";
import { serveCatalogImage, type ServeCatalogImageDeps } from "@/lib/catalog/serveCatalogImage";
import { parseProjectFile } from "@/lib/keepsake-editor/scene";
import { sampleDivisionOptions } from "@/lib/studio/sample/catalog-options";
import {
  MAX_PROOF_SIDE_PX,
  STAGE_LONG_SIDE,
  clampCentre,
  coverScale,
  filmSizeMm,
  fitScale,
  parseMm,
  pieceSizeProblem,
  primaryFontFamilies,
  proofPixels,
  remapCentre,
  resizeKeepingAspect,
  samplePixels,
  stageSizeFor,
  turnPiece,
} from "@/lib/studio/sample/geometry";
import {
  HANDOFF_BRUSH_FILE,
  HANDOFF_IMAGES_FILE,
  buildHandoffScene,
  handoffProjectJson,
} from "@/lib/studio/sample/handoff";
import {
  SAMPLE_IMAGE_MAX_BYTES,
  parseSampleInput,
  saveStudioSample,
  type SaveSampleDeps,
} from "@/lib/studio/sample/save-sample";
import { generateInstantSvgString } from "@/lib/calligraphy/ClientCalligraphyRenderer";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const IMAGE_ID = "3f2b6c1e-8a4d-4c1b-9e2f-0a1b2c3d4e5f";
const PRODUCT_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const PIECE = { wMm: 150, hMm: 100, marginMm: 3 };

// ---------------------------------------------------------------- divisions

test("Living has Faith & Blessings, and Personal keeps Religious & Spiritual", () => {
  const living = DIVISIONS.find((d) => d.slug === "living");
  const personal = DIVISIONS.find((d) => d.slug === "personal");
  assert.ok(living && personal);
  const faith = living.subcategories.find((s) => s.slug === "faith-blessings");
  assert.equal(faith?.name, "Faith & Blessings");
  assert.ok(personal.subcategories.some((s) => s.slug === "religious-spiritual"));
  assert.equal(categorySlug("living", "faith-blessings"), "living-faith-blessings");
  // Category.slug is unique across the table: no two subcategories may collide.
  const all = DIVISIONS.flatMap((d) => d.subcategories.map((s) => categorySlug(d.slug, s.slug)));
  assert.equal(new Set(all).size, all.length);
  // The seed walks DIVISIONS, so re-running it adds the new row without touching the others.
  const seed = read("scripts/seed-keepsakes.ts");
  assert.match(seed, /DIVISIONS/);
  assert.match(seed, /upsert/);
});

test("the save dialog offers live subcategories, and ones the list names that are not seeded yet", () => {
  const options = sampleDivisionOptions([
    { slug: "living", name: "Living", active: true, sortOrder: 2, parentSlug: null },
    { slug: "living-wall-art", name: "Wall Art (renamed)", active: true, sortOrder: 0, parentSlug: "living" },
    { slug: "living-tabletops", name: "Tabletops", active: false, sortOrder: 1, parentSlug: "living" },
    { slug: "living-extra", name: "Added by admin", active: true, sortOrder: 99, parentSlug: "living" },
    { slug: "living-stray", name: "Wrong parent", active: true, sortOrder: 0, parentSlug: "personal" },
  ]);
  assert.deepEqual(options.map((o) => o.division), ["personal", "business", "living"]);
  const living = options[2].subcategories;
  assert.equal(living.find((s) => s.slug === "wall-art")?.name, "Wall Art (renamed)");
  assert.equal(living.some((s) => s.slug === "tabletops"), false, "a switched-off subcategory is not offered");
  assert.ok(living.some((s) => s.slug === "extra"));
  assert.ok(living.some((s) => s.slug === "faith-blessings"), "named in the list, not in the table yet");
  assert.equal(living.some((s) => s.slug === "stray"), false);
});

// ---------------------------------------------------------------- geometry

test("typed sizes: plain numbers only, within the keepsake limits", () => {
  assert.equal(parseMm(" 152,4 "), 152.4);
  assert.equal(parseMm("200"), 200);
  for (const bad of ["", "abc", "-5", "1e3", "12.345", "99999", "5 mm"]) assert.equal(parseMm(bad), null, bad);
  assert.equal(pieceSizeProblem(PIECE), null);
  assert.ok(pieceSizeProblem({ wMm: 0, hMm: 100, marginMm: 3 }));
  assert.ok(pieceSizeProblem({ wMm: 100000, hMm: 100, marginMm: 3 }));
  assert.ok(pieceSizeProblem({ wMm: Number.NaN, hMm: 100, marginMm: 3 }));
  assert.ok(pieceSizeProblem({ wMm: 150, hMm: 100, marginMm: -1 }));
  assert.ok(pieceSizeProblem({ wMm: 150, hMm: 100, marginMm: 50 }));
});

test("the stage has the film's shape, and turning swaps the sides", () => {
  assert.deepEqual(filmSizeMm(PIECE), { wMm: 144, hMm: 94 });
  const landscape = stageSizeFor(PIECE);
  assert.equal(landscape.width, STAGE_LONG_SIDE);
  assert.equal(landscape.height, Math.round((STAGE_LONG_SIDE * 94) / 144));
  const portrait = stageSizeFor(turnPiece(PIECE));
  assert.deepEqual(portrait, { width: landscape.height, height: STAGE_LONG_SIDE });
  assert.deepEqual(turnPiece(turnPiece(PIECE)), PIECE);
  assert.deepEqual(stageSizeFor({ wMm: 100, hMm: 100, marginMm: 0 }), { width: 1000, height: 1000 });
});

test("images are fitted and resized without distortion and cannot be lost off the stage", () => {
  const stage = { width: 1000, height: 500 };
  assert.equal(fitScale(2000, 1000, stage, 0.8), 0.4);
  assert.equal(fitScale(1000, 2000, stage, 0.8), 0.2);
  assert.equal(coverScale(500, 500, stage), 2);
  assert.equal(fitScale(0, 10, stage), 1);
  assert.equal(coverScale(10, Number.NaN, stage), 1);
  // One scale for both sides: the aspect ratio cannot change.
  assert.equal(resizeKeepingAspect(400, 200, 1, 1.5, stage), 1.5);
  assert.equal(resizeKeepingAspect(400, 200, 1, 1000, stage), (4 * 1000) / 400);
  assert.equal(resizeKeepingAspect(400, 200, 1, 0.000001, stage), 24 / 400);
  assert.equal(resizeKeepingAspect(400, 200, 1, Number.NaN, stage), 1);
  assert.deepEqual(clampCentre(-50, 9999, stage), { x: 0, y: 500 });
  assert.deepEqual(clampCentre(Number.NaN, 10, stage), { x: 500, y: 10 });
  assert.deepEqual(remapCentre(500, 250, stage, { width: 500, height: 1000 }), { x: 250, y: 500 });
});

test("a proof is print resolution, reduced only when the piece is too large for a browser canvas", () => {
  const small = proofPixels(PIECE);
  assert.equal(small.reduced, false);
  assert.equal(small.dpi, 300);
  assert.equal(small.width, Math.round((144 / 25.4) * 300));
  const large = proofPixels({ wMm: 1200, hMm: 600, marginMm: 3 });
  assert.equal(large.reduced, true);
  assert.ok(Math.max(large.width, large.height) <= MAX_PROOF_SIDE_PX);
  assert.ok(Math.abs(large.width / large.height - 1194 / 594) < 0.01);
  assert.deepEqual(samplePixels({ width: 1000, height: 500 }), { width: 2000, height: 1000 });
  assert.deepEqual(samplePixels({ width: 500, height: 1000 }, 800), { width: 400, height: 800 });
});

test("the export knows which fonts the real brush SVG needs", () => {
  const svg = generateInstantSvgString({
    text: "Tâm An",
    fontFamily: "UTM Thư Pháp Thiên Ân",
    layout: "VERTICAL",
    hasSeal: true,
    sealText: "印",
  });
  const families = primaryFontFamilies(svg);
  // The renderer names the font file's own family, and the seal's font.
  assert.deepEqual([...families].sort(), ["Ma Shan Zheng", "UTM ThuPhap Thien An"]);
  assert.ok(families.every((name) => !/^(serif|sans-serif|cursive)$/i.test(name)));
  assert.deepEqual(primaryFontFamilies("<svg><rect/></svg>"), []);
  // The stage refuses to export while one of them is not loaded.
  const stage = read("src/components/studio/sample/SampleStage.tsx");
  assert.match(stage, /primaryFontFamilies\(/);
  assert.match(stage, /FONT_NOT_READY_MESSAGE/);
  assert.match(stage, /document\.fonts/);
});

// ---------------------------------------------------------------- hand-off to the keepsake editor

test("the editor project is one the keepsake editor accepts: images Back, photo Middle, brush Front", () => {
  const scene = parseProjectFile(handoffProjectJson(PIECE, "  Blessing sample  ", true));
  assert.equal(scene.name, "Blessing sample");
  assert.deepEqual(
    scene.blocks.map((b) => [b.kind, b.layer]),
    [["image", "back"], ["image", "middle"], ["image", "front"]]
  );
  const [images, photo, brush] = scene.blocks;
  assert.ok(images.kind === "image" && images.fileName === HANDOFF_IMAGES_FILE && images.widthMm === 144);
  assert.ok(photo.kind === "image" && photo.isCustomerPhoto);
  assert.ok(brush.kind === "image" && brush.fileName === HANDOFF_BRUSH_FILE && brush.xMm === 0 && brush.yMm === 0);
  assert.equal(buildHandoffScene(PIECE, "", false).blocks.length, 2);
  assert.equal(buildHandoffScene(PIECE, "", false).name, "Studio sample");
});

// ---------------------------------------------------------------- "Save as sample"

const GOOD = {
  title: "Phúc Lộc Thọ blessing",
  description: "Brush blessing over a lotus.",
  division: "living",
  subcategory: "faith-blessings",
  productIds: [PRODUCT_ID],
  published: false,
};

test("sample details: a draft unless published is exactly true, and nothing unknown is copied", () => {
  const parsed = parseSampleInput({ ...GOOD, published: "true", imageKind: "PRODUCT_PHOTO", status: "PUBLISHED" });
  assert.ok(parsed.ok);
  assert.equal(parsed.input.published, false);
  assert.deepEqual(Object.keys(parsed.input).sort(), [
    "description", "division", "productIds", "published", "subcategory", "title",
  ]);
  const minimal = parseSampleInput({ title: "Abc", division: "personal", subcategory: "memorial" });
  assert.ok(minimal.ok && minimal.input.published === false && minimal.input.productIds.length === 0);

  const refused: unknown[] = [
    null,
    [],
    "text",
    { ...GOOD, title: "ab" },
    { ...GOOD, title: "x".repeat(141) },
    { ...GOOD, title: 5 },
    { ...GOOD, description: "x".repeat(1001) },
    { ...GOOD, division: "luxury" },
    { ...GOOD, division: "__proto__" },
    { ...GOOD, subcategory: "../wall-art" },
    { ...GOOD, subcategory: "Faith Blessings" },
    { ...GOOD, subcategory: "" },
    { ...GOOD, productIds: "all" },
    { ...GOOD, productIds: ["not-an-id"] },
    { ...GOOD, productIds: Array.from({ length: 21 }, () => PRODUCT_ID) },
    { ...GOOD, productIds: [], published: true },
  ];
  for (const raw of refused) assert.equal(parseSampleInput(raw).ok, false, JSON.stringify(raw)?.slice(0, 60));
  // Hidden characters never reach the catalog.
  const hidden = parseSampleInput({ ...GOOD, title: "Bless‮ing​ card" });
  assert.ok(hidden.ok && hidden.input.title === "Blessing card");
});

function fakeDeps(overrides: Partial<SaveSampleDeps> = {}) {
  const log: string[] = [];
  const designs: Parameters<SaveSampleDeps["saveDesign"]>[0][] = [];
  const categories = new Map<string, { id: string; active: boolean; division: string }>([
    ["living-wall-art", { id: "cat-wall", active: true, division: "living" }],
    ["living-tabletops", { id: "cat-off", active: false, division: "living" }],
  ]);
  const deps: SaveSampleDeps = {
    async storeImage(bytes) {
      log.push(`store:${bytes.byteLength}`);
      return {
        ok: true,
        image: { objectKey: "catalog-images/abc.webp", mimeType: "image/webp", sha256: "s", width: 2000, height: 1300, sizeBytes: 9 },
      };
    },
    async removeStoredImage(key) {
      log.push(`remove:${key}`);
    },
    async findSubcategory(division, fullSlug) {
      const row = categories.get(fullSlug);
      return row && row.division === division ? { id: row.id, active: row.active } : null;
    },
    async createSubcategory(division, fullSlug, name, sortOrder) {
      log.push(`create:${fullSlug}:${name}:${sortOrder}`);
      categories.set(fullSlug, { id: "cat-new", active: true, division });
      return { id: "cat-new", active: true };
    },
    async recordImage() {
      log.push("record");
      return { id: IMAGE_ID };
    },
    async attachImage(imageId, designId) {
      log.push(`attach:${imageId}:${designId}`);
    },
    async discardImage(imageId) {
      log.push(`discard:${imageId}`);
    },
    async saveDesign(input) {
      designs.push(input);
      return { ok: true, designId: "design-1", slug: "phuc-loc-tho-blessing" };
    },
    ...overrides,
  };
  return { deps, log, designs };
}

const BYTES = new Uint8Array([1, 2, 3, 4]);

test("saving a sample creates a draft concept render through the design service", async () => {
  const { deps, log, designs } = fakeDeps();
  const result = await saveStudioSample(deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.ok(result.ok);
  assert.equal(result.published, false);
  assert.equal(result.imagePath, `/catalog-image/${IMAGE_ID}.webp`);
  assert.equal(designs.length, 1);
  assert.equal(designs[0].imageKind, "CONCEPT_RENDER");
  assert.equal(designs[0].published, false);
  assert.equal(designs[0].categoryId, "cat-wall");
  assert.equal(designs[0].images, result.imagePath);
  // The stored path is one the catalog's own image-path rule accepts unchanged.
  assert.deepEqual(parseCatalogImagePaths(designs[0].images), [result.imagePath]);
  assert.deepEqual(log, ["store:4", "record", `attach:${IMAGE_ID}:design-1`]);
});

test("Faith & Blessings is created on first use; an unknown subcategory never is", async () => {
  const first = fakeDeps();
  const saved = await saveStudioSample(first.deps, GOOD, BYTES);
  assert.ok(saved.ok);
  const index = DIVISIONS[2].subcategories.findIndex((s) => s.slug === "faith-blessings");
  assert.equal(first.log[0], `create:living-faith-blessings:Faith & Blessings:${index}`);
  assert.equal(first.designs[0].categoryId, "cat-new");

  const unknown = fakeDeps();
  const refused = await saveStudioSample(unknown.deps, { ...GOOD, subcategory: "made-up" }, BYTES);
  assert.deepEqual(refused, { ok: false, status: 400, message: "That subcategory does not exist." });
  // A real subcategory of another division is not one of this division's.
  const crossed = await saveStudioSample(unknown.deps, { ...GOOD, division: "personal", subcategory: "wall-art" }, BYTES);
  assert.equal(crossed.ok, false);
  const off = await saveStudioSample(unknown.deps, { ...GOOD, subcategory: "tabletops" }, BYTES);
  assert.ok(!off.ok && /switched off/.test(off.message));
  assert.deepEqual(unknown.log, [], "nothing is stored or created for a refused category");
  assert.equal(unknown.designs.length, 0);
});

test("nothing is stored for bad details or a bad image, and a failed save leaves nothing behind", async () => {
  const bad = fakeDeps();
  assert.equal((await saveStudioSample(bad.deps, { ...GOOD, title: "" }, BYTES)).ok, false);
  assert.equal((await saveStudioSample(bad.deps, GOOD, new Uint8Array(0))).ok, false);
  assert.equal((await saveStudioSample(bad.deps, GOOD, new Uint8Array(SAMPLE_IMAGE_MAX_BYTES + 1))).ok, false);
  assert.equal((await saveStudioSample(bad.deps, GOOD, "bytes" as unknown as Uint8Array)).ok, false);
  assert.deepEqual(bad.log, []);

  const undecodable = fakeDeps({ storeImage: async () => ({ ok: false, message: "That file is not an image." }) });
  const notImage = await saveStudioSample(undecodable.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.deepEqual(notImage, { ok: false, status: 503, message: "That file is not an image." });
  assert.equal(undecodable.designs.length, 0);

  const cleaned = ["record", `discard:${IMAGE_ID}`, "remove:catalog-images/abc.webp"];
  const refusing = fakeDeps({ saveDesign: async () => ({ ok: false, message: "One of the selected products is not available." }) });
  const refused = await saveStudioSample(refusing.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.ok(!refused.ok && refused.status === 400 && /products/.test(refused.message));
  assert.deepEqual(refusing.log.slice(1), cleaned);

  const throwing = fakeDeps({
    saveDesign: async () => {
      throw new Error("db password=secret");
    },
  });
  const failed = await saveStudioSample(throwing.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.ok(!failed.ok && failed.status === 503);
  assert.equal(/secret/.test(failed.message), false);
  assert.deepEqual(throwing.log.slice(1), cleaned);

  const noRow = fakeDeps({
    recordImage: async () => {
      throw new Error("down");
    },
  });
  const lost = await saveStudioSample(noRow.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.ok(!lost.ok && lost.status === 503);
  assert.deepEqual(noRow.log, ["store:4", "remove:catalog-images/abc.webp"]);
});

// ---------------------------------------------------------------- the public image route

test("image addresses carry an id only", () => {
  assert.equal(catalogImagePath(IMAGE_ID, "image/png"), `/catalog-image/${IMAGE_ID}.png`);
  assert.equal(catalogImagePath(IMAGE_ID, "image/svg+xml"), null);
  assert.equal(catalogImagePath("../../etc/passwd", "image/png"), null);
  assert.deepEqual(parseCatalogImageFile(`${IMAGE_ID}.jpg`), { id: IMAGE_ID, extension: "jpg" });
  const refused: unknown[] = [
    "", IMAGE_ID, `${IMAGE_ID}.svg`, `${IMAGE_ID.toUpperCase()}.png`, `../${IMAGE_ID}.png`,
    `catalog-images/abc.webp`, `${IMAGE_ID}.png/..`, `%2e%2e%2f${IMAGE_ID}.png`, ["a"], undefined, 5,
    `${"0".repeat(36)}.png`,
  ];
  for (const file of refused) assert.equal(parseCatalogImageFile(file), null, String(file));
});

function serveDeps(options: { published?: boolean; admin?: boolean; deleted?: boolean; mime?: string; empty?: boolean }) {
  const calls: string[] = [];
  const deps: ServeCatalogImageDeps = {
    async findImage(id) {
      calls.push(`find:${id}`);
      if (id !== IMAGE_ID) return null;
      return {
        id,
        objectKey: "catalog-images/abc.webp",
        mimeType: options.mime ?? "image/webp",
        deletedAt: options.deleted ? new Date(0) : null,
      };
    },
    async isListedByPublishedDesign(listed) {
      calls.push(`listed:${listed}`);
      return options.published === true;
    },
    async isAdmin() {
      calls.push("admin?");
      return options.admin === true;
    },
    async readObject(key) {
      calls.push(`read:${key}`);
      return options.empty ? new Uint8Array(0) : new Uint8Array([9, 9]);
    },
  };
  return { deps, calls };
}

test("the public gets a stored image only while a published design lists it", async () => {
  const file = `${IMAGE_ID}.webp`;
  const open = serveDeps({ published: true });
  const sent = await serveCatalogImage(open.deps, file);
  assert.ok(sent.ok);
  assert.equal(sent.contentType, "image/webp");
  assert.equal(sent.cacheControl, PUBLIC_IMAGE_CACHE);
  // The storage address comes from the record; the design is asked for the exact site path.
  assert.deepEqual(open.calls, [
    `find:${IMAGE_ID}`, `listed:/catalog-image/${IMAGE_ID}.webp`, "read:catalog-images/abc.webp",
  ]);

  const draft = serveDeps({ published: false });
  assert.deepEqual(await serveCatalogImage(draft.deps, file), { ok: false });
  assert.equal(draft.calls.some((c) => c.startsWith("read:")), false, "a draft is never read for the public");

  const preview = serveDeps({ published: false, admin: true });
  const shown = await serveCatalogImage(preview.deps, file);
  assert.ok(shown.ok && shown.cacheControl === PRIVATE_IMAGE_CACHE, "an admin's draft preview is never cached publicly");

  for (const options of [{ published: true, deleted: true }, { published: true, mime: "image/png" }, { published: true, empty: true }]) {
    assert.deepEqual(await serveCatalogImage(serveDeps(options).deps, file), { ok: false }, JSON.stringify(options));
  }
  const unknown = serveDeps({ published: true, admin: true });
  assert.deepEqual(await serveCatalogImage(unknown.deps, "11111111-2222-4333-8444-555555555555.webp"), { ok: false });
  const malformed = serveDeps({ published: true, admin: true });
  for (const bad of ["catalog-images/abc.webp", "..%2Fabc.webp", "", undefined, ["x"]]) {
    assert.deepEqual(await serveCatalogImage(malformed.deps, bad), { ok: false });
  }
  assert.deepEqual(malformed.calls, [], "a malformed address reaches neither the database nor storage");
});

test("the image route takes one id segment and nothing else from the caller", () => {
  const route = withoutComments(read("src/app/catalog-image/[file]/route.ts"));
  assert.match(route, /serveCatalogImage\(serveCatalogImageDeps, file\)/);
  assert.equal(/searchParams|request\.url|nextUrl|headers\.get|\.json\(\)/.test(route), false);
  assert.equal(/prisma|@vercel\/blob|privateFileStore/.test(route), false);
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  assert.equal(fs.existsSync(path.join(ROOT, "src/app/catalog-image/[...path]")), false);

  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  // Published and public, matched on the exact path; storage is read by the recorded key only.
  assert.match(store, /status: "PUBLISHED"/);
  assert.match(store, /visibility: "PUBLIC"/);
  assert.match(store, /privateFileStore\.read\(/);
  assert.match(store, /imageKind: "CONCEPT_RENDER"|saveCatalogDesign\(/);
});

// ---------------------------------------------------------------- the admin upload route

test("the sample upload route checks the admin first, then limits and sniffs the upload", () => {
  const route = withoutComments(read("src/app/api/admin/studio/samples/route.ts"));
  const body = route.slice(route.indexOf("export async function POST"));
  const order = [
    "assertAdminApi()",
    "sameOrigin(request)",
    "readFormDataCapped(request, SAMPLE_BODY_MAX_BYTES)",
    "file.size > SAMPLE_IMAGE_MAX_BYTES",
    "checkUploadCandidate(bytes)",
    "JSON.parse(",
    "saveStudioSample(saveSampleDeps",
  ];
  let at = -1;
  for (const step of order) {
    const next = body.indexOf(step);
    assert.ok(next > at, `${step} must come after the step before it`);
    at = next;
  }
  assert.equal(/request\.(formData|json|arrayBuffer|text)\(/.test(body), false, "the body is only read through the cap");
  assert.equal(/error\.message|String\(error\)/.test(body), false, "error text is never sent or logged");
  assert.ok(SAMPLE_IMAGE_MAX_BYTES < 4.5 * 1024 * 1024, "one request must fit the host's limit");

  // Decoding, the pixel limit and re-encoding happen in the upload service, privately stored.
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  assert.match(store, /UploadService\.uploadImage\(/);
  assert.match(store, /maxBytes: SAMPLE_IMAGE_MAX_BYTES/);
  assert.match(store, /maxDimension: SAMPLE_IMAGE_MAX_DIMENSION/);
});

test("the catalog form and the Studio share one design service", () => {
  const action = withoutComments(read("src/app/actions/keepsake-admin.ts"));
  const form = action.slice(action.indexOf("export async function saveCatalogDesignFormAction"));
  assert.ok(form.indexOf("requireAdmin()") >= 0 && form.indexOf("requireAdmin()") < form.indexOf("saveCatalogDesign("));
  const service = read("src/lib/catalog/saveCatalogDesign.ts");
  assert.match(service, /^import "server-only";/);
  assert.match(service, /A published design needs at least one product\./);
  assert.match(service, /fulfillmentMode: "IN_HOUSE"/);
});

// ---------------------------------------------------------------- schema

test("CatalogImage: the store's columns, schema.prisma and migration 0006 agree", () => {
  const schema = read("prisma/schema.prisma");
  const block = /model CatalogImage \{([\s\S]*?)\n\}/.exec(schema);
  assert.ok(block, "model CatalogImage is in schema.prisma");
  const fields = new Map<string, string>();
  for (const line of block[1].split("\n")) {
    const match = /^\s+(\w+)\s+(\w+\??)/.exec(line);
    if (match) fields.set(match[1], match[2]);
  }
  const store = read("src/lib/catalog/catalogImageStore.ts");
  const listed = /CATALOG_IMAGE_COLUMNS = \[([\s\S]*?)\] as const/.exec(store);
  assert.ok(listed);
  const columns = [...listed[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([...fields.keys()].sort(), [...columns].sort());
  assert.equal(fields.get("designId"), "String?");
  assert.equal(fields.get("deletedAt"), "DateTime?");
  assert.match(block[1], /objectKey\s+String\s+@unique/);

  const dir = "prisma/migrations/0006_catalog_images";
  const sql = read(`${dir}/migration.sql`);
  for (const column of columns) assert.match(sql, new RegExp(`\\n\\s+"${column}" `), column);
  assert.match(sql, /CREATE TABLE "CatalogImage"/);
  assert.match(sql, /CREATE UNIQUE INDEX "CatalogImage_objectKey_key"/);
  assert.match(sql, /"designId" TEXT,/);
  assert.match(sql, /"deletedAt" TIMESTAMP\(3\),/);
  // Additive only: it may run on a database that already has 0005.
  assert.equal(/\b(DROP|ALTER|DELETE|UPDATE|TRUNCATE)\b/.test(sql.replace(/^--.*$/gm, "")), false);
  assert.ok(fs.readdirSync(path.join(ROOT, "prisma/migrations")).includes("0005_custom_order_workflow") ||
    fs.readdirSync(path.join(ROOT, "prisma/migrations")).some((name) => name.startsWith("0005_")));
});

// ---------------------------------------------------------------- administrators only

test("the sample builder is for administrators only, and the public Studio is unchanged", () => {
  const workspace = withoutComments(read("src/components/studio/StudioWorkspace.tsx"));
  assert.match(workspace, /const sampleAvailable = isAdmin && sampleCatalog !== undefined;/);
  assert.match(workspace, /const sampleActive = sampleAvailable && sampleMode;/);
  assert.match(workspace, /\{sampleActive && sampleCatalog \? \(/);
  assert.match(workspace, /\{sampleAvailable && \(/);
  assert.match(workspace, /sampleCatalog=\{isAdmin \? sampleCatalog : undefined\}/);
  // Loaded on demand: the public Studio's bundle does not import the builder.
  assert.equal(/import \{[^}]*\} from "\.\/sample\//.test(workspace), false, "only type imports from ./sample");
  assert.match(workspace, /import\("\.\/sample\/SampleStudio"\)/);
  assert.equal((workspace.match(/<LazySampleStudio/g) ?? []).length, 1);
  // The classic stage is still there for everyone.
  assert.match(workspace, /<LazyMainStageCanvas/);

  // Only the admin page passes the catalog, after its own access check.
  const adminPage = read("src/app/adm/admin/(panel)/studio/page.tsx");
  assert.ok(adminPage.indexOf("await requireAdmin()") < adminPage.indexOf("loadSampleCatalog()"));
  const users: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) {
        const source = fs.readFileSync(full, "utf8");
        const rel = path.relative(ROOT, full);
        if (/sampleCatalog=|loadSampleCatalog\(\)/.test(source) && !rel.startsWith("src/lib/")) users.push(rel);
      }
    }
  };
  walk(path.join(ROOT, "src"));
  assert.deepEqual(users.sort(), [
    "src/app/adm/admin/(panel)/studio/page.tsx",
    "src/components/studio/StudioWorkspace.tsx",
  ]);
  for (const publicPage of ["src/app/studio/page.tsx"]) {
    if (fs.existsSync(path.join(ROOT, publicPage))) {
      assert.equal(/isAdmin=\{true\}|isAdmin\b(?!=\{false\})\s*\/?>|sampleCatalog/.test(read(publicPage)), false, publicPage);
    }
  }

  const builder = read("src/components/studio/sample/SampleStudio.tsx");
  assert.match(builder, /data-admin-only="sample-builder"/);
  assert.match(builder, /\/api\/admin\/studio\/samples/);
  assert.match(builder, /Concept render/);
  assert.match(builder, /Save and start another|start another/i);
});

test("images stay in the browser until the admin saves or exports", () => {
  const stage = withoutComments(read("src/components/studio/sample/SampleStage.tsx"));
  assert.match(stage, /URL\.createObjectURL\(/);
  assert.match(stage, /URL\.revokeObjectURL\(/);
  assert.equal(/fetch\(|XMLHttpRequest|sendBeacon|\/api\//.test(stage), false, "the stage itself never talks to the server");
  assert.match(stage, /MAX_SAMPLE_IMAGES/);
  const builder = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  assert.equal((builder.match(/fetch\(/g) ?? []).length, 1, "one request: the save");
});
