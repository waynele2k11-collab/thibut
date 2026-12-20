import "server-only";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import {
  ART_LISTS_MIGRATION_TEXT,
  ArtListsMissingError,
  NO_ART_LISTS,
  chosenFrom,
  isArtListsMissing,
  isValidArtListSlug,
  type ArtListChoice,
  type ArtListKind,
  type ArtListRow,
  type ArtListValue,
  type ArtListValueInput,
  type ArtLists,
} from "./artLists";

/**
 * The style and specialty lists and who has which value (migration 0023). The tables are
 * named by hand, so this file type-checks against a database client generated before they
 * existed; tests/art-lists.test.ts checks the names against prisma/schema.prisma.
 *
 * A database without migration 0023 reads as "no styles and no specialties" on the shop's
 * pages (ArtListsMissingError, or Prisma's missing-table codes, and nothing else). The
 * admin's reads say so instead, so a missing migration is never drawn as an empty list.
 */

interface OptionRow {
  id: string;
  slug: string;
  nameEn: string;
  nameVi: string;
  sortOrder: number;
  hidden: boolean;
}

interface OptionTable {
  findMany(args: { where?: Record<string, unknown>; orderBy?: unknown; select?: Record<string, unknown> }): Promise<unknown[]>;
  findUnique(args: { where: Record<string, unknown>; select?: Record<string, unknown> }): Promise<unknown>;
  create(args: { data: Record<string, unknown> }): Promise<unknown>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
  delete(args: { where: { id: string } }): Promise<unknown>;
}

interface JoinTable {
  findMany(args: { where: Record<string, unknown>; select: Record<string, unknown> }): Promise<unknown[]>;
  count(args: { where: Record<string, unknown> }): Promise<number>;
  deleteMany(args: { where: Record<string, unknown> }): Promise<unknown>;
  createMany(args: { data: Array<Record<string, string>>; skipDuplicates?: boolean }): Promise<unknown>;
}

interface ListsDb {
  artStyleOption?: OptionTable;
  artSpecialtyOption?: OptionTable;
  artistStyle?: JoinTable;
  artistSpecialty?: JoinTable;
  designStyle?: JoinTable;
  designSpecialty?: JoinTable;
}

function table<K extends keyof ListsDb>(name: K, client: unknown = prisma): NonNullable<ListsDb[K]> {
  const found = (client as ListsDb)[name];
  // A client generated before the model existed: the same as "the table is not there".
  if (!found) throw new ArtListsMissingError(String(name));
  return found as NonNullable<ListsDb[K]>;
}

function options(kind: ArtListKind, client: unknown = prisma): OptionTable {
  return table(kind === "style" ? "artStyleOption" : "artSpecialtyOption", client);
}

const ORDER = [{ sortOrder: "asc" as const }, { nameEn: "asc" as const }];
const OPTION_SELECT = { id: true, slug: true, nameEn: true, nameVi: true, sortOrder: true, hidden: true } as const;

function toRow(row: OptionRow): ArtListRow {
  return {
    id: row.id,
    slug: row.slug,
    nameEn: row.nameEn,
    nameVi: row.nameVi,
    sortOrder: row.sortOrder,
    hidden: row.hidden,
  };
}

function toValue(row: OptionRow): ArtListValue {
  return { id: row.id, slug: row.slug, nameEn: row.nameEn, nameVi: row.nameVi };
}

/** Both lists, every value, hidden ones too. Throws when unreadable (ArtListsMissingError when not there). */
export async function readArtListRows(client: unknown = prisma): Promise<{ styles: ArtListRow[]; specialties: ArtListRow[] }> {
  const [styles, specialties] = await Promise.all([
    options("style", client).findMany({ orderBy: ORDER, select: OPTION_SELECT }),
    options("specialty", client).findMany({ orderBy: ORDER, select: OPTION_SELECT }),
  ]);
  return {
    styles: (styles as OptionRow[]).map(toRow),
    specialties: (specialties as OptionRow[]).map(toRow),
  };
}

/** The values a public page or a public form may offer: not hidden, with a well-formed address word. */
function visibleLists(rows: { styles: ArtListRow[]; specialties: ArtListRow[] }): ArtLists {
  const shown = (list: ArtListRow[]) =>
    list.filter((row) => !row.hidden && isValidArtListSlug(row.slug)).map((row) => toValue(row));
  return { styles: shown(rows.styles), specialties: shown(rows.specialties) };
}

// ---------------------------------------------------------------- the shop's reads

export const ART_LISTS_SKIPPED_LOG =
  "[art-lists] Styles and specialties could not be read (is migration 0023 applied?); pages show none.";
export const ART_LISTS_READ_FAILED_LOG =
  "[art-lists] Styles and specialties could not be read just now; this page shows none.";

/** After the tables were found missing, the shop's reads are skipped this long. */
export const ART_LISTS_READ_HOLD_MS = 60_000;
let skipUntil = 0;

/** For tests: forgets the held-back read. */
export function resetArtListReadsForTests(): void {
  skipUntil = 0;
}

async function shopRead<T>(empty: T, read: () => Promise<T>): Promise<T> {
  if (Date.now() < skipUntil) return empty;
  try {
    return await read();
  } catch (error: unknown) {
    if (isArtListsMissing(error)) {
      skipUntil = Date.now() + ART_LISTS_READ_HOLD_MS;
      console.error(ART_LISTS_SKIPPED_LOG);
    } else {
      console.error(ART_LISTS_READ_FAILED_LOG);
    }
    return empty;
  }
}

/** The visible styles and specialties, in order. Empty lists when there are none or they cannot be read. */
export function loadArtListsForShop(): Promise<ArtLists> {
  return shopRead<ArtLists>(NO_ART_LISTS, async () => visibleLists(await readArtListRows()));
}

/**
 * The visible lists, strictly: null when the tables are not there (migration 0023 missing),
 * and a throw for any other failure. For a page that must not treat "could not read" as
 * "does not exist" (a filtered Artists page, the application form).
 */
export async function loadArtListsStrict(): Promise<ArtLists | null> {
  try {
    return visibleLists(await readArtListRows());
  } catch (error: unknown) {
    if (isArtListsMissing(error)) return null;
    throw error;
  }
}

async function joinIds(
  name: "artistStyle" | "artistSpecialty" | "designStyle" | "designSpecialty",
  ownerField: "creatorId" | "designId",
  valueField: "styleId" | "specialtyId",
  ownerIds: readonly string[],
  client: unknown = prisma
): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  if (ownerIds.length === 0) return found;
  const rows = (await table(name, client).findMany({
    where: { [ownerField]: { in: [...ownerIds] } },
    select: { [ownerField]: true, [valueField]: true },
  })) as Array<Record<string, string>>;
  for (const row of rows) {
    const list = found.get(row[ownerField]) ?? [];
    list.push(row[valueField]);
    found.set(row[ownerField], list);
  }
  return found;
}

export interface ArtListIds {
  styleIds: string[];
  specialtyIds: string[];
}

/** Which values each artist has, by artist id. Throws when unreadable. */
export async function readArtistListIds(creatorIds: readonly string[], client: unknown = prisma): Promise<Map<string, ArtListIds>> {
  const [styles, specialties] = await Promise.all([
    joinIds("artistStyle", "creatorId", "styleId", creatorIds, client),
    joinIds("artistSpecialty", "creatorId", "specialtyId", creatorIds, client),
  ]);
  const found = new Map<string, ArtListIds>();
  for (const id of creatorIds) {
    found.set(id, { styleIds: styles.get(id) ?? [], specialtyIds: specialties.get(id) ?? [] });
  }
  return found;
}

/** Which values each design has, by design id. Throws when unreadable. */
export async function readDesignListIds(designIds: readonly string[], client: unknown = prisma): Promise<Map<string, ArtListIds>> {
  const [styles, specialties] = await Promise.all([
    joinIds("designStyle", "designId", "styleId", designIds, client),
    joinIds("designSpecialty", "designId", "specialtyId", designIds, client),
  ]);
  const found = new Map<string, ArtListIds>();
  for (const id of designIds) {
    found.set(id, { styleIds: styles.get(id) ?? [], specialtyIds: specialties.get(id) ?? [] });
  }
  return found;
}

const NO_CHOICE: ArtListChoice = { styles: [], specialties: [] };

function choiceOf(lists: ArtLists, ids: ArtListIds | undefined): ArtListChoice {
  if (!ids) return NO_CHOICE;
  return { styles: chosenFrom(lists.styles, ids.styleIds), specialties: chosenFrom(lists.specialties, ids.specialtyIds) };
}

/**
 * The visible styles and specialties of each artist, for the shop's pages. Never throws: an
 * artist simply has none when the lists are missing or cannot be read.
 */
export function loadArtistChoicesForShop(creatorIds: readonly string[]): Promise<Map<string, ArtListChoice>> {
  const none = new Map<string, ArtListChoice>();
  if (creatorIds.length === 0) return Promise.resolve(none);
  return shopRead(none, async () => {
    const lists = visibleLists(await readArtListRows());
    const ids = await readArtistListIds(creatorIds);
    return new Map(creatorIds.map((id) => [id, choiceOf(lists, ids.get(id))]));
  });
}

/**
 * The same, strictly, for a page whose own address depends on the answer (a filtered Artists
 * page): no choices only when the lists are not there (migration 0023 missing). Any other
 * failure throws, so a moment's trouble is never drawn as "no artist has this style" (review
 * of stage A1, L9).
 */
export async function loadArtistChoicesStrict(creatorIds: readonly string[]): Promise<Map<string, ArtListChoice>> {
  const none = new Map<string, ArtListChoice>();
  if (creatorIds.length === 0) return none;
  try {
    const lists = visibleLists(await readArtListRows());
    const ids = await readArtistListIds(creatorIds);
    return new Map(creatorIds.map((id) => [id, choiceOf(lists, ids.get(id))]));
  } catch (error: unknown) {
    if (isArtListsMissing(error)) return none;
    throw error;
  }
}

/** The visible styles and specialties of each design, for the shop's pages. Never throws. */
export function loadDesignChoicesForShop(designIds: readonly string[]): Promise<Map<string, ArtListChoice>> {
  const none = new Map<string, ArtListChoice>();
  if (designIds.length === 0) return Promise.resolve(none);
  return shopRead(none, async () => {
    const lists = visibleLists(await readArtListRows());
    const ids = await readDesignListIds(designIds);
    return new Map(designIds.map((id) => [id, choiceOf(lists, ids.get(id))]));
  });
}

// ---------------------------------------------------------------- writes for an artist or a design

/**
 * Which of the ids are values of the lists right now (hidden ones count: a hidden value that
 * an artist already has is kept). Ids that are not in a list are dropped.
 */
export async function existingArtListIds(ids: ArtListIds, client: unknown = prisma): Promise<{ styles: ArtListRow[]; specialties: ArtListRow[] }> {
  const rows = await readArtListRows(client);
  return { styles: chosenFrom(rows.styles, ids.styleIds), specialties: chosenFrom(rows.specialties, ids.specialtyIds) };
}

async function replaceJoin(
  name: "artistStyle" | "artistSpecialty" | "designStyle" | "designSpecialty",
  ownerField: "creatorId" | "designId",
  valueField: "styleId" | "specialtyId",
  ownerId: string,
  valueIds: readonly string[],
  client: unknown
): Promise<void> {
  const join = table(name, client);
  await join.deleteMany({ where: { [ownerField]: ownerId } });
  if (valueIds.length > 0) {
    await join.createMany({
      data: valueIds.map((valueId) => ({ [ownerField]: ownerId, [valueField]: valueId })),
      skipDuplicates: true,
    });
  }
}

/** Replaces an artist's styles and specialties. `client` is the transaction the artist is saved in. */
export async function writeArtistListIds(creatorId: string, ids: ArtListIds, client: unknown = prisma): Promise<void> {
  await replaceJoin("artistStyle", "creatorId", "styleId", creatorId, ids.styleIds, client);
  await replaceJoin("artistSpecialty", "creatorId", "specialtyId", creatorId, ids.specialtyIds, client);
}

/** Replaces a design's styles and specialties. */
export async function writeDesignListIds(designId: string, ids: ArtListIds, client: unknown = prisma): Promise<void> {
  await replaceJoin("designStyle", "designId", "styleId", designId, ids.styleIds, client);
  await replaceJoin("designSpecialty", "designId", "specialtyId", designId, ids.specialtyIds, client);
}

/** How many styles a design has. Throws when unreadable (ArtListsMissingError when not there). */
export async function countDesignStyles(designId: string, client: unknown = prisma): Promise<number> {
  return table("designStyle", client).count({ where: { designId } });
}

// ---------------------------------------------------------------- admin: the two lists

export type AdminArtListsRead =
  | { ok: true; styles: ArtListRow[]; specialties: ArtListRow[] }
  /** `missing`: migration 0023 is not applied. Otherwise the read failed for another reason. */
  | { ok: false; missing: boolean; message: string };

/** Admin's read of both lists. Says when it failed, so a failure is never drawn as "none". */
export async function loadArtListsForAdmin(): Promise<AdminArtListsRead> {
  try {
    const rows = await readArtListRows();
    return { ok: true, styles: rows.styles, specialties: rows.specialties };
  } catch (error: unknown) {
    const missing = isArtListsMissing(error);
    return {
      ok: false,
      missing,
      message: missing ? ART_LISTS_MIGRATION_TEXT : "The styles and specialties could not be read just now. Reload this page.",
    };
  }
}

export type ArtListWriteResult = { ok: true; name: string } | { ok: false; message: string };

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

const SLUG_TAKEN = "Another value of this list already has that address word. Change it and save again.";
const NOT_FOUND = "That value is no longer in the list. Reload this page.";

function writeFailure(error: unknown): ArtListWriteResult {
  if (isUniqueViolation(error)) return { ok: false, message: SLUG_TAKEN };
  if (isArtListsMissing(error)) return { ok: false, message: ART_LISTS_MIGRATION_TEXT };
  throw error;
}

/** Adds a value at the end of its list, shown. */
export async function createArtListValue(kind: ArtListKind, input: ArtListValueInput): Promise<ArtListWriteResult> {
  try {
    const rows = (await options(kind).findMany({ orderBy: ORDER, select: OPTION_SELECT })) as OptionRow[];
    if (rows.some((row) => row.slug === input.slug)) return { ok: false, message: SLUG_TAKEN };
    const last = rows.reduce((most, row) => Math.max(most, row.sortOrder), 0);
    await options(kind).create({
      data: { id: crypto.randomUUID(), slug: input.slug, nameEn: input.nameEn, nameVi: input.nameVi, sortOrder: last + 10, hidden: false },
    });
    return { ok: true, name: input.nameEn };
  } catch (error: unknown) {
    return writeFailure(error);
  }
}

function joinsOf(kind: ArtListKind): Array<["artistStyle" | "artistSpecialty" | "designStyle" | "designSpecialty", "styleId" | "specialtyId"]> {
  return kind === "style"
    ? [
        ["artistStyle", "styleId"],
        ["designStyle", "styleId"],
      ]
    : [
        ["artistSpecialty", "specialtyId"],
        ["designSpecialty", "specialtyId"],
      ];
}

/** How many artists and works use a value. */
export async function artListValueUse(kind: ArtListKind, id: string): Promise<{ artists: number; works: number }> {
  const [[artistJoin, field], [designJoin]] = joinsOf(kind);
  const [artists, works] = await Promise.all([
    table(artistJoin).count({ where: { [field]: id } }),
    table(designJoin).count({ where: { [field]: id } }),
  ]);
  return { artists, works };
}

export const ART_LIST_SLUG_LOCKED_IN_USE =
  "This value is used by an artist or a work, so its address word stays as it is: a page address that people may have shared would stop working. Its two names can still be changed.";

/**
 * Renames a value. The address word of a value that an artist or a work uses is not changed:
 * the page /artists/style/<word> may have been shared.
 */
export async function updateArtListValue(kind: ArtListKind, id: string, input: ArtListValueInput): Promise<ArtListWriteResult> {
  try {
    const current = (await options(kind).findUnique({ where: { id }, select: OPTION_SELECT })) as OptionRow | null;
    if (!current) return { ok: false, message: NOT_FOUND };
    if (current.slug !== input.slug) {
      const use = await artListValueUse(kind, id);
      if (use.artists + use.works > 0) return { ok: false, message: ART_LIST_SLUG_LOCKED_IN_USE };
    }
    await options(kind).update({ where: { id }, data: { slug: input.slug, nameEn: input.nameEn, nameVi: input.nameVi, updatedAt: new Date() } });
    return { ok: true, name: input.nameEn };
  } catch (error: unknown) {
    return writeFailure(error);
  }
}

/** Hides a value from every public page and form, or shows it again. Nothing that uses it changes. */
export async function setArtListValueHidden(kind: ArtListKind, id: string, hidden: boolean): Promise<ArtListWriteResult> {
  try {
    const current = (await options(kind).findUnique({ where: { id }, select: OPTION_SELECT })) as OptionRow | null;
    if (!current) return { ok: false, message: NOT_FOUND };
    await options(kind).update({ where: { id }, data: { hidden, updatedAt: new Date() } });
    return { ok: true, name: current.nameEn };
  } catch (error: unknown) {
    return writeFailure(error);
  }
}

/** Moves a value one place up or down its list, by writing the whole list's order again. */
export async function moveArtListValue(kind: ArtListKind, id: string, direction: "up" | "down"): Promise<ArtListWriteResult> {
  try {
    const rows = (await options(kind).findMany({ orderBy: ORDER, select: OPTION_SELECT })) as OptionRow[];
    const at = rows.findIndex((row) => row.id === id);
    if (at < 0) return { ok: false, message: NOT_FOUND };
    const to = direction === "up" ? at - 1 : at + 1;
    if (to < 0 || to >= rows.length) return { ok: true, name: rows[at].nameEn };
    const order = [...rows];
    [order[at], order[to]] = [order[to], order[at]];
    await prisma.$transaction(async (tx) => {
      for (const [index, row] of order.entries()) {
        const sortOrder = (index + 1) * 10;
        if (row.sortOrder !== sortOrder) await options(kind, tx).update({ where: { id: row.id }, data: { sortOrder } });
      }
    });
    return { ok: true, name: rows[at].nameEn };
  } catch (error: unknown) {
    return writeFailure(error);
  }
}

export const ART_LIST_VALUE_IN_USE =
  "This value is used by an artist or a work, so it cannot be deleted. Hide it instead: it then appears on no public page and in no form, and nothing that uses it is changed.";

/** Deletes a value nobody uses. One in use is refused: hide it instead. */
export async function deleteArtListValue(kind: ArtListKind, id: string): Promise<ArtListWriteResult> {
  try {
    const current = (await options(kind).findUnique({ where: { id }, select: OPTION_SELECT })) as OptionRow | null;
    if (!current) return { ok: false, message: NOT_FOUND };
    const use = await artListValueUse(kind, id);
    if (use.artists + use.works > 0) return { ok: false, message: ART_LIST_VALUE_IN_USE };
    await options(kind).delete({ where: { id } });
    return { ok: true, name: current.nameEn };
  } catch (error: unknown) {
    // The database refuses too (ON DELETE RESTRICT) when a use appeared in between.
    if (typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2003") {
      return { ok: false, message: ART_LIST_VALUE_IN_USE };
    }
    return writeFailure(error);
  }
}
