/**
 * "New Buy Now design from an image" (admin, Catalog, Designs; 12 Dec 2026): the print check,
 * the sizes a design can be bought in, the save and replace use cases with fakes, migration
 * 0017, and the guards at the route, the cart and checkout. (No database, no storage and no
 * generated Prisma client here.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cartErrorKey, cartErrorText } from "@/i18n/cartErrors";
import { payRefusalText } from "@/i18n/checkoutText";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import { ORIGINAL_MAX_BYTES, ORIGINAL_MAX_PIXELS, ORIGINAL_MAX_SIDE } from "@/lib/catalog/printOriginal";
import { MM_PER_INCH, STANDARD_KEEPSAKE_SIZES } from "@/lib/catalog/sizeLabel";
import {
  ARTWORK_IMAGE_KIND,
  NO_PRINT_FILE_MESSAGE,
  PRINT_MAX_TRIM_SHARE,
  PRINT_MIN_PPI,
  SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE,
  SIZE_NOT_OFFERED_MESSAGE,
  UPLOAD_DISPLAY_LONG_SIDE,
  UPLOAD_DUPLICATE_MESSAGE,
  UPLOAD_MIGRATION_TEXT,
  UPLOAD_PRINT_MAX_PIXELS,
  UPLOAD_PRINT_MAX_SIDE,
  UPLOAD_RIGHTS_SENTENCE,
  UPLOAD_SOURCE_MAX_BYTES,
  UploadSaveKeyTakenError,
  anyLineNotOffered,
  chooseOffered,
  defaultOfferedVariantIds,
  displayTargetSize,
  fitSentence,
  parseUploadDesignInput,
  printFit,
  printFits,
  printTargetSize,
  saveUploadedDesign,
  setUploadedDesignSizes,
  sizeIsOffered,
  type SizeToJudge,
  type SizesDeps,
  type UploadDesignDeps,
  type UploadedDesignFacts,
} from "@/lib/catalog/uploadedDesign";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const SIZES: SizeToJudge[] = STANDARD_KEEPSAKE_SIZES.map((size) => ({
  variantId: `v-${size.key}`,
  name: size.name,
  widthMm: size.widthMm,
  heightMm: size.heightMm,
}));
const [SMALL, MEDIUM, LARGE, XL] = SIZES as [SizeToJudge, SizeToJudge, SizeToJudge, SizeToJudge];

const DESIGN_ID = "11111111-1111-4111-8111-111111111111";
const PRODUCT_ID = "22222222-2222-4222-8222-222222222222";
const SAVE_KEY = "33333333-3333-4333-8333-333333333333";
const IMAGE_ID = "44444444-4444-4444-8444-444444444444";
const ADMIN = "admin-1";

// ───────────────────────────────────────────────────────────────── the print check

test("print check: pixels per inch and trim for the four real sizes", () => {
  // 1600 × 2400 (2:3) on Medium 4 × 6 in: about 400 per inch, measured on the real millimetres.
  const medium = printFit({ width: 1600, height: 2400 }, MEDIUM);
  assert.equal(medium.ppi, Math.floor(Math.min(1600 / (102 / MM_PER_INCH), 2400 / (152 / MM_PER_INCH))));
  assert.ok(medium.ppi! >= 398 && medium.ppi! <= 401);
  assert.ok(medium.trimShare! < 0.01);
  assert.equal(medium.ok, true);
  assert.deepEqual(medium.problems, []);
  // The same file on Small (square): a third of the picture is trimmed away.
  const small = printFit({ width: 1600, height: 2400 }, SMALL);
  assert.ok(Math.abs(small.trimShare! - 1 / 3) < 0.005);
  assert.deepEqual(small.problems, ["shape"]);
  assert.equal(small.ok, false);
  // A small file: fine on Small, too few pixels on Extra Large.
  assert.equal(printFit({ width: 700, height: 700 }, SMALL).ok, true);
  const xl = printFit({ width: 1000, height: 1250 }, XL);
  assert.ok(xl.ppi! < PRINT_MIN_PPI);
  assert.deepEqual(xl.problems, ["low-resolution"]);
  // Both at once.
  assert.deepEqual(printFit({ width: 400, height: 1200 }, XL).problems, ["low-resolution", "shape"]);
});

test("print check: the threshold is exactly 150 per inch, and 15% trimmed", () => {
  assert.equal(PRINT_MIN_PPI, 150);
  assert.equal(PRINT_MAX_TRIM_SHARE, 0.15);
  const inch: SizeToJudge = { variantId: "v", name: "Test", widthMm: MM_PER_INCH * 4, heightMm: MM_PER_INCH * 4 };
  assert.equal(printFit({ width: 600, height: 600 }, inch).ok, true, "600 px over 4 in is 150 per inch");
  assert.equal(printFit({ width: 599, height: 599 }, inch).ok, false);
  // 4 in square piece, picture 1000 × 1170: 14.5% trimmed is allowed, 1000 × 1180 (15.3%) is not.
  assert.equal(printFit({ width: 1000, height: 1170 }, inch).ok, true);
  assert.equal(printFit({ width: 1000, height: 1180 }, inch).ok, false);
});

test("print check: a landscape picture is judged on the piece turned, and says so", () => {
  const landscape = printFit({ width: 2400, height: 1600 }, MEDIUM);
  assert.equal(landscape.turned, true);
  assert.equal(landscape.ok, true);
  assert.equal(printFit({ width: 1600, height: 2400 }, MEDIUM).turned, false);
  assert.equal(printFit({ width: 1000, height: 1000 }, SMALL).turned, false);
});

test("print check: a size without stored dimensions, or a picture without pixels, is never fine", () => {
  for (const size of [
    { ...SMALL, widthMm: null },
    { ...SMALL, heightMm: 0 },
    { ...SMALL, widthMm: Number.NaN },
  ]) {
    const fit = printFit({ width: 4000, height: 4000 }, size);
    assert.equal(fit.ok, false);
    assert.deepEqual(fit.problems, ["no-dimensions"]);
    assert.match(fitSentence(fit), /no stored dimensions.*Switched off\./);
  }
  assert.equal(printFit({ width: 0, height: 100 }, SMALL).ok, false);
  assert.equal(printFit({ width: -5, height: 100 }, SMALL).ok, false);
});

test("sizes switched on by default are exactly the ones that pass; the sentences are plain", () => {
  const fits = printFits({ width: 1600, height: 2400 }, SIZES);
  // A 2:3 picture: square Small loses a third, 8 × 10 in loses about 17% (over the limit),
  // 4 × 6 in fits and 6 × 8 in loses about 11%.
  assert.deepEqual(fits.map((fit) => fit.ok), [false, true, true, false]);
  assert.deepEqual(fits[3]!.problems, ["shape"]);
  assert.deepEqual(defaultOfferedVariantIds(fits), [MEDIUM.variantId, LARGE.variantId]);
  const low = printFits({ width: 800, height: 1200 }, SIZES);
  assert.deepEqual(defaultOfferedVariantIds(low), [MEDIUM.variantId]);
  assert.match(fitSentence(fits[1]!), /^Medium: \d+ pixels per inch, .*Fine to print\.$/);
  assert.match(fitSentence(fits[0]!), /^Small: \d+ pixels per inch, about 33% of the picture is trimmed to fill the piece\. The shape does not fit\.$/);
  assert.match(fitSentence(low[2]!), /^Large: 133 pixels per inch, about 11% of the picture is trimmed to fill the piece\. Too few pixels \(under 150 per inch\)\.$/);
  assert.match(fitSentence(low[3]!), /Too few pixels \(under 150 per inch\) and the shape does not fit\.$/);
  for (const fit of [...fits, ...low]) assert.equal(/[—–]|\d\.\d/.test(fitSentence(fit)), false);
});

test("the administrator's own choice: unknown ids are dropped, a failing size is kept and marked", () => {
  const fits = printFits({ width: 1600, height: 2400 }, SIZES);
  assert.deepEqual(chooseOffered(fits, [SMALL.variantId, MEDIUM.variantId, "v-unknown", MEDIUM.variantId, 7, null]), {
    offered: [SMALL.variantId, MEDIUM.variantId],
    forced: [SMALL.variantId],
  });
  assert.deepEqual(chooseOffered(fits, []), { offered: [], forced: [] });
});

test("what the browser sends: never enlarged, inside the print-original limits, the shape kept", () => {
  assert.equal(UPLOAD_PRINT_MAX_SIDE, ORIGINAL_MAX_SIDE);
  assert.equal(UPLOAD_PRINT_MAX_PIXELS, ORIGINAL_MAX_PIXELS);
  assert.equal(UPLOAD_SOURCE_MAX_BYTES, ORIGINAL_MAX_BYTES);
  assert.deepEqual(printTargetSize({ width: 1200, height: 1800 }), { width: 1200, height: 1800 });
  assert.deepEqual(displayTargetSize({ width: 1200, height: 1800 }), { width: 1200, height: 1800 });
  for (const source of [
    { width: 6000, height: 4000 },
    { width: 9000, height: 9000 },
    { width: 5000, height: 5000 },
    { width: 12000, height: 300 },
    { width: 4999, height: 2501 },
  ]) {
    const print = printTargetSize(source);
    assert.ok(print.width <= ORIGINAL_MAX_SIDE && print.height <= ORIGINAL_MAX_SIDE, JSON.stringify(print));
    assert.ok(print.width * print.height <= ORIGINAL_MAX_PIXELS, JSON.stringify(print));
    assert.ok(print.width <= source.width && print.height <= source.height);
    const display = displayTargetSize(source);
    assert.ok(Math.max(display.width, display.height) <= UPLOAD_DISPLAY_LONG_SIDE);
    // The print file is never smaller than the shop's picture and has its shape (2% is the server's tolerance).
    assert.ok(print.width >= display.width && print.height >= display.height);
    const drift = Math.abs(print.width / print.height - display.width / display.height) / (display.width / display.height);
    assert.ok(drift < 0.02, `${JSON.stringify(source)} drift ${drift}`);
  }
  assert.deepEqual(printTargetSize({ width: 0, height: 10 }), { width: 0, height: 0 });
});

// ───────────────────────────────────────────────────────────────── what can be bought

test("only an uploaded design is limited to its sizes; with no record it has none", () => {
  assert.equal(ARTWORK_IMAGE_KIND, "ARTWORK");
  assert.equal(sizeIsOffered("CONCEPT_RENDER", null, "v1"), true);
  assert.equal(sizeIsOffered("PRODUCT_PHOTO", [], "v1"), true);
  assert.equal(sizeIsOffered("ARTWORK", null, "v1"), false);
  assert.equal(sizeIsOffered("ARTWORK", [], "v1"), false);
  assert.equal(sizeIsOffered("ARTWORK", ["v2"], "v1"), false);
  assert.equal(sizeIsOffered("ARTWORK", ["v2", "v1"], "v1"), true);
});

test("checkout: a line of an uploaded design in a size not switched on is found; other designs are not limited", () => {
  const records = new Map<string, readonly string[]>([["d-art", ["v-m"]], ["d-none", []]]);
  assert.equal(anyLineNotOffered([{ designId: "d-art", variantId: "v-m" }], records), false);
  assert.equal(anyLineNotOffered([{ designId: "d-art", variantId: "v-s" }], records), true);
  assert.equal(anyLineNotOffered([{ designId: "d-none", variantId: "v-m" }], records), true);
  assert.equal(anyLineNotOffered([{ designId: "d-art", variantId: null }], records), true);
  assert.equal(anyLineNotOffered([{ designId: "d-other", variantId: "v-s" }, { designId: null, variantId: "v-s" }], records), false);
  assert.equal(
    anyLineNotOffered([{ designId: "d-other", variantId: "v-s" }, { designId: "d-art", variantId: "v-xl" }], records),
    true
  );
  assert.equal(anyLineNotOffered([], records), false);
});

// ───────────────────────────────────────────────────────────────── the form's details

const DETAILS = {
  title: "  Lotus pond  ",
  description: "Ink and wash.",
  division: "living",
  subcategory: "wall-art",
  productId: PRODUCT_ID.toUpperCase(),
  rightsConfirmed: true,
  saveKey: SAVE_KEY,
};

test("details: the rights box must be ticked, exactly true, also for a replacement", () => {
  const ok = parseUploadDesignInput(DETAILS);
  assert.ok(ok.ok);
  assert.deepEqual(ok.input, {
    designId: null,
    title: "Lotus pond",
    description: "Ink and wash.",
    division: "living",
    subcategory: "wall-art",
    productId: PRODUCT_ID,
    saveKey: SAVE_KEY,
  });
  for (const rightsConfirmed of [false, "true", 1, undefined, null, "on"]) {
    const refused = parseUploadDesignInput({ ...DETAILS, rightsConfirmed });
    assert.equal(refused.ok, false);
    assert.ok(!refused.ok && refused.message.includes(UPLOAD_RIGHTS_SENTENCE));
    const replace = parseUploadDesignInput({ designId: DESIGN_ID, saveKey: SAVE_KEY, rightsConfirmed });
    assert.equal(replace.ok, false);
  }
  assert.equal(UPLOAD_RIGHTS_SENTENCE, "I made this artwork or have the right to sell it on a product.");
  // A value on the prototype is not a tick.
  assert.equal(parseUploadDesignInput(Object.create({ ...DETAILS })).ok, false);
});

test("details: title, category, product and save key are checked; a replacement needs only the design", () => {
  const bad: Record<string, unknown>[] = [
    { title: "ab" },
    { title: "x".repeat(141) },
    { title: 5 },
    { description: "x".repeat(1001) },
    { division: "partners" },
    { subcategory: "Wall Art" },
    { subcategory: "../x" },
    { productId: "not-an-id" },
    { saveKey: "nope" },
  ];
  for (const change of bad) assert.equal(parseUploadDesignInput({ ...DETAILS, ...change }).ok, false, JSON.stringify(change));
  for (const raw of [null, [], "x", 5]) assert.equal(parseUploadDesignInput(raw).ok, false);
  const replace = parseUploadDesignInput({ designId: DESIGN_ID.toUpperCase(), saveKey: SAVE_KEY, rightsConfirmed: true, title: "ignored" });
  assert.ok(replace.ok);
  assert.equal(replace.input.designId, DESIGN_ID);
  assert.equal(replace.input.title, "");
  assert.equal(parseUploadDesignInput({ designId: "x", saveKey: SAVE_KEY, rightsConfirmed: true }).ok, false);
});

// ───────────────────────────────────────────────────────────────── saving, with fakes

interface World {
  ready: boolean;
  stored: string[];
  removed: string[];
  images: Map<string, { saveKey: string; designId: string | null }>;
  discarded: string[];
  designs: Map<string, UploadedDesignFacts & { published: boolean; productId: string }>;
  records: { designId: string; imageId: string; adminId: string; rightsText: string; replaced: boolean }[];
  calls: string[];
  fail: Partial<Record<"createDesign" | "recordUpload" | "replaceCover" | "storeImage" | "recordImage" | "product", boolean>>;
  category: { id: string; active: boolean; divisionActive?: boolean } | null;
}

function world(): World {
  return {
    ready: true,
    stored: [],
    removed: [],
    images: new Map(),
    discarded: [],
    designs: new Map(),
    records: [],
    calls: [],
    fail: {},
    category: { id: "cat-1", active: true, divisionActive: true },
  };
}

function depsOf(w: World): UploadDesignDeps {
  return {
    uploadsReady: async () => w.ready,
    async storeImage() {
      w.calls.push("storeImage");
      if (w.fail.storeImage) return { ok: false, reason: "bad-image", message: "The image could not be read." };
      const objectKey = `catalog/${w.stored.length + 1}.png`;
      w.stored.push(objectKey);
      return { ok: true, image: { objectKey, mimeType: "image/png", sha256: "a".repeat(64), width: 1000, height: 1500, sizeBytes: 10 } };
    },
    async removeStoredImage(objectKey) {
      w.removed.push(objectKey);
    },
    saveKeyUsed: async (saveKey) => [...w.images.values()].some((image) => image.saveKey === saveKey),
    async findSubcategory(division, fullSlug) {
      w.calls.push(`findSubcategory:${division}:${fullSlug}`);
      return w.category;
    },
    async checkDesignInputs(productIds) {
      w.calls.push(`checkDesignInputs:${productIds.join(",")}`);
      return w.fail.product ? { ok: false, message: "That product is not active." } : { ok: true };
    },
    async recordImage(_image, saveKey) {
      if (w.fail.recordImage) throw new UploadSaveKeyTakenError();
      const id = w.images.size === 0 ? IMAGE_ID : `55555555-5555-4555-8555-55555555555${w.images.size}`;
      w.images.set(id, { saveKey, designId: null });
      return { id };
    },
    async attachImage(imageId, designId) {
      w.images.get(imageId)!.designId = designId;
    },
    async discardImage(imageId) {
      w.discarded.push(imageId);
      w.images.delete(imageId);
    },
    async createDesign(input) {
      w.calls.push("createDesign");
      if (w.fail.createDesign) return { ok: false, message: "A design with this title already exists." };
      w.designs.set(DESIGN_ID, {
        id: DESIGN_ID,
        slug: "lotus-pond",
        title: input.title,
        imageKind: ARTWORK_IMAGE_KIND,
        images: [input.images],
        published: false,
        productId: input.productId,
      });
      return { ok: true, designId: DESIGN_ID, slug: "lotus-pond" };
    },
    async findUploadedDesign(designId) {
      return w.designs.get(designId) ?? null;
    },
    async replaceCover(designId, imagePath) {
      w.calls.push("replaceCover");
      if (w.fail.replaceCover) throw new Error("db");
      const design = w.designs.get(designId)!;
      design.images = [imagePath, ...design.images.slice(1)];
    },
    async recordUpload(input) {
      w.calls.push("recordUpload");
      if (w.fail.recordUpload) throw new Error("db");
      w.records.push(input);
    },
  };
}

const BYTES = new Uint8Array([1, 2, 3]);

test("save: a hidden design of kind ARTWORK is created, and the rights sentence is recorded with who ticked it", async () => {
  const w = world();
  const result = await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN);
  assert.ok(result.ok);
  assert.equal(result.designId, DESIGN_ID);
  assert.equal(result.imageId, IMAGE_ID);
  assert.equal(result.replaced, false);
  assert.equal(result.title, "Lotus pond");
  const design = w.designs.get(DESIGN_ID)!;
  assert.equal(design.imageKind, "ARTWORK");
  assert.equal(design.published, false);
  assert.equal(design.productId, PRODUCT_ID);
  assert.deepEqual(design.images, [result.imagePath]);
  assert.ok(result.imagePath.includes(IMAGE_ID));
  assert.deepEqual(w.records, [
    { designId: DESIGN_ID, imageId: IMAGE_ID, adminId: ADMIN, rightsText: UPLOAD_RIGHTS_SENTENCE, replaced: false },
  ]);
  assert.equal(w.images.get(IMAGE_ID)!.designId, DESIGN_ID);
  assert.ok(w.calls.includes("findSubcategory:living:living-wall-art"));
  assert.ok(w.calls.includes(`checkDesignInputs:${PRODUCT_ID}`));
  assert.deepEqual(w.removed, []);
});

test("save: everything that can refuse is checked before anything is stored", async () => {
  const cases: [string, (w: World) => void, unknown, number][] = [
    ["no tick", () => undefined, { ...DETAILS, rightsConfirmed: false }, 400],
    ["migration", (w) => (w.ready = false), DETAILS, 503],
    ["no category", (w) => (w.category = null), DETAILS, 400],
    ["category off", (w) => (w.category = { id: "c", active: false }), DETAILS, 400],
    ["collection hidden", (w) => (w.category = { id: "c", active: true, divisionActive: false }), DETAILS, 400],
    ["product", (w) => (w.fail.product = true), DETAILS, 400],
  ];
  for (const [name, arrange, details, status] of cases) {
    const w = world();
    arrange(w);
    const result = await saveUploadedDesign(depsOf(w), details, BYTES, ADMIN);
    assert.equal(result.ok, false, name);
    assert.equal(!result.ok && result.status, status, name);
    assert.equal(w.calls.includes("storeImage"), false, name);
    assert.equal(w.designs.size, 0, name);
  }
  const unmigrated = world();
  unmigrated.ready = false;
  const said = await saveUploadedDesign(depsOf(unmigrated), DETAILS, BYTES, ADMIN);
  assert.ok(!said.ok && said.message === UPLOAD_MIGRATION_TEXT);
  assert.match(UPLOAD_MIGRATION_TEXT, /needs database migration 0017 .*Nothing was stored\./);
  // No picture, or one over the limit, is refused before the store too.
  const w = world();
  assert.equal((await saveUploadedDesign(depsOf(w), DETAILS, new Uint8Array(0), ADMIN)).ok, false);
  assert.equal((await saveUploadedDesign(depsOf(w), DETAILS, new Uint8Array(4 * 1024 * 1024 + 1), ADMIN)).ok, false);
  assert.equal(w.calls.includes("storeImage"), false);
});

test("save: a failure after the picture was stored leaves no picture and no design behind", async () => {
  for (const step of ["createDesign", "recordUpload"] as const) {
    const w = world();
    w.fail[step] = true;
    const result = await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN);
    assert.equal(result.ok, false, step);
    assert.deepEqual(w.removed, w.stored, step);
    assert.deepEqual(w.discarded, [IMAGE_ID], step);
    assert.equal(w.records.length, 0, step);
  }
  const unreadable = world();
  unreadable.fail.storeImage = true;
  const bad = await saveUploadedDesign(depsOf(unreadable), DETAILS, BYTES, ADMIN);
  assert.ok(!bad.ok && bad.status === 422);
  assert.equal(unreadable.designs.size, 0);
});

test("save: the same press of Save twice stores once", async () => {
  const w = world();
  assert.equal((await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN)).ok, true);
  const again = await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN);
  assert.ok(!again.ok && again.status === 409 && again.message === UPLOAD_DUPLICATE_MESSAGE);
  assert.equal(w.stored.length, 1);
  // Two requests racing past the first check: the second finds the key taken and removes its file.
  const racing = world();
  racing.fail.recordImage = true;
  const lost = await saveUploadedDesign(depsOf(racing), DETAILS, BYTES, ADMIN);
  assert.ok(!lost.ok && lost.status === 409);
  assert.deepEqual(racing.removed, racing.stored);
});

test("replace image: only an uploaded design, the address is kept, and the record goes before the picture", async () => {
  const w = world();
  assert.equal((await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN)).ok, true);
  const before = w.designs.get(DESIGN_ID)!;
  const firstPath = before.images[0]!;
  before.images.push("/keepsakes/second.webp");
  w.calls.length = 0;
  const replace = { designId: DESIGN_ID, saveKey: "66666666-6666-4666-8666-666666666666", rightsConfirmed: true };
  const result = await saveUploadedDesign(depsOf(w), replace, BYTES, "admin-2");
  assert.ok(result.ok);
  assert.equal(result.replaced, true);
  assert.equal(result.designId, DESIGN_ID);
  assert.equal(result.slug, "lotus-pond");
  const after = w.designs.get(DESIGN_ID)!;
  assert.notEqual(after.images[0], firstPath);
  assert.deepEqual(after.images.slice(1), ["/keepsakes/second.webp"]);
  // From the moment the record is rewritten no size is on, so the new picture is never sold
  // in a size judged for the earlier one.
  assert.ok(w.calls.indexOf("recordUpload") < w.calls.indexOf("replaceCover"));
  assert.equal(w.calls.includes("createDesign"), false);
  assert.deepEqual(w.records[1], { designId: DESIGN_ID, imageId: result.imageId, adminId: "admin-2", rightsText: UPLOAD_RIGHTS_SENTENCE, replaced: true });
  // The rights box is asked again.
  assert.equal((await saveUploadedDesign(depsOf(w), { ...replace, rightsConfirmed: false }, BYTES, ADMIN)).ok, false);
  // Not an uploaded design, or not there: refused, nothing stored.
  w.designs.set("77777777-7777-4777-8777-777777777777", { ...after, id: "77777777-7777-4777-8777-777777777777", imageKind: "CONCEPT_RENDER" });
  const stored = w.stored.length;
  for (const designId of ["77777777-7777-4777-8777-777777777777", "88888888-8888-4888-8888-888888888888"]) {
    const refused = await saveUploadedDesign(depsOf(w), { ...replace, designId, saveKey: "99999999-9999-4999-8999-999999999999" }, BYTES, ADMIN);
    assert.ok(!refused.ok && refused.status === 404);
  }
  assert.equal(w.stored.length, stored);
});

// ───────────────────────────────────────────────────────────────── sizes after the print file

function sizesWorld(over: Partial<{ ready: boolean; design: UploadedDesignFacts | null; source: { width: number; height: number } | null }> = {}) {
  const saved: Parameters<SizesDeps["saveSizes"]>[0][] = [];
  const design =
    over.design === undefined
      ? { id: DESIGN_ID, slug: "lotus-pond", title: "Lotus pond", imageKind: ARTWORK_IMAGE_KIND, images: ["/catalog-image/x"] }
      : over.design;
  const deps: SizesDeps = {
    uploadsReady: async () => over.ready ?? true,
    findUploadedDesign: async () => design,
    printOriginalSize: async () => (over.source === undefined ? { width: 1600, height: 2400 } : over.source),
    sizesOfDesign: async () => SIZES,
    saveSizes: async (input) => {
      saved.push(input);
    },
  };
  return { deps, saved };
}

test("sizes: judged against the stored print file; the passing sizes are switched on", async () => {
  const { deps, saved } = sizesWorld();
  const result = await setUploadedDesignSizes(deps, DESIGN_ID, ADMIN);
  assert.ok(result.ok);
  assert.deepEqual(result.offered, [MEDIUM.variantId, LARGE.variantId]);
  assert.deepEqual(result.forced, []);
  assert.deepEqual(saved, [
    { designId: DESIGN_ID, adminId: ADMIN, offered: result.offered, forced: [], source: { width: 1600, height: 2400 }, chosen: false },
  ]);
});

test("sizes: the administrator may switch a failing size on, and it is recorded as forced", async () => {
  const { deps, saved } = sizesWorld();
  const result = await setUploadedDesignSizes(deps, DESIGN_ID, ADMIN, [SMALL.variantId, "v-unknown"]);
  assert.ok(result.ok);
  assert.deepEqual(result.offered, [SMALL.variantId]);
  assert.deepEqual(result.forced, [SMALL.variantId]);
  assert.equal(saved[0]!.chosen, true);
  const none = sizesWorld();
  const off = await setUploadedDesignSizes(none.deps, DESIGN_ID, ADMIN, []);
  assert.ok(off.ok && off.offered.length === 0);
});

test("sizes: without a print file, a record table or an uploaded design, nothing is switched on", async () => {
  const noFile = sizesWorld({ source: null });
  const first = await setUploadedDesignSizes(noFile.deps, DESIGN_ID, ADMIN);
  assert.ok(!first.ok && first.status === 409 && first.message === NO_PRINT_FILE_MESSAGE);
  const unmigrated = sizesWorld({ ready: false });
  const second = await setUploadedDesignSizes(unmigrated.deps, DESIGN_ID, ADMIN);
  assert.ok(!second.ok && second.status === 503 && second.message === UPLOAD_MIGRATION_TEXT);
  for (const design of [null, { id: DESIGN_ID, slug: "s", title: "t", imageKind: "CONCEPT_RENDER", images: ["/x"] }, { id: DESIGN_ID, slug: "s", title: "t", imageKind: ARTWORK_IMAGE_KIND, images: [] }]) {
    const w = sizesWorld({ design });
    const result = await setUploadedDesignSizes(w.deps, DESIGN_ID, ADMIN);
    assert.ok(!result.ok && result.status === 404);
    assert.equal(w.saved.length, 0);
  }
  for (const id of ["x", null, 5, undefined]) assert.equal((await setUploadedDesignSizes(sizesWorld().deps, id, ADMIN)).ok, false);
  assert.equal(noFile.saved.length + unmigrated.saved.length, 0);
});

// ───────────────────────────────────────────────────────────────── migration 0017

test("migration 0017 adds two tables and alters nothing; names match the schema and the hand-typed columns", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0016_design_help_upscale") + 1], "0017_uploaded_designs");
  assert.equal(migrations.at(-1), "0017_uploaded_designs");
  const sql = read("prisma/migrations/0017_uploaded_designs/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["DesignUpload", "DesignUploadEvent"]);
  assert.equal(/ALTER TABLE|DROP |UPDATE |DELETE |INSERT |REFERENCES/.test(sql), false);
  const schema = read("prisma/schema.prisma");
  const records = read("src/lib/catalog/uploadedDesignRecords.ts");
  for (const [table, constant] of [["DesignUpload", "DESIGN_UPLOAD_COLUMNS"], ["DesignUploadEvent", "DESIGN_UPLOAD_EVENT_COLUMNS"]] as const) {
    const create = new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`).exec(sql);
    assert.ok(create, table);
    const columns = [...create[1]!.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]);
    const model = new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(model, table);
    const fields = [...model[1]!.replace(/^\s*\/\/\/.*$/gm, "").matchAll(/^\s+(\w+)\s+(\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(fields, columns, table);
    const typed = new RegExp(`export const ${constant} = \\[([\\s\\S]*?)\\] as const;`).exec(records);
    assert.ok(typed, constant);
    assert.deepEqual([...typed[1]!.matchAll(/"(\w+)"/g)].map((m) => m[1]), columns, constant);
  }
  assert.match(sql, /CHECK \("kind" IN \('CREATED', 'REPLACED', 'SIZES'\)\)/);
  assert.match(sql, /CREATE INDEX "DesignUploadEvent_designId_createdAt_idx" ON "DesignUploadEvent"\("designId", "createdAt"\);/);
  // The kind of a design is a text column already there: the Design table gains nothing.
  assert.match(new RegExp("model Design \\{([\\s\\S]*?)\\n\\}").exec(schema)![1]!, /imageKind\s+String\s+@default\("CONCEPT_RENDER"\)/);
});

test("un-migrated: reads never throw, an uploaded design is then sold in no size, and other designs are untouched", () => {
  const records = withoutComments(read("src/lib/catalog/uploadedDesignRecords.ts"));
  assert.equal(/\$transaction/.test(records), false);
  assert.match(records, /if \(error instanceof TypeError\) return true;/);
  assert.match(records, /return code === "P2021" \|\| code === "P2022";/);
  const offered = records.slice(records.indexOf("export async function loadOfferedSizes"), records.indexOf("export async function hasSizeNotOffered"));
  assert.match(offered, /catch \(error: unknown\) \{\s+noteUploadReadFailure\(error\);\s+return new Map\(\);/);
  const checkout = records.slice(records.indexOf("export async function hasSizeNotOffered"), records.indexOf("export async function loadUploadsForAdmin"));
  // Missing tables: there is no uploaded design to limit. Any other failed read refuses.
  assert.match(checkout, /catch \(error: unknown\) \{\s+noteUploadReadFailure\(error\);\s+return !isUploadSchemaMissing\(error\);/);
  assert.match(checkout, /return anyLineNotOffered\(/);
  const store = withoutComments(read("src/lib/catalog/uploadedDesignStore.ts"));
  assert.equal(/\$transaction/.test(store), false);
  // The page says what is missing in place of the form.
  const page = read("src/app/adm/admin/(panel)/catalog/designs/page.tsx");
  assert.match(page, /\{uploadsState === "missing"\s+\? UPLOAD_MIGRATION_TEXT/);
  assert.match(page, /\{uploadsReady \? \(/);
});

// ───────────────────────────────────────────────────────────────── route, actions, guards

test("the upload route: admin first, same site, a capped body, the first bytes checked, never published", () => {
  const route = withoutComments(read("src/app/api/admin/catalog/designs/upload/route.ts"));
  const post = route.slice(route.indexOf("export async function POST"));
  const order = [
    "await assertAdminApi()",
    "if (!sameOrigin(request)) return new NextResponse(\"Not found\", { status: 404 });",
    "await readFormDataCapped(request, UPLOAD_BODY_MAX_BYTES)",
    "checkUploadCandidate(bytes)",
    "await saveUploadedDesign(uploadDesignDeps, details, bytes, adminId)",
    "await ensureCatalogImageVariants(result.imageId)",
  ].map((needle) => post.indexOf(needle));
  assert.ok(order.every((at) => at > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(post, /if \(error instanceof AdminAuthError\) return new NextResponse\("Not found", \{ status: 404 \}\);/);
  assert.equal(/export async function (GET|PUT|PATCH|DELETE)/.test(route), false);
  assert.match(route, /"Cache-Control": "no-store"/);
  // The design is created through the catalog service, hidden, of kind ARTWORK, on one product.
  const store = withoutComments(read("src/lib/catalog/uploadedDesignStore.ts"));
  assert.match(store, /imageKind: ARTWORK_IMAGE_KIND,\s+images: input\.images,\s+productIds: \[input\.productId\],\s+published: false,/);
  assert.match(store, /allowArtwork: true,/);
  // The picture goes through the same store as a Studio sample's (checked, re-written, private).
  assert.match(store, /await saveSampleDeps\.storeImage\(bytes\)/);
  assert.match(store, /if \(!row \|\| row\.creator\.slug !== PLATFORM_CREATOR_SLUG\) return null;/);
});

test("the size actions check the administrator before anything else", () => {
  const actions = withoutComments(read("src/app/actions/uploaded-design.ts"));
  assert.match(actions, /^"use server";/);
  for (const name of ["judgeUploadedDesignSizesAction", "saveUploadedDesignSizesFormAction"]) {
    const body = actions.slice(actions.indexOf(`export async function ${name}`));
    const guard = body.indexOf("await requireAdmin()");
    assert.ok(guard > 0 && guard < body.indexOf("setUploadedDesignSizes("), name);
  }
  assert.equal([...actions.matchAll(/export async function /g)].length, 2);
});

test("the catalog form cannot make, unmake or re-picture an uploaded design, or publish one with no size", () => {
  const service = withoutComments(read("src/lib/catalog/saveCatalogDesign.ts"));
  assert.match(service, /const wasArtwork = existing\?\.imageKind === ARTWORK_IMAGE_KIND;/);
  assert.match(service, /if \(wasArtwork\) \{\s+kind = ARTWORK_IMAGE_KIND;\s+images = existing\.catalogImageUrls;/);
  assert.match(service, /if \(offered\.length === 0\) \{\s+return refuse\("This uploaded design has no size switched on yet\./);
  assert.match(service, /\} else if \(kind === ARTWORK_IMAGE_KIND && !\(input\.allowArtwork === true && !existing\)\) \{\s+return refuse\(/);
  assert.match(service, /imageKind: kind,/);
  // The admin form action never passes the permission.
  assert.equal(/allowArtwork/.test(read("src/app/actions/keepsake-admin.ts")), false);
  assert.equal(/allowArtwork/.test(read("src/lib/studio/sample/save-sample.ts")), false);
});

test("the cart refuses a size that is not switched on, in the page's language", () => {
  const source = withoutComments(read("src/app/actions/cart.ts"));
  const buyNow = source.slice(source.indexOf("export async function addCatalogItemToCartAction"), source.indexOf("export async function addToCartAction"));
  const guard = buyNow.indexOf("if (design.imageKind === ARTWORK_IMAGE_KIND) {");
  assert.ok(guard > 0 && guard < buyNow.indexOf("const unitQuote = calculateItemQuote("));
  assert.match(buyNow, /const offered = \(await loadOfferedSizes\(\[design\.id\]\)\)\.get\(design\.id\) \?\? null;\s+if \(!sizeIsOffered\(design\.imageKind, offered, variant\.id\)\) \{\s+return \{ success: false, error: say\(SIZE_NOT_OFFERED_MESSAGE\) \};/);
  assert.equal(cartErrorKey(SIZE_NOT_OFFERED_MESSAGE), "sizeNotOffered");
  assert.equal(cartErrorText(SIZE_NOT_OFFERED_MESSAGE, "vi"), vi.cartErrors.sizeNotOffered);
  assert.notEqual(vi.cartErrors.sizeNotOffered, en.cartErrors.sizeNotOffered);
});

test("checkout refuses before any money moves, on both paths that carry a catalog design", () => {
  const service = withoutComments(read("src/lib/services/CheckoutService.ts"));
  assert.match(service, /export async function assertUploadedDesignSizesOffered\([\s\S]*?if \(await hasSizeNotOffered\(lines\)\) \{\s+throw new CheckoutHttpError\(409, SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE\);/);
  const calls = [...service.matchAll(/await assertUploadedDesignSizesOffered\(/g)].map((m) => m.index!);
  assert.equal(calls.length, 2);
  const cart = service.indexOf("await assertNoPersonalizedTemplateDesigns(cart.items.map((item) => item.designId));");
  assert.ok(cart > 0 && calls[0]! > cart && calls[0]! < service.indexOf("const reusable = await tryFindReusableCartOrder("));
  assert.match(service, /cart\.items\.map\(\(item\) => \(\{ designId: item\.designId, variantId: item\.catalogVariant\?\.id \}\)\)/);
  const direct = service.indexOf("await assertNoPersonalizedTemplateDesigns([resolvedSession.designId]);");
  assert.ok(direct > 0 && calls[1]! > direct && calls[1]! - direct < 200);
  // The guard is validation only.
  const guard = service.slice(service.indexOf("export async function assertUploadedDesignSizesOffered"), service.indexOf("export function assertStripeConfigured"));
  assert.equal(/prisma\.|totalMinor|ledger|stripe/i.test(guard), false);
  // The sentence has wording in both languages on the checkout page.
  assert.equal(en.checkout.refusals.sizeNotOffered, SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE);
  assert.equal(payRefusalText(409, SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE, "en"), SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE);
  assert.equal(payRefusalText(409, SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE, "vi"), vi.checkout.refusals.sizeNotOffered);
  assert.notEqual(vi.checkout.refusals.sizeNotOffered, SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE);
});

// ───────────────────────────────────────────────────────────────── what the customer sees

test("the shop: an honest label and note, only the offered sizes, and nothing changes for other designs", () => {
  assert.equal(en.card.artwork, "Artwork");
  assert.equal(vi.card.artwork, "Hình thiết kế");
  assert.equal(en.design.artworkNote, "This is the artwork printed on your piece. Made to order.");
  assert.match(vi.design.artworkNote, /quý khách/);
  assert.equal(en.card.conceptRender, "Sample design");
  const badge = withoutComments(read("src/components/catalog/ConceptRenderBadge.tsx"));
  assert.match(badge, /if \(imageKind === "PRODUCT_PHOTO"\) return null;/);
  assert.match(badge, /\{imageKind === "ARTWORK" \? card\.artwork : card\.conceptRender\}/);
  const page = withoutComments(read("src/app/design/[slug]/page.tsx"));
  assert.match(page, /\{design\.imageKind === "ARTWORK" && \(\s+<p[^>]*>\s+\{d\.artworkNote\}/);
  assert.match(page, /\{design\.imageKind === "CONCEPT_RENDER" && \(/);
  const catalog = withoutComments(read("src/lib/catalog/keepsakeCatalog.ts"));
  assert.match(catalog, /if \(value === ARTWORK_IMAGE_KIND\) return "ARTWORK";\s+return value === "PRODUCT_PHOTO" \? "PRODUCT_PHOTO" : "CONCEPT_RENDER";/);
  // The record is read only when a list holds an uploaded design.
  assert.match(catalog, /uploaded\.length > 0 \? loadOfferedSizes\(uploaded\) : Promise\.resolve\(new Map<string, string\[\]>\(\)\)/);
  assert.match(catalog, /\.filter\(\(v\) => sizeIsOffered\(row\.imageKind, text\.offered\.get\(row\.id\) \?\? null, v\.id\)\)/);
  assert.match(catalog, /row\.imageKind === ARTWORK_IMAGE_KIND \? \(\(await loadOfferedSizes\(\[row\.id\]\)\)\.get\(row\.id\) \?\? \[\]\) : null;/);
  assert.match(catalog, /\.filter\(\(variant\) => sizeIsOffered\(row\.imageKind, offeredSizes, variant\.id\)\)/);
});

test("the admin page: the upload form, the sizes with a warning on forced ones, Replace image, and the rights line", () => {
  const page = read("src/app/adm/admin/(panel)/catalog/designs/page.tsx");
  assert.match(page, /await requireAdmin\(\);/);
  assert.match(page, /New Buy Now design from an image/);
  assert.match(page, /<UploadDesignForm mode="create" categories=\{uploadCategories\} products=\{uploadProducts\} \/>/);
  assert.match(page, /<UploadDesignForm mode="replace" designId=\{design\.id\} sizes=\{uploadSizes\} \/>/);
  assert.match(page, /<form action=\{saveUploadedDesignSizesFormAction\}/);
  assert.match(page, /Warning: this size is switched on although the print file is too small or the wrong shape for it\./);
  assert.match(page, /Rights confirmed on \{upload\.rightsAt\.toISOString\(\)\.slice\(0, 10\)\}/);
  assert.match(page, /product\.slug !== CUSTOM_KEEPSAKE_PRODUCT_SLUG/);
  assert.match(read("src/app/adm/admin/(panel)/catalog/page.tsx"), /New Buy Now design from an image/);
  const form = read("src/components/admin/UploadDesignForm.tsx");
  assert.match(form, /^"use client";/);
  assert.match(form, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(form, /if \(file\.size > UPLOAD_SOURCE_MAX_BYTES\) \{/);
  // The file's size is checked before it is decoded.
  assert.ok(form.indexOf("if (file.size > UPLOAD_SOURCE_MAX_BYTES)") < form.indexOf("await createImageBitmap("));
  assert.match(form, /if \(!rights\) \{/);
  assert.match(form, /\{UPLOAD_RIGHTS_SENTENCE\}/);
  assert.match(form, /await uploadPrintOriginal\(body\.imageId, png, DEFAULT_DPI, \{ saveKey \}\)/);
  assert.match(form, /await judgeUploadedDesignSizesAction\(designId\)/);
  // The form never edits the picture: it only draws it at a size.
  assert.equal(/getImageData|putImageData|filter|globalCompositeOperation|fillText/.test(withoutComments(form)), false);
});
