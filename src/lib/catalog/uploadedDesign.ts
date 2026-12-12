/**
 * "New Buy Now design from an image" (admin, Catalog, Designs): the administrator uploads a
 * finished artwork and it becomes a Buy Now design as it is. Nothing is edited. The file goes
 * through the same catalog picture store as a Studio sample: a stored picture the shop's sized
 * files are made from, and a private lossless print original.
 *
 * This file holds the rules and the use cases. No framework, database or storage imports:
 * the route and the actions supply the ports, tests supply fakes.
 *
 * Which sizes can be bought: an uploaded artwork has a fixed number of pixels, so each size of
 * the product is judged against the print original (pixels per inch, and how much of the
 * picture is trimmed to fill the piece). A size that fails is switched off for this design
 * unless the administrator switches it on. A design of kind ARTWORK can be bought only in the
 * sizes recorded for it; with no record it can be bought in none.
 */
import { catalogImagePath } from "./catalogImages";
import { categorySlug, isDivisionSlug, type DivisionSlug } from "./divisions";
import { MM_PER_INCH } from "./sizeLabel";

/** The stored kind of a design whose picture is the uploaded artwork itself. */
export const ARTWORK_IMAGE_KIND = "ARTWORK";

/** The sentence the administrator ticks. Stored with each upload, word for word. */
export const UPLOAD_RIGHTS_SENTENCE = "I made this artwork or have the right to sell it on a product.";

export const UPLOAD_MIGRATION_TEXT =
  "Uploading a design needs database migration 0017 (uploaded designs). Apply it, then reload this page. Nothing was stored.";

export const UPLOAD_TITLE_MIN = 3;
export const UPLOAD_TITLE_MAX = 140;
export const UPLOAD_DESCRIPTION_MAX = 1000;
/** The picture the shop's sized files are made from: one request, under the host's limit. */
export const UPLOAD_DISPLAY_MAX_BYTES = 4 * 1024 * 1024;
export const UPLOAD_DISPLAY_MAX_LABEL = "4 MB";
export const UPLOAD_BODY_MAX_BYTES = UPLOAD_DISPLAY_MAX_BYTES + 64 * 1024;
/** The longer side of that picture, as the browser makes it. */
export const UPLOAD_DISPLAY_LONG_SIDE = 2000;

/** Below this many pixels per inch a size is switched off by default. */
export const PRINT_MIN_PPI = 150;
/** A size is switched off by default when filling the piece trims more than this share away. */
export const PRINT_MAX_TRIM_SHARE = 0.15;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUB_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

// ── Print sanity ────────────────────────────────────────────────────────────

export interface PixelSize {
  width: number;
  height: number;
}

export interface SizeToJudge {
  variantId: string;
  /** "Small", "Medium"… as stored. */
  name: string;
  /** Real size in millimetres; null when the size has none stored. */
  widthMm: number | null;
  heightMm: number | null;
}

export type SizeProblem = "no-dimensions" | "low-resolution" | "shape";

export interface SizeFit {
  variantId: string;
  name: string;
  /** Pixels per inch when the picture fills the piece; null when it cannot be worked out. */
  ppi: number | null;
  /** Share of the picture that is trimmed away to fill the piece, 0 to 1. */
  trimShare: number | null;
  /** True when the piece is turned (landscape picture on a size stored portrait, or the reverse). */
  turned: boolean;
  problems: SizeProblem[];
  ok: boolean;
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * How a picture of `image` pixels prints on a piece of the given size when it fills the piece
 * edge to edge. The piece may be made portrait or landscape (the shop says so beside its
 * sizes), so the turn that keeps more of the picture is used.
 */
export function printFit(image: PixelSize, size: SizeToJudge): SizeFit {
  const base = { variantId: size.variantId, name: size.name };
  if (!positive(image.width) || !positive(image.height) || !positive(size.widthMm) || !positive(size.heightMm)) {
    return { ...base, ppi: null, trimShare: null, turned: false, problems: ["no-dimensions"], ok: false };
  }
  const judge = (wMm: number, hMm: number) => {
    const wIn = wMm / MM_PER_INCH;
    const hIn = hMm / MM_PER_INCH;
    // Filling the piece: the side that runs out of pixels first sets the resolution.
    const ppi = Math.min(image.width / wIn, image.height / hIn);
    const kept = (wIn * ppi * hIn * ppi) / (image.width * image.height);
    return { ppi, trimShare: Math.max(0, 1 - kept) };
  };
  const asStored = judge(size.widthMm, size.heightMm);
  const other = judge(size.heightMm, size.widthMm);
  const turned = other.trimShare < asStored.trimShare - 1e-9;
  const best = turned ? other : asStored;
  const problems: SizeProblem[] = [];
  if (best.ppi < PRINT_MIN_PPI) problems.push("low-resolution");
  if (best.trimShare > PRINT_MAX_TRIM_SHARE) problems.push("shape");
  return {
    ...base,
    ppi: Math.floor(best.ppi),
    trimShare: Math.round(best.trimShare * 1000) / 1000,
    turned,
    problems,
    ok: problems.length === 0,
  };
}

export function printFits(image: PixelSize, sizes: readonly SizeToJudge[]): SizeFit[] {
  return sizes.map((size) => printFit(image, size));
}

/** The sizes switched on when nobody chose: those the file can print. */
export function defaultOfferedVariantIds(fits: readonly SizeFit[]): string[] {
  return fits.filter((fit) => fit.ok).map((fit) => fit.variantId);
}

/** One plain sentence per size, for the administrator. Whole numbers only. */
export function fitSentence(fit: SizeFit): string {
  if (fit.ppi === null || fit.trimShare === null) {
    return `${fit.name}: this size has no stored dimensions, so it cannot be judged. Switched off.`;
  }
  const trimmed = Math.round(fit.trimShare * 100);
  const shape = trimmed === 0 ? "the shape fits" : `about ${trimmed}% of the picture is trimmed to fill the piece`;
  const verdict = fit.ok
    ? "Fine to print."
    : fit.problems.includes("low-resolution") && fit.problems.includes("shape")
      ? `Too few pixels (under ${PRINT_MIN_PPI} per inch) and the shape does not fit.`
      : fit.problems.includes("low-resolution")
        ? `Too few pixels (under ${PRINT_MIN_PPI} per inch).`
        : "The shape does not fit.";
  return `${fit.name}: ${fit.ppi} pixels per inch, ${shape}. ${verdict}`;
}

/**
 * What the administrator chose, checked against what the product has. A chosen size the file
 * cannot print well is kept, and named in `forced` so the page can warn about it.
 */
export function chooseOffered(
  fits: readonly SizeFit[],
  wanted: readonly unknown[]
): { offered: string[]; forced: string[] } {
  const known = new Map(fits.map((fit) => [fit.variantId, fit]));
  const offered: string[] = [];
  const forced: string[] = [];
  for (const id of wanted) {
    if (typeof id !== "string" || offered.includes(id)) continue;
    const fit = known.get(id);
    if (!fit) continue;
    offered.push(id);
    if (!fit.ok) forced.push(id);
  }
  return { offered, forced };
}

// ── What the browser sends ──────────────────────────────────────────────────

/** The limits of a stored print original (src/lib/catalog/printOriginal.ts), repeated as numbers here so this file stays free of imports the browser cannot load; a test keeps them equal. */
export const UPLOAD_PRINT_MAX_SIDE = 5000;
export const UPLOAD_PRINT_MAX_PIXELS = 12_500_000;
/** The largest file the form accepts, before anything is decoded. */
export const UPLOAD_SOURCE_MAX_BYTES = 48 * 1024 * 1024;
export const UPLOAD_SOURCE_MAX_LABEL = "48 MB";
/** What the form accepts. Checked again on the server by the file's first bytes. */
export const UPLOAD_SOURCE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

function scaled(source: PixelSize, factor: number): PixelSize {
  return {
    width: Math.max(1, Math.round(source.width * factor)),
    height: Math.max(1, Math.round(source.height * factor)),
  };
}

/**
 * The pixel size of the print original made from a source picture: the source's own size,
 * never enlarged, made smaller only when it is over what a print original may be.
 */
export function printTargetSize(source: PixelSize): PixelSize {
  if (!positive(source.width) || !positive(source.height)) return { width: 0, height: 0 };
  const factor = Math.min(
    1,
    UPLOAD_PRINT_MAX_SIDE / Math.max(source.width, source.height),
    Math.sqrt(UPLOAD_PRINT_MAX_PIXELS / (source.width * source.height))
  );
  let size = factor >= 1 ? { width: Math.round(source.width), height: Math.round(source.height) } : scaled(source, factor);
  // Rounding can step one pixel over; step back until it is inside.
  while (size.width * size.height > UPLOAD_PRINT_MAX_PIXELS || Math.max(size.width, size.height) > UPLOAD_PRINT_MAX_SIDE) {
    size = scaled(size, 0.999);
  }
  return size;
}

/** The pixel size of the picture the shop's files are made from: long side at most 2000, never enlarged. */
export function displayTargetSize(source: PixelSize): PixelSize {
  if (!positive(source.width) || !positive(source.height)) return { width: 0, height: 0 };
  const factor = Math.min(1, UPLOAD_DISPLAY_LONG_SIDE / Math.max(source.width, source.height));
  return factor >= 1 ? { width: Math.round(source.width), height: Math.round(source.height) } : scaled(source, factor);
}

// ── What can be bought ──────────────────────────────────────────────────────

export const SIZE_NOT_OFFERED_MESSAGE = "This design is not available in the selected size";
export const SIZE_NOT_OFFERED_AT_CHECKOUT_MESSAGE =
  "An item in your cart is no longer available in the size you chose. Remove it and choose another size.";

/**
 * May this design be bought in this size? Only a design of kind ARTWORK is limited: it can be
 * bought in the sizes recorded for it and in no other, and with no record in none. `offered`
 * is null when there is no record (or it could not be read).
 */
export function sizeIsOffered(imageKind: string, offered: readonly string[] | null, variantId: string): boolean {
  if (imageKind !== ARTWORK_IMAGE_KIND) return true;
  return offered !== null && offered.includes(variantId);
}

/**
 * For checkout, which knows a line's design only by id: is any line a design with an upload
 * record that is not switched on in the line's size? `records` holds the designs that have a
 * record; a design without one is not an uploaded design and is not limited here.
 */
export function anyLineNotOffered(
  lines: ReadonlyArray<{ designId: string | null | undefined; variantId: string | null | undefined }>,
  records: ReadonlyMap<string, readonly string[]>
): boolean {
  return lines.some((line) => {
    if (typeof line.designId !== "string") return false;
    const sizes = records.get(line.designId);
    return sizes !== undefined && (typeof line.variantId !== "string" || !sizes.includes(line.variantId));
  });
}

// ── Input ───────────────────────────────────────────────────────────────────

export interface UploadDesignInput {
  /** Set when the image of an existing uploaded design is being replaced. */
  designId: string | null;
  title: string;
  description: string;
  division: DivisionSlug;
  subcategory: string;
  productId: string;
  /** One key per press of Save; the print original proves itself with it. */
  saveKey: string;
}

export type UploadDesignInputResult = { ok: true; input: UploadDesignInput } | { ok: false; message: string };

function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.normalize("NFC").replace(HIDDEN, "").replace(/\r\n?/g, "\n").trim();
  return text.length <= max ? text : null;
}

/**
 * Checks what the form sent. Unknown keys are ignored, never copied. The rights box must be
 * ticked (exactly true) on every upload, a replacement included.
 */
export function parseUploadDesignInput(raw: unknown): UploadDesignInputResult {
  const refuse = (message: string): UploadDesignInputResult => ({ ok: false, message });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse("The details could not be read.");
  const record = raw as Record<string, unknown>;
  const get = (key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);

  if (get("rightsConfirmed") !== true) {
    return refuse(`Tick the box to confirm: “${UPLOAD_RIGHTS_SENTENCE}”`);
  }
  const saveKey = get("saveKey");
  if (!isUuid(saveKey)) return refuse("The details could not be read. Reload the page and try again.");

  const rawDesignId = get("designId");
  if (rawDesignId !== undefined && rawDesignId !== null && rawDesignId !== "") {
    if (!isUuid(rawDesignId)) return refuse("The design could not be found.");
    // A replacement keeps the design's title, category and product: only the image changes.
    return {
      ok: true,
      input: {
        designId: rawDesignId.toLowerCase(),
        title: "",
        description: "",
        division: "personal",
        subcategory: "",
        productId: "",
        saveKey: saveKey.toLowerCase(),
      },
    };
  }

  const title = cleanText(get("title"), UPLOAD_TITLE_MAX);
  if (title === null || title.length < UPLOAD_TITLE_MIN) {
    return refuse(`The title must be ${UPLOAD_TITLE_MIN} to ${UPLOAD_TITLE_MAX} characters.`);
  }
  const description = cleanText(get("description") ?? "", UPLOAD_DESCRIPTION_MAX);
  if (description === null) return refuse("The description must be 1,000 characters or fewer.");
  const division = get("division");
  if (typeof division !== "string" || !isDivisionSlug(division)) return refuse("Choose Personal, Business or Living.");
  const subcategory = get("subcategory");
  if (typeof subcategory !== "string" || subcategory.length > 60 || !SUB_SLUG.test(subcategory)) {
    return refuse("Choose a category.");
  }
  const productId = get("productId");
  if (!isUuid(productId)) return refuse("Choose the product this design is sold on.");
  return {
    ok: true,
    input: {
      designId: null,
      title,
      description,
      division,
      subcategory,
      productId: productId.toLowerCase(),
      saveKey: saveKey.toLowerCase(),
    },
  };
}

// ── Saving ──────────────────────────────────────────────────────────────────

export interface StoredUploadImage {
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface UploadCategory {
  id: string;
  active: boolean;
  divisionActive?: boolean;
}

/** An uploaded design as the replace step sees it. */
export interface UploadedDesignFacts {
  id: string;
  slug: string;
  title: string;
  imageKind: string;
  /** The design's pictures, the cover first. */
  images: string[];
}

export class UploadSaveKeyTakenError extends Error {
  constructor() {
    super("Save key already used");
    this.name = "UploadSaveKeyTakenError";
  }
}

export interface UploadDesignDeps {
  /** False when migration 0017 has not been applied. */
  uploadsReady(): Promise<boolean>;
  storeImage(
    bytes: Uint8Array
  ): Promise<{ ok: true; image: StoredUploadImage } | { ok: false; reason: "bad-image" | "unavailable"; message: string }>;
  removeStoredImage(objectKey: string): Promise<void>;
  saveKeyUsed(saveKey: string): Promise<boolean>;
  findSubcategory(division: DivisionSlug, fullSlug: string): Promise<UploadCategory | null>;
  checkDesignInputs(productIds: readonly string[]): Promise<{ ok: true } | { ok: false; message: string }>;
  /** Throws `UploadSaveKeyTakenError` when the key was recorded meanwhile. */
  recordImage(image: StoredUploadImage, saveKey: string): Promise<{ id: string }>;
  attachImage(imageId: string, designId: string): Promise<void>;
  discardImage(imageId: string): Promise<void>;
  /** Creates the design hidden (a draft), of kind ARTWORK, on one product. */
  createDesign(input: {
    title: string;
    description: string;
    categoryId: string;
    images: string;
    productId: string;
  }): Promise<{ ok: true; designId: string; slug: string } | { ok: false; message: string }>;
  findUploadedDesign(designId: string): Promise<UploadedDesignFacts | null>;
  /** Puts `imagePath` first in the design's pictures in place of the earlier cover. */
  replaceCover(designId: string, imagePath: string): Promise<void>;
  /**
   * Records the upload: who ticked the rights sentence and when, for which picture. Every
   * size is switched off until the print original has arrived and been judged.
   */
  recordUpload(input: {
    designId: string;
    imageId: string;
    adminId: string;
    rightsText: string;
    replaced: boolean;
  }): Promise<void>;
}

export type UploadDesignResult =
  | { ok: true; designId: string; slug: string; title: string; imageId: string; imagePath: string; replaced: boolean }
  | { ok: false; status: 400 | 404 | 409 | 422 | 503; message: string };

export const UPLOAD_DUPLICATE_MESSAGE = "This upload was already stored. Reload the page to see the design.";

/**
 * Stores the picture, then creates the design (or puts the picture on an existing uploaded
 * design). A failed save leaves no picture behind. The design is always created hidden.
 */
export async function saveUploadedDesign(
  deps: UploadDesignDeps,
  rawInput: unknown,
  imageBytes: Uint8Array,
  adminId: string
): Promise<UploadDesignResult> {
  const parsed = parseUploadDesignInput(rawInput);
  if (!parsed.ok) return { ok: false, status: 400, message: parsed.message };
  const input = parsed.input;
  if (!(imageBytes instanceof Uint8Array) || imageBytes.byteLength === 0) {
    return { ok: false, status: 400, message: "The image is missing." };
  }
  if (imageBytes.byteLength > UPLOAD_DISPLAY_MAX_BYTES) {
    return { ok: false, status: 400, message: `The picture for the shop is larger than ${UPLOAD_DISPLAY_MAX_LABEL}.` };
  }
  if (!(await deps.uploadsReady())) return { ok: false, status: 503, message: UPLOAD_MIGRATION_TEXT };

  // Everything that can refuse the save is checked before anything is stored.
  let existing: UploadedDesignFacts | null = null;
  let categoryId = "";
  if (input.designId) {
    existing = await deps.findUploadedDesign(input.designId);
    if (!existing || existing.imageKind !== ARTWORK_IMAGE_KIND) {
      return { ok: false, status: 404, message: "Only a design made from an uploaded image can have its image replaced here." };
    }
  } else {
    const category = await deps.findSubcategory(input.division, categorySlug(input.division, input.subcategory));
    if (!category) {
      return { ok: false, status: 400, message: "That category does not exist. Add it in Catalog, Categories first." };
    }
    if (category.divisionActive === false) {
      return { ok: false, status: 400, message: "That collection is hidden. Show it in Catalog, Categories first." };
    }
    if (!category.active) {
      return { ok: false, status: 400, message: "That category is switched off. Switch it on in Catalog, Categories first." };
    }
    categoryId = category.id;
    const check = await deps.checkDesignInputs([input.productId]);
    if (!check.ok) return { ok: false, status: 400, message: check.message };
  }
  if (await deps.saveKeyUsed(input.saveKey)) return { ok: false, status: 409, message: UPLOAD_DUPLICATE_MESSAGE };

  const stored = await deps.storeImage(imageBytes);
  if (!stored.ok) return { ok: false, status: stored.reason === "bad-image" ? 422 : 503, message: stored.message };

  let imageRow: { id: string };
  try {
    imageRow = await deps.recordImage(stored.image, input.saveKey);
  } catch (error: unknown) {
    await deps.removeStoredImage(stored.image.objectKey).catch(() => undefined);
    if (error instanceof UploadSaveKeyTakenError) return { ok: false, status: 409, message: UPLOAD_DUPLICATE_MESSAGE };
    return { ok: false, status: 503, message: "The image could not be stored. Try again." };
  }
  const undo = async () => {
    await deps.discardImage(imageRow.id).catch(() => undefined);
    await deps.removeStoredImage(stored.image.objectKey).catch(() => undefined);
  };
  const imagePath = catalogImagePath({ id: imageRow.id, ...stored.image });
  if (!imagePath) {
    await undo();
    return { ok: false, status: 400, message: "The image could not be used." };
  }

  let designId: string;
  let slug: string;
  let title: string;
  try {
    if (existing) {
      // The record goes first: from this moment no size of the design can be bought, so the
      // new picture is never sold in a size judged for the earlier one.
      await deps.recordUpload({
        designId: existing.id,
        imageId: imageRow.id,
        adminId,
        rightsText: UPLOAD_RIGHTS_SENTENCE,
        replaced: true,
      });
      await deps.replaceCover(existing.id, imagePath);
      designId = existing.id;
      slug = existing.slug;
      title = existing.title;
    } else {
      const saved = await deps.createDesign({
        title: input.title,
        description: input.description,
        categoryId,
        images: imagePath,
        productId: input.productId,
      });
      if (!saved.ok) {
        await undo();
        return { ok: false, status: 400, message: saved.message };
      }
      designId = saved.designId;
      slug = saved.slug;
      title = input.title;
      // The design is hidden and of kind ARTWORK: until this record exists it cannot be
      // published or bought in any size, so a failure here leaves nothing for sale.
      await deps.recordUpload({
        designId,
        imageId: imageRow.id,
        adminId,
        rightsText: UPLOAD_RIGHTS_SENTENCE,
        replaced: false,
      });
    }
  } catch {
    if (!existing) await undo();
    return { ok: false, status: 503, message: "The design could not be saved. Try again." };
  }
  await deps.attachImage(imageRow.id, designId).catch(() => undefined);
  return { ok: true, designId, slug, title, imageId: imageRow.id, imagePath, replaced: existing !== null };
}

// ── Sizes after the print original has arrived ──────────────────────────────

export interface SizesDeps {
  uploadsReady(): Promise<boolean>;
  findUploadedDesign(designId: string): Promise<UploadedDesignFacts | null>;
  /** The print original's real pixel size, read from what the server stored. Null when there is none. */
  printOriginalSize(imagePath: string): Promise<PixelSize | null>;
  /** The sizes of the products the design is offered on (switched-on variants only). */
  sizesOfDesign(designId: string): Promise<SizeToJudge[]>;
  saveSizes(input: {
    designId: string;
    adminId: string;
    offered: string[];
    forced: string[];
    source: PixelSize;
    chosen: boolean;
  }): Promise<void>;
}

export type SizesResult =
  | { ok: true; fits: SizeFit[]; offered: string[]; forced: string[]; source: PixelSize }
  | { ok: false; status: 404 | 409 | 503; message: string };

export const NO_PRINT_FILE_MESSAGE =
  "The print file of this design has not been stored, so no size can be switched on. Use “Replace image” to upload it again.";

/**
 * Judges every size against the stored print original and records which are switched on.
 * With `wanted` the administrator's own choice is recorded (sizes that fail the rule are kept
 * and marked); without it the sizes the file can print are switched on.
 */
export async function setUploadedDesignSizes(
  deps: SizesDeps,
  designId: unknown,
  adminId: string,
  wanted?: readonly unknown[]
): Promise<SizesResult> {
  if (!isUuid(designId)) return { ok: false, status: 404, message: "The design could not be found." };
  if (!(await deps.uploadsReady())) return { ok: false, status: 503, message: UPLOAD_MIGRATION_TEXT };
  const design = await deps.findUploadedDesign(designId.toLowerCase());
  if (!design || design.imageKind !== ARTWORK_IMAGE_KIND || design.images.length === 0) {
    return { ok: false, status: 404, message: "The design could not be found." };
  }
  const source = await deps.printOriginalSize(design.images[0]);
  if (!source) return { ok: false, status: 409, message: NO_PRINT_FILE_MESSAGE };
  const fits = printFits(source, await deps.sizesOfDesign(design.id));
  const chosen = wanted !== undefined;
  const { offered, forced } = chosen
    ? chooseOffered(fits, wanted)
    : { offered: defaultOfferedVariantIds(fits), forced: [] as string[] };
  await deps.saveSizes({ designId: design.id, adminId, offered, forced, source, chosen });
  return { ok: true, fits, offered, forced, source };
}
