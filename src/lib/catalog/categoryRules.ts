/**
 * Rules for category administration: names, descriptions, addresses, positions and when a
 * category may be deleted. Pure: no database, no framework.
 */
import { DIVISION_SLUGS, isDivisionSlug, type DivisionSlug } from "./divisions";

export const CATEGORY_NAME_MIN = 2;
export const CATEGORY_NAME_MAX = 80;
export const CATEGORY_DESCRIPTION_MAX = 300;
/** The part of an address after the division, for example "wall-art". */
export const CATEGORY_SEGMENT_MAX = 60;
export const CATEGORY_SEGMENT_FALLBACK = "category";
/** How many numbered names are tried before giving up on a free address. */
export const CATEGORY_SLUG_ATTEMPTS = 50;

const SEGMENT_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Words a category address may not be. A category only ever lives at
 * `/shop/<division>/<segment>`, so none of these could shadow a real page; they are kept out
 * so an address never reads like one ("/shop/living/living", "/shop/personal/cart").
 */
export const RESERVED_SEGMENTS: readonly string[] = [
  ...DIVISION_SLUGS,
  "about",
  "adm",
  "admin",
  "api",
  "artists",
  "auth",
  "business-partners",
  "cart",
  "catalog-image",
  "checkout",
  "counter-display",
  "create",
  "cultural-guide",
  "custom",
  "design",
  "gallery",
  "how-it-works",
  "legal",
  "licensing",
  "orders",
  "partners",
  "r",
  "robots",
  "shop",
  "sitemap",
  "studio",
  "style",
  "support",
  "terms",
  "verse-library",
  "verses",
  // The Vietnamese pages live under /vi (src/i18n/locale.ts).
  "vi",
];

export function isReservedSegment(segment: string): boolean {
  return RESERVED_SEGMENTS.includes(segment);
}
// Control characters, zero-width characters, soft hyphen, bidi controls, BOM.
const HIDDEN_CHARACTERS = /[\u0000-\u001F\u007F-\u009F­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

function tidy(raw: unknown): string {
  return (typeof raw === "string" ? raw : "")
    .normalize("NFC")
    .replace(HIDDEN_CHARACTERS, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

export function checkCategoryName(raw: unknown): Checked<string> {
  const name = tidy(raw);
  const length = [...name].length;
  if (length < CATEGORY_NAME_MIN || length > CATEGORY_NAME_MAX) {
    return { ok: false, message: `Enter a name of ${CATEGORY_NAME_MIN} to ${CATEGORY_NAME_MAX} characters.` };
  }
  return { ok: true, value: name };
}

/** An empty description is allowed and stored as null. */
export function checkCategoryDescription(raw: unknown): Checked<string | null> {
  const text = tidy(raw);
  if ([...text].length > CATEGORY_DESCRIPTION_MAX) {
    return { ok: false, message: `Keep the description to ${CATEGORY_DESCRIPTION_MAX} characters.` };
  }
  return { ok: true, value: text.length > 0 ? text : null };
}

/**
 * An address segment made from any text. Vietnamese letters lose their marks (đ becomes d),
 * anything outside a-z and 0-9 becomes a dash. Never fails: text with nothing usable left
 * (Chinese characters only, an emoji) becomes "category".
 */
function plainSegment(text: unknown): string {
  return (typeof text === "string" ? text : "")
    // NFKD also unfolds full-width letters and ligatures ("Ａ" to "A", "ﬁ" to "fi") before
    // the marks are dropped, so they are kept instead of being cut out of the address.
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, CATEGORY_SEGMENT_MAX)
    .replace(/-+$/g, "");
}

export function categorySegmentFromText(text: unknown): string {
  const plain = plainSegment(text);
  return plain.length > 0 ? plain : CATEGORY_SEGMENT_FALLBACK;
}

/**
 * An address the administrator typed. Empty means "make one from the name" (null). Typed
 * text is tidied the same way as a name; it is refused only when nothing usable is left.
 */
export function checkTypedSegment(raw: unknown): Checked<string | null> {
  const typed = tidy(raw);
  if (typed.length === 0) return { ok: true, value: null };
  if ([...typed].length > 120) return { ok: false, message: "That address is too long." };
  const segment = plainSegment(typed);
  if (segment.length === 0 || !SEGMENT_PATTERN.test(segment)) {
    return { ok: false, message: "Use letters a to z, digits and dashes in the address." };
  }
  // A segment that is itself a collection name would read as "/living/living".
  if (isDivisionSlug(segment)) {
    return { ok: false, message: "That address is the name of a collection. Choose another." };
  }
  if (isReservedSegment(segment)) {
    return { ok: false, message: "That address is the name of another page of the shop. Choose another." };
  }
  return { ok: true, value: segment };
}

export function checkDivision(raw: unknown): Checked<DivisionSlug> {
  const value = typeof raw === "string" ? raw : "";
  return isDivisionSlug(value)
    ? { ok: true, value }
    : { ok: false, message: "Choose a division." };
}

/** Category.slug is unique across the table, so subcategories are stored as `<division>-<segment>`. */
export function storedCategorySlug(division: DivisionSlug, segment: string): string {
  return `${division}-${segment}`;
}

/** The nth name to try: the plain segment first, then "-2", "-3" and so on. */
export function categorySegmentCandidate(base: string, attempt: number): string {
  if (attempt <= 0) return base;
  const suffix = `-${attempt + 1}`;
  return `${base.slice(0, CATEGORY_SEGMENT_MAX - suffix.length).replace(/-+$/g, "")}${suffix}`;
}

/**
 * The first free segment for `base`, or null when every numbered name is taken. A reserved
 * word (a collection name, another page's name) is never handed out: "Living" in Personal
 * becomes "living-2".
 */
export async function firstFreeSegment(
  base: string,
  isTaken: (segment: string) => Promise<boolean>
): Promise<string | null> {
  for (let attempt = 0; attempt < CATEGORY_SLUG_ATTEMPTS; attempt += 1) {
    const candidate = categorySegmentCandidate(base, attempt);
    if (isReservedSegment(candidate)) continue;
    if (!(await isTaken(candidate))) return candidate;
  }
  return null;
}

export type MoveDirection = "up" | "down";

export function checkDirection(raw: unknown): Checked<MoveDirection> {
  return raw === "up" || raw === "down"
    ? { ok: true, value: raw }
    : { ok: false, message: "Choose up or down." };
}

/**
 * The ids in their new order after moving one a step up or down, or null when it is already
 * at that end (or is not in the list).
 */
export function reorderIds(ids: readonly string[], id: string, direction: MoveDirection): string[] | null {
  const from = ids.indexOf(id);
  if (from < 0) return null;
  const to = direction === "up" ? from - 1 : from + 1;
  if (to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export type DeleteDecision =
  | { allowed: true }
  | { allowed: false; reason: "has-designs" | "has-requests"; message: string };

/**
 * A subcategory can be deleted only when nothing refers to it. Designs are never deleted
 * with a category: they are moved first, or the category is hidden instead.
 */
export function deleteDecision(counts: { designs: number; requests: number }): DeleteDecision {
  if (counts.designs > 0) {
    const noun = counts.designs === 1 ? "design" : "designs";
    return {
      allowed: false,
      reason: "has-designs",
      message: `This category has ${counts.designs} ${noun}. Hide it instead, or move its ${noun} to another category and then delete it.`,
    };
  }
  if (counts.requests > 0) {
    const noun = counts.requests === 1 ? "custom request names" : "custom requests name";
    return {
      allowed: false,
      reason: "has-requests",
      message: `${counts.requests} ${noun} this category. Hide it instead; the requests keep it.`,
    };
  }
  return { allowed: true };
}

/** Position of a division in the fixed list, used to order the seed. */
export function divisionSeedOrder(slug: DivisionSlug): number {
  return DIVISION_SLUGS.indexOf(slug);
}
