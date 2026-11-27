/**
 * "Save as sample" from the Admin Studio: one composed image becomes a catalog design shown as
 * a concept render in the division and subcategory the admin chose. Pure rules and one use
 * case; storage and the database sit behind the ports so this is tested with fakes.
 */
import { catalogImagePath } from "../../catalog/catalogImages";
import { DIVISIONS, categorySlug, isDivisionSlug, type DivisionSlug } from "../../catalog/divisions";

export const SAMPLE_TITLE_MIN = 3;
export const SAMPLE_TITLE_MAX = 140;
export const SAMPLE_DESCRIPTION_MAX = 1000;
export const SAMPLE_MAX_PRODUCTS = 20;
/** One request must stay under the host's 4.5 MB limit; the image may use 4 MB of it. */
export const SAMPLE_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const SAMPLE_IMAGE_MAX_LABEL = "4 MB";
export const SAMPLE_BODY_MAX_BYTES = SAMPLE_IMAGE_MAX_BYTES + 64 * 1024;
/** Decoded pixels allowed per side; a sample is exported at 2000 pixels. */
export const SAMPLE_IMAGE_MAX_DIMENSION = 4096;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUB_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

export interface SampleInput {
  title: string;
  description: string;
  division: DivisionSlug;
  /** The subcategory's slug inside its division, for example "faith-blessings". */
  subcategory: string;
  productIds: string[];
  published: boolean;
  /**
   * Made by the dialog for one save. The server stores it with the image; a second request
   * with the same key is refused, so a double click cannot make two designs.
   */
  saveKey: string;
}

export const SAMPLE_EMPTY_MESSAGE =
  "The stage is empty. Type some brush text or add an image before saving a sample.";
export const SAMPLE_DUPLICATE_MESSAGE =
  "This sample is already saved. Change something on the stage or in the details to save it again.";

export type SampleInputResult = { ok: true; input: SampleInput } | { ok: false; message: string };

function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.normalize("NFC").replace(HIDDEN, "").replace(/\r\n?/g, "\n").trim();
  return text.length <= max ? text : null;
}

/**
 * Checks what the dialog sent. Unknown keys are ignored, never copied; the status is a draft
 * unless `published` is exactly true.
 */
export function parseSampleInput(raw: unknown): SampleInputResult {
  const refuse = (message: string): SampleInputResult => ({ ok: false, message });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse("The sample details could not be read.");
  const record = raw as Record<string, unknown>;
  const get = (key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);

  const title = cleanText(get("title"), SAMPLE_TITLE_MAX);
  if (title === null || title.length < SAMPLE_TITLE_MIN) {
    return refuse(`The title must be ${SAMPLE_TITLE_MIN} to ${SAMPLE_TITLE_MAX} characters.`);
  }
  const description = cleanText(get("description") ?? "", SAMPLE_DESCRIPTION_MAX);
  if (description === null) return refuse("The description must be 1,000 characters or fewer.");

  const division = get("division");
  if (typeof division !== "string" || !isDivisionSlug(division)) {
    return refuse("Choose Personal, Business or Living.");
  }
  const subcategory = get("subcategory");
  if (typeof subcategory !== "string" || subcategory.length > 60 || !SUB_SLUG.test(subcategory)) {
    return refuse("Choose a subcategory.");
  }

  const rawProducts = get("productIds") ?? [];
  if (!Array.isArray(rawProducts) || rawProducts.length > SAMPLE_MAX_PRODUCTS) return refuse("Choose valid products.");
  const productIds: string[] = [];
  for (const id of rawProducts) {
    if (typeof id !== "string" || !UUID.test(id)) return refuse("Choose valid products.");
    if (!productIds.includes(id)) productIds.push(id);
  }
  const published = get("published") === true;
  if (published && productIds.length === 0) {
    return refuse("To publish a sample, choose at least one product it is offered on. Or save it as a draft.");
  }
  const saveKey = get("saveKey");
  if (typeof saveKey !== "string" || !UUID.test(saveKey)) {
    return refuse("The sample details could not be read. Close the save panel, open it again and save.");
  }
  // What the stage held when the picture was made. A stage with neither brush text nor an
  // image is a blank picture: it is never saved, as a draft or published.
  const content = get("content");
  const contentRecord =
    typeof content === "object" && content !== null && !Array.isArray(content)
      ? (content as Record<string, unknown>)
      : {};
  const hasText = Object.hasOwn(contentRecord, "hasText") && contentRecord.hasText === true;
  const imageCount = Object.hasOwn(contentRecord, "imageCount") ? contentRecord.imageCount : 0;
  const hasImage = typeof imageCount === "number" && Number.isInteger(imageCount) && imageCount >= 1 && imageCount <= 3;
  if (!hasText && !hasImage) return refuse(SAMPLE_EMPTY_MESSAGE);
  return {
    ok: true,
    input: { title, description, division, subcategory, productIds, published, saveKey: saveKey.toLowerCase() },
  };
}

export interface StoredSampleImage {
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface SampleCategory {
  id: string;
  active: boolean;
}

export interface SaveSampleDeps {
  /**
   * Decodes, re-writes and privately stores the image. The message is safe to show.
   * `reason` tells a picture that cannot be read ("bad-image") from storage being unavailable.
   */
  storeImage(
    bytes: Uint8Array
  ): Promise<
    { ok: true; image: StoredSampleImage } | { ok: false; reason: "bad-image" | "unavailable"; message: string }
  >;
  /** True when an image was already recorded for this save key. */
  saveKeyUsed(saveKey: string): Promise<boolean>;
  /** The design rules that need the database, checked before anything is stored. */
  checkDesignInputs(productIds: readonly string[]): Promise<{ ok: true } | { ok: false; message: string }>;
  removeStoredImage(objectKey: string): Promise<void>;
  /** A subcategory by its full slug (`<division>-<sub>`), only when its parent is that division. */
  findSubcategory(division: DivisionSlug, fullSlug: string): Promise<SampleCategory | null>;
  /** Creates a subcategory that the reference list names but the database does not have yet. */
  createSubcategory(division: DivisionSlug, fullSlug: string, name: string, sortOrder: number): Promise<SampleCategory | null>;
  /** Throws `SaveKeyTakenError` when the save key was recorded by another request meanwhile. */
  recordImage(image: StoredSampleImage, saveKey: string): Promise<{ id: string }>;
  attachImage(imageId: string, designId: string): Promise<void>;
  discardImage(imageId: string): Promise<void>;
  /** The existing catalog design service. */
  saveDesign(input: {
    title: string;
    description: string;
    categoryId: string;
    imageKind: "CONCEPT_RENDER";
    images: string;
    productIds: string[];
    published: boolean;
  }): Promise<{ ok: true; designId: string; slug: string } | { ok: false; message: string }>;
}

/** Thrown by `recordImage` when the unique save key already has a row. */
export class SaveKeyTakenError extends Error {
  constructor() {
    super("Save key already used");
    this.name = "SaveKeyTakenError";
  }
}

export type SaveSampleResult =
  | { ok: true; designId: string; slug: string; title: string; published: boolean; imagePath: string }
  | { ok: false; status: 400 | 409 | 422 | 503; message: string };

/**
 * Stores the image, then creates the design. If the design cannot be created, the stored image
 * and its record are removed again, so a failed save leaves nothing behind.
 */
export async function saveStudioSample(
  deps: SaveSampleDeps,
  rawInput: unknown,
  imageBytes: Uint8Array
): Promise<SaveSampleResult> {
  const parsed = parseSampleInput(rawInput);
  if (!parsed.ok) return { ok: false, status: 400, message: parsed.message };
  const input = parsed.input;
  if (!(imageBytes instanceof Uint8Array) || imageBytes.byteLength === 0) {
    return { ok: false, status: 400, message: "The sample image is missing." };
  }
  if (imageBytes.byteLength > SAMPLE_IMAGE_MAX_BYTES) {
    return { ok: false, status: 400, message: `The sample image is larger than ${SAMPLE_IMAGE_MAX_LABEL}.` };
  }

  // Everything that can refuse the save is checked before anything is stored or created.
  // The category must exist under the chosen division, or be one the reference list names.
  const fullSlug = categorySlug(input.division, input.subcategory);
  let category = await deps.findSubcategory(input.division, fullSlug);
  const division = DIVISIONS.find((d) => d.slug === input.division);
  const listedIndex = division ? division.subcategories.findIndex((s) => s.slug === input.subcategory) : -1;
  if (!category && (!division || listedIndex < 0)) {
    return { ok: false, status: 400, message: "That subcategory does not exist." };
  }
  if (category && !category.active) {
    return { ok: false, status: 400, message: "That subcategory is switched off. Switch it on in Catalog, Categories first." };
  }
  const designCheck = await deps.checkDesignInputs(input.productIds);
  if (!designCheck.ok) return { ok: false, status: 400, message: designCheck.message };
  if (await deps.saveKeyUsed(input.saveKey)) {
    return { ok: false, status: 409, message: SAMPLE_DUPLICATE_MESSAGE };
  }

  if (!category && division && listedIndex >= 0) {
    category = await deps.createSubcategory(
      input.division,
      fullSlug,
      division.subcategories[listedIndex].name,
      listedIndex
    );
  }
  if (!category) return { ok: false, status: 400, message: "That subcategory does not exist." };
  if (!category.active) {
    return { ok: false, status: 400, message: "That subcategory is switched off. Switch it on in Catalog, Categories first." };
  }

  const stored = await deps.storeImage(imageBytes);
  if (!stored.ok) {
    return { ok: false, status: stored.reason === "bad-image" ? 422 : 503, message: stored.message };
  }
  let imageRow: { id: string };
  try {
    imageRow = await deps.recordImage(stored.image, input.saveKey);
  } catch (error: unknown) {
    await deps.removeStoredImage(stored.image.objectKey).catch(() => undefined);
    if (error instanceof SaveKeyTakenError) {
      return { ok: false, status: 409, message: SAMPLE_DUPLICATE_MESSAGE };
    }
    return { ok: false, status: 503, message: "The sample could not be saved. Try again." };
  }
  const imagePath = catalogImagePath({ id: imageRow.id, ...stored.image });

  const undo = async () => {
    await deps.discardImage(imageRow.id).catch(() => undefined);
    await deps.removeStoredImage(stored.image.objectKey).catch(() => undefined);
  };
  if (!imagePath) {
    await undo();
    return { ok: false, status: 400, message: "The sample image could not be used." };
  }

  let saved: Awaited<ReturnType<SaveSampleDeps["saveDesign"]>>;
  try {
    saved = await deps.saveDesign({
      title: input.title,
      description: input.description,
      categoryId: category.id,
      // A sample is a picture of an idea, never a photograph of a finished piece (BRD APR-009).
      imageKind: "CONCEPT_RENDER",
      images: imagePath,
      productIds: input.productIds,
      published: input.published,
    });
  } catch {
    await undo();
    return { ok: false, status: 503, message: "The sample could not be saved. Try again." };
  }
  if (!saved.ok) {
    await undo();
    return { ok: false, status: 400, message: saved.message };
  }
  await deps.attachImage(imageRow.id, saved.designId).catch(() => undefined);
  return {
    ok: true,
    designId: saved.designId,
    slug: saved.slug,
    title: input.title,
    published: input.published,
    imagePath,
  };
}
