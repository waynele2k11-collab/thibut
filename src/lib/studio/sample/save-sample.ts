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
}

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
  return { ok: true, input: { title, description, division, subcategory, productIds, published } };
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
  /** Decodes, re-writes and privately stores the image. Null reason text is safe to show. */
  storeImage(bytes: Uint8Array): Promise<{ ok: true; image: StoredSampleImage } | { ok: false; message: string }>;
  removeStoredImage(objectKey: string): Promise<void>;
  /** A subcategory by its full slug (`<division>-<sub>`), only when its parent is that division. */
  findSubcategory(division: DivisionSlug, fullSlug: string): Promise<SampleCategory | null>;
  /** Creates a subcategory that the reference list names but the database does not have yet. */
  createSubcategory(division: DivisionSlug, fullSlug: string, name: string, sortOrder: number): Promise<SampleCategory | null>;
  recordImage(image: StoredSampleImage): Promise<{ id: string }>;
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

export type SaveSampleResult =
  | { ok: true; designId: string; slug: string; title: string; published: boolean; imagePath: string }
  | { ok: false; status: 400 | 503; message: string };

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

  // The category must exist under the chosen division, or be one the reference list names.
  const fullSlug = categorySlug(input.division, input.subcategory);
  let category = await deps.findSubcategory(input.division, fullSlug);
  if (!category) {
    const division = DIVISIONS.find((d) => d.slug === input.division);
    const index = division ? division.subcategories.findIndex((s) => s.slug === input.subcategory) : -1;
    if (!division || index < 0) {
      return { ok: false, status: 400, message: "That subcategory does not exist." };
    }
    category = await deps.createSubcategory(input.division, fullSlug, division.subcategories[index].name, index);
  }
  if (!category) return { ok: false, status: 400, message: "That subcategory does not exist." };
  if (!category.active) {
    return { ok: false, status: 400, message: "That subcategory is switched off. Switch it on in Catalog, Categories first." };
  }

  const stored = await deps.storeImage(imageBytes);
  if (!stored.ok) return { ok: false, status: 503, message: stored.message };
  let imageRow: { id: string };
  try {
    imageRow = await deps.recordImage(stored.image);
  } catch {
    await deps.removeStoredImage(stored.image.objectKey).catch(() => undefined);
    return { ok: false, status: 503, message: "The sample could not be saved. Try again." };
  }
  const imagePath = catalogImagePath(imageRow.id, stored.image.mimeType);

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
