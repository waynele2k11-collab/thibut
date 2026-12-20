/**
 * The two lists the administrator manages for artists and their works (stage A1 of the
 * artist area, docs/PHASE2_PLAN.md, founder's decisions of 20 December 2026). Pure: no
 * database, no framework.
 *
 *  - STYLE says how a work is made: calligraphy, painting, illustration to start.
 *  - SPECIALTY says what it is for: wall art, t-shirt design, logo and signage to start.
 *
 * An artist can have several of each, and so can a work: a t-shirt design can be an
 * illustration with calligraphy. Each value has an English and a Vietnamese name, an
 * address word (the end of /artists/style/<word> or /artists/specialty/<word>), an order
 * and a hide switch. A hidden value is on no public page and in no form; nothing that uses
 * it is changed. The tables are in migration 0023.
 *
 * The three fixed style codes of migration 0021 (CALLIGRAPHY, ART, ILLUSTRATION) map to the
 * three starting styles by address word; the old columns keep receiving the matching code,
 * so code older than the lists still reads something true (LEGACY_STYLE_SLUG below).
 */

export const ART_LIST_KINDS = ["style", "specialty"] as const;
export type ArtListKind = (typeof ART_LIST_KINDS)[number];

export function isArtListKind(value: unknown): value is ArtListKind {
  return value === "style" || value === "specialty";
}

/** A list value as a page or a form may use it. */
export interface ArtListValue {
  id: string;
  slug: string;
  nameEn: string;
  nameVi: string;
}

/** A list value as the administrator manages it. */
export interface ArtListRow extends ArtListValue {
  sortOrder: number;
  hidden: boolean;
}

export interface ArtLists {
  styles: ArtListValue[];
  specialties: ArtListValue[];
}

export const NO_ART_LISTS: ArtLists = { styles: [], specialties: [] };

/** The values an artist or a work has, in the lists' own order. */
export interface ArtListChoice {
  styles: ArtListValue[];
  specialties: ArtListValue[];
}

type Language = "en" | "vi";

/** A value's name in the page's language (the other one when that is empty). */
export function artListName(locale: Language, value: Pick<ArtListValue, "nameEn" | "nameVi">): string {
  const english = value.nameEn.trim();
  const vietnamese = value.nameVi.trim();
  return locale === "vi" ? vietnamese || english : english || vietnamese;
}

/** "Calligraphy · Illustration": the names of several values in one line. */
export function artListNames(locale: Language, values: readonly Pick<ArtListValue, "nameEn" | "nameVi">[]): string {
  return values.map((value) => artListName(locale, value)).join(" · ");
}

// ---------------------------------------------------------------- ids and address words

/** An id as the database holds it: a UUID, or one of the migration's own ("style-calligraphy"). */
const LIST_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export function isArtListId(value: unknown): value is string {
  return typeof value === "string" && LIST_ID.test(value);
}

export const ART_LIST_SLUG_MAX = 40;
export const ART_LIST_NAME_MAX = 40;
const LIST_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Words a value's address can never be: they would read as a page of their own. */
export const RESERVED_ART_LIST_SLUGS = ["all", "new", "edit", "index", "admin", "style", "specialty", "apply"] as const;

export function isValidArtListSlug(slug: unknown): slug is string {
  return (
    typeof slug === "string" &&
    slug.length >= 2 &&
    slug.length <= ART_LIST_SLUG_MAX &&
    LIST_SLUG.test(slug) &&
    !(RESERVED_ART_LIST_SLUGS as readonly string[]).includes(slug)
  );
}

/** The address word made from an English name: "T-shirt design" becomes "t-shirt-design". */
export function artListSlugFromName(name: string): string {
  return String(name ?? "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, ART_LIST_SLUG_MAX)
    .replace(/-+$/g, "");
}

// ---------------------------------------------------------------- the old fixed codes

/** Migration 0021's three style codes and the starting style each one is. */
export const LEGACY_STYLE_SLUG = {
  CALLIGRAPHY: "calligraphy",
  ART: "painting",
  ILLUSTRATION: "illustration",
} as const;
export type LegacyStyleCode = keyof typeof LEGACY_STYLE_SLUG;
const LEGACY_CODES = Object.keys(LEGACY_STYLE_SLUG) as LegacyStyleCode[];

/**
 * The old codes for a set of styles, in the old fixed order: what the two columns of
 * migration 0021 keep receiving. A style with no old code (one the administrator added)
 * gives none.
 */
export function legacyStyleCodes(styles: readonly Pick<ArtListValue, "slug">[]): LegacyStyleCode[] {
  const slugs = new Set(styles.map((style) => style.slug));
  return LEGACY_CODES.filter((code) => slugs.has(LEGACY_STYLE_SLUG[code]));
}

// ---------------------------------------------------------------- what a form sent

function line(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function ticked(value: unknown): boolean {
  return value === true || value === "on" || value === "1" || value === "true";
}

/** The most values of one list a form may tick. */
export const ART_LIST_CHOICE_MAX = 12;

/**
 * The ids ticked in a form: boxes named "<prefix>_<id>" (for example "style_<id>"). Only
 * well-formed ids, without repeats, at most ART_LIST_CHOICE_MAX. Whether each id is a value
 * of the list is checked against the list itself (chosenFrom below).
 */
export function tickedArtListIds(fields: Readonly<Record<string, unknown>>, prefix: "style" | "specialty"): string[] {
  const ids: string[] = [];
  const start = `${prefix}_`;
  for (const [key, value] of Object.entries(fields)) {
    if (!key.startsWith(start) || !ticked(value)) continue;
    const id = key.slice(start.length);
    if (isArtListId(id) && !ids.includes(id)) ids.push(id);
    if (ids.length === ART_LIST_CHOICE_MAX) break;
  }
  return ids;
}

/** Ids sent as a plain list (a script's own array): well-formed ones, without repeats. */
export function artListIdsOf(value: unknown): string[] {
  const given = Array.isArray(value) ? value : [];
  const ids: string[] = [];
  for (const item of given) {
    if (isArtListId(item) && !ids.includes(item)) ids.push(item);
    if (ids.length === ART_LIST_CHOICE_MAX) break;
  }
  return ids;
}

/** A form's list of ticked ids after one box changed: with `id` when ticked, without it otherwise. */
export function withArtListTick(ids: readonly string[], id: string, on: boolean): string[] {
  const rest = ids.filter((one) => one !== id);
  return on ? [...rest, id] : rest;
}

/** The values of `list` named by `ids`, in the list's own order. An id not in the list is dropped. */
export function chosenFrom<T extends ArtListValue>(list: readonly T[], ids: readonly string[]): T[] {
  const wanted = new Set(ids);
  return list.filter((value) => wanted.has(value.id));
}

export interface ArtListValueInput {
  nameEn: string;
  nameVi: string;
  slug: string;
}

export type ArtListValueInputResult = { ok: true; input: ArtListValueInput } | { ok: false; message: string };

/** What the admin's "add" or "rename" form sent for one list value, checked. */
export function parseArtListValueInput(fields: Readonly<Record<string, unknown>>): ArtListValueInputResult {
  const nameEn = line(fields.nameEn);
  const nameVi = line(fields.nameVi);
  if (nameEn.length < 2 || nameEn.length > ART_LIST_NAME_MAX) {
    return { ok: false, message: `The English name must be 2 to ${ART_LIST_NAME_MAX} characters.` };
  }
  if (nameVi.length < 2 || nameVi.length > ART_LIST_NAME_MAX) {
    return { ok: false, message: `The Vietnamese name must be 2 to ${ART_LIST_NAME_MAX} characters.` };
  }
  const typed = line(fields.slug).toLowerCase();
  const slug = typed.length > 0 ? typed : artListSlugFromName(nameEn);
  if (!isValidArtListSlug(slug)) {
    return {
      ok: false,
      message: `The address word must be 2 to ${ART_LIST_SLUG_MAX} lower-case letters, digits and single hyphens (for example t-shirt-design), and not a reserved word.`,
    };
  }
  return { ok: true, input: { nameEn, nameVi, slug } };
}

// ---------------------------------------------------------------- the Artists page's filter

/** Which artists the Artists page shows: all of them, or those with one style or specialty. */
export type ArtistsFilter = { kind: "all" } | { kind: ArtListKind; slug: string };

export const ARTISTS_STYLE_SEGMENT = "style";
export const ARTISTS_SPECIALTY_SEGMENT = "specialty";
export const ARTISTS_APPLY_SEGMENT = "apply";

/** The address of the Artists page for a filter. English; /vi goes in front for Vietnamese. */
export function artistsFilterPath(filter: ArtistsFilter): string {
  if (filter.kind === "all") return "/artists";
  return `/artists/${filter.kind === "style" ? ARTISTS_STYLE_SEGMENT : ARTISTS_SPECIALTY_SEGMENT}/${filter.slug}`;
}

export interface ArtistsFilterChoice {
  kind: ArtListKind;
  value: ArtListValue;
  /** How many shown artists have this value. */
  count: number;
}

/**
 * The choices of the Artists page's filter row: each style, then each specialty, that at
 * least one shown artist has, with how many. A value no shown artist has is left out, so the
 * row never offers an empty page. `lists` hold visible values only.
 */
export function artistsFilterChoices(
  lists: ArtLists,
  artists: ReadonlyArray<{ styles: readonly ArtListValue[]; specialties: readonly ArtListValue[] }>
): ArtistsFilterChoice[] {
  const count = (kind: ArtListKind, id: string) =>
    artists.filter((artist) => (kind === "style" ? artist.styles : artist.specialties).some((value) => value.id === id)).length;
  const choices: ArtistsFilterChoice[] = [];
  for (const value of lists.styles) {
    const found = count("style", value.id);
    if (found > 0) choices.push({ kind: "style", value, count: found });
  }
  for (const value of lists.specialties) {
    const found = count("specialty", value.id);
    if (found > 0) choices.push({ kind: "specialty", value, count: found });
  }
  return choices;
}

/** The artists a filter keeps. */
export function artistsMatching<T extends { styles: readonly ArtListValue[]; specialties: readonly ArtListValue[] }>(
  artists: readonly T[],
  filter: ArtistsFilter
): T[] {
  if (filter.kind === "all") return [...artists];
  return artists.filter((artist) =>
    (filter.kind === "style" ? artist.styles : artist.specialties).some((value) => value.slug === filter.slug)
  );
}

// ---------------------------------------------------------------- a database without 0023

/**
 * Thrown by the store when the database client was generated before the list models
 * existed: the same as "the tables are not there". A class of its own, so a mistake in the
 * code (a plain TypeError) is never read as "no migration".
 */
export class ArtListsMissingError extends Error {
  constructor(model: string) {
    super(`${model} is not available in this database client`);
    this.name = "ArtListsMissingError";
  }
}

/**
 * True when a failure means "migration 0023 has not been applied here": Prisma's codes for a
 * missing table (P2021) or column (P2022), or a client generated before the models existed.
 * Only this is read as "there are no styles and specialties"; any other failure is a failure.
 */
export function isArtListsMissing(error: unknown): boolean {
  if (error instanceof ArtListsMissingError) return true;
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return code === "P2021" || code === "P2022";
}

export const ART_LISTS_MIGRATION_TEXT =
  "Styles, specialties and artist applications are not set up in this database yet: apply migration 0023 (docs/HANDOFF.md), then reload this page.";
