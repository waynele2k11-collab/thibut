/**
 * "New Buy Now design from an image" (admin, Catalog, Designs; 12 Dec 2026, with the fixes
 * after docs/UPLOADED_DESIGN_REVIEW.md): the print rule and how the artwork sits on a size,
 * the sizes a design can be bought in, the save, replace and sizes use cases with fakes, the
 * readers run against stand-in databases (the shop, the cart, checkout, un-migrated),
 * migration 0017, and the wiring at the route, the cart and checkout. (No database, no
 * storage and no generated Prisma client here.)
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
  FIT_CHOICE_LABEL,
  NO_PRINT_FILE_MESSAGE,
  NO_RECORD_MESSAGE,
  PRINT_MIN_PPI,
  PRINT_WHOLE_TRIM_SHARE,
  PUBLISHED_NEEDS_SIZE_MESSAGE,
  RECORD_MISMATCH_MESSAGE,
  REPLACE_NEEDS_SIZE_MESSAGE,
  REPLACE_NOT_STARTED_MESSAGE,
  SIZE_CHECK_FAILED_MESSAGE,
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
  checkoutSizeDecision,
  completeUploadedDesign,
  displayTargetSize,
  fillChoiceLabel,
  fitSentence,
  judgeSizes,
  judgementIsStale,
  offeredVariantIds,
  parseUploadDesignInput,
  printFit,
  printFits,
  printInstruction,
  printInstructionNote,
  printTargetSize,
  readChoices,
  saveUploadedDesign,
  setUploadedDesignSizes,
  shopSizeNotes,
  sizeIsOffered,
  toChoices,
  uploadedDesignIsShown,
  type CompleteDeps,
  type PixelSize,
  type SizeChoice,
  type SizeToJudge,
  type UploadDesignDeps,
  type UploadRecord,
  type UploadedDesignFacts,
} from "@/lib/catalog/uploadedDesign";
import { uploadReads, type DesignUploadRow, type UploadReadDb } from "@/lib/catalog/uploadedDesignReads";
import { NO_TEMPLATE_ON_UPLOADED_DESIGN, activateTemplate, saveTemplate } from "@/lib/custom-orders/templates";
import type { TemplateStore } from "@/lib/custom-orders/template-ports";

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
const IMAGE_2 = "55555555-5555-4555-8555-555555555551";
const ART: PixelSize = { width: 1600, height: 2400 };

// ───────────────────────────────────────────────────────────────── the print rule

test("print rule: a 2:3 picture on the four real sizes", () => {
  const [small, medium, large, xl] = printFits(ART, SIZES) as [ReturnType<typeof printFit>, ReturnType<typeof printFit>, ReturnType<typeof printFit>, ReturnType<typeof printFit>];
  // Medium is 4 x 6 in: the shape matches (well under 3% would be trimmed).
  assert.equal(medium.shapeMatches, true);
  assert.equal(medium.defaultOn, true);
  assert.ok(medium.trimShare! < 0.01);
  assert.equal(medium.ppiFill, Math.floor(1600 / (102 / MM_PER_INCH)));
  assert.equal(medium.ppiFit, Math.floor(2400 / (152 / MM_PER_INCH)));
  // Small is square: filling it cuts a third from the top and bottom; fitting it keeps it all.
  assert.ok(Math.abs(small.trimShare! - 1 / 3) < 0.005);
  assert.equal(small.trimAxis, "top-bottom");
  assert.equal(small.shapeMatches, false);
  assert.equal(small.defaultOn, false);
  assert.equal(small.ppiFill, Math.floor(1600 / (102 / MM_PER_INCH)));
  assert.equal(small.ppiFit, Math.floor(2400 / (102 / MM_PER_INCH)));
  // Large (6 x 8 in) would lose about 11%, Extra Large (8 x 10 in) about 17%: both off by
  // default, where the first version of the rule switched Large on and trimmed it unsaid.
  assert.ok(Math.abs(large.trimShare! - 0.11) < 0.005);
  assert.ok(Math.abs(xl.trimShare! - 0.166) < 0.005);
  assert.equal(xl.variantId, XL.variantId);
  assert.deepEqual([small, medium, large, xl].map((fit) => fit.defaultOn), [false, true, false, false]);
  // A wide picture loses its sides.
  assert.equal(printFit({ width: 3000, height: 1000 }, SMALL).trimAxis, "sides");
});

test("print rule: on by default only at 3% trimmed or less and 150 per inch or more", () => {
  assert.equal(PRINT_MIN_PPI, 150);
  assert.equal(PRINT_WHOLE_TRIM_SHARE, 0.03);
  const square: SizeToJudge = { variantId: "v", name: "Test", widthMm: MM_PER_INCH * 4, heightMm: MM_PER_INCH * 4 };
  assert.equal(printFit({ width: 600, height: 600 }, square).defaultOn, true, "600 px over 4 in is 150 per inch");
  assert.equal(printFit({ width: 599, height: 599 }, square).defaultOn, false);
  assert.equal(printFit({ width: 599, height: 599 }, square).shapeMatches, true);
  // 1000 x 1030: 2.9% would be trimmed. 1000 x 1032: 3.1%.
  assert.equal(printFit({ width: 1000, height: 1030 }, square).shapeMatches, true);
  assert.equal(printFit({ width: 1000, height: 1032 }, square).shapeMatches, false);
  assert.equal(printFit({ width: 1000, height: 1032 }, square).defaultOn, false);
});

test("print rule: a landscape picture is judged on the piece turned", () => {
  const landscape = printFit({ width: 2400, height: 1600 }, MEDIUM);
  assert.equal(landscape.turned, true);
  assert.equal(landscape.defaultOn, true);
  assert.equal(printFit(ART, MEDIUM).turned, false);
  assert.equal(printFit({ width: 1000, height: 1000 }, SMALL).turned, false);
});

test("print rule: a size without stored dimensions, or a picture without pixels, cannot be judged or switched on", () => {
  for (const size of [{ ...SMALL, widthMm: null }, { ...SMALL, heightMm: 0 }, { ...SMALL, widthMm: Number.NaN }]) {
    const fit = printFit({ width: 4000, height: 4000 }, size);
    assert.equal(fit.known, false);
    assert.equal(fit.defaultOn, false);
    assert.match(fitSentence(fit), /no stored dimensions, so it cannot be judged or switched on\.$/);
    // Not even by the administrator's own choice.
    assert.equal(judgeSizes({ width: 4000, height: 4000 }, [size], { wanted: [{ variantId: size.variantId, mode: "fill" }] })[0]!.on, false);
  }
  assert.equal(printFit({ width: 0, height: 100 }, SMALL).known, false);
  assert.equal(printFit({ width: -5, height: 100 }, SMALL).known, false);
});

test("judging: the default, the administrator's choice per size, and what the shop then says", () => {
  const byDefault = judgeSizes(ART, SIZES);
  assert.deepEqual(offeredVariantIds(byDefault), [MEDIUM.variantId]);
  assert.ok(byDefault.every((size) => size.mode === "fit"));
  assert.equal(byDefault[1]!.trimmed || byDefault[1]!.margin, false, "the shape matches: nothing to say");

  const chosen = judgeSizes(ART, SIZES, {
    wanted: [
      { variantId: SMALL.variantId }, // no choice sent: the whole artwork, nothing trimmed
      { variantId: LARGE.variantId, mode: "fill" },
      { variantId: MEDIUM.variantId, mode: "fill" },
      { variantId: "v-unknown", mode: "fill" },
      { variantId: 7 },
    ],
  });
  assert.deepEqual(offeredVariantIds(chosen), [SMALL.variantId, MEDIUM.variantId, LARGE.variantId]);
  const [small, medium, large, xl] = chosen as [typeof chosen[0], typeof chosen[0], typeof chosen[0], typeof chosen[0]];
  assert.deepEqual([small.mode, small.margin, small.trimmed], ["fit", true, false]);
  assert.equal(small.ppi, small.ppiFit);
  assert.deepEqual([large.mode, large.margin, large.trimmed], ["fill", false, true]);
  assert.equal(large.ppi, large.ppiFill);
  // A size whose shape matches is never called trimmed, whichever way it was sent.
  assert.deepEqual([medium.trimmed, medium.margin], [false, false]);
  assert.equal(xl.on, false);
  assert.deepEqual(chooseNone(), []);
  function chooseNone() {
    return offeredVariantIds(judgeSizes(ART, SIZES, { wanted: [] }));
  }
  // Few pixels: only by his own choice, and marked.
  const soft = judgeSizes({ width: 400, height: 600 }, SIZES, { wanted: [{ variantId: MEDIUM.variantId }] });
  assert.equal(soft[1]!.on, true);
  assert.equal(soft[1]!.lowResolution, true);
  assert.equal(judgeSizes({ width: 400, height: 600 }, SIZES)[1]!.on, false);
});

test("checking again: a size keeps its state while its dimensions are as judged; a changed or new size starts from the default", () => {
  const stored = toChoices(
    judgeSizes(ART, SIZES, { wanted: [{ variantId: SMALL.variantId, mode: "fill" }, { variantId: MEDIUM.variantId }] })
  );
  assert.equal(judgementIsStale(stored, SIZES), false);
  const same = judgeSizes(ART, SIZES, { previous: stored });
  assert.deepEqual(toChoices(same), stored);
  // Small becomes 6 x 6 in: its earlier judgement no longer holds, so it is off again.
  const resized = SIZES.map((size) => (size.variantId === SMALL.variantId ? { ...size, widthMm: 152, heightMm: 152 } : size));
  assert.equal(judgementIsStale(stored, resized), true);
  const after = judgeSizes(ART, resized, { previous: stored });
  assert.deepEqual([after[0]!.on, after[0]!.mode], [false, "fit"]);
  assert.equal(after[1]!.on, true);
  // The product changed: none of the new sizes was ever judged.
  const other: SizeToJudge[] = [{ variantId: "v-other", name: "Square", widthMm: 150, heightMm: 150 }, { variantId: "v-other-2", name: "Tall", widthMm: 100, heightMm: 150 }];
  assert.equal(judgementIsStale(stored, other), true);
  assert.deepEqual(offeredVariantIds(judgeSizes(ART, other, { previous: stored })), ["v-other-2"]);
  // A size removed or added is stale too.
  assert.equal(judgementIsStale(stored, SIZES.slice(1)), true);
  assert.equal(judgementIsStale(stored.slice(1), SIZES), true);
});

test("stored choices are read back strictly, and the shop's notes come only from sizes that are on", () => {
  assert.deepEqual(readChoices(null), []);
  assert.deepEqual(readChoices("[]"), []);
  assert.deepEqual(
    readChoices([
      { variantId: "a", widthMm: 102, heightMm: 152, on: true, mode: "fill" },
      { variantId: "a", on: true }, // a repeat is dropped
      { variantId: "b", widthMm: -1, heightMm: "x", on: "yes", mode: "stretch" },
      { variantId: 5, on: true },
      null,
      "x",
    ]),
    [
      { variantId: "a", widthMm: 102, heightMm: 152, on: true, mode: "fill" },
      { variantId: "b", widthMm: null, heightMm: null, on: false, mode: "fit" },
    ]
  );
  const choices: SizeChoice[] = [
    { variantId: "s", widthMm: 102, heightMm: 102, on: true, mode: "fill" },
    { variantId: "m", widthMm: 102, heightMm: 152, on: true, mode: "fill" },
    { variantId: "l", widthMm: 152, heightMm: 203, on: true, mode: "fit" },
    { variantId: "x", widthMm: 203, heightMm: 254, on: false, mode: "fill" },
  ];
  assert.deepEqual([...shopSizeNotes(ART, choices)], [["s", "trimmed"], ["l", "margin"]]);
  assert.equal(shopSizeNotes(null, choices).size, 0);
});

test("the administrator's sentences, the two choices, and the instruction that goes with the print file", () => {
  const sizes = judgeSizes(ART, SIZES, { wanted: [{ variantId: SMALL.variantId, mode: "fill" }, { variantId: MEDIUM.variantId }, { variantId: LARGE.variantId }] });
  const [small, medium, large] = sizes as [typeof sizes[0], typeof sizes[0], typeof sizes[0]];
  assert.match(fitSentence(medium), /^Medium: the shape matches\. \d+ pixels per inch\.$/);
  assert.match(
    fitSentence(small),
    /^Small: the shape differs\. Fit whole artwork: 597 pixels per inch, with a margin around it\. Fill and trim: about 33% cut from the top and bottom, 398 pixels per inch\.$/
  );
  assert.match(fitSentence(judgeSizes({ width: 400, height: 600 }, SIZES)[1]!), /Too few pixels \(under 150 per inch\)\.$/);
  assert.equal(FIT_CHOICE_LABEL, "Fit whole artwork (clear margin around it)");
  assert.equal(fillChoiceLabel(small), "Fill and trim (about 33% cut from the top and bottom)");
  assert.equal(fillChoiceLabel(printFit({ width: 3000, height: 1000 }, SMALL)), "Fill and trim (about 67% cut from the sides)");
  assert.equal(printInstruction(medium), "Medium: fill the piece with the artwork; the shape matches.");
  assert.equal(printInstruction(small), "Small: fill the piece and trim about 33% from the top and bottom.");
  assert.equal(printInstruction(large), "Large: fit the whole artwork inside the piece, centred, with an even margin. Trim nothing.");
  assert.match(printInstruction(judgeSizes({ width: 2400, height: 1600 }, SIZES)[1]!), /Turn the piece the other way round/);
  const note = printInstructionNote("Lotus pond", ART, sizes);
  assert.deepEqual(note.split("\n"), [
    "Lotus pond",
    "Print file: 1600 x 2400 pixels. The file is the whole artwork and is never cropped.",
    printInstruction(small),
    printInstruction(medium),
    printInstruction(large),
  ]);
  assert.match(printInstructionNote("t", ART, judgeSizes(ART, SIZES, { wanted: [] })), /No size is switched on\.$/);
  for (const size of sizes) assert.equal(/[—–]|\d\.\d/.test(fitSentence(size) + printInstruction(size)), false);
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

test("only an uploaded design is limited to its sizes; with no record it has none and is not shown", () => {
  assert.equal(ARTWORK_IMAGE_KIND, "ARTWORK");
  assert.equal(sizeIsOffered("CONCEPT_RENDER", null, "v1"), true);
  assert.equal(sizeIsOffered("PRODUCT_PHOTO", [], "v1"), true);
  assert.equal(sizeIsOffered("ARTWORK", null, "v1"), false);
  assert.equal(sizeIsOffered("ARTWORK", [], "v1"), false);
  assert.equal(sizeIsOffered("ARTWORK", ["v2"], "v1"), false);
  assert.equal(sizeIsOffered("ARTWORK", ["v2", "v1"], "v1"), true);
  // A published uploaded design with nothing to buy is treated as not published.
  assert.equal(uploadedDesignIsShown("ARTWORK", 0), false);
  assert.equal(uploadedDesignIsShown("ARTWORK", 1), true);
  assert.equal(uploadedDesignIsShown("CONCEPT_RENDER", 0), true, "a sample priced by quotation is still shown");
});

test("checkout's decision: by kind and by record, and a failed read stops only a cart with an uploaded design", () => {
  const kinds = new Map([["d-art", "ARTWORK"], ["d-bare", "ARTWORK"], ["d-sample", "CONCEPT_RENDER"]]);
  const records = new Map<string, readonly string[]>([["d-art", ["v-m"]]]);
  const line = (designId: string | null, variantId: string | null = "v-m") => ({ designId, variantId });
  assert.equal(checkoutSizeDecision([line("d-art")], kinds, records), null);
  assert.equal(checkoutSizeDecision([line("d-art", "v-s")], kinds, records), "size");
  assert.equal(checkoutSizeDecision([line("d-art", null)], kinds, records), "size");
  // UD-L1: kind ARTWORK with no record sells in no size.
  assert.equal(checkoutSizeDecision([line("d-bare")], kinds, records), "size");
  assert.equal(checkoutSizeDecision([line("d-sample", "v-xl"), line(null), line("d-unknown")], kinds, records), null);
  assert.equal(checkoutSizeDecision([line("d-sample"), line("d-art", "v-xl")], kinds, records), "size");
  assert.equal(checkoutSizeDecision([], kinds, records), null);
  // A record limits its design even when the kinds could not be read.
  assert.equal(checkoutSizeDecision([line("d-art", "v-s")], null, records), "size");
  assert.equal(checkoutSizeDecision([line("d-sample")], null, records), null);
  // UD-L2: the records cannot be read.
  assert.equal(checkoutSizeDecision([line("d-sample")], kinds, "failed"), null, "a cart of samples goes ahead");
  assert.equal(checkoutSizeDecision([line("d-sample"), line("d-art")], kinds, "failed"), "retry");
  assert.equal(checkoutSizeDecision([line("d-sample")], null, "failed"), "retry", "nothing is known: not sold on a guess");
  // The table is not there (migration 0017): only a design that says it is ARTWORK is refused.
  assert.equal(checkoutSizeDecision([line("d-sample")], kinds, "missing"), null);
  assert.equal(checkoutSizeDecision([line("d-art")], kinds, "missing"), "size");
  assert.equal(checkoutSizeDecision([line("d-art")], new Map(), "missing"), null);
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

interface Design extends UploadedDesignFacts {
  productId: string;
}
interface World {
  ready: boolean;
  stored: string[];
  removed: string[];
  images: Map<string, { saveKey: string; designId: string | null; path: string }>;
  discarded: string[];
  designs: Map<string, Design>;
  records: Map<string, UploadRecord & { rightsBy: string }>;
  rights: { imageId: string; designId: string | null; adminId: string; rightsText: string }[];
  history: string[];
  originals: Map<string, PixelSize>;
  calls: string[];
  fail: Partial<Record<"createDesign" | "createRecord" | "recordRights" | "storeImage" | "recordImage" | "product" | "switchImage" | "saveSizes", boolean>>;
  category: { id: string; active: boolean; divisionActive?: boolean } | null;
  sizes: SizeToJudge[];
}

function world(): World {
  return {
    ready: true,
    stored: [],
    removed: [],
    images: new Map(),
    discarded: [],
    designs: new Map(),
    records: new Map(),
    rights: [],
    history: [],
    originals: new Map(),
    calls: [],
    fail: {},
    category: { id: "cat-1", active: true, divisionActive: true },
    sizes: SIZES,
  };
}

const imageIds = [IMAGE_ID, IMAGE_2, "55555555-5555-4555-8555-555555555552", "55555555-5555-4555-8555-555555555553"];
const pathOf = (id: string) => `/catalog-image/${id}-${"a".repeat(12)}-1000x1500.png`;

function depsOf(w: World): UploadDesignDeps & CompleteDeps {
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
      const id = imageIds[w.images.size + w.discarded.length]!;
      w.images.set(id, { saveKey, designId: null, path: pathOf(id) });
      return { id };
    },
    async attachImage(imageId, designId) {
      w.images.get(imageId)!.designId = designId;
    },
    async discardImage(imageId) {
      w.discarded.push(imageId);
      w.images.delete(imageId);
    },
    async recordRights(input) {
      w.calls.push("recordRights");
      if (w.fail.recordRights) throw new Error("db");
      w.rights.push(input);
    },
    async createDesign(input) {
      w.calls.push("createDesign");
      if (w.fail.createDesign) return { ok: false, message: "A design with this title already exists." };
      w.designs.set(DESIGN_ID, {
        id: DESIGN_ID,
        slug: "lotus-pond",
        title: input.title,
        imageKind: ARTWORK_IMAGE_KIND,
        published: false,
        images: [input.images],
        productId: input.productId,
      });
      return { ok: true, designId: DESIGN_ID, slug: "lotus-pond" };
    },
    async findUploadedDesign(designId) {
      return w.designs.get(designId) ?? null;
    },
    async createRecord(input) {
      w.calls.push("createRecord");
      if (w.fail.createRecord) throw new Error("db");
      w.records.set(input.designId, { imageId: input.imageId, source: null, choices: [], rightsBy: input.adminId });
    },
    findRecord: async (designId) => w.records.get(designId) ?? null,
    printOriginalSize: async (imageId) => w.originals.get(imageId) ?? null,
    sizesOfDesign: async () => w.sizes,
    async saveSizes(input) {
      w.calls.push("saveSizes");
      if (w.fail.saveSizes) throw new Error("db");
      const record = w.records.get(input.designId)!;
      w.records.set(input.designId, { ...record, source: input.source, choices: input.choices });
      w.history.push(`SIZES:${input.reason}:${input.offered.length}`);
    },
    rightsRecorded: async (designId, imageId) => w.rights.some((row) => row.designId === designId && row.imageId === imageId),
    imagePath: async (imageId) => w.images.get(imageId)?.path ?? null,
    async switchImage(input) {
      w.calls.push("switchImage");
      if (w.fail.switchImage) throw new Error("db");
      const design = w.designs.get(input.designId)!;
      design.images = [input.imagePath, ...design.images.slice(1)];
      w.records.set(input.designId, { imageId: input.imageId, source: input.source, choices: input.choices, rightsBy: input.adminId });
      w.history.push(`REPLACED:${input.imageId}`);
    },
  };
}

const BYTES = new Uint8Array([1, 2, 3]);
const REPLACE = { designId: DESIGN_ID, saveKey: "66666666-6666-4666-8666-666666666666", rightsConfirmed: true };

/** A saved, judged design: the state after the upload form has finished. */
async function saved(w: World, source: PixelSize = ART) {
  const result = await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN);
  assert.ok(result.ok);
  w.images.get(result.imageId)!.path = result.imagePath;
  w.originals.set(result.imageId, source);
  const judged = await completeUploadedDesign(depsOf(w), DESIGN_ID, result.imageId, ADMIN);
  assert.ok(judged.ok);
  return result;
}

test("save: a hidden design of kind ARTWORK is created; the rights tick is its own row, written before the design", async () => {
  const w = world();
  const result = await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN);
  assert.ok(result.ok);
  assert.equal(result.designId, DESIGN_ID);
  assert.equal(result.imageId, IMAGE_ID);
  assert.equal(result.pending, false);
  assert.equal(result.title, "Lotus pond");
  const design = w.designs.get(DESIGN_ID)!;
  assert.equal(design.imageKind, "ARTWORK");
  assert.equal(design.published, false);
  assert.equal(design.productId, PRODUCT_ID);
  assert.deepEqual(design.images, [result.imagePath]);
  assert.ok(result.imagePath.includes(IMAGE_ID));
  assert.deepEqual(w.rights, [{ imageId: IMAGE_ID, designId: null, adminId: ADMIN, rightsText: UPLOAD_RIGHTS_SENTENCE }]);
  assert.ok(w.calls.indexOf("recordRights") < w.calls.indexOf("createDesign"));
  // Every size is off until the print file has been judged.
  assert.deepEqual(w.records.get(DESIGN_ID), { imageId: IMAGE_ID, source: null, choices: [], rightsBy: ADMIN });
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
  const w = world();
  assert.equal((await saveUploadedDesign(depsOf(w), DETAILS, new Uint8Array(0), ADMIN)).ok, false);
  assert.equal((await saveUploadedDesign(depsOf(w), DETAILS, new Uint8Array(4 * 1024 * 1024 + 1), ADMIN)).ok, false);
  assert.equal(w.calls.includes("storeImage"), false);
});

test("save: when the rights tick cannot be recorded the save fails and nothing is left (UD-L6)", async () => {
  for (const details of [DETAILS, REPLACE]) {
    const w = world();
    if (details === REPLACE) await saved(w);
    const before = { designs: w.designs.size, rights: w.rights.length, cover: w.designs.get(DESIGN_ID)?.images[0] };
    w.fail.recordRights = true;
    w.calls.length = 0;
    const result = await saveUploadedDesign(depsOf(w), details, BYTES, ADMIN);
    assert.ok(!result.ok && result.status === 503);
    assert.match(!result.ok ? result.message : "", /confirmation of your rights could not be recorded, so nothing was saved/);
    assert.equal(w.calls.includes("createDesign"), false);
    assert.equal(w.designs.size, before.designs);
    assert.equal(w.rights.length, before.rights);
    assert.equal(w.designs.get(DESIGN_ID)?.images[0], before.cover);
    assert.equal(w.discarded.length, 1);
    assert.equal(w.removed.length, 1);
  }
});

test("save: a failure after the picture was stored leaves no picture behind", async () => {
  for (const step of ["createDesign", "createRecord"] as const) {
    const w = world();
    w.fail[step] = true;
    const result = await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN);
    assert.equal(result.ok, false, step);
    assert.deepEqual(w.removed, w.stored, step);
    assert.deepEqual(w.discarded, [IMAGE_ID], step);
    assert.equal(w.records.size, 0, step);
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
  const racing = world();
  racing.fail.recordImage = true;
  const lost = await saveUploadedDesign(depsOf(racing), DETAILS, BYTES, ADMIN);
  assert.ok(!lost.ok && lost.status === 409);
  assert.deepEqual(racing.removed, racing.stored);
});

// ───────────────────────────────────────────────────────────────── after the print file

test("a new design: judged against the stored print file; only sizes whose shape matches are switched on", async () => {
  const w = world();
  const result = await saveUploadedDesign(depsOf(w), DETAILS, BYTES, ADMIN);
  assert.ok(result.ok);
  // No print file yet: nothing is switched on.
  const early = await completeUploadedDesign(depsOf(w), DESIGN_ID, IMAGE_ID, ADMIN);
  assert.ok(!early.ok && early.status === 409 && early.message === NO_PRINT_FILE_MESSAGE);
  w.originals.set(IMAGE_ID, ART);
  const judged = await completeUploadedDesign(depsOf(w), DESIGN_ID, IMAGE_ID, ADMIN);
  assert.ok(judged.ok);
  assert.equal(judged.replaced, false);
  assert.deepEqual(judged.offered, [MEDIUM.variantId]);
  assert.deepEqual(w.records.get(DESIGN_ID)!.source, ART);
  assert.deepEqual(offeredVariantIds(w.records.get(DESIGN_ID)!.choices), [MEDIUM.variantId]);
  assert.deepEqual(w.history, ["SIZES:judged:1"]);
  assert.equal(w.calls.includes("switchImage"), false);
});

test("replace image (UD-M1): the design keeps showing and selling the earlier image until the one switching step", async () => {
  const w = world();
  const first = await saved(w);
  const design = w.designs.get(DESIGN_ID)!;
  design.published = true;
  design.images.push("/keepsakes/second.webp");
  const before = JSON.stringify([design.images, w.records.get(DESIGN_ID)]);
  w.calls.length = 0;

  // Step 1: the new picture is stored and the tick recorded. The design is not touched.
  const pending = await saveUploadedDesign(depsOf(w), REPLACE, BYTES, "admin-2");
  assert.ok(pending.ok);
  assert.equal(pending.pending, true);
  assert.equal(pending.imageId, IMAGE_2);
  assert.equal(pending.slug, "lotus-pond");
  assert.equal(JSON.stringify([design.images, w.records.get(DESIGN_ID)]), before);
  assert.equal(w.images.get(IMAGE_2)!.designId, null, "unlisted: the clean-up removes it if the replacement is abandoned");
  assert.equal(w.calls.includes("createDesign") || w.calls.includes("createRecord") || w.calls.includes("switchImage"), false);
  // The tick is asked again and kept as a new row; the first row is still there (UD-L6).
  assert.deepEqual(w.rights, [
    { imageId: IMAGE_ID, designId: null, adminId: ADMIN, rightsText: UPLOAD_RIGHTS_SENTENCE },
    { imageId: IMAGE_2, designId: DESIGN_ID, adminId: "admin-2", rightsText: UPLOAD_RIGHTS_SENTENCE },
  ]);

  // Step 2 never happens, or happens before the print file is in: nothing changes.
  const early = await completeUploadedDesign(depsOf(w), DESIGN_ID, IMAGE_2, "admin-2");
  assert.ok(!early.ok && early.status === 409);
  assert.match(!early.ok ? early.message : "", /Nothing was changed: the design keeps its earlier image/);
  assert.equal(JSON.stringify([design.images, w.records.get(DESIGN_ID)]), before);

  // A new picture that would leave a published design with no size: refused, nothing changes.
  w.originals.set(IMAGE_2, { width: 3000, height: 1000 });
  const none = await completeUploadedDesign(depsOf(w), DESIGN_ID, IMAGE_2, "admin-2");
  assert.ok(!none.ok && none.status === 409 && none.message === REPLACE_NEEDS_SIZE_MESSAGE);
  assert.equal(JSON.stringify([design.images, w.records.get(DESIGN_ID)]), before);
  assert.equal(w.calls.includes("switchImage"), false);

  // The switching step fails: still nothing has changed (it is one write).
  w.originals.set(IMAGE_2, { width: 2000, height: 2000 });
  w.fail.switchImage = true;
  await assert.rejects(completeUploadedDesign(depsOf(w), DESIGN_ID, IMAGE_2, "admin-2"));
  assert.equal(JSON.stringify([design.images, w.records.get(DESIGN_ID)]), before);
  w.fail.switchImage = false;

  // The print file is in and judged: one step switches cover, record and judgement.
  const done = await completeUploadedDesign(depsOf(w), DESIGN_ID, IMAGE_2, "admin-2");
  assert.ok(done.ok);
  assert.equal(done.replaced, true);
  assert.deepEqual(done.offered, [SMALL.variantId], "judged afresh for the new, square picture");
  assert.deepEqual(design.images, [pathOf(IMAGE_2), "/keepsakes/second.webp"]);
  assert.notEqual(design.images[0], first.imagePath);
  assert.deepEqual(w.records.get(DESIGN_ID), {
    imageId: IMAGE_2,
    source: { width: 2000, height: 2000 },
    choices: toChoices(judgeSizes({ width: 2000, height: 2000 }, SIZES)),
    rightsBy: "admin-2",
  });
  assert.equal(w.images.get(IMAGE_2)!.designId, DESIGN_ID);
  assert.deepEqual(w.history, ["SIZES:judged:1", `REPLACED:${IMAGE_2}`]);
});

test("replace image: only an uploaded design, only a picture uploaded for it with the tick", async () => {
  const w = world();
  await saved(w);
  assert.equal((await saveUploadedDesign(depsOf(w), { ...REPLACE, rightsConfirmed: false }, BYTES, ADMIN)).ok, false);
  const other = "77777777-7777-4777-8777-777777777777";
  w.designs.set(other, { ...w.designs.get(DESIGN_ID)!, id: other, imageKind: "CONCEPT_RENDER" });
  const stored = w.stored.length;
  for (const designId of [other, "88888888-8888-4888-8888-888888888888"]) {
    const refused = await saveUploadedDesign(depsOf(w), { ...REPLACE, designId, saveKey: "99999999-9999-4999-8999-999999999999" }, BYTES, ADMIN);
    assert.ok(!refused.ok && refused.status === 404);
  }
  assert.equal(w.stored.length, stored);
  // Any other stored picture cannot be switched in: there is no tick for it on this design.
  w.images.set(IMAGE_2, { saveKey: "k", designId: null, path: pathOf(IMAGE_2) });
  w.originals.set(IMAGE_2, ART);
  for (const imageId of [IMAGE_2, "nope", null, "88888888-8888-4888-8888-888888888888"]) {
    const refused = await completeUploadedDesign(depsOf(w), DESIGN_ID, imageId, ADMIN);
    assert.ok(!refused.ok && refused.status === 404 && refused.message === REPLACE_NOT_STARTED_MESSAGE, String(imageId));
  }
  assert.equal(w.calls.includes("switchImage"), false);
  // A picture that was removed meanwhile cannot be switched in either.
  w.rights.push({ imageId: IMAGE_2, designId: DESIGN_ID, adminId: ADMIN, rightsText: UPLOAD_RIGHTS_SENTENCE });
  w.images.delete(IMAGE_2);
  assert.equal((await completeUploadedDesign(depsOf(w), DESIGN_ID, IMAGE_2, ADMIN)).ok, false);
  for (const designId of ["x", null, other]) assert.equal((await completeUploadedDesign(depsOf(w), designId, IMAGE_ID, ADMIN)).ok, false);
});

// ───────────────────────────────────────────────────────────────── the sizes afterwards

test("sizes: the administrator switches a size on and chooses how the artwork sits on it", async () => {
  const w = world();
  await saved(w);
  const result = await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN, [
    { variantId: MEDIUM.variantId, mode: "fit" },
    { variantId: SMALL.variantId, mode: "fill" },
    { variantId: LARGE.variantId },
    { variantId: "v-unknown", mode: "fill" },
  ]);
  assert.ok(result.ok);
  assert.deepEqual(result.offered, [SMALL.variantId, MEDIUM.variantId, LARGE.variantId]);
  assert.deepEqual(w.records.get(DESIGN_ID)!.choices.map((choice) => [choice.on, choice.mode]), [
    [true, "fill"],
    [true, "fit"],
    [true, "fit"],
    [false, "fit"],
  ]);
  assert.deepEqual(result.sizes.map((size) => [size.trimmed, size.margin]), [[true, false], [false, false], [false, true], [false, true]]);
  assert.equal(w.history.at(-1), "SIZES:chosen:3");
  // When the history row cannot be written, the action fails and says so (UD-L6).
  w.fail.saveSizes = true;
  await assert.rejects(setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN, [{ variantId: MEDIUM.variantId }]));
});

test("sizes (UD-M1): a published design keeps at least one size; unpublished it may have none", async () => {
  const w = world();
  await saved(w);
  const before = JSON.stringify(w.records.get(DESIGN_ID));
  w.designs.get(DESIGN_ID)!.published = true;
  for (const wanted of [[], [{ variantId: "v-unknown" }]]) {
    const refused = await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN, wanted);
    assert.ok(!refused.ok && refused.status === 409 && refused.message === PUBLISHED_NEEDS_SIZE_MESSAGE);
    assert.match(PUBLISHED_NEEDS_SIZE_MESSAGE, /Unpublish it first, or leave one size on\./);
    assert.equal(JSON.stringify(w.records.get(DESIGN_ID)), before);
  }
  w.designs.get(DESIGN_ID)!.published = false;
  const off = await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN, []);
  assert.ok(off.ok && off.offered.length === 0);
});

test("sizes (UD-L4): checking again after a size's dimensions changed keeps what still holds", async () => {
  const w = world();
  await saved(w);
  await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN, [{ variantId: SMALL.variantId, mode: "fill" }, { variantId: MEDIUM.variantId }]);
  // Medium becomes 5 x 5 in. A re-check (no choice sent) switches it off; Small keeps its state.
  w.sizes = SIZES.map((size) => (size.variantId === MEDIUM.variantId ? { ...size, widthMm: 127, heightMm: 127 } : size));
  w.designs.get(DESIGN_ID)!.published = true;
  const again = await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN);
  assert.ok(again.ok);
  assert.deepEqual(again.offered, [SMALL.variantId]);
  assert.equal(again.sizes[0]!.mode, "fill");
  assert.equal(w.history.at(-1), "SIZES:rechecked:1");
  // A re-check may leave a published design with no size (the shop then stops showing it).
  w.sizes = [{ variantId: "v-new", name: "Wide", widthMm: 300, heightMm: 100 }];
  const none = await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN);
  assert.ok(none.ok && none.offered.length === 0);
  assert.equal(uploadedDesignIsShown(ARTWORK_IMAGE_KIND, none.offered.length), false);
});

test("sizes: without a record, a print file, the table or an uploaded design, nothing is switched on (UD-L5)", async () => {
  const w = world();
  await saved(w);
  // The record names another picture than the design shows: not judged.
  w.records.set(DESIGN_ID, { ...w.records.get(DESIGN_ID)!, imageId: IMAGE_2 });
  const mismatch = await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN, [{ variantId: MEDIUM.variantId }]);
  assert.ok(!mismatch.ok && mismatch.status === 409 && mismatch.message === RECORD_MISMATCH_MESSAGE);
  w.records.delete(DESIGN_ID);
  const bare = await setUploadedDesignSizes(depsOf(w), DESIGN_ID, ADMIN);
  assert.ok(!bare.ok && bare.status === 409 && bare.message === NO_RECORD_MESSAGE);
  const again = world();
  await saved(again);
  again.originals.clear();
  const noFile = await setUploadedDesignSizes(depsOf(again), DESIGN_ID, ADMIN);
  assert.ok(!noFile.ok && noFile.status === 409 && noFile.message === NO_PRINT_FILE_MESSAGE);
  again.ready = false;
  const unmigrated = await setUploadedDesignSizes(depsOf(again), DESIGN_ID, ADMIN);
  assert.ok(!unmigrated.ok && unmigrated.status === 503 && unmigrated.message === UPLOAD_MIGRATION_TEXT);
  again.ready = true;
  again.designs.get(DESIGN_ID)!.imageKind = "CONCEPT_RENDER";
  assert.ok(!(await setUploadedDesignSizes(depsOf(again), DESIGN_ID, ADMIN)).ok);
  for (const id of ["x", null, 5, undefined]) assert.equal((await setUploadedDesignSizes(depsOf(again), id, ADMIN)).ok, false);
});

// ───────────────────────────────────────────────────────────────── the readers, run (UD-L9)

const row = (designId: string, offered: string[], sizes: unknown = [], source: PixelSize | null = ART): DesignUploadRow => ({
  designId,
  imageId: IMAGE_ID,
  rightsBy: ADMIN,
  rightsText: UPLOAD_RIGHTS_SENTENCE,
  rightsAt: new Date("2026-12-12T00:00:00Z"),
  offeredVariantIds: offered,
  sizes,
  sourceWidth: source?.width ?? null,
  sourceHeight: source?.height ?? null,
});

function standIn(rows: DesignUploadRow[], kinds: Record<string, string> = {}) {
  const calls: string[] = [];
  const db: UploadReadDb = {
    designUpload: {
      async findFirst() {
        calls.push("upload.findFirst");
        return rows[0] ? { designId: rows[0].designId } : null;
      },
      async findMany(args) {
        calls.push("upload.findMany");
        return rows.filter((entry) => args.where.designId.in.includes(entry.designId));
      },
    },
    design: {
      async findMany(args) {
        calls.push("design.findMany");
        return args.where.id.in.filter((id) => id in kinds).map((id) => ({ id, imageKind: kinds[id]! }));
      },
    },
  };
  return { db, calls };
}
const gone = () => Promise.reject(Object.assign(new Error("relation does not exist"), { code: "P2021" }));
const broken = () => Promise.reject(Object.assign(new Error("connection lost"), { code: "P1001" }));
const KINDS = { "d-art": "ARTWORK", "d-bare": "ARTWORK", "d-sample": "CONCEPT_RENDER" };
const ROWS = [
  row("d-art", ["v-m", "v-s"], [
    { variantId: "v-s", widthMm: 102, heightMm: 102, on: true, mode: "fill" },
    { variantId: "v-m", widthMm: 102, heightMm: 152, on: true, mode: "fit" },
    { variantId: "v-l", widthMm: 152, heightMm: 203, on: false, mode: "fill" },
  ]),
];

test("readers: the shop gets each uploaded design's sizes and what to say beside them", async () => {
  const lines: string[] = [];
  const { db } = standIn(ROWS, KINDS);
  const reads = uploadReads(() => db, (line) => lines.push(line));
  assert.equal(await reads.uploadsReady(), true);
  const shop = await reads.loadShopUploads(["d-art", "d-bare", "d-sample", null, undefined, ""]);
  assert.deepEqual([...shop.keys()], ["d-art"]);
  assert.deepEqual(shop.get("d-art")!.offered, ["v-m", "v-s"]);
  assert.deepEqual([...shop.get("d-art")!.notes], [["v-s", "trimmed"]]);
  assert.deepEqual([...(await reads.loadOfferedSizes(["d-art", "d-bare"]))], [["d-art", ["v-m", "v-s"]]]);
  // A stored judgement that says "on" for a size that is not offered gets no note.
  const odd = uploadReads(() => standIn([row("d", ["v-m"], [{ variantId: "v-s", widthMm: 102, heightMm: 102, on: true, mode: "fill" }])]).db);
  assert.equal((await odd.loadShopUploads(["d"])).get("d")!.notes.size, 0);
  // Malformed rows never throw.
  const messy = uploadReads(() => standIn([{ ...row("d", []), offeredVariantIds: null as unknown as string[], sizes: "x" }]).db);
  assert.deepEqual((await messy.loadShopUploads(["d"])).get("d"), { offered: [], notes: new Map() });
  assert.equal(lines.length, 0);
  const admin = await reads.loadUploadsForAdmin(["d-art"]);
  assert.ok(admin.ok);
  assert.deepEqual(admin.rows.get("d-art")!.source, ART);
  assert.equal(admin.rows.get("d-art")!.choices.length, 3);
});

test("readers, un-migrated or failing: never a throw, an uploaded design is then sold in no size, others are untouched", async () => {
  const lines: string[] = [];
  for (const [name, db] of [
    ["table missing", { designUpload: { findFirst: gone, findMany: gone }, design: { findMany: async () => [] } }],
    ["a client generated before the tables", {}],
    ["a read error", { designUpload: { findFirst: broken, findMany: broken }, design: { findMany: broken } }],
  ] as [string, unknown][]) {
    const reads = uploadReads(() => db as UploadReadDb, (line) => lines.push(line));
    assert.equal((await reads.loadShopUploads(["d-art"])).size, 0, name);
    assert.equal((await reads.loadOfferedSizes(["d-art"])).size, 0, name);
    // The cart: an uploaded design cannot be added; any other design is not even asked about.
    assert.equal(await reads.cartSizeRefusal({ id: "d-art", imageKind: "ARTWORK" }, "v-m"), SIZE_NOT_OFFERED_MESSAGE, name);
    assert.equal(await reads.cartSizeRefusal({ id: "d-sample", imageKind: "CONCEPT_RENDER" }, "v-m"), null, name);
    const admin = await reads.loadUploadsForAdmin(["d-art"]);
    assert.deepEqual(admin, { ok: false, missing: name !== "a read error" }, name);
  }
  const missing = uploadReads(() => ({ designUpload: { findFirst: gone, findMany: gone } }) as unknown as UploadReadDb, () => undefined);
  assert.equal(await missing.uploadsReady(), false);
  assert.equal(await uploadReads(() => ({}) as UploadReadDb, () => undefined).uploadsReady(), false);
  await assert.rejects(uploadReads(() => ({ designUpload: { findFirst: broken } }) as unknown as UploadReadDb).uploadsReady());
  assert.ok(lines.some((line) => /migration 0017/.test(line)));
  assert.ok(lines.some((line) => /could not be read \(P1001\)/.test(line)));
  assert.ok(lines.length <= 3, "one line a minute per reader, not one per page");
});

test("the cart guard, run: an uploaded design only in a switched-on size; no read at all for any other design", async () => {
  const { db, calls } = standIn(ROWS, KINDS);
  const reads = uploadReads(() => db);
  assert.equal(await reads.cartSizeRefusal({ id: "d-sample", imageKind: "CONCEPT_RENDER" }, "v-xl"), null);
  assert.equal(await reads.cartSizeRefusal({ id: "d-photo", imageKind: "PRODUCT_PHOTO" }, "v-xl"), null);
  assert.deepEqual(calls, []);
  assert.equal(await reads.cartSizeRefusal({ id: "d-art", imageKind: "ARTWORK" }, "v-m"), null);
  assert.equal(await reads.cartSizeRefusal({ id: "d-art", imageKind: "ARTWORK" }, "v-l"), SIZE_NOT_OFFERED_MESSAGE);
  assert.equal(await reads.cartSizeRefusal({ id: "d-bare", imageKind: "ARTWORK" }, "v-m"), SIZE_NOT_OFFERED_MESSAGE);
  assert.equal(cartErrorKey(SIZE_NOT_OFFERED_MESSAGE), "sizeNotOffered");
  assert.equal(cartErrorText(SIZE_NOT_OFFERED_MESSAGE, "vi"), vi.cartErrors.sizeNotOffered);
});

test("the checkout guard, run: sizes, kind without a record (UD-L1), and failed reads (UD-L2)", async () => {
  const line = (designId: string | null, variantId: string | null = "v-m") => ({ designId, variantId });
  const size = { status: 409, message: SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE };
  const retry = { status: 503, message: SIZE_CHECK_FAILED_MESSAGE };
  const reads = uploadReads(() => standIn(ROWS, KINDS).db, () => undefined);
  assert.equal(await reads.checkoutSizeRefusal([line("d-sample", "v-xl"), line(null), line("d-art")]), null);
  assert.equal(await reads.checkoutSizeRefusal([]), null);
  assert.deepEqual(await reads.checkoutSizeRefusal([line("d-sample"), line("d-art", "v-l")]), size);
  assert.deepEqual(await reads.checkoutSizeRefusal([line("d-bare")]), size, "ARTWORK with no record sells in no size");
  // No design lines: nothing is read.
  const quiet = standIn(ROWS, KINDS);
  assert.equal(await uploadReads(() => quiet.db).checkoutSizeRefusal([line(null), line(undefined as unknown as null)]), null);
  assert.deepEqual(quiet.calls, []);

  // Un-migrated: the table is missing. A cart of ordinary designs is paid for as before.
  const unmigrated = uploadReads(
    () => ({ designUpload: { findFirst: gone, findMany: gone }, design: standIn([], { "d-sample": "CONCEPT_RENDER" }).db.design }) as UploadReadDb,
    () => undefined
  );
  assert.equal(await unmigrated.checkoutSizeRefusal([line("d-sample")]), null);
  // The stand-in database of the checkout suites: a plain object without these calls.
  assert.equal(await uploadReads(() => ({}) as UploadReadDb, () => undefined).checkoutSizeRefusal([line("d-sample")]), null);
  assert.equal(
    await uploadReads(() => ({ design: { findMany: async () => [{ id: "d-sample" }] } }) as unknown as UploadReadDb, () => undefined).checkoutSizeRefusal([line("d-sample")]),
    null
  );
  // Un-migrated yet a design says it is ARTWORK: no record can exist, so no size.
  const strange = uploadReads(
    () => ({ designUpload: { findFirst: gone, findMany: gone }, design: standIn([], KINDS).db.design }) as UploadReadDb,
    () => undefined
  );
  assert.deepEqual(await strange.checkoutSizeRefusal([line("d-art")]), size);

  // A read error that is not "table missing": only a cart with an uploaded design waits.
  const failing = uploadReads(
    () => ({ designUpload: { findFirst: broken, findMany: broken }, design: standIn([], KINDS).db.design }) as UploadReadDb,
    () => undefined
  );
  assert.equal(await failing.checkoutSizeRefusal([line("d-sample"), line("d-unknown")]), null);
  assert.deepEqual(await failing.checkoutSizeRefusal([line("d-sample"), line("d-art")]), retry);
  // Neither read works: nothing is sold on a guess, and the sentence says to try again.
  const down = uploadReads(() => ({ designUpload: { findFirst: broken, findMany: broken }, design: { findMany: broken } }) as UploadReadDb, () => undefined);
  assert.deepEqual(await down.checkoutSizeRefusal([line("d-sample")]), retry);
  // The kinds cannot be read but the records can: the records still limit their designs.
  const noKinds = uploadReads(() => ({ designUpload: standIn(ROWS).db.designUpload, design: { findMany: broken } }) as UploadReadDb, () => undefined);
  assert.deepEqual(await noKinds.checkoutSizeRefusal([line("d-art", "v-l")]), size);
  assert.equal(await noKinds.checkoutSizeRefusal([line("d-art"), line("d-sample")]), null);

  // Both sentences have wording in both languages on the checkout page.
  assert.equal(en.checkout.refusals.sizeNotOffered, SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE);
  assert.equal(en.checkout.refusals.sizeCheckFailed, SIZE_CHECK_FAILED_MESSAGE);
  assert.equal(payRefusalText(409, SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE, "vi"), vi.checkout.refusals.sizeNotOffered);
  assert.equal(payRefusalText(503, SIZE_CHECK_FAILED_MESSAGE, "vi"), vi.checkout.refusals.sizeCheckFailed);
  assert.equal(payRefusalText(503, SIZE_CHECK_FAILED_MESSAGE, "en"), SIZE_CHECK_FAILED_MESSAGE);
  assert.notEqual(vi.checkout.refusals.sizeCheckFailed, vi.checkout.refusals.notOpen);
  assert.equal(/size|kích thước/i.test(SIZE_CHECK_FAILED_MESSAGE + vi.checkout.refusals.sizeCheckFailed), false);
});

// ───────────────────────────────────────────────────────────────── migration 0017

test("migration 0017 adds two tables and alters nothing; names match the schema and the hand-typed columns", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0016_design_help_upscale") + 1], "0017_uploaded_designs");
  // 0018 (the online payments switch) came after; tests/online-payments-switch.test.ts has it.
  assert.equal(migrations[migrations.indexOf("0017_uploaded_designs") + 1], "0018_online_payments_switch");
  assert.deepEqual(fs.readdirSync(path.join(ROOT, "prisma/migrations/0017_uploaded_designs")), ["migration.sql"]);
  const sql = read("prisma/migrations/0017_uploaded_designs/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["DesignUpload", "DesignUploadEvent"]);
  assert.equal(/ALTER TABLE|DROP |UPDATE |DELETE |INSERT |REFERENCES/.test(sql), false);
  const schema = read("prisma/schema.prisma");
  const reads = read("src/lib/catalog/uploadedDesignReads.ts");
  for (const [table, constant] of [["DesignUpload", "DESIGN_UPLOAD_COLUMNS"], ["DesignUploadEvent", "DESIGN_UPLOAD_EVENT_COLUMNS"]] as const) {
    const create = new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`).exec(sql);
    assert.ok(create, table);
    const columns = [...create[1]!.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]);
    const model = new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(model, table);
    const fields = [...model[1]!.replace(/^\s*\/\/\/.*$/gm, "").matchAll(/^\s+(\w+)\s+(\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(fields, columns, table);
    const typed = new RegExp(`export const ${constant} = \\[([\\s\\S]*?)\\] as const;`).exec(reads);
    assert.ok(typed, constant);
    assert.deepEqual([...typed[1]!.matchAll(/"(\w+)"/g)].map((m) => m[1]), columns, constant);
  }
  // The judgement per size, and a history whose rights rows can come before the design exists.
  assert.match(sql, /"sizes" JSONB NOT NULL DEFAULT '\[\]',/);
  assert.match(schema, /sizes\s+Json\s+@default\("\[\]"\)/);
  assert.match(sql, /"designId" TEXT,\n\s+"kind" TEXT NOT NULL,/);
  assert.match(sql, /CHECK \("kind" IN \('RIGHTS', 'REPLACED', 'SIZES'\)\)/);
  assert.match(sql, /CREATE INDEX "DesignUploadEvent_designId_createdAt_idx" ON "DesignUploadEvent"\("designId", "createdAt"\);/);
  assert.match(sql, /CREATE INDEX "DesignUploadEvent_imageId_idx" ON "DesignUploadEvent"\("imageId"\);/);
  assert.match(schema, /@@index\(\[designId, createdAt\]\)\n\s+@@index\(\[imageId\]\)/);
  // The kind of a design is a text column already there: the Design table gains nothing.
  assert.match(new RegExp("model Design \\{([\\s\\S]*?)\\n\\}").exec(schema)![1]!, /imageKind\s+String\s+@default\("CONCEPT_RENDER"\)/);
});

test("the history is only ever added to, and a rights row that cannot be written is not swallowed (UD-L6)", () => {
  const store = withoutComments(read("src/lib/catalog/uploadedDesignStore.ts"));
  const records = withoutComments(read("src/lib/catalog/uploadedDesignRecords.ts"));
  for (const source of [store, records]) {
    assert.equal(/designUploadEvent\s*\.\s*(update|upsert|delete)/.test(source), false);
    assert.equal(/designUploadEvent[\s\S]{0,400}?\.catch\(/.test(source), false);
  }
  const rights = store.slice(store.indexOf("async recordRights(input)"), store.indexOf("async createDesign(input)"));
  assert.match(rights, /await uploadDb\(\)\.designUploadEvent\.create\(/);
  assert.match(rights, /kind: "RIGHTS",/);
  assert.equal(/catch/.test(rights), false);
  // The replacement takes effect in one transaction: history row, record, cover (UD-M1, UD-L5).
  const swap = store.slice(store.indexOf("async switchImage(input)"), store.indexOf("attachImage: (imageId, designId)", store.indexOf("async switchImage(input)")));
  assert.match(swap, /await uploadDb\(\)\.\$transaction\(async \(tx\) => \{/);
  const order = ["tx.designUploadEvent.create(", "tx.designUpload.upsert(", "tx.design.update("].map((needle) => swap.indexOf(needle));
  assert.ok(order.every((at) => at > 0) && order[0]! < order[1]! && order[1]! < order[2]!, JSON.stringify(order));
  // The judgement and its history row likewise.
  const judgement = records.slice(records.indexOf("export async function saveJudgement"), records.indexOf("export type RejudgePlan"));
  assert.match(judgement, /\$transaction\(async \(tx\) => \{\s+await tx\.designUploadEvent\.create\([\s\S]*?await tx\.designUpload\.update\(/);
});

// ───────────────────────────────────────────────────────────────── route, actions, wiring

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
  const store = withoutComments(read("src/lib/catalog/uploadedDesignStore.ts"));
  assert.match(store, /imageKind: ARTWORK_IMAGE_KIND,\s+images: input\.images,\s+productIds: \[input\.productId\],\s+published: false,/);
  assert.match(store, /allowArtwork: true,/);
  assert.match(store, /await saveSampleDeps\.storeImage\(bytes\)/);
  assert.match(store, /if \(!row\) return null;\s+if \(row\.creator\.slug !== PLATFORM_CREATOR_SLUG && !\(await isManagedArtist\(row\.creatorId\)\)\) return null;/);
});

test("the actions check the administrator before anything else", () => {
  const actions = withoutComments(read("src/app/actions/uploaded-design.ts"));
  assert.match(actions, /^"use server";/);
  const names = ["completeUploadedDesignAction", "saveUploadedDesignSizesFormAction", "recheckUploadedDesignSizesFormAction", "setUploadedDesignPublishedFormAction"];
  for (const [index, name] of names.entries()) {
    const start = actions.indexOf(`export async function ${name}`);
    const end = index + 1 < names.length ? actions.indexOf(`export async function ${names[index + 1]}`) : actions.length;
    const body = actions.slice(start, end);
    const guard = body.indexOf("await requireAdmin()");
    const work = Math.min(...["completeUploadedDesign(", "setUploadedDesignSizes(", "setCatalogDesignPublished(", "formData"].map((needle) => body.indexOf(needle, body.indexOf("{"))).filter((at) => at > 0));
    assert.ok(start >= 0 && guard > 0 && guard < work, name);
  }
  assert.equal([...actions.matchAll(/export async function /g)].length, names.length);
  // The form sends, per ticked size, how the artwork sits; anything but "fill" is "fit".
  assert.match(actions, /mode: formData\.get\(`mode-\$\{variantId\}`\) === "fill" \? "fill" : "fit"/);
});

test("the catalog form cannot make, unmake or re-picture an uploaded design; publishing uses the judgement (UD-L4)", () => {
  const service = withoutComments(read("src/lib/catalog/saveCatalogDesign.ts"));
  assert.match(service, /const wasArtwork = existing\?\.imageKind === ARTWORK_IMAGE_KIND;/);
  assert.match(service, /if \(wasArtwork\) \{\s+kind = ARTWORK_IMAGE_KIND;\s+images = existing\.catalogImageUrls;\s+rejudge = await planUploadedRejudge\(existing\.id, productIds\.data\);\s+if \(published && \(!rejudge\.ok \|\| rejudge\.onCount === 0\)\) \{\s+return refuse\(/);
  assert.match(service, /\} else if \(kind === ARTWORK_IMAGE_KIND && !\(input\.allowArtwork === true && !existing\)\) \{\s+return refuse\(/);
  assert.match(service, /imageKind: kind,/);
  assert.match(service, /if \(rejudge\?\.ok && rejudge\.changed\) \{\s+await rejudge\.save\(/);
  const admin = read("src/app/actions/keepsake-admin.ts");
  assert.equal(/allowArtwork/.test(admin), false);
  assert.equal(/allowArtwork/.test(read("src/lib/studio/sample/save-sample.ts")), false);
  // Saving a size (its dimensions, or on and off) checks the uploaded designs of its product again.
  const variant = withoutComments(admin).slice(admin.indexOf("export async function updateVariantFormAction"));
  assert.match(variant, /await saveVariantDimensions\(variant\.id, size\.dimensions\);[\s\S]*?const rechecked = await rejudgeUploadedDesignsOfProduct\(variant\.productId, admin\.id\);/);
  const records = withoutComments(read("src/lib/catalog/uploadedDesignRecords.ts"));
  const plan = records.slice(records.indexOf("export async function planUploadedRejudge"), records.indexOf("export async function rejudgeUploadedDesignsOfProduct"));
  assert.match(plan, /judgeSizes\(source, await sizesOfProducts\(productIds\), \{ previous: record\.choices \}\)/);
  assert.match(plan, /onCount: offered\.length,/);
});

test("the cart and checkout are wired to the readers that the tests above run", () => {
  const source = withoutComments(read("src/app/actions/cart.ts"));
  const buyNow = source.slice(source.indexOf("export async function addCatalogItemToCartAction"), source.indexOf("export async function addToCartAction"));
  const guard = buyNow.indexOf("const sizeRefusal = await cartSizeRefusal(design, variant.id);");
  assert.ok(guard > 0 && guard < buyNow.indexOf("const unitQuote = calculateItemQuote("));
  assert.match(buyNow, /if \(sizeRefusal\) return \{ success: false, error: say\(sizeRefusal\) \};/);
  const records = withoutComments(read("src/lib/catalog/uploadedDesignRecords.ts"));
  assert.match(records, /const reads = uploadReads\(uploadDb\);/);
  assert.match(records, /export const cartSizeRefusal = reads\.cartSizeRefusal;/);
  assert.match(records, /export const checkoutSizeRefusal = reads\.checkoutSizeRefusal;/);

  const service = withoutComments(read("src/lib/services/CheckoutService.ts"));
  assert.match(service, /export async function assertUploadedDesignSizesOffered\([\s\S]*?const refusal = await checkoutSizeRefusal\(lines\);\s+if \(refusal\) throw new CheckoutHttpError\(refusal\.status, refusal\.message\);/);
  const calls = [...service.matchAll(/await assertUploadedDesignSizesOffered\(/g)].map((m) => m.index!);
  assert.equal(calls.length, 2);
  const cart = service.indexOf("await assertNoPersonalizedTemplateDesigns(cart.items.map((item) => item.designId));");
  assert.ok(cart > 0 && calls[0]! > cart && calls[0]! < service.indexOf("const reusable = await tryFindReusableCartOrder("));
  assert.match(service, /cart\.items\.map\(\(item\) => \(\{ designId: item\.designId, variantId: item\.catalogVariant\?\.id \}\)\)/);
  const direct = service.indexOf("await assertNoPersonalizedTemplateDesigns([resolvedSession.designId]);");
  assert.ok(direct > 0 && calls[1]! > direct && calls[1]! - direct < 200);
  const body = service.slice(service.indexOf("export async function assertUploadedDesignSizesOffered"), service.indexOf("export function assertStripeConfigured"));
  assert.equal(/prisma\.|totalMinor|ledger|stripe/i.test(body), false);
});

test("a Personalized template is refused on an uploaded design (founder question 5)", async () => {
  const reached: string[] = [];
  const store = new Proxy({} as TemplateStore, {
    get(_target, name: string) {
      if (name === "findDesign") {
        return async (id: string) => ({ id, slug: "lotus-pond", title: "Lotus pond", published: true, division: "living", imageUrl: "/x", imageKind: id === DESIGN_ID ? "ARTWORK" : "CONCEPT_RENDER" });
      }
      return async () => {
        reached.push(name);
        return null;
      };
    },
  });
  const save = await saveTemplate({ store }, DESIGN_ID, { sides: "single", notes: "", variantIds: [] } as never);
  assert.deepEqual(save, { ok: false, message: NO_TEMPLATE_ON_UPLOADED_DESIGN });
  assert.deepEqual(await activateTemplate({ store }, DESIGN_ID), { ok: false, message: NO_TEMPLATE_ON_UPLOADED_DESIGN });
  assert.deepEqual(reached, [], "refused before anything else is read or written");
  // Any other design goes on to the usual rules.
  const other = await activateTemplate({ store }, PRODUCT_ID);
  assert.ok(!other.ok && other.message !== NO_TEMPLATE_ON_UPLOADED_DESIGN);
  assert.match(NO_TEMPLATE_ON_UPLOADED_DESIGN, /cannot have a Personalized template/);
});

// ───────────────────────────────────────────────────────────────── what the customer sees

test("the shop's sentences for an uploaded design, in both languages", () => {
  assert.equal(en.card.artwork, "Artwork");
  assert.equal(vi.card.artwork, "Hình thiết kế");
  // No material and no process stated as fact (UD-M2).
  assert.equal(en.design.artworkNote, "This is the artwork on your piece. Made to order.");
  assert.equal(vi.design.artworkNote, "Đây là hình thiết kế trên sản phẩm của bạn. Làm theo đơn đặt hàng.");
  assert.equal(/print|được in|resin|acrylic/i.test(en.design.artworkNote + vi.design.artworkNote), false);
  assert.equal(en.purchase.sizeTrimmed, "Edges are trimmed to fit this size.");
  assert.equal(en.purchase.sizeMargin, "The whole artwork, with a margin around it.");
  assert.equal(
    en.purchase.noteArtworkTrimmed,
    "Buy Now ships this artwork. Choose a size to see how it fits. Custom Design adds your own photos, names and wording, with a proof for your approval before production."
  );
  // The existing sentence is byte for byte what it was; the new one differs only in its opening.
  assert.equal(
    en.purchase.note,
    "Buy Now ships this artwork exactly as shown. Custom Design adds your own photos, names and wording, with a proof for your approval before production."
  );
  assert.equal(en.purchase.noteArtworkTrimmed.split(". ").slice(2).join(". "), en.purchase.note.split(". ").slice(1).join(". "));
  assert.equal(vi.purchase.noteArtworkTrimmed.split(". ").slice(2).join(". "), vi.purchase.note.split(". ").slice(1).join(". "));
  assert.equal(/đúng mẫu như hình/.test(vi.purchase.noteArtworkTrimmed), false);
  for (const key of ["sizeTrimmed", "sizeMargin", "noteArtworkTrimmed"] as const) assert.notEqual(vi.purchase[key], en.purchase[key]);
  assert.equal(en.card.conceptRender, "Sample design");
});

test("the shop: label and note, the line beside a size, and an uploaded design with nothing to buy is not shown (UD-M1)", () => {
  const badge = withoutComments(read("src/components/catalog/ConceptRenderBadge.tsx"));
  assert.match(badge, /if \(imageKind === "PRODUCT_PHOTO"\) return null;/);
  assert.match(badge, /\{imageKind === "ARTWORK" \? card\.artwork : card\.conceptRender\}/);
  const page = withoutComments(read("src/app/shop/design/[slug]/page.tsx"));
  assert.match(page, /\{design\.imageKind === "ARTWORK" && \(\s+<p[^>]*>\s+\{d\.artworkNote\}/);
  assert.match(page, /\{design\.imageKind === "CONCEPT_RENDER" && \(/);
  const panel = withoutComments(read("src/components/catalog/DesignPurchasePanel.tsx"));
  assert.match(panel, /\{option\.fitNote && \(\s+<span[^>]*>\s+\{option\.fitNote === "trimmed" \? p\.sizeTrimmed : p\.sizeMargin\}/);
  assert.match(panel, /\{product\.sizes\.some\(\(option\) => option\.fitNote === "trimmed"\) \? p\.noteArtworkTrimmed : p\.note\}/);
  const catalog = withoutComments(read("src/lib/catalog/keepsakeCatalog.ts"));
  assert.match(catalog, /if \(value === ARTWORK_IMAGE_KIND\) return "ARTWORK";\s+return value === "PRODUCT_PHOTO" \? "PRODUCT_PHOTO" : "CONCEPT_RENDER";/);
  assert.match(catalog, /uploaded\.length > 0 \? loadOfferedSizes\(uploaded\) : Promise\.resolve\(new Map<string, string\[\]>\(\)\)/);
  assert.match(catalog, /\.filter\(\(v\) => sizeIsOffered\(row\.imageKind, text\.offered\.get\(row\.id\) \?\? null, v\.id\)\)/);
  assert.match(catalog, /fitNote: shopUpload\?\.notes\.get\(variant\.id\) \?\? null,/);
  // Lists leave it out; its own page is "not found" (never the quote wording).
  // Every list of the shop goes through it: a collection, the shop's own list, an artist's works.
  assert.equal([...catalog.matchAll(/return shownSummaries\(rows, text\);/g)].length, 3);
  assert.equal(/return rows\.map\(\(row\) => toSummary\(row, text\)\);/.test(catalog), false);
  assert.match(catalog, /\.filter\(\(\{ row, summary \}\) => uploadedDesignIsShown\(row\.imageKind, summary\.fromLabel === null \? 0 : 1\)\)/);
  assert.match(catalog, /if \(!uploadedDesignIsShown\(row\.imageKind, sizesToBuy\)\) return null;/);
});

test("the admin page: upload form, sizes with the two choices, re-check, instructions, clean-up, and no generic print-file button (UD-L8, UD-L11)", () => {
  const page = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(page, /await requireAdmin\(\);/);
  assert.match(page, /New Buy Now design from an image/);
  assert.match(page, /<UploadDesignForm\s+mode="create"\s+categories=\{uploadCategories\}\s+products=\{uploadProducts\}\s+materialAvailable=\{materials\.ok\}\s+vietnameseAvailable=\{stored\.ok\}\s+artists=\{provenanceRead\.ok && listsRead\.ok \? artists : \[\]\}\s+artLists=\{\{[^}]+\}\}\s+\/>/);
  assert.match(page, /<UploadDesignForm\s+mode="replace"\s+designId=\{design\.id\}\s+sizes=\{uploadSizes\}\s+artistOwned=\{artistOf\(design\.creatorId\) !== null\}\s+\/>/);
  assert.match(page, /\{uploadsState === "missing"\s+\? UPLOAD_MIGRATION_TEXT/);
  assert.match(page, /<form action=\{saveUploadedDesignSizesFormAction\}/);
  assert.match(page, /<form action=\{recheckUploadedDesignSizesFormAction\}/);
  assert.match(page, /name=\{`mode-\$\{size\.variantId\}`\}\s+value="fit"\s+defaultChecked=\{size\.mode !== "fill"\}/);
  assert.match(page, /name=\{`mode-\$\{size\.variantId\}`\}\s+value="fill"/);
  assert.match(page, /\{FIT_CHOICE_LABEL\}/);
  assert.match(page, /\{fillChoiceLabel\(size\)\}/);
  assert.match(page, /disabled=\{!size\.known\}/);
  assert.match(page, /This design is published but has no size switched on, so the shop does not show it\./);
  assert.match(page, /Warning: this size is switched on with fewer than 150 pixels per inch\./);
  assert.match(page, /Rights confirmed on \{upload\.row\.rightsAt\.toISOString\(\)\.slice\(0, 10\)\}/);
  assert.match(page, /download=\{`\$\{design\.slug\}-print-instructions\.txt`\}/);
  assert.match(page, /product\.slug !== CUSTOM_KEEPSAKE_PRODUCT_SLUG/);
  // The clean-up runs when the page opens, as on the Admin Studio page.
  assert.match(page, /const removedFiles = await sweepOrphanCatalogImages\(\);/);
  assert.match(read("src/app/adm/admin/(panel)/studio/page.tsx"), /sweepOrphanCatalogImages\(\)/);
  assert.match(page, /Uploaded drafts older than 30 days, never published/);
  assert.match(page, /Deleting a design is not built/);
  // "Replace print original" and "Personalized template" are not offered on an uploaded design.
  assert.match(page, /\{!isUpload && \(\s+<ReplacePrintOriginalButton/);
  assert.match(page, /\{!isUpload && \(\s+<Link\s+href=\{adminPath\(`\/catalog\/templates\/\$\{design\.id\}`\)\}/);
  assert.match(read("src/app/adm/admin/(panel)/catalog/page.tsx"), /New Buy Now design from an image/);

  const form = read("src/components/admin/UploadDesignForm.tsx");
  assert.match(form, /^"use client";/);
  assert.match(form, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.ok(form.indexOf("if (file.size > UPLOAD_SOURCE_MAX_BYTES)") > 0);
  assert.ok(form.indexOf("if (file.size > UPLOAD_SOURCE_MAX_BYTES)") < form.indexOf("await createImageBitmap("));
  assert.match(form, /if \(!rights\) \{/);
  assert.match(form, /\{UPLOAD_RIGHTS_SENTENCE\}/);
  assert.match(form, /await uploadPrintOriginal\(body\.imageId, png, DEFAULT_DPI, \{ saveKey \}\)/);
  assert.match(form, /await completeUploadedDesignAction\(designId, body\.imageId\)/);
  // The form says what really happens (UD-M2), and what a replacement does (UD-M1).
  assert.equal(/nothing is added, cropped or edited/.test(form), false);
  assert.match(form, /either shown whole with a margin around it, or fills the piece with its\s+edges trimmed/);
  assert.match(form, /Customers keep seeing and buying the current image until the new one is fully stored and checked\./);
  assert.match(form, /If the upload is abandoned or fails, nothing changes for\s+customers\./);
  assert.equal(/getImageData|putImageData|filter|globalCompositeOperation|fillText/.test(withoutComments(form)), false);
});
