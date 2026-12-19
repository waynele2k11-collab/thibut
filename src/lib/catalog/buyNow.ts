/**
 * The admin's "Buy Now" tab (Catalog, Buy Now): finished artwork uploaded and sold as it is.
 * Pure: no database, no framework. The upload itself, its sizes and its print file are in
 * uploadedDesign.ts; this file holds what the tab adds to them.
 *
 * Founder's decisions, 17 December 2026:
 *  - the sizes a design is sold in are ticked at upload, from the product's own price list
 *    (no price of its own per design);
 *  - a new design is saved hidden unless "Publish now" is ticked;
 *  - a Vietnamese title and description may be typed (or drafted with the "Translate to
 *    Vietnamese" button, src/lib/design-help/translate.ts) and are stored only on Save;
 *  - on the shop the design is sold as it is: Buy Now, the sizes ticked here, and one note.
 */
import {
  VIETNAMESE_DESCRIPTION_MAX,
  VIETNAMESE_NAME_MAX,
  tidyText,
  type VietnameseChange,
} from "./vietnameseText";

/** The address of the tab, under the admin area (adminPath adds the rest). */
export const BUY_NOW_TAB_PATH = "/catalog/buy-now";
export const DESIGNS_TAB_PATH = "/catalog/designs";

/**
 * What "hidden from the shop" is in the database: the two values a save with "published" off
 * writes. "Hide from the shop" writes these and nothing else (review L1).
 */
export const HIDDEN_DESIGN_DATA = { status: "PAUSED", visibility: "PRIVATE" } as const;

/** The hidden field a form of the Buy Now tab posts, so its answer comes back to that tab. */
export const RETURN_TO_FIELD = "returnTo";
export const RETURN_TO_BUY_NOW = "buy-now";

/**
 * Where an action of the designs or Buy Now tab sends the administrator afterwards. Only the
 * two tabs: the posted value is compared, never used as an address.
 */
export function catalogReturnPath(posted: unknown): typeof BUY_NOW_TAB_PATH | typeof DESIGNS_TAB_PATH {
  return posted === RETURN_TO_BUY_NOW ? BUY_NOW_TAB_PATH : DESIGNS_TAB_PATH;
}

/** The keys of the upload's details that carry the optional Vietnamese text. */
export const UPLOAD_VI_TITLE_FIELD = "titleVi";
export const UPLOAD_VI_DESCRIPTION_FIELD = "descriptionVi";

export type UploadVietnameseResult =
  /** `descriptionDropped`: a Vietnamese description was sent for a design with no English description; it is not stored. */
  | { ok: true; change: VietnameseChange; descriptionDropped: boolean }
  | { ok: false; message: string };

/**
 * The Vietnamese title and description sent with a new upload, as the change to store once
 * the design exists. Each is optional; an empty one stores nothing (the Vietnamese page then
 * shows the English). Checked before anything is stored. `english` is the title and
 * description exactly as the design is saved with, so the Vietnamese counts for that English.
 */
export function parseUploadVietnamese(
  details: unknown,
  english: { title: string; description: string }
): UploadVietnameseResult {
  const record = typeof details === "object" && details !== null && !Array.isArray(details) ? (details as Record<string, unknown>) : {};
  const read = (key: string): string | null => {
    const value = Object.hasOwn(record, key) ? record[key] : undefined;
    if (value === undefined || value === null) return "";
    return typeof value === "string" && value.length <= 4000 ? tidyText(value) : null;
  };
  const title = read(UPLOAD_VI_TITLE_FIELD);
  const description = read(UPLOAD_VI_DESCRIPTION_FIELD);
  if (title === null || [...title].length > VIETNAMESE_NAME_MAX) {
    return { ok: false, message: `Keep the Vietnamese title to ${VIETNAMESE_NAME_MAX} characters.` };
  }
  if (description === null || [...description].length > VIETNAMESE_DESCRIPTION_MAX) {
    return { ok: false, message: `Keep the Vietnamese description to ${VIETNAMESE_DESCRIPTION_MAX} characters.` };
  }
  const change: VietnameseChange = {};
  if (title) change.name = { text: title, english: tidyText(english.title) };
  // A Vietnamese description is kept only for an English description that exists.
  const hasEnglishDescription = tidyText(english.description).length > 0;
  if (description && hasEnglishDescription) {
    change.description = { text: description, english: tidyText(english.description) };
  }
  return { ok: true, change, descriptionDropped: description.length > 0 && !hasEnglishDescription };
}

/** Said when a Vietnamese description was typed for a design that has no English description. */
export const VI_DESCRIPTION_NEEDS_ENGLISH_NOTE =
  "The Vietnamese description was not stored, because the design has no English description for it to translate.";

/** One size of a product as the upload form offers it: name, real dimensions and price. */
export interface BuyNowSizeOption {
  variantId: string;
  /** "Small · 4 × 4 in (10 × 10 cm)", or the name alone when the size has no dimensions. */
  label: string;
  /** The single-sided price from Catalog, Products & Prices, as text ("$49.00"). */
  price: string;
}

/**
 * What the upload sends as the administrator's choice of sizes: the ticked sizes, each the
 * way the artwork sits on it ("fit" unless he chose "fill"). Sizes that cannot be judged
 * (no dimensions) are never sent.
 */
export function chosenSizes(
  ticked: Readonly<Record<string, boolean>>,
  modes: Readonly<Record<string, "fit" | "fill">>,
  fits: ReadonlyArray<{ variantId: string; known: boolean; defaultOn: boolean }>
): Array<{ variantId: string; mode: "fit" | "fill" }> {
  return fits
    .filter((fit) => fit.known && (ticked[fit.variantId] ?? fit.defaultOn))
    .map((fit) => ({ variantId: fit.variantId, mode: modes[fit.variantId] === "fill" ? "fill" : "fit" }));
}
