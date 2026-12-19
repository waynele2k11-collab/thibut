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
  catalogImageEtag,
  catalogImagePath,
  etagMatches,
  fillsLandscapeBox,
  isCatalogImageObjectKey,
  isStoredCatalogImage,
  parseCatalogImageFile,
  storedCatalogImage,
} from "@/lib/catalog/catalogImages";
import {
  SAMPLE_SLUG_BASE_MAX,
  sampleSlugBase,
  sampleSlugCandidate,
  sampleSlugWithSuffix,
} from "@/lib/catalog/sampleSlug";
import { KEEPSAKE_SIZES } from "@/lib/keepsake-editor/sizes";
import { serveCatalogImage, type ServeCatalogImageDeps } from "@/lib/catalog/serveCatalogImage";
import { parseProjectFile } from "@/lib/keepsake-editor/scene";
import { sampleDivisionOptions } from "@/lib/studio/sample/catalog-options";
import {
  MAX_PROOF_PIXELS,
  MAX_PROOF_SIDE_PX,
  STAGE_LONG_SIDE,
  brushFontFamily,
  missingGlyphs,
  missingGlyphsMessage,
  requiredFontFamilies,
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
  SAMPLE_DUPLICATE_MESSAGE,
  SAMPLE_EMPTY_MESSAGE,
  SAMPLE_IMAGE_MAX_BYTES,
  SaveKeyTakenError,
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
const SAVE_KEY = "0b0f4c52-6c1d-4a55-9a53-2f6d1f0f9a11";
const SHA = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
const IMAGE_FILE = `${IMAGE_ID}-${SHA.slice(0, 8)}-2000x1300.webp`;
const IMAGE_PATH = `/catalog-image/${IMAGE_FILE}`;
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
  // The seed walks DIVISIONS for a fresh database and never overwrites an existing row;
  // migration 0008 adds Faith & Blessings to a database that was seeded before it existed.
  const seed = read("scripts/seed-keepsakes.ts");
  assert.match(seed, /DIVISIONS/);
  assert.match(seed, /upsert/);
  assert.equal(/update: \{\s*[a-zA-Z]/.test(seed.slice(seed.indexOf("async function seedCategories"), seed.indexOf("async function seedProducts"))), false);
  const migration = read("prisma/migrations/0008_category_management/migration.sql");
  assert.match(migration, /'living-faith-blessings'/);
  assert.match(migration, /'Faith & Blessings'/);
  assert.match(migration, /NOT EXISTS/);
});

test("the save dialog offers exactly the live subcategories in the database", () => {
  const options = sampleDivisionOptions([
    { slug: "living", name: "Living", active: true, sortOrder: 2, parentSlug: null },
    { slug: "living-wall-art", name: "Wall Art (renamed)", active: true, sortOrder: 0, parentSlug: "living" },
    { slug: "living-tabletops", name: "Tabletops", active: false, sortOrder: 1, parentSlug: "living" },
    { slug: "living-extra", name: "Added by admin", active: true, sortOrder: 99, parentSlug: "living" },
    { slug: "living-stray", name: "Wrong parent", active: true, sortOrder: 0, parentSlug: "personal" },
  ]);
  // Only the divisions that exist and are shown are offered; the reference list adds nothing.
  assert.deepEqual(options.map((o) => o.division), ["living"]);
  const living = options[0].subcategories;
  assert.equal(living.find((s) => s.slug === "wall-art")?.name, "Wall Art (renamed)");
  assert.equal(living.some((s) => s.slug === "tabletops"), false, "a switched-off subcategory is not offered");
  assert.ok(living.some((s) => s.slug === "extra"));
  assert.equal(living.some((s) => s.slug === "faith-blessings"), false, "not in the table, so not offered");
  assert.equal(living.some((s) => s.slug === "stray"), false);
  assert.deepEqual(living.map((s) => s.slug), ["wall-art", "extra"]);
  // A hidden division is not offered at all.
  const hidden = sampleDivisionOptions([
    { slug: "living", name: "Living", active: false, sortOrder: 2, parentSlug: null },
    { slug: "personal", name: "Personal", active: true, sortOrder: 0, parentSlug: null },
    { slug: "living-wall-art", name: "Wall Art", active: true, sortOrder: 0, parentSlug: "living" },
  ]);
  assert.deepEqual(hidden.map((o) => o.division), ["personal"]);
  // An empty table (seed not run) falls back to the reference list rather than an empty dialog.
  const empty = sampleDivisionOptions([]);
  assert.deepEqual(empty.map((o) => o.division), ["personal", "business", "living"]);
  assert.ok(empty[2].subcategories.some((s) => s.slug === "faith-blessings"));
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

test("every preset, both ways round, exports exactly film-shaped, and layers share the proof's size", () => {
  const mm = (value: number, dpi: number) => Math.round((value / 25.4) * dpi);
  for (const size of KEEPSAKE_SIZES) {
    for (const piece of [
      { wMm: size.wMm, hMm: size.hMm, marginMm: 3 },
      turnPiece({ wMm: size.wMm, hMm: size.hMm, marginMm: 3 }),
    ]) {
      const film = filmSizeMm(piece);
      const pixels = proofPixels(piece);
      assert.equal(pixels.dpi, 300, size.id);
      assert.equal(pixels.reduced, false, size.id);
      // Each side is the film's own length at the stated resolution: never one side scaled
      // from the other, which is what let a rounded stage put the height a pixel or two out.
      assert.equal(pixels.width, mm(film.wMm, 300), `${size.id} width`);
      assert.equal(pixels.height, mm(film.hMm, 300), `${size.id} height`);
      assert.ok(Number.isInteger(pixels.width) && Number.isInteger(pixels.height));
    }
  }
  for (const typed of [{ wMm: 123.4, hMm: 77.7, marginMm: 3 }, { wMm: 20, hMm: 600, marginMm: 3 }]) {
    const film = filmSizeMm(typed);
    const pixels = proofPixels(typed);
    assert.equal(pixels.width, mm(film.wMm, pixels.dpi));
    assert.equal(pixels.height, mm(film.hMm, pixels.dpi));
  }
  // About 12 megapixels at most, with a note to the admin when that reduces the resolution.
  const huge = proofPixels({ wMm: 600, hMm: 600, marginMm: 3 });
  assert.ok(huge.width * huge.height <= MAX_PROOF_PIXELS);
  assert.equal(huge.reduced, true);
  assert.equal(huge.width, huge.height);

  const builder = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  // One size function for the proof, the layers and the print original kept with a saved
  // sample; each export names width and height.
  // (the print original is never smaller than the shop picture: printOriginalPixels).
  assert.equal((builder.match(/proofPixels\(piece\)/g) ?? []).length, 2);
  assert.equal((builder.match(/printOriginalPixels\(piece, size\)/g) ?? []).length, 1);
  assert.equal((builder.match(/width: pixels\.width,\s+height: pixels\.height,/g) ?? []).length, 3);
  assert.match(builder, /reduced from 300 dpi/);
  const stage = withoutComments(read("src/components/studio/sample/SampleStage.tsx"));
  assert.match(stage, /exact\.width = width;\s+exact\.height = height;/);
  assert.match(stage, /element\.width !== width \|\| element\.height !== height/);
  assert.equal(/width \/ canvas\.getWidth\(\)/.test(stage), false, "the rounded canvas no longer sets the size");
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
  assert.match(stage, /requiredFontFamilies\(/);
  assert.match(stage, /FONT_NOT_READY_MESSAGE/);
  assert.match(stage, /document\.fonts/);
  assert.match(stage, /"loadingdone"/);

  // The seal's font is required only while the seal is on.
  assert.equal(brushFontFamily(svg), "UTM ThuPhap Thien An");
  assert.deepEqual(requiredFontFamilies(svg, { on: false, fontFamily: "Ma Shan Zheng" }), ["UTM ThuPhap Thien An"]);
  assert.deepEqual(
    [...requiredFontFamilies(svg, { on: true, fontFamily: "Ma Shan Zheng" })].sort(),
    ["Ma Shan Zheng", "UTM ThuPhap Thien An"]
  );
});

test("an export fails when any character would fall back, and says which", () => {
  const has = (ch: string) => "TâmAn".includes(ch);
  assert.deepEqual(missingGlyphs("Tâm An", has), []);
  // One missing character among many is enough; spaces never count; each is named once.
  assert.deepEqual(missingGlyphs("Tâm 福 An 福 ✿", has), ["福", "✿"]);
  // Decomposed input is checked as the composed letters the font is asked for.
  assert.deepEqual(missingGlyphs("Ta\u0302m", has), []);
  const message = missingGlyphsMessage("UTM ThuPhap Thien An", ["福", "✿"]);
  assert.match(message, /福 ✿/);
  assert.match(message, /nothing was exported/);

  // The registry is asked by an admin-only route that sits outside /api so font files are traced.
  const route = withoutComments(read("src/app/adm/admin/(panel)/studio/glyphs/route.ts"));
  assert.ok(route.indexOf("assertAdminApi()") >= 0 && route.indexOf("assertAdminApi()") < route.indexOf("request.text()"));
  assert.match(route, /FontRegistryService\.parseOpenTypeFont\(/);
  assert.match(route, /charToGlyphIndex\(ch\) > 0/);
  assert.match(read("next.config.ts"), /"\/adm\/admin\/studio\/glyphs": \["\.\/assets\/fonts\/\*\*\/\*"\]/);
  // Proof, layers and save all check first; a font the registry cannot check is checked in the browser.
  const builder = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  assert.equal((builder.match(/await assertLetteringDrawable\(artworkSvg, lettering\)/g) ?? []).length, 4);
  assert.match(builder, /fallbackDrawnChars\(check\.fontFamily, check\.text\)/);
  assert.match(builder, /lettering\.sealOn && /);
});

test("empty text draws nothing; image-only is allowed; an empty sample cannot be saved", async () => {
  const workspace = withoutComments(read("src/components/studio/StudioWorkspace.tsx"));
  assert.match(workspace, /const sampleHasText = sampleActive && state\.inputText\.trim\(\) !== "";/);
  assert.match(workspace, /!sampleHasText\s+\? ""\s+: generateInstantSvgString\(/);
  const stage = withoutComments(read("src/components/studio/sample/SampleStage.tsx"));
  assert.match(stage, /if \(!artworkSvg\) \{\s+for \(const existing of byRole\(canvas, "artwork"\)\) canvas\.remove\(existing\);/);

  const imageOnly = parseSampleInput({ ...GOOD, content: { hasText: false, imageCount: 2 } });
  assert.ok(imageOnly.ok);
  for (const content of [undefined, {}, { hasText: false, imageCount: 0 }, { hasText: "true", imageCount: "1" }, { imageCount: 4 }, []]) {
    assert.deepEqual(parseSampleInput({ ...GOOD, content }), { ok: false, message: SAMPLE_EMPTY_MESSAGE }, JSON.stringify(content));
  }
  // Published or not: refused before anything is stored.
  const empty = fakeDeps();
  const refused = await saveStudioSample(empty.deps, { ...GOOD, published: true, content: { hasText: false, imageCount: 0 } }, BYTES);
  assert.deepEqual(refused, { ok: false, status: 400, message: SAMPLE_EMPTY_MESSAGE });
  assert.deepEqual(empty.log, []);

  // An image-only hand-off has no brush layer.
  const scene = buildHandoffScene(PIECE, "Images only", true, false);
  assert.equal(JSON.stringify(scene).includes(HANDOFF_BRUSH_FILE), false);
  const builder = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  assert.match(builder, /const hasContent = hasText \|\| status\.imageCount > 0;/);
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
  saveKey: SAVE_KEY,
  content: { hasText: true, imageCount: 0 },
};

test("sample details: a draft unless published is exactly true, and nothing unknown is copied", () => {
  const parsed = parseSampleInput({ ...GOOD, published: "true", imageKind: "PRODUCT_PHOTO", status: "PUBLISHED" });
  assert.ok(parsed.ok);
  assert.equal(parsed.input.published, false);
  assert.deepEqual(Object.keys(parsed.input).sort(), [
    "description", "division", "productIds", "published", "saveKey", "subcategory", "title",
  ]);
  const minimal = parseSampleInput({
    title: "Abc", division: "personal", subcategory: "memorial", saveKey: SAVE_KEY, content: { hasText: true },
  });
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
    { ...GOOD, saveKey: undefined },
    { ...GOOD, saveKey: "abc" },
    { ...GOOD, saveKey: 5 },
  ];
  for (const raw of refused) assert.equal(parseSampleInput(raw).ok, false, JSON.stringify(raw)?.slice(0, 60));
  // Hidden characters never reach the catalog.
  const hidden = parseSampleInput({ ...GOOD, title: "Bless‮ing​ card" });
  assert.ok(hidden.ok && hidden.input.title === "Blessing card");
});

function fakeDeps(overrides: Partial<SaveSampleDeps> = {}) {
  const log: string[] = [];
  const designs: Parameters<SaveSampleDeps["saveDesign"]>[0][] = [];
  const categories = new Map<string, { id: string; active: boolean; division: string; divisionActive?: boolean }>([
    ["living-wall-art", { id: "cat-wall", active: true, division: "living" }],
    ["living-tabletops", { id: "cat-off", active: false, division: "living" }],
    ["living-faith-blessings", { id: "cat-faith", active: true, division: "living" }],
    ["business-signage", { id: "cat-sign", active: true, division: "business", divisionActive: false }],
  ]);
  const deps: SaveSampleDeps = {
    async storeImage(bytes) {
      log.push(`store:${bytes.byteLength}`);
      return {
        ok: true,
        image: { objectKey: "catalog-images/abc.webp", mimeType: "image/webp", sha256: SHA, width: 2000, height: 1300, sizeBytes: 9 },
      };
    },
    async saveKeyUsed() {
      return false;
    },
    async checkDesignInputs() {
      return { ok: true };
    },
    async removeStoredImage(key) {
      log.push(`remove:${key}`);
    },
    async findSubcategory(division, fullSlug) {
      const row = categories.get(fullSlug);
      return row && row.division === division
        ? { id: row.id, active: row.active, divisionActive: row.divisionActive ?? true }
        : null;
    },
    async recordImage(_image, saveKey) {
      log.push(`record:${saveKey}`);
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
  assert.equal(result.imagePath, IMAGE_PATH);
  assert.equal(designs.length, 1);
  assert.equal(designs[0].imageKind, "CONCEPT_RENDER");
  assert.equal(designs[0].published, false);
  assert.equal(designs[0].categoryId, "cat-wall");
  assert.equal(designs[0].images, result.imagePath);
  // The stored path is one the catalog's own image-path rule accepts unchanged.
  assert.deepEqual(parseCatalogImagePaths(designs[0].images), [result.imagePath]);
  assert.deepEqual(log, ["store:4", `record:${SAVE_KEY}`, `attach:${IMAGE_ID}:design-1`]);
});

test("a sample is saved only into a category that exists and is shown; none is ever created", async () => {
  const first = fakeDeps();
  const saved = await saveStudioSample(first.deps, GOOD, BYTES);
  assert.ok(saved.ok);
  assert.equal(first.designs[0].categoryId, "cat-faith");
  assert.equal(first.log.some((line) => line.startsWith("create:")), false);
  assert.equal("createSubcategory" in first.deps, false, "the Studio has no way to create a category");

  const unknown = fakeDeps();
  // "new-baby" is in the reference list but not in this database: refused, not created.
  for (const subcategory of ["made-up", "feng-shui"]) {
    const refused = await saveStudioSample(unknown.deps, { ...GOOD, subcategory }, BYTES);
    assert.deepEqual(refused, {
      ok: false,
      status: 400,
      message: "That subcategory does not exist. Add it in Catalog, Categories first.",
    });
  }
  // A real subcategory of another division is not one of this division's.
  const crossed = await saveStudioSample(unknown.deps, { ...GOOD, division: "personal", subcategory: "wall-art" }, BYTES);
  assert.equal(crossed.ok, false);
  const off = await saveStudioSample(unknown.deps, { ...GOOD, subcategory: "tabletops" }, BYTES);
  assert.ok(!off.ok && /switched off/.test(off.message));
  const hiddenDivision = await saveStudioSample(unknown.deps, { ...GOOD, division: "business", subcategory: "signage" }, BYTES);
  assert.ok(!hiddenDivision.ok && /division is hidden/.test(hiddenDivision.message));
  assert.deepEqual(unknown.log, [], "nothing is stored or created for a refused category");
  assert.equal(unknown.designs.length, 0);
  assert.equal(/createSubcategory/.test(read("src/lib/studio/sample/save-sample.ts")), false);
  assert.equal(/createSubcategory/.test(read("src/lib/catalog/catalogImageStore.ts")), false);
});

test("nothing is stored for bad details or a bad image, and a failed save leaves nothing behind", async () => {
  const bad = fakeDeps();
  assert.equal((await saveStudioSample(bad.deps, { ...GOOD, title: "" }, BYTES)).ok, false);
  assert.equal((await saveStudioSample(bad.deps, GOOD, new Uint8Array(0))).ok, false);
  assert.equal((await saveStudioSample(bad.deps, GOOD, new Uint8Array(SAMPLE_IMAGE_MAX_BYTES + 1))).ok, false);
  assert.equal((await saveStudioSample(bad.deps, GOOD, "bytes" as unknown as Uint8Array)).ok, false);
  assert.deepEqual(bad.log, []);

  // A picture that cannot be read is the request's fault (422); storage being down is ours (503).
  const undecodable = fakeDeps({
    storeImage: async () => ({ ok: false, reason: "bad-image", message: "That file is not an image." }),
  });
  const notImage = await saveStudioSample(undecodable.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.deepEqual(notImage, { ok: false, status: 422, message: "That file is not an image." });
  assert.equal(undecodable.designs.length, 0);
  const down = fakeDeps({
    storeImage: async () => ({ ok: false, reason: "unavailable", message: "Image storage is not available right now." }),
  });
  const unavailable = await saveStudioSample(down.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.ok(!unavailable.ok && unavailable.status === 503);

  const cleaned = [`record:${SAVE_KEY}`, `discard:${IMAGE_ID}`, "remove:catalog-images/abc.webp"];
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

test("the design rules are checked before anything is uploaded, and one save key saves once", async () => {
  // Validate first: a refused product (inactive, not in-house) stores nothing and creates nothing.
  const inactive = fakeDeps({
    checkDesignInputs: async () => ({ ok: false, message: "One of the selected products is not available." }),
  });
  const refused = await saveStudioSample(inactive.deps, GOOD, BYTES);
  assert.deepEqual(refused, { ok: false, status: 400, message: "One of the selected products is not available." });
  assert.deepEqual(inactive.log, [], "no category is created and no image is stored");

  // A repeated submission with the same key is refused, before the image is stored.
  const used = new Set<string>();
  const once = fakeDeps({
    saveKeyUsed: async (key) => used.has(key),
    recordImage: async (_image, key) => {
      if (used.has(key)) throw new SaveKeyTakenError();
      used.add(key);
      return { id: IMAGE_ID };
    },
  });
  const first = await saveStudioSample(once.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.ok(first.ok);
  const second = await saveStudioSample(once.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.deepEqual(second, { ok: false, status: 409, message: SAMPLE_DUPLICATE_MESSAGE });
  assert.equal(once.designs.length, 1);
  assert.deepEqual(once.log, ["store:4", `attach:${IMAGE_ID}:design-1`], "the repeat stores nothing");

  // Two requests racing past the first check: the unique key stops the second, and its upload is removed.
  const racing = fakeDeps({
    recordImage: async () => {
      throw new SaveKeyTakenError();
    },
  });
  const lost = await saveStudioSample(racing.deps, { ...GOOD, subcategory: "wall-art" }, BYTES);
  assert.deepEqual(lost, { ok: false, status: 409, message: SAMPLE_DUPLICATE_MESSAGE });
  assert.deepEqual(racing.log, ["store:4", "remove:catalog-images/abc.webp"]);
  assert.equal(racing.designs.length, 0);

  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  // The real check: in-house, active, never the custom keepsake product.
  const service = read("src/lib/catalog/saveCatalogDesign.ts");
  const check = service.slice(service.indexOf("export async function checkSampleDesignInputs"));
  assert.match(check, /IN_HOUSE/);
  assert.match(check, /ACTIVE/);
  assert.match(check, /CUSTOM_KEEPSAKE_PRODUCT_SLUG/);
  assert.match(store, /return checkSampleDesignInputs\(productIds\);/);
  // A failed save gives its key back, so the next try is not called a repeat.
  assert.match(store, /data: \{ deletedAt: new Date\(\), saveKey: null \}/);

  // The dialog: one key per opening, a new one after each confirmed save, Save off while busy
  // or unchanged, links in a new tab, and a warning before unsaved work is left.
  const builder = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  assert.match(builder, /if \(panel !== "save"\) setSaveKey\(newSaveKey\(\)\);/);
  assert.match(builder, /crypto\.randomUUID\(\)/);
  assert.match(builder, /saveKey: key,/);
  assert.match(builder, /disabled=\{busy \|\| !canSave\}/);
  assert.match(builder, /!unchangedSinceSave &&/);
  assert.equal((builder.match(/target="_blank" rel="noopener noreferrer"/g) ?? []).length, 2);
  assert.equal(/from "next\/link"/.test(builder), false);
  assert.match(builder, /addEventListener\("beforeunload", warn\)/);
  // "Save and start another" clears only after the server's answer was accepted.
  assert.ok(builder.indexOf("body.ok !== true") < builder.indexOf("stageApi.clearImages()"));
  const workspace = withoutComments(read("src/components/studio/StudioWorkspace.tsx"));
  assert.match(workspace, /sampleDirtyRef\.current &&\s+!window\.confirm\(/);
});

test("uploads whose save never finished are swept in small batches when the admin Studio opens", () => {
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  const sweep = store.slice(store.indexOf("export async function sweepOrphanCatalogImages"));
  assert.match(store, /ORPHAN_SWEEP_BATCH = 10/);
  assert.match(store, /ORPHAN_IMAGE_AGE_MS = 60 \* 60_000;/);
  assert.match(sweep, /designId: null/);
  assert.match(sweep, /deletedAt: null/);
  assert.match(sweep, /take: Math\.max\(1, Math\.min\(50, batch\)\)/);
  // Marked first, with a condition, so two sweeps never both remove; then the file goes.
  assert.ok(sweep.indexOf("updateMany(") < sweep.indexOf("privateFileStore.remove("));
  assert.match(sweep, /isCatalogImageObjectKey\(row\.objectKey\)/);
  const page = read("src/app/adm/admin/(panel)/studio/page.tsx");
  assert.ok(page.indexOf("await requireAdmin()") < page.indexOf("sweepOrphanCatalogImages()"));
});

// ---------------------------------------------------------------- web addresses made on the server

test("a sample's web address is made from its title and never fails", () => {
  assert.equal(sampleSlugBase("Nghĩa Mẹ Công Cha"), "nghia-me-cong-cha");
  assert.equal(sampleSlugBase("Đức Phật"), "duc-phat");
  assert.equal(sampleSlugBase("đường Đời"), "duong-doi");
  assert.equal(sampleSlugBase("福禄寿"), "sample");
  assert.equal(sampleSlugBase("🌸🌸"), "sample");
  assert.equal(sampleSlugBase("  --  "), "sample");
  assert.equal(sampleSlugBase("Tâm   An -- 2026!"), "tam-an-2026");
  const long = sampleSlugBase("Phúc Lộc Thọ ".repeat(20));
  assert.ok(long.length <= SAMPLE_SLUG_BASE_MAX && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(long), long);
  assert.equal(sampleSlugBase("x".repeat(200)).length, SAMPLE_SLUG_BASE_MAX);
  for (const title of ["Nghĩa Mẹ Công Cha", "Đức Phật", "福禄寿", "🌸", "x".repeat(200)]) {
    assert.match(sampleSlugBase(title), /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(sampleSlugWithSuffix(sampleSlugBase(title), "a1b2c3d4").length <= 80);
  }
  // The same title three times: the plain name, then two different suffixed names.
  const base = sampleSlugBase("Đức Phật");
  const names = [sampleSlugCandidate(base, 0, "aaaa1111"), sampleSlugCandidate(base, 1, "bbbb2222"), sampleSlugCandidate(base, 2, "cccc3333")];
  assert.deepEqual(names, ["duc-phat", "duc-phat-bbbb2222", "duc-phat-cccc3333"]);
  assert.equal(new Set(names).size, 3);
  assert.throws(() => sampleSlugWithSuffix(base, "../x"));
  assert.throws(() => sampleSlugWithSuffix(base, ""));

  // The service: a bounded number of tries with a random suffix, retried on a clash; the
  // Studio asks for it and has no web-address field to show an error on.
  const service = withoutComments(read("src/lib/catalog/saveCatalogDesign.ts"));
  assert.match(service, /attempt < SAMPLE_SLUG_ATTEMPTS/);
  assert.match(service, /crypto\.randomBytes\(4\)\.toString\("hex"\)/);
  assert.match(service, /isSlugClash\(/);
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  assert.match(store, /autoSlug: true/);
  const builder = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  assert.equal(/web address|URL name|slugError|setSlug|name="slug"/i.test(builder), false, "the Studio dialog has no web-address field or error");
});

// ---------------------------------------------------------------- the public image route

test("an image address names one exact picture: id, content and size", () => {
  const facts = { id: IMAGE_ID, mimeType: "image/webp", sha256: SHA, width: 2000, height: 1300 };
  assert.equal(catalogImagePath(facts), IMAGE_PATH);
  assert.equal(catalogImagePath({ ...facts, mimeType: "image/svg+xml" }), null);
  assert.equal(catalogImagePath({ ...facts, id: "../../etc/passwd" }), null);
  assert.equal(catalogImagePath({ ...facts, sha256: "zz" }), null);
  assert.equal(catalogImagePath({ ...facts, width: 0 }), null);
  assert.deepEqual(parseCatalogImageFile(IMAGE_FILE), {
    id: IMAGE_ID, version: SHA.slice(0, 8), width: 2000, height: 1300, extension: "webp",
  });
  const refused: unknown[] = [
    "", IMAGE_ID, `${IMAGE_ID}.webp`, IMAGE_FILE.replace(".webp", ".svg"), IMAGE_FILE.toUpperCase(), `../${IMAGE_FILE}`,
    `catalog-images/abc.webp`, `${IMAGE_FILE}/..`, `%2e%2e%2f${IMAGE_FILE}`, ["a"], undefined, 5,
    IMAGE_FILE.replace("2000x1300", "0x1300"), IMAGE_FILE.replace("2000x1300", "99999x1300"),
    IMAGE_FILE.replace("2000x1300", "2000"), `${IMAGE_FILE}?v=1`,
  ];
  for (const file of refused) assert.equal(parseCatalogImageFile(file), null, String(file));

  // Pages read the shape from the address, with no database query.
  assert.deepEqual(storedCatalogImage(IMAGE_PATH), { width: 2000, height: 1300 });
  assert.equal(isStoredCatalogImage(IMAGE_PATH), true);
  for (const other of ["/keepsakes/lotus.webp", "https://example.com/catalog-image/x.webp", "/catalog-image/x.webp", ""]) {
    assert.equal(storedCatalogImage(other), null, other);
  }
  assert.equal(fillsLandscapeBox({ width: 3000, height: 2000 }), true);
  for (const size of [{ width: 1110, height: 1110 }, { width: 1110, height: 1701 }, { width: 2291, height: 1701 }]) {
    assert.equal(fillsLandscapeBox(size), false, JSON.stringify(size));
  }

  // Only the catalog-image folder is ever read (the row's key is checked on every read).
  assert.equal(isCatalogImageObjectKey("local-private://catalog-images/abc.webp"), true);
  assert.equal(isCatalogImageObjectKey("https://store.private.blob.vercel-storage.com/catalog-images/abc.webp"), true);
  for (const key of [
    "local-private://custom-orders/photo.jpg", "https://store.private.blob.vercel-storage.com/custom-orders/a.jpg",
    "local-private://catalog-images/../custom-orders/a.jpg", "catalog-images-other/a.webp", "", "local-private://catalog-images",
  ]) {
    assert.equal(isCatalogImageObjectKey(key), false, key);
  }
});

/** The display file the fake store holds for the width asked for (1600 when none is given). */
const VARIANT_SHA = "5".repeat(64);
const VARIANT_KEY = "local-private://catalog-images/display-1600.webp";

function serveDeps(options: {
  published?: boolean; admin?: boolean; deleted?: boolean; mime?: string; empty?: boolean;
  key?: string; sha?: string; width?: number;
}) {
  const calls: string[] = [];
  const deps: ServeCatalogImageDeps = {
    async findImage(id) {
      calls.push(`find:${id}`);
      if (id !== IMAGE_ID) return null;
      return {
        id,
        objectKey: options.key ?? "local-private://catalog-images/abc.webp",
        mimeType: options.mime ?? "image/webp",
        sha256: options.sha ?? SHA,
        width: options.width ?? 2000,
        height: 1300,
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
    // What is sent is a fixed-width display file made from the stored picture (see
    // tests/catalog-image-variants.test.ts for the sizes themselves).
    async findVariant(imageId, width) {
      calls.push(`variant:${width}`);
      return {
        kind: width === 240 ? "THUMBNAIL" : "DISPLAY",
        bucket: width,
        objectKey: VARIANT_KEY.replace("1600", String(width)),
        mimeType: "image/webp",
        sha256: VARIANT_SHA,
        width,
        height: Math.round((width * 1300) / 2000),
      };
    },
    async makeVariant() {
      calls.push("make");
      return null;
    },
  };
  return { deps, calls };
}

test("the public gets a stored image only while a published design lists it", async () => {
  const file = IMAGE_FILE;
  const open = serveDeps({ published: true });
  const sent = await serveCatalogImage(open.deps, file);
  assert.ok(sent.ok && !sent.notModified);
  assert.equal(sent.contentType, "image/webp");
  assert.equal(sent.cacheControl, PUBLIC_IMAGE_CACHE);
  assert.equal(sent.etag, catalogImageEtag(VARIANT_SHA));
  // The storage address comes from the record; the design is asked for the exact site path.
  // What is read is the display file, not the stored picture.
  assert.deepEqual(open.calls, [
    `find:${IMAGE_ID}`, `listed:${IMAGE_PATH}`, "variant:1600", `read:${VARIANT_KEY}`,
  ]);

  const draft = serveDeps({ published: false });
  assert.deepEqual(await serveCatalogImage(draft.deps, file), { ok: false });
  assert.equal(draft.calls.some((c) => c.startsWith("read:")), false, "a draft is never read for the public");

  const preview = serveDeps({ published: false, admin: true });
  const shown = await serveCatalogImage(preview.deps, file);
  assert.ok(shown.ok && shown.cacheControl === PRIVATE_IMAGE_CACHE, "an admin's draft preview is never cached publicly");

  for (const options of [
    { published: true, deleted: true },
    { published: true, mime: "image/png" },
    { published: true, empty: true },
    // The address must match the row's content and size, and the row's file must be in the folder.
    { published: true, sha: "0".repeat(64) },
    { published: true, width: 1999 },
    { published: true, admin: true, key: "local-private://custom-orders/photo.webp" },
    { published: true, admin: true, key: "https://store.private.blob.vercel-storage.com/custom-orders/photo.webp" },
  ]) {
    const attempt = serveDeps(options);
    // Storage answers with nothing: "not found", kept for a short while (the 2000 px stored
    // picture is not sent in its place). Every other case is a plain "not found".
    const expected = "empty" in options ? { ok: false, retrySoon: true } : { ok: false };
    assert.deepEqual(await serveCatalogImage(attempt.deps, file), expected, JSON.stringify(options));
    if (options.key) assert.equal(attempt.calls.some((c) => c.startsWith("read:")), false, "a key outside the folder is never read");
  }
  const unknown = serveDeps({ published: true, admin: true });
  assert.deepEqual(
    await serveCatalogImage(unknown.deps, IMAGE_FILE.replace(IMAGE_ID, "11111111-2222-4333-8444-555555555555")),
    { ok: false }
  );
  const malformed = serveDeps({ published: true, admin: true });
  for (const bad of ["catalog-images/abc.webp", "..%2Fabc.webp", "", undefined, ["x"]]) {
    assert.deepEqual(await serveCatalogImage(malformed.deps, bad), { ok: false });
  }
  assert.deepEqual(malformed.calls, [], "a malformed address reaches neither the database nor storage");
});

test("a public image is kept five minutes, then asked for again, and unpublishing ends it", async () => {
  // Five minutes, no shared-cache life of its own, no serving of stale copies.
  assert.equal(PUBLIC_IMAGE_CACHE, "public, max-age=300, must-revalidate");
  assert.equal(/stale-while-revalidate|stale-if-error|s-maxage|immutable/.test(PUBLIC_IMAGE_CACHE), false);
  assert.match(PRIVATE_IMAGE_CACHE, /no-store/);

  const etag = catalogImageEtag(VARIANT_SHA);
  assert.match(etag, /^"[0-9a-f]{32}"$/);
  assert.equal(etagMatches(etag, etag), true);
  assert.equal(etagMatches(`W/${etag}`, etag), true);
  assert.equal(etagMatches(`"other", ${etag}`, etag), true);
  assert.equal(etagMatches("*", etag), true);
  for (const header of [null, undefined, "", `"other"`, etag.slice(1, -1), "x".repeat(2000)]) {
    assert.equal(etagMatches(header, etag), false, String(header).slice(0, 20));
  }

  // 304: published, same picture. Nothing is read from storage.
  const fresh = serveDeps({ published: true });
  const again = await serveCatalogImage(fresh.deps, IMAGE_FILE, etag);
  assert.deepEqual(again, { ok: true, notModified: true, cacheControl: PUBLIC_IMAGE_CACHE, etag });
  assert.equal(fresh.calls.some((c) => c.startsWith("read:")), false);
  // A different tag gets the picture.
  const changed = await serveCatalogImage(serveDeps({ published: true }).deps, IMAGE_FILE, `"something-else"`);
  assert.ok(changed.ok && !changed.notModified);

  // Unpublished: "not found" even to a browser that still holds the picture and its tag.
  const gone = serveDeps({ published: false });
  assert.deepEqual(await serveCatalogImage(gone.deps, IMAGE_FILE, etag), { ok: false });
  assert.ok(gone.calls.includes(`listed:${IMAGE_PATH}`), "publication is checked before any 304");
  // An administrator's draft preview is never answered 304 (it is never cached).
  const draft = await serveCatalogImage(serveDeps({ published: false, admin: true }).deps, IMAGE_FILE, etag);
  assert.ok(draft.ok && !draft.notModified && draft.cacheControl === PRIVATE_IMAGE_CACHE);

  // The route sends the headers, answers 304 with no body, and is rate limited.
  const route = withoutComments(read("src/app/catalog-image/[file]/route.ts"));
  assert.match(route, /status: 304,\s+headers: \{ "Cache-Control": result\.cacheControl, ETag: result\.etag \}/);
  assert.match(route, /ETag: result\.etag,/);
  assert.match(route, /"Cache-Control": result\.cacheControl,/);
  assert.match(route, /enforceDistributedRateLimit\(\{\s+bucket: "catalog-image-ip"/);
  assert.match(route, /status: 429/);
  assert.match(route, /export const dynamic = "force-dynamic";/);

  // The image optimizer would keep its own copy far longer, so stored images bypass it
  // everywhere they are shown: they go through CatalogPicture (or CatalogThumb), which names
  // our own route's fixed-width files itself. The shop's own static pictures are untouched.
  const picture = withoutComments(read("src/components/catalog/CatalogPicture.tsx"));
  assert.match(picture, /const srcSet = catalogImageSrcSet\(src\);\s*if \(srcSet !== null\) \{/);
  assert.match(picture, /srcSet=\{srcSet\}/);
  const card = withoutComments(read("src/components/catalog/DesignCard.tsx"));
  assert.match(card, /<CatalogPicture\s+src=\{design\.imageUrl\}/);
  assert.equal(/<Image\b/.test(card), false);
  assert.match(card, /whole \? "object-contain" : "object-cover"/);
  assert.match(card, /aspect-\[3\/2\]/, "the card keeps one shape");
  const designPage = withoutComments(read("src/app/shop/design/[slug]/page.tsx"));
  assert.match(designPage, /<CatalogPicture\s+src=\{url\}/);
  assert.equal(/<Image\b/.test(designPage), false);
  assert.match(designPage, /aspectRatio: `\$\{stored\.width\} \/ \$\{stored\.height\}`/);
  assert.match(designPage, /stored \? "" : "aspect-\[3\/2\]"/);
  assert.match(withoutComments(read("src/app/page.tsx")), /<CatalogPicture\s+src=\{hero\.imageUrl\}/);
  const thumb = withoutComments(read("src/components/catalog/CatalogThumb.tsx"));
  assert.match(thumb, /const stored = catalogThumbSources\(src\);/);
  assert.match(thumb, /srcSet=\{stored\.srcSet\}/);
  assert.match(thumb, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(thumb, /data-catalog-thumb="placeholder"/);
  // The cart and checkout show a neutral placeholder when a kept address stops answering.
  assert.match(read("src/app/shop/cart/page.tsx"), /<CatalogThumb src=\{catalogImageUrl\}/);
  assert.match(read("src/app/shop/checkout/CheckoutViews.tsx"), /<CatalogThumb\s+src=\{line\.catalogImageUrl\}/);
});

test("the image route takes one file segment, one fixed width and the If-None-Match header, nothing else", () => {
  const route = withoutComments(read("src/app/catalog-image/[file]/route.ts"));
  assert.match(
    route,
    /serveCatalogImage\(\s*serveCatalogImageDeps,\s*file,\s*request\.headers\.get\("if-none-match"\),\s*width\s*\)/
  );
  // The only thing read from the query is `w`, through the fixed-width parser.
  assert.match(route, /const width = parseCatalogWidth\(new URL\(request\.url\)\.searchParams\.get\("w"\)\);/);
  assert.match(route, /if \(width === null\) return notFound\(\);/);
  assert.equal((route.match(/searchParams/g) ?? []).length, 1);
  assert.equal(/nextUrl|\.json\(\)/.test(route), false);
  assert.equal((route.match(/headers\.get\(/g) ?? []).length, 1);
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
  // `variants` is the relation to the sized files (migration 0007), not a column here.
  assert.deepEqual([...fields.keys()].filter((name) => name !== "variants").sort(), [...columns].sort());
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
  assert.match(builder, /Sample design/);
  assert.match(builder, /Save and start another|start another/i);
});

test("images stay in the browser until the admin saves or exports", () => {
  const stage = withoutComments(read("src/components/studio/sample/SampleStage.tsx"));
  assert.match(stage, /URL\.createObjectURL\(/);
  assert.match(stage, /URL\.revokeObjectURL\(/);
  assert.equal(/fetch\(|XMLHttpRequest|sendBeacon|\/api\//.test(stage), false, "the stage itself never talks to the server");
  assert.match(stage, /MAX_SAMPLE_IMAGES/);
  // Refused before a browser canvas is asked to hold more than it reliably can.
  assert.match(stage, /> MAX_LOCAL_IMAGE_PIXELS/);
  const builder = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  // Three requests: the save, the font check (text and font names only), and, when the Studio
  // was opened from a customer request, "Attach proof to this request" (CO-16).
  assert.equal((builder.match(/fetch\(/g) ?? []).length, 3);
  assert.match(builder, /body: JSON\.stringify\(\{ checks \}\)/);
});

test("the stage can be worked by keyboard alone", () => {
  const stage = withoutComments(read("src/components/studio/sample/SampleStage.tsx"));
  const keys = stage.slice(stage.indexOf("const onKeyDown"));
  assert.match(keys, /event\.key === "Tab"/);
  // Images in order, then the brush text; Shift+Tab goes back; past the end, focus moves on.
  assert.match(keys, /\[\.\.\.byRole\(canvas, "image"\), \.\.\.byRole\(canvas, "artwork"\)\]/);
  assert.match(keys, /event\.shiftKey \? \(index < 0 \? items\.length - 1 : index - 1\) : index \+ 1/);
  assert.match(keys, /Object\.hasOwn\(moves, event\.key\) && event\.shiftKey/);
  assert.match(keys, /resizeKeepingAspect\(/);
  assert.match(keys, /event\.key === "Delete"/);
  assert.match(stage, /tabIndex=\{0\}/);
  assert.match(stage, /focus-visible:(outline|ring)/);
  assert.match(stage, /aria-label="Sample stage\. Press Tab/);
});

test("the public Studio does no extra work for the builder", () => {
  const workspace = withoutComments(read("src/components/studio/StudioWorkspace.tsx"));
  // sampleActive is false for the public, so the extra SVG is never built there.
  assert.match(workspace, /const sampleHasText = sampleActive && /);
  assert.match(workspace, /\[\s+sampleHasText,\s+renderedText,/);
});
