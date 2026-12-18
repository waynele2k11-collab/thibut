/**
 * "New Buy Now design from an image" (admin, Catalog, Buy Now): the administrator uploads a
 * finished artwork and it becomes a Buy Now design as it is. Nothing is edited. The file goes
 * through the same catalog picture store as a Studio sample: a stored picture the shop's sized
 * files are made from, and a private lossless print original.
 *
 * This file holds the rules and the use cases. No framework, database or storage imports:
 * the route and the actions supply the ports, tests supply fakes.
 *
 * Which sizes can be bought: an uploaded artwork has a fixed number of pixels and a fixed
 * shape, so each size of the product is judged against the print original. A size is switched
 * on by default only when the artwork's shape matches it (at most 3% would be trimmed) and
 * there are enough pixels. For any other size the administrator chooses how the artwork sits
 * on the piece: whole, with a margin around it, or filling the piece with its edges trimmed.
 * The shop says which, beside the size. A design of kind ARTWORK can be bought only in the
 * sizes recorded for it; with no record it can be bought in none, and it is not shown.
 */
import { catalogImageIdOf, catalogImagePath } from "./catalogImages";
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
/**
 * The artwork's shape "matches" a size when filling the piece would trim at most this share
 * of the picture (a rounding margin). Only such sizes are switched on by default.
 */
export const PRINT_WHOLE_TRIM_SHARE = 0.03;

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

/**
 * How the artwork sits on a piece of a different shape. "fit": the whole artwork, with a
 * margin around it; nothing is trimmed. "fill": the artwork fills the piece and its edges
 * are trimmed.
 */
export type SizeMode = "fit" | "fill";
export type TrimAxis = "sides" | "top-bottom";

export interface SizeFit {
  variantId: string;
  name: string;
  widthMm: number | null;
  heightMm: number | null;
  /** False when the size has no stored dimensions (or the picture no pixels): it cannot be judged. */
  known: boolean;
  /** Share of the picture cut away if it fills the piece, 0 to 1. */
  trimShare: number | null;
  /** Which edges are cut if it fills the piece. */
  trimAxis: TrimAxis | null;
  /** Pixels per inch with the whole artwork inside the piece. */
  ppiFit: number | null;
  /** Pixels per inch with the artwork filling the piece. */
  ppiFill: number | null;
  /** True when the piece is turned (landscape picture on a size stored portrait, or the reverse). */
  turned: boolean;
  /** At most 3% would be trimmed: the whole artwork is shown either way. */
  shapeMatches: boolean;
  /** Switched on when nobody chose: the shape matches and there are enough pixels. */
  defaultOn: boolean;
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * How a picture of `image` pixels sits on a piece of the given size. The piece may be made
 * portrait or landscape (the shop says so beside its sizes), so the turn that keeps more of
 * the picture is used.
 */
export function printFit(image: PixelSize, size: SizeToJudge): SizeFit {
  const base = { variantId: size.variantId, name: size.name, widthMm: size.widthMm, heightMm: size.heightMm };
  if (!positive(image.width) || !positive(image.height) || !positive(size.widthMm) || !positive(size.heightMm)) {
    return {
      ...base,
      known: false,
      trimShare: null,
      trimAxis: null,
      ppiFit: null,
      ppiFill: null,
      turned: false,
      shapeMatches: false,
      defaultOn: false,
    };
  }
  const judge = (wMm: number, hMm: number) => {
    const perInchAcross = image.width / (wMm / MM_PER_INCH);
    const perInchDown = image.height / (hMm / MM_PER_INCH);
    // Filling the piece: the side that runs out of pixels first sets the resolution, and the
    // other side is cut. Fitting inside it: the other way round, and nothing is cut.
    const ppiFill = Math.min(perInchAcross, perInchDown);
    const ppiFit = Math.max(perInchAcross, perInchDown);
    return {
      ppiFill,
      ppiFit,
      trimShare: Math.max(0, 1 - ppiFill / ppiFit),
      trimAxis: (perInchAcross > perInchDown ? "sides" : "top-bottom") as TrimAxis,
    };
  };
  const asStored = judge(size.widthMm, size.heightMm);
  const other = judge(size.heightMm, size.widthMm);
  const turned = other.trimShare < asStored.trimShare - 1e-9;
  const best = turned ? other : asStored;
  const shapeMatches = best.trimShare <= PRINT_WHOLE_TRIM_SHARE + 1e-9;
  return {
    ...base,
    known: true,
    trimShare: Math.round(best.trimShare * 1000) / 1000,
    trimAxis: best.trimAxis,
    ppiFit: Math.floor(best.ppiFit + 1e-9),
    ppiFill: Math.floor(best.ppiFill + 1e-9),
    turned,
    shapeMatches,
    defaultOn: shapeMatches && best.ppiFit + 1e-9 >= PRINT_MIN_PPI,
  };
}

export function printFits(image: PixelSize, sizes: readonly SizeToJudge[]): SizeFit[] {
  return sizes.map((size) => printFit(image, size));
}

/** What is stored for one size of a design: whether it is sold, how the artwork sits, and the dimensions it was judged for. */
export interface SizeChoice {
  variantId: string;
  widthMm: number | null;
  heightMm: number | null;
  on: boolean;
  mode: SizeMode;
}

export interface JudgedSize extends SizeFit {
  on: boolean;
  mode: SizeMode;
  /** Pixels per inch the way the artwork sits. */
  ppi: number | null;
  /** Fewer than 150 pixels per inch the way it sits. Switched on only by the administrator. */
  lowResolution: boolean;
  /** The shop says "Edges are trimmed to fit this size." */
  trimmed: boolean;
  /** The shop says the whole artwork is shown with a margin around it. */
  margin: boolean;
}

function judged(fit: SizeFit, on: boolean, mode: SizeMode): JudgedSize {
  const ppi = mode === "fill" ? fit.ppiFill : fit.ppiFit;
  return {
    ...fit,
    on: on && fit.known,
    mode,
    ppi,
    lowResolution: ppi === null || ppi < PRINT_MIN_PPI,
    trimmed: fit.known && !fit.shapeMatches && mode === "fill",
    margin: fit.known && !fit.shapeMatches && mode === "fit",
  };
}

function sameDimensions(a: { widthMm: number | null; heightMm: number | null }, b: { widthMm: number | null; heightMm: number | null }): boolean {
  return a.widthMm === b.widthMm && a.heightMm === b.heightMm;
}

/**
 * Judges every size the design's products have now.
 *  - `wanted`: the administrator's own choice. Exactly those sizes are on, each the way he
 *    chose ("fit" unless he chose "fill"). A size without dimensions cannot be switched on.
 *  - otherwise, with `previous`: a size whose dimensions are as they were when it was last
 *    judged keeps its state; a new size, or one whose dimensions changed, starts again from
 *    the default.
 *  - otherwise the default: on only when the shape matches and there are enough pixels.
 */
export function judgeSizes(
  source: PixelSize,
  sizes: readonly SizeToJudge[],
  options: { previous?: readonly SizeChoice[] | null; wanted?: ReadonlyArray<{ variantId: unknown; mode?: unknown }> } = {}
): JudgedSize[] {
  const previous = new Map((options.previous ?? []).map((choice) => [choice.variantId, choice]));
  const wanted = options.wanted
    ? new Map(
        options.wanted
          .filter((entry): entry is { variantId: string; mode?: unknown } => typeof entry.variantId === "string")
          .map((entry) => [entry.variantId, entry.mode === "fill" ? ("fill" as const) : ("fit" as const)])
      )
    : null;
  return sizes.map((size) => {
    const fit = printFit(source, size);
    const before = previous.get(size.variantId);
    if (wanted) {
      const mode = wanted.get(size.variantId);
      return mode ? judged(fit, true, mode) : judged(fit, false, before?.mode ?? "fit");
    }
    if (before && sameDimensions(before, size)) return judged(fit, before.on, before.mode);
    return judged(fit, fit.defaultOn, "fit");
  });
}

export function toChoices(sizes: readonly JudgedSize[]): SizeChoice[] {
  return sizes.map((size) => ({
    variantId: size.variantId,
    widthMm: size.widthMm,
    heightMm: size.heightMm,
    on: size.on,
    mode: size.mode,
  }));
}

export function offeredVariantIds(sizes: ReadonlyArray<{ variantId: string; on: boolean }>): string[] {
  return sizes.filter((size) => size.on).map((size) => size.variantId);
}

/** Reads the stored choices back. Anything malformed is left out, never guessed. */
export function readChoices(raw: unknown): SizeChoice[] {
  if (!Array.isArray(raw)) return [];
  const out: SizeChoice[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.variantId !== "string" || record.variantId.length === 0 || record.variantId.length > 128) continue;
    if (out.some((choice) => choice.variantId === record.variantId)) continue;
    const side = (value: unknown) => (positive(value) ? value : null);
    out.push({
      variantId: record.variantId,
      widthMm: side(record.widthMm),
      heightMm: side(record.heightMm),
      on: record.on === true,
      mode: record.mode === "fill" ? "fill" : "fit",
    });
  }
  return out;
}

/**
 * True when the stored judgement was made for other sizes than the design's products have
 * now: a size was added or removed, or its dimensions changed. The sizes must be checked
 * again before the judgement can be relied on.
 */
export function judgementIsStale(choices: readonly SizeChoice[], sizes: readonly SizeToJudge[]): boolean {
  if (choices.length !== sizes.length) return true;
  const stored = new Map(choices.map((choice) => [choice.variantId, choice]));
  return sizes.some((size) => {
    const choice = stored.get(size.variantId);
    return !choice || !sameDimensions(choice, size);
  });
}

export type ShopSizeNote = "trimmed" | "margin";

/**
 * What the shop says beside each switched-on size, worked out from the stored judgement:
 * "trimmed" (fills the piece, edges cut), "margin" (whole artwork, margin around it), or
 * nothing when the shape matches.
 */
export function shopSizeNotes(source: PixelSize | null, choices: readonly SizeChoice[]): Map<string, ShopSizeNote> {
  const notes = new Map<string, ShopSizeNote>();
  if (!source) return notes;
  for (const choice of choices) {
    if (!choice.on) continue;
    const size = judged(printFit(source, { ...choice, name: "" }), true, choice.mode);
    if (size.trimmed) notes.set(choice.variantId, "trimmed");
    else if (size.margin) notes.set(choice.variantId, "margin");
  }
  return notes;
}

const axisText = (axis: TrimAxis | null) => (axis === "sides" ? "sides" : "top and bottom");
const percent = (share: number | null) => Math.max(1, Math.round((share ?? 0) * 100));

/** One plain sentence per size, for the administrator. Whole numbers only. */
export function fitSentence(fit: SizeFit): string {
  if (!fit.known) {
    return `${fit.name}: this size has no stored dimensions, so it cannot be judged or switched on.`;
  }
  const few = ` Too few pixels (under ${PRINT_MIN_PPI} per inch).`;
  if (fit.shapeMatches) {
    return `${fit.name}: the shape matches. ${fit.ppiFit} pixels per inch.${fit.ppiFit! < PRINT_MIN_PPI ? few : ""}`;
  }
  return (
    `${fit.name}: the shape differs. Fit whole artwork: ${fit.ppiFit} pixels per inch, with a margin around it.` +
    ` Fill and trim: about ${percent(fit.trimShare)}% cut from the ${axisText(fit.trimAxis)}, ${fit.ppiFill} pixels per inch.` +
    (fit.ppiFit! < PRINT_MIN_PPI ? few : "")
  );
}

/** The label of the "Fill and trim" choice for one size. */
export function fillChoiceLabel(fit: SizeFit): string {
  return `Fill and trim (about ${percent(fit.trimShare)}% cut from the ${axisText(fit.trimAxis)})`;
}
export const FIT_CHOICE_LABEL = "Fit whole artwork (clear margin around it)";

/** How to make one switched-on size, for the person who prints it. The print file itself is never cropped. */
export function printInstruction(size: JudgedSize): string {
  const turn = size.turned ? " Turn the piece the other way round (landscape for portrait, or the reverse)." : "";
  if (size.shapeMatches) return `${size.name}: fill the piece with the artwork; the shape matches.${turn}`;
  if (size.mode === "fill") {
    return `${size.name}: fill the piece and trim about ${percent(size.trimShare)}% from the ${axisText(size.trimAxis)}.${turn}`;
  }
  return `${size.name}: fit the whole artwork inside the piece, centred, with an even margin. Trim nothing.${turn}`;
}

/** The note that goes with "Download for print": one line per switched-on size. */
export function printInstructionNote(title: string, source: PixelSize, sizes: readonly JudgedSize[]): string {
  const on = sizes.filter((size) => size.on);
  return [
    `${title}`,
    `Print file: ${source.width} x ${source.height} pixels. The file is the whole artwork and is never cropped.`,
    ...(on.length === 0 ? ["No size is switched on."] : on.map(printInstruction)),
  ].join("\n");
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
/** The record could not be read just now: nothing is wrong with the cart itself. */
export const SIZE_CHECK_FAILED_MESSAGE = "We could not check an item in your cart just now. Please try again in a moment.";

/**
 * May this design be bought in this size? Only a design of kind ARTWORK is limited: to the
 * sizes recorded for it. With no record (`offered` null) it can be bought in none.
 */
export function sizeIsOffered(imageKind: string, offered: readonly string[] | null, variantId: string): boolean {
  if (imageKind !== ARTWORK_IMAGE_KIND) return true;
  return offered !== null && offered.includes(variantId);
}

export interface CheckoutLine {
  designId: string | null | undefined;
  variantId: string | null | undefined;
}

/**
 * Checkout's decision, from what could be read.
 *  - `kinds`: each design's kind by id; null when the kinds could not be read.
 *  - `records`: the switched-on sizes of each design that has an upload record; "missing"
 *    when the table is not there (migration 0017); "failed" when the read failed otherwise.
 * A line is an uploaded design when its kind is ARTWORK or it has a record. Such a line is
 * sold only in a size its record has switched on; with no record, in none. A failed read
 * refuses only a cart that holds (or may hold) an uploaded design, and says to try again.
 */
export function checkoutSizeDecision(
  lines: readonly CheckoutLine[],
  kinds: ReadonlyMap<string, string> | null,
  records: ReadonlyMap<string, readonly string[]> | "missing" | "failed"
): "size" | "retry" | null {
  const designLines = lines.filter((line): line is CheckoutLine & { designId: string } => typeof line.designId === "string" && line.designId.length > 0);
  if (designLines.length === 0) return null;
  const isArtwork = (id: string) => kinds?.get(id) === ARTWORK_IMAGE_KIND;
  if (records === "failed") {
    // Which lines are uploaded designs is known only from their kind. With neither read, any
    // of them may be one.
    return kinds === null || designLines.some((line) => isArtwork(line.designId)) ? "retry" : null;
  }
  if (records === "missing") return designLines.some((line) => isArtwork(line.designId)) ? "size" : null;
  for (const line of designLines) {
    const sizes = records.get(line.designId);
    if (sizes === undefined) {
      if (isArtwork(line.designId)) return "size";
      continue;
    }
    if (typeof line.variantId !== "string" || !sizes.includes(line.variantId)) return "size";
  }
  return null;
}

/**
 * Is an uploaded design shown in the shop at all? Only with at least one size switched on:
 * without one there is nothing to buy, and it is treated as not published.
 */
export function uploadedDesignIsShown(imageKind: string, offeredCount: number): boolean {
  return imageKind !== ARTWORK_IMAGE_KIND || offeredCount > 0;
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

/** An uploaded design as the use cases see it. */
export interface UploadedDesignFacts {
  id: string;
  slug: string;
  title: string;
  imageKind: string;
  /** Published and public: customers can see it. */
  published: boolean;
  /** The design's pictures, the cover first. */
  images: string[];
}

/** The stored state of an uploaded design. */
export interface UploadRecord {
  /** The picture the judgement was made for: the design's cover. */
  imageId: string;
  source: PixelSize | null;
  choices: SizeChoice[];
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
  /**
   * Keeps the tick of the rights sentence as a row of its own: who, when, the sentence, for
   * which picture (and which design, when it exists already). Rows are only ever added.
   * Throws when it cannot be written; the save then fails.
   */
  recordRights(input: { imageId: string; designId: string | null; adminId: string; rightsText: string }): Promise<void>;
  /** Creates the design hidden (a draft), of kind ARTWORK, on one product. */
  createDesign(input: {
    title: string;
    description: string;
    categoryId: string;
    images: string;
    productId: string;
  }): Promise<{ ok: true; designId: string; slug: string } | { ok: false; message: string }>;
  findUploadedDesign(designId: string): Promise<UploadedDesignFacts | null>;
  /** The state row of a new design: its picture, every size off until the print file is judged. */
  createRecord(input: { designId: string; imageId: string; adminId: string; rightsText: string }): Promise<void>;
}

export type UploadDesignResult =
  | {
      ok: true;
      designId: string;
      slug: string;
      title: string;
      imageId: string;
      imagePath: string;
      /**
       * True for "Replace image": the new picture is stored but the design still shows and
       * sells the earlier one until `completeUploadedDesign` switches it.
       */
      pending: boolean;
    }
  | { ok: false; status: 400 | 404 | 409 | 422 | 503; message: string };

export const UPLOAD_DUPLICATE_MESSAGE = "This upload was already stored. Reload the page to see the design.";

/**
 * Stores the picture and records the rights tick. For a new design, creates it hidden with
 * every size off. For "Replace image" nothing about the design changes here: the new picture
 * waits, unlisted, until its print file is stored and judged (`completeUploadedDesign`). A
 * failed save leaves no picture behind.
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

  // The tick is kept before anything is created or changed. If it cannot be kept, the save
  // fails and the picture is removed.
  try {
    await deps.recordRights({
      imageId: imageRow.id,
      designId: existing?.id ?? null,
      adminId,
      rightsText: UPLOAD_RIGHTS_SENTENCE,
    });
  } catch {
    await undo();
    return { ok: false, status: 503, message: "The confirmation of your rights could not be recorded, so nothing was saved. Try again." };
  }

  if (existing) {
    // The design is not touched: it shows and sells its earlier picture until the new print
    // file has been stored and judged. An abandoned replacement is an unlisted picture, which
    // the clean-up removes.
    return {
      ok: true,
      designId: existing.id,
      slug: existing.slug,
      title: existing.title,
      imageId: imageRow.id,
      imagePath,
      pending: true,
    };
  }

  let designId: string;
  let slug: string;
  try {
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
    // The design is hidden and of kind ARTWORK: until this record exists it cannot be
    // published or bought in any size, so a failure here leaves nothing for sale.
    await deps.createRecord({ designId, imageId: imageRow.id, adminId, rightsText: UPLOAD_RIGHTS_SENTENCE });
  } catch {
    await undo();
    return { ok: false, status: 503, message: "The design could not be saved. Try again." };
  }
  await deps.attachImage(imageRow.id, designId).catch(() => undefined);
  return { ok: true, designId, slug, title: input.title, imageId: imageRow.id, imagePath, pending: false };
}

// ── After the print original has arrived, and the sizes afterwards ──────────

export interface SizesDeps {
  uploadsReady(): Promise<boolean>;
  findUploadedDesign(designId: string): Promise<UploadedDesignFacts | null>;
  findRecord(designId: string): Promise<UploadRecord | null>;
  /** The print original's real pixel size, read from what the server stored. Null when there is none. */
  printOriginalSize(imageId: string): Promise<PixelSize | null>;
  /** The sizes of the products the design is offered on (switched-on variants only). */
  sizesOfDesign(designId: string): Promise<SizeToJudge[]>;
  /** Stores the judgement and its history row together; throws when either cannot be written. */
  saveSizes(input: {
    designId: string;
    adminId: string;
    choices: SizeChoice[];
    offered: string[];
    source: PixelSize;
    reason: "judged" | "chosen" | "rechecked";
  }): Promise<void>;
}

export interface CompleteDeps extends SizesDeps {
  /** True when an administrator ticked the rights sentence for this picture as a replacement for this design. */
  rightsRecorded(designId: string, imageId: string): Promise<boolean>;
  /** The stored picture's address; null when the picture is gone. */
  imagePath(imageId: string): Promise<string | null>;
  /**
   * The one step in which a replacement takes effect: the design's cover, the record (picture,
   * print-file size, judgement) and the history row change together, or not at all.
   */
  switchImage(input: {
    designId: string;
    imageId: string;
    imagePath: string;
    adminId: string;
    source: PixelSize;
    choices: SizeChoice[];
    offered: string[];
  }): Promise<void>;
  attachImage(imageId: string, designId: string): Promise<void>;
}

export type SizesResult =
  | { ok: true; sizes: JudgedSize[]; offered: string[]; source: PixelSize; replaced: boolean }
  | { ok: false; status: 404 | 409 | 503; message: string };

export const NO_PRINT_FILE_MESSAGE =
  "The print file of this design has not been stored, so no size can be switched on. Use “Replace image” to upload it again.";
export const NO_RECORD_MESSAGE =
  "This design has no upload record, so no size can be switched on. Use “Replace image” to upload its image again.";
export const RECORD_MISMATCH_MESSAGE =
  "The record of this design is for a different picture than the one it shows, so its sizes cannot be judged. Use “Replace image” to upload its image again.";
export const PUBLISHED_NEEDS_SIZE_MESSAGE =
  "This design is published, so it must keep at least one size switched on. Unpublish it first, or leave one size on.";
export const REPLACE_NEEDS_SIZE_MESSAGE =
  "The new image matches the shape of no size, and this design is published. Nothing was changed: customers still see and buy the earlier image. Unpublish the design first, then replace the image and choose its sizes.";
/** The Buy Now tab's upload form and its "Save sizes": the choice must be the administrator's own, of this product's sizes. */
export const CHOOSE_ONE_SIZE_MESSAGE =
  "Tick at least one size to sell this design in. Nothing was changed.";
export const SIZE_NOT_OF_PRODUCT_MESSAGE =
  "One of the chosen sizes does not belong to this design's product (its sizes may have changed). Nothing was changed. Reload the page and choose again.";
export const SIZE_HAS_NO_DIMENSIONS_MESSAGE =
  "One of the chosen sizes has no stored dimensions, so it cannot be sold. Nothing was changed. Add its width and height in Catalog, Products & Prices, or untick it.";
export const REPLACE_NOT_STARTED_MESSAGE =
  "That image was not uploaded as a replacement for this design. Use “Replace image” again.";
const NOT_FOUND = "The design could not be found.";

async function loadUploadedDesign(
  deps: SizesDeps,
  designId: unknown
): Promise<{ ok: true; design: UploadedDesignFacts } | { ok: false; status: 404 | 503; message: string }> {
  if (!isUuid(designId)) return { ok: false, status: 404, message: NOT_FOUND };
  if (!(await deps.uploadsReady())) return { ok: false, status: 503, message: UPLOAD_MIGRATION_TEXT };
  const design = await deps.findUploadedDesign(designId.toLowerCase());
  if (!design || design.imageKind !== ARTWORK_IMAGE_KIND || design.images.length === 0) {
    return { ok: false, status: 404, message: NOT_FOUND };
  }
  return { ok: true, design };
}

/**
 * Called after the print original of `imageId` has been stored.
 *
 * For a new design (the picture is the design's own): judges every size against the stored
 * print file and switches on the sizes whose shape matches.
 *
 * For "Replace image" (the picture is waiting): judges the new print file, then switches the
 * design to the new picture in one step. Until that step customers see and buy the earlier
 * picture; if anything before it fails, nothing has changed. A published design is not
 * switched to a picture that would leave it with no size on.
 */
export async function completeUploadedDesign(
  deps: CompleteDeps,
  designId: unknown,
  imageId: unknown,
  adminId: string
): Promise<SizesResult> {
  const loaded = await loadUploadedDesign(deps, designId);
  if (!loaded.ok) return loaded;
  const design = loaded.design;
  if (!isUuid(imageId)) return { ok: false, status: 404, message: REPLACE_NOT_STARTED_MESSAGE };
  const image = imageId.toLowerCase();
  const record = await deps.findRecord(design.id);
  const coverId = catalogImageIdOf(design.images[0] ?? "");

  if (record && record.imageId === image && coverId === image) {
    const source = await deps.printOriginalSize(image);
    if (!source) return { ok: false, status: 409, message: NO_PRINT_FILE_MESSAGE };
    const sizes = judgeSizes(source, await deps.sizesOfDesign(design.id), {
      previous: record.source ? record.choices : null,
    });
    const offered = offeredVariantIds(sizes);
    await deps.saveSizes({ designId: design.id, adminId, choices: toChoices(sizes), offered, source, reason: "judged" });
    return { ok: true, sizes, offered, source, replaced: false };
  }

  // A replacement: only a picture an administrator uploaded for this design, with the tick.
  if (!(await deps.rightsRecorded(design.id, image))) {
    return { ok: false, status: 404, message: REPLACE_NOT_STARTED_MESSAGE };
  }
  const imagePath = await deps.imagePath(image);
  if (!imagePath) return { ok: false, status: 404, message: REPLACE_NOT_STARTED_MESSAGE };
  const source = await deps.printOriginalSize(image);
  if (!source) {
    return {
      ok: false,
      status: 409,
      message: "The print file of the new image has not been stored. Nothing was changed: the design keeps its earlier image. Use “Replace image” again.",
    };
  }
  // A new picture: judged afresh, nothing carried over from the earlier one.
  const sizes = judgeSizes(source, await deps.sizesOfDesign(design.id));
  const offered = offeredVariantIds(sizes);
  if (design.published && offered.length === 0) return { ok: false, status: 409, message: REPLACE_NEEDS_SIZE_MESSAGE };
  await deps.switchImage({ designId: design.id, imageId: image, imagePath, adminId, source, choices: toChoices(sizes), offered });
  await deps.attachImage(image, design.id).catch(() => undefined);
  return { ok: true, sizes, offered, source, replaced: true };
}

/**
 * What is wrong with a choice of sizes, as one sentence; null when nothing is. Each chosen
 * size must be one of the product's sizes (`current`) and have stored dimensions; none may be
 * named twice; with `requireOne`, at least one must be chosen.
 */
export function wantedSizesProblem(
  wanted: ReadonlyArray<{ variantId: unknown; mode?: unknown }>,
  current: readonly SizeToJudge[],
  requireOne: boolean
): string | null {
  const known = new Map(current.map((size) => [size.variantId, size]));
  const seen = new Set<string>();
  for (const entry of wanted) {
    if (typeof entry.variantId !== "string") return SIZE_NOT_OF_PRODUCT_MESSAGE;
    const size = known.get(entry.variantId);
    if (!size || seen.has(entry.variantId)) return SIZE_NOT_OF_PRODUCT_MESSAGE;
    if (!positive(size.widthMm) || !positive(size.heightMm)) return SIZE_HAS_NO_DIMENSIONS_MESSAGE;
    seen.add(entry.variantId);
  }
  if (requireOne && seen.size === 0) return CHOOSE_ONE_SIZE_MESSAGE;
  return null;
}

/**
 * Judges every size against the stored print original and records which are switched on.
 * With `wanted` the administrator's own choice is recorded (which sizes, and for each how the
 * artwork sits); without it the sizes are checked again, keeping his choices for every size
 * whose dimensions have not changed. His choice may not leave a published design with no
 * size; a re-check may (the shop then stops showing the design until a size is on again).
 *
 * `options.strict` (the Buy Now tab): the choice is checked before anything is stored. Every
 * chosen size must be one of the design's product's sizes and have stored dimensions; with
 * `options.requireOne`, at least one must be chosen. A choice that fails changes nothing.
 */
export async function setUploadedDesignSizes(
  deps: SizesDeps,
  designId: unknown,
  adminId: string,
  wanted?: ReadonlyArray<{ variantId: unknown; mode?: unknown }>,
  options: { strict?: boolean; requireOne?: boolean } = {}
): Promise<SizesResult> {
  const loaded = await loadUploadedDesign(deps, designId);
  if (!loaded.ok) return loaded;
  const design = loaded.design;
  const record = await deps.findRecord(design.id);
  if (!record) return { ok: false, status: 409, message: NO_RECORD_MESSAGE };
  // The judgement belongs to one picture: the one the design shows.
  if (catalogImageIdOf(design.images[0] ?? "") !== record.imageId) {
    return { ok: false, status: 409, message: RECORD_MISMATCH_MESSAGE };
  }
  const source = await deps.printOriginalSize(record.imageId);
  if (!source) return { ok: false, status: 409, message: NO_PRINT_FILE_MESSAGE };
  const current = await deps.sizesOfDesign(design.id);
  const chosen = wanted !== undefined;
  if (chosen && options.strict) {
    const problem = wantedSizesProblem(wanted, current, options.requireOne === true);
    if (problem) return { ok: false, status: 409, message: problem };
  }
  const sizes = chosen ? judgeSizes(source, current, { previous: record.choices, wanted }) : judgeSizes(source, current, { previous: record.choices });
  const offered = offeredVariantIds(sizes);
  if (chosen && design.published && offered.length === 0) {
    return { ok: false, status: 409, message: PUBLISHED_NEEDS_SIZE_MESSAGE };
  }
  await deps.saveSizes({
    designId: design.id,
    adminId,
    choices: toChoices(sizes),
    offered,
    source,
    reason: chosen ? "chosen" : "rechecked",
  });
  return { ok: true, sizes, offered, source, replaced: false };
}
