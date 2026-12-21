import "server-only";
import prisma from "@/lib/prisma";
import { HIDDEN_DESIGN_DATA } from "@/lib/catalog/buyNow";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { LISTED_CATEGORY_WHERE } from "@/lib/catalog/listedDesigns";
import {
  ARTISTS_MIGRATION_TEXT,
  ARTIST_SLUG_LOCKED_WHILE_SHOWN,
  ArtistSchemaMissingError,
  DEFAULT_HAND_MADE_KIND,
  HAND_MADE_AGREEMENT_VERSION,
  artistLinksOf,
  artistUserData,
  handMadeKindOr,
  isArtStyle,
  isArtistSchemaMissing,
  storedArtistPicturePath,
  toPublicArtist,
  type ArtStyle,
  type ArtistInput,
  type ArtistLink,
  type ArtistPublishFacts,
  type DesignByline,
  type PublicArtist,
  type PublicArtistRow,
  type TranslateOwner,
} from "./artist";
import type { ArtistPictureRecord } from "./artistPicture";
import { ART_LISTS_MIGRATION_TEXT, isArtListsMissing, legacyStyleCodes } from "./artLists";
import {
  countDesignStyles,
  existingArtListIds,
  loadArtistChoicesForShop,
  loadArtistChoicesStrict,
  loadDesignChoicesForShop,
  readArtistListIds,
  readDesignListIds,
  writeArtistListIds,
  writeDesignListIds,
  type ArtListIds,
} from "./artListStore";

/**
 * The ArtistDetail and DesignProvenance tables (migrations 0021 and 0022), named by hand so this file
 * type-checks against a database client generated before the tables existed.
 * tests/artists.test.ts checks the names against prisma/schema.prisma.
 *
 * Public reads select PUBLIC_SELECT only: the shop's own notes about an artist
 * (taxFormOnFile, payoutNote), where an artist's picture file is kept (pictureObjectKey) and
 * a design's proof file are read by the server-only functions further down and by nothing
 * else.
 */

const PUBLIC_SELECT = {
  creatorId: true,
  displayNameVi: true,
  bioVi: true,
  country: true,
  city: true,
  websiteUrl: true,
  links: true,
  picturePath: true,
  visible: true,
  handMadeAgreedAt: true,
  creator: { select: { id: true, slug: true, displayName: true, bio: true } },
} as const;

const ADMIN_SELECT = {
  ...PUBLIC_SELECT,
  handMadeAgreementVersion: true,
  taxFormOnFile: true,
  payoutNote: true,
} as const;

interface AdminArtistRow extends PublicArtistRow {
  handMadeAgreementVersion: string | null;
  taxFormOnFile: boolean;
  payoutNote: string | null;
}

interface ProvenanceRow {
  designId: string;
  artStyle: string | null;
  handMadeKind: string;
  proofObjectKey: string | null;
  proofMimeType: string | null;
  proofUploadedAt: Date | null;
}

const PROVENANCE_PUBLIC_SELECT = { designId: true, artStyle: true, handMadeKind: true } as const;
const PROVENANCE_ADMIN_SELECT = {
  designId: true,
  artStyle: true,
  handMadeKind: true,
  proofObjectKey: true,
  proofMimeType: true,
  proofUploadedAt: true,
} as const;

interface ArtistDetailData {
  displayNameVi: string | null;
  bioVi: string | null;
  artStyles: ArtStyle[];
  country: string | null;
  city: string | null;
  websiteUrl: string | null;
  links: ArtistLink[];
  handMadeAgreedAt?: Date | null;
  handMadeAgreementVersion?: string | null;
  taxFormOnFile: boolean;
  payoutNote: string | null;
  visible?: boolean;
  picturePath?: string | null;
  pictureObjectKey?: string | null;
}

interface ArtistDb {
  artistDetail?: {
    findMany(args: { where?: Record<string, unknown>; select: Record<string, unknown>; orderBy?: unknown }): Promise<unknown[]>;
    findUnique(args: { where: { creatorId: string }; select: Record<string, unknown> }): Promise<unknown>;
    findFirst(args: { where: Record<string, unknown>; select: Record<string, unknown> }): Promise<unknown>;
    create(args: { data: ArtistDetailData & { creatorId: string } }): Promise<unknown>;
    update(args: { where: { creatorId: string }; data: Partial<ArtistDetailData> }): Promise<unknown>;
  };
  /** Migration 0025: that the administrator took an artist's hand-made confirmation back. */
  artistConfirmationWithdrawal?: {
    count(args: { where: { creatorId: string } }): Promise<number>;
    findUnique(args: { where: { creatorId: string }; select: Record<string, unknown> }): Promise<unknown>;
    upsert(args: { where: { creatorId: string }; create: Record<string, unknown>; update: Record<string, unknown> }): Promise<unknown>;
    deleteMany(args: { where: { creatorId: string } }): Promise<{ count: number }>;
  };
  designProvenance?: {
    findMany(args: { where: { designId: { in: string[] } }; select: Record<string, unknown> }): Promise<unknown[]>;
    findUnique(args: { where: { designId: string }; select: Record<string, unknown> }): Promise<unknown>;
    upsert(args: {
      where: { designId: string };
      create: Record<string, unknown>;
      update: Record<string, unknown>;
    }): Promise<unknown>;
  };
}

function details(client: unknown = prisma): NonNullable<ArtistDb["artistDetail"]> {
  const found = (client as ArtistDb).artistDetail;
  // A client generated before the model existed: the same as "the table is not there".
  if (!found) throw new ArtistSchemaMissingError("artistDetail");
  return found;
}

function withdrawals(client: unknown = prisma): NonNullable<ArtistDb["artistConfirmationWithdrawal"]> {
  const found = (client as ArtistDb).artistConfirmationWithdrawal;
  if (!found) throw new ArtistSchemaMissingError("artistConfirmationWithdrawal");
  return found;
}

/**
 * Whether a withdrawal of the confirmation can be written down here (the table is part of
 * migration 0025, the artist studio). Asked BEFORE a transaction, never inside one: a missing
 * table inside a transaction would undo the whole save. False only for "0025 is not applied";
 * any other failure is thrown.
 */
async function withdrawalsReady(): Promise<boolean> {
  try {
    await withdrawals().count({ where: { creatorId: "" } });
    return true;
  } catch (error: unknown) {
    if (isArtistSchemaMissing(error)) return false;
    throw error;
  }
}

export interface ConfirmationWithdrawal {
  withdrawnAt: Date;
  /** The administrator who unticked the box, when that was recorded. */
  withdrawnBy: string | null;
}

/**
 * The administrator's standing withdrawal of an artist's hand-made confirmation, or null
 * (none, or the studio's migration is not applied). While one stands, an artist accepting the
 * agreement in the studio does not bring the confirmation back: the administrator ticks the
 * box again (review of stage A2, L3).
 */
export async function loadConfirmationWithdrawal(artistId: string): Promise<ConfirmationWithdrawal | null> {
  try {
    const row = (await withdrawals().findUnique({ where: { creatorId: artistId }, select: { withdrawnAt: true, withdrawnBy: true } })) as
      | { withdrawnAt: Date; withdrawnBy: string | null }
      | null;
    return row ? { withdrawnAt: new Date(row.withdrawnAt), withdrawnBy: row.withdrawnBy ?? null } : null;
  } catch (error: unknown) {
    if (isArtistSchemaMissing(error)) return null;
    throw error;
  }
}

function provenance(client: unknown = prisma): NonNullable<ArtistDb["designProvenance"]> {
  const found = (client as ArtistDb).designProvenance;
  if (!found) throw new ArtistSchemaMissingError("designProvenance");
  return found;
}

// ---------------------------------------------------------------- the shop's reads

export const ARTISTS_SKIPPED_LOG =
  "[artists] Artist records could not be read (is migration 0021 applied?); the shop shows no artist.";
export const ARTISTS_READ_FAILED_LOG =
  "[artists] Artist records could not be read just now; this page shows no artist.";

/** After the tables were found missing, the shop's reads are skipped this long. */
export const ARTISTS_READ_HOLD_MS = 60_000;
let skipUntil = 0;

/** Thrown by a "strict" shop read when the artist records could not be read just now. */
export class ArtistReadError extends Error {
  constructor() {
    super("The artist records could not be read just now.");
    this.name = "ArtistReadError";
  }
}

/**
 * Runs one of the shop's reads. A missing table gives `empty` and holds further reads back
 * for a minute (it will not appear by itself). Any other failure is logged and the next
 * page reads again: it gives `empty` too, so a page shows no artist rather than an error,
 * unless the read is "strict". A strict read (the artist's own profile page) throws
 * ArtistReadError then, so a moment's trouble is an error page and never "this artist does
 * not exist" (review L4).
 */
async function shopRead<T>(empty: T, read: () => Promise<T>, onFailure: "empty" | "throw" = "empty"): Promise<T> {
  if (Date.now() < skipUntil) return empty;
  try {
    return await read();
  } catch (error: unknown) {
    if (isArtistSchemaMissing(error)) {
      skipUntil = Date.now() + ARTISTS_READ_HOLD_MS;
      console.error(ARTISTS_SKIPPED_LOG);
      return empty;
    }
    console.error(ARTISTS_READ_FAILED_LOG);
    if (onFailure === "throw") throw new ArtistReadError();
    return empty;
  }
}

const VISIBLE_WHERE = { visible: true, handMadeAgreedAt: { not: null } } as const;

function publicArtists(rows: unknown[]): PublicArtist[] {
  return (rows as PublicArtistRow[])
    .map((row) => toPublicArtist(row, PLATFORM_CREATOR_SLUG))
    .filter((artist): artist is PublicArtist => artist !== null);
}

/**
 * The same artists with their visible styles and specialties (the lists of migration 0023).
 * Loosely, the lists' own read never throws: without them an artist simply has none.
 * Strictly (a filtered Artists page, whose answer IS the styles), only missing lists give
 * none; any other failure throws, so it is an error page and never "no artists" (review of
 * stage A1, L9).
 */
async function withChoices(artists: PublicArtist[], strict = false): Promise<PublicArtist[]> {
  if (artists.length === 0) return artists;
  const ids = artists.map((artist) => artist.id);
  const choices = strict ? await loadArtistChoicesStrict(ids) : await loadArtistChoicesForShop(ids);
  return artists.map((artist) => {
    const choice = choices.get(artist.id);
    return choice ? { ...artist, styles: choice.styles, specialties: choice.specialties } : artist;
  });
}

async function readVisibleArtists(strict = false): Promise<PublicArtist[]> {
  const rows = await details().findMany({ where: VISIBLE_WHERE, select: PUBLIC_SELECT });
  return withChoices(publicArtists(rows).sort((a, b) => a.name.localeCompare(b.name, "en")), strict);
}

/** Every artist the shop shows, by name. Empty when there is none or the read failed. */
export function loadVisibleArtists(): Promise<PublicArtist[]> {
  return shopRead<PublicArtist[]>([], () => readVisibleArtists());
}

/**
 * Every artist the shop shows, for a page whose own address depends on the answer (a
 * filtered Artists page): empty only when there is none (or the tables are not there). When
 * the records (the artists, or which styles and specialties they have) could not be read it
 * throws ArtistReadError, so the page is an error and never "not found" or "no artists".
 */
export function loadVisibleArtistsStrict(): Promise<PublicArtist[]> {
  return shopRead<PublicArtist[]>([], () => readVisibleArtists(true), "throw");
}

async function readVisibleArtistBySlug(slug: string): Promise<PublicArtist | null> {
  const row = await details().findFirst({ where: { ...VISIBLE_WHERE, creator: { slug } }, select: PUBLIC_SELECT });
  if (!row) return null;
  return (await withChoices(publicArtists([row])))[0] ?? null;
}

/**
 * One shown artist by address word, for a page that is about something else (a design's
 * "About the artist" card): null for an unknown or hidden one, and also when the records
 * could not be read. Never throws.
 */
export function loadVisibleArtistBySlug(slug: string): Promise<PublicArtist | null> {
  return shopRead<PublicArtist | null>(null, () => readVisibleArtistBySlug(slug));
}

/**
 * One shown artist by address word, for the artist's own profile page: null only when there
 * is no such shown artist (or the tables are not there). When the records could not be read
 * it throws ArtistReadError: the page is then an error, never "not found".
 */
export function loadArtistProfileBySlug(slug: string): Promise<PublicArtist | null> {
  return shopRead<PublicArtist | null>(null, () => readVisibleArtistBySlug(slug), "throw");
}

/** How long the header keeps its answer to "is there an artist to show?". */
export const ARTISTS_LINK_CACHE_MS = 60_000;
let linkAnswer: { value: boolean; until: number } | null = null;

/**
 * True when at least one artist is shown: the header and footer offer "Artists" only then.
 * Asked on every page, so the answer is kept for a minute. Any failure is "no", so the menu
 * never offers a page that would be empty.
 */
export async function anyArtistVisible(): Promise<boolean> {
  const now = Date.now();
  if (linkAnswer && now < linkAnswer.until) return linkAnswer.value;
  const value = await shopRead<boolean>(false, async () => {
    const row = await details().findFirst({ where: VISIBLE_WHERE, select: { creatorId: true } });
    return row !== null;
  });
  linkAnswer = { value, until: now + ARTISTS_LINK_CACHE_MS };
  return value;
}

/** For the admin actions: the menu notices a change at once. */
export function forgetArtistsLinkAnswer(): void {
  linkAnswer = null;
}

/** For tests: forgets the held-back read and the menu's kept answer. */
export function resetArtistReadsForTests(): void {
  skipUntil = 0;
  linkAnswer = null;
}

/**
 * Who made each design, for the designs whose owner is a shown artist. Designs of the
 * platform creator, and of a hidden artist, are left out: their cards and pages say nothing
 * new. With no shown artist at all this reads nothing.
 */
export async function loadDesignBylines(
  designs: ReadonlyArray<{ id: string; creatorId: string }>
): Promise<Map<string, DesignByline>> {
  const found = new Map<string, DesignByline>();
  if (designs.length === 0 || !(await anyArtistVisible())) return found;
  return shopRead(found, async () => {
    const creatorIds = [...new Set(designs.map((design) => design.creatorId))];
    const rows = await details().findMany({
      where: { ...VISIBLE_WHERE, creatorId: { in: creatorIds } },
      select: PUBLIC_SELECT,
    });
    const artists = new Map(publicArtists(rows).map((artist) => [artist.id, artist]));
    if (artists.size === 0) return found;
    const owned = designs.filter((design) => artists.has(design.creatorId));
    const marks = (await provenance().findMany({
      where: { designId: { in: owned.map((design) => design.id) } },
      select: PROVENANCE_PUBLIC_SELECT,
    })) as Array<Pick<ProvenanceRow, "designId" | "artStyle" | "handMadeKind">>;
    const markOf = new Map(marks.map((mark) => [mark.designId, mark]));
    // Each work's visible styles and specialties; none when the lists cannot be read.
    const choices = await loadDesignChoicesForShop(owned.map((design) => design.id));
    for (const design of owned) {
      const artist = artists.get(design.creatorId);
      if (!artist) continue;
      const mark = markOf.get(design.id);
      const choice = choices.get(design.id);
      found.set(design.id, {
        artist: { id: artist.id, slug: artist.slug, name: artist.name, nameVi: artist.nameVi },
        handMadeKind: mark ? handMadeKindOr(mark.handMadeKind) : null,
        styles: choice?.styles ?? [],
        specialties: choice?.specialties ?? [],
      });
    }
    return found;
  });
}

const PUBLIC_DESIGN_WHERE = {
  status: "PUBLISHED" as const,
  visibility: "PUBLIC" as const,
  catalogImageUrls: { isEmpty: false },
};

/** How many designs of each artist a shopper can open, by artist id. */
export async function countArtistWorks(artistIds: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (artistIds.length === 0) return counts;
  try {
    const rows = await prisma.design.findMany({
      where: { ...PUBLIC_DESIGN_WHERE, ...LISTED_CATEGORY_WHERE, creatorId: { in: [...artistIds] } },
      select: { creatorId: true },
    });
    for (const row of rows) counts.set(row.creatorId, (counts.get(row.creatorId) ?? 0) + 1);
  } catch {
    console.error(ARTISTS_READ_FAILED_LOG);
  }
  return counts;
}

/**
 * For the public picture route ("/artist-picture/<id>"): the record of the artist that uses
 * this public address, or null when no artist does. `shown` is true only for an artist the
 * shop shows. Throws when the records cannot be read; the route then answers "not found".
 * The storage address is read here and by the admin's picture upload, and by nothing else;
 * it is never part of a public page's data.
 */
export async function loadArtistPictureRecord(path: string): Promise<ArtistPictureRecord | null> {
  const wanted = storedArtistPicturePath(path);
  if (!wanted) return null;
  const row = (await details().findFirst({
    where: { picturePath: wanted },
    select: {
      pictureObjectKey: true,
      visible: true,
      handMadeAgreedAt: true,
      creator: { select: { id: true, slug: true, displayName: true, bio: true } },
    },
  })) as
    | { pictureObjectKey: string | null; visible: boolean; handMadeAgreedAt: Date | null; creator: { slug: string } }
    | null;
  if (!row || row.creator.slug === PLATFORM_CREATOR_SLUG) return null;
  return { objectKey: row.pictureObjectKey, shown: row.visible && row.handMadeAgreedAt !== null };
}

/**
 * For "Translate to Vietnamese": what the form is about. "shop" for one of the shop's own
 * designs, "artist" for an artist's design, a new design being uploaded for an artist, or an
 * artist's bio. Both may be sent as a draft (an artist's text may be translated by the
 * administrator's button press; the artwork never is). "unknown" when the design or the
 * artist cannot be found or read: nothing is sent on a guess. The form must say which it is
 * (TranslateOwner); the action refuses a press that does not.
 */
export async function translateOwnerKind(owner: TranslateOwner): Promise<"shop" | "artist" | "unknown"> {
  if (owner.form === "new-design") return owner.artistId === "" ? "shop" : "artist";
  if (owner.form === "artist-bio") {
    // An artist being added has no row yet. One that is named must be an artist the admin manages.
    if (owner.artistId === "") return "artist";
    try {
      const row = await details().findUnique({ where: { creatorId: owner.artistId }, select: { creatorId: true } });
      return row === null ? "unknown" : "artist";
    } catch {
      return "unknown";
    }
  }
  try {
    const design = await prisma.design.findUnique({
      where: { id: owner.designId },
      select: { creator: { select: { slug: true } } },
    });
    if (design === null) return "unknown";
    return design.creator.slug === PLATFORM_CREATOR_SLUG ? "shop" : "artist";
  } catch {
    return "unknown";
  }
}

/**
 * True when a design has a stored Vietnamese title or description. Asked when a design is
 * given to an artist: that text may have been drafted with "Translate to Vietnamese" while
 * the design was still the shop's own, and the admin is told so. False when it cannot be
 * read: the note is a reminder, not a rule.
 */
export async function designHasVietnameseText(designId: string): Promise<boolean> {
  try {
    const table = (prisma as unknown as {
      catalogTextVi?: {
        findFirst(args: { where: { kind: string; rowId: string }; select: { name: true; description: true } }): Promise<{ name: string | null; description: string | null } | null>;
      };
    }).catalogTextVi;
    if (!table) return false;
    const row = await table.findFirst({ where: { kind: "DESIGN", rowId: designId }, select: { name: true, description: true } });
    return Boolean(row && ((row.name ?? "").trim() !== "" || (row.description ?? "").trim() !== ""));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- admin

export interface AdminArtist {
  id: string;
  slug: string;
  displayName: string;
  displayNameVi: string | null;
  bio: string | null;
  bioVi: string | null;
  /** Ids of the artist's styles and specialties (hidden values included); empty without migration 0023. */
  styleIds: string[];
  specialtyIds: string[];
  country: string | null;
  city: string | null;
  websiteUrl: string | null;
  links: ArtistLink[];
  picturePath: string | null;
  visible: boolean;
  handMadeAgreedAt: Date | null;
  handMadeAgreementVersion: string | null;
  taxFormOnFile: boolean;
  payoutNote: string | null;
}

/**
 * An artist's list ids for admin. None only when the lists are not there (migration 0023
 * missing; the form says so). Any other failure THROWS: an empty tick list drawn after a
 * failed read would look like "nothing ticked", and saving it would silently drop the
 * artist's styles and specialties (review of stage A1, L9).
 */
async function adminListIds(creatorIds: readonly string[]): Promise<Map<string, ArtListIds>> {
  try {
    return await readArtistListIds(creatorIds);
  } catch (error: unknown) {
    if (isArtListsMissing(error)) return new Map();
    throw error;
  }
}

function toAdminArtist(row: AdminArtistRow, ids?: ArtListIds): AdminArtist {
  return {
    id: row.creator.id,
    slug: row.creator.slug,
    displayName: row.creator.displayName,
    displayNameVi: row.displayNameVi,
    bio: row.creator.bio,
    bioVi: row.bioVi,
    styleIds: ids?.styleIds ?? [],
    specialtyIds: ids?.specialtyIds ?? [],
    country: row.country,
    city: row.city,
    websiteUrl: row.websiteUrl,
    links: artistLinksOf(row.links),
    picturePath: storedArtistPicturePath(row.picturePath),
    visible: row.visible,
    handMadeAgreedAt: row.handMadeAgreedAt,
    handMadeAgreementVersion: row.handMadeAgreementVersion,
    taxFormOnFile: row.taxFormOnFile,
    payoutNote: row.payoutNote,
  };
}

export type AdminArtistsRead =
  | { ok: true; artists: AdminArtist[] }
  /** `missing`: migration 0021 is not applied. Otherwise the read failed for another reason. */
  | { ok: false; missing: boolean; message: string };

/** Admin's read of every artist. Says when it failed, so a failure is never drawn as "none". */
export async function loadArtistsForAdmin(): Promise<AdminArtistsRead> {
  try {
    const rows = ((await details().findMany({ select: ADMIN_SELECT })) as AdminArtistRow[]).filter(
      (row) => row.creator.slug !== PLATFORM_CREATOR_SLUG
    );
    const ids = await adminListIds(rows.map((row) => row.creatorId));
    const artists = rows
      .map((row) => toAdminArtist(row, ids.get(row.creatorId)))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, "en"));
    return { ok: true, artists };
  } catch (error: unknown) {
    const missing = isArtistSchemaMissing(error);
    return {
      ok: false,
      missing,
      message: missing ? ARTISTS_MIGRATION_TEXT : "The artists could not be read just now. Reload this page.",
    };
  }
}

/** One artist for the admin's edit page; null when there is none with this id. Throws when unreadable. */
export async function loadArtistForAdmin(artistId: string): Promise<AdminArtist | null> {
  const row = (await details().findUnique({ where: { creatorId: artistId }, select: ADMIN_SELECT })) as AdminArtistRow | null;
  if (!row || row.creator.slug === PLATFORM_CREATOR_SLUG) return null;
  return toAdminArtist(row, (await adminListIds([artistId])).get(artistId));
}

/**
 * The artist that was made from one application, if any: an artist's recorded confirmation
 * carries the application's own confirmation time and wording version, which no other
 * artist has. Used to finish an approval that stopped half way without making a second
 * artist. Throws when the artists cannot be read.
 */
export async function findArtistByConfirmation(at: Date, version: string): Promise<{ id: string; name: string } | null> {
  const row = (await details().findFirst({
    where: { handMadeAgreedAt: at, handMadeAgreementVersion: version },
    select: { creatorId: true, creator: { select: { displayName: true, slug: true } } },
  })) as { creatorId: string; creator: { displayName: string; slug: string } } | null;
  if (!row || row.creator.slug === PLATFORM_CREATOR_SLUG) return null;
  return { id: row.creatorId, name: row.creator.displayName };
}

/**
 * The ids of the artists the admin manages. Empty when the tables are missing or unreadable:
 * the catalog then manages the shop's own designs only, exactly as before migration 0021.
 */
export async function managedArtistIds(): Promise<string[]> {
  try {
    const rows = (await details().findMany({ select: { creatorId: true } })) as Array<{ creatorId: string }>;
    return rows.map((row) => row.creatorId);
  } catch {
    return [];
  }
}

export async function isManagedArtist(creatorId: string): Promise<boolean> {
  try {
    const row = await details().findUnique({ where: { creatorId }, select: { creatorId: true } });
    return row !== null;
  } catch {
    return false;
  }
}

export type ArtistWriteResult =
  | {
      ok: true;
      artistId: string;
      slug: string;
      /** How many of the artist's designs this save took out of the shop (see updateArtist). */
      hiddenDesigns: number;
    }
  | { ok: false; message: string };

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

const LIST_MODELS = ["ArtStyleOption", "ArtSpecialtyOption", "ArtistStyle", "ArtistSpecialty", "DesignStyle", "DesignSpecialty"];

/**
 * When a write failed because a migration is not applied: the sentence naming the right one
 * (0023 for the style and specialty lists, 0021 and 0022 for the artist tables). Null for
 * any other failure.
 */
export function missingMigrationText(error: unknown): string | null {
  if (error instanceof Error && error.name === "ArtListsMissingError") return ART_LISTS_MIGRATION_TEXT;
  if (!isArtistSchemaMissing(error) && !isArtListsMissing(error)) return null;
  const meta = typeof error === "object" && error !== null ? (error as { meta?: { modelName?: unknown; table?: unknown } }).meta : undefined;
  const named = `${typeof meta?.modelName === "string" ? meta.modelName : ""} ${typeof meta?.table === "string" ? meta.table : ""}`;
  return LIST_MODELS.some((model) => named.includes(model)) ? ART_LISTS_MIGRATION_TEXT : ARTISTS_MIGRATION_TEXT;
}

const SLUG_TAKEN = "Another artist or creator already has that address word. Change it and save again.";
const STYLE_NOT_IN_LIST =
  "Tick at least one style. (If you did, the list of styles changed since this page was drawn: reload the page and tick again.)";

/** The legacy codes go into migration 0021's column, so code older than the lists still reads them. */
function detailData(input: ArtistInput, legacyStyles: ArtStyle[]): ArtistDetailData {
  return {
    displayNameVi: input.displayNameVi,
    bioVi: input.bioVi,
    artStyles: legacyStyles,
    country: input.country,
    city: input.city,
    websiteUrl: input.websiteUrl,
    links: input.links,
    taxFormOnFile: input.taxFormOnFile,
    payoutNote: input.payoutNote,
  };
}

/**
 * Adds an artist: a user record nobody can sign in with (artistUserData in artist.ts), a
 * CreatorProfile, and the ArtistDetail row, in one transaction. The artist starts hidden.
 */
export async function createArtist(
  input: ArtistInput,
  now: Date = new Date(),
  /**
   * For an artist made from an application: the applicant's own confirmation (its date and
   * the version of the wording they ticked) is recorded as the artist's.
   */
  confirmation?: { at: Date; version: string }
): Promise<ArtistWriteResult> {
  try {
    const taken = await prisma.creatorProfile.findUnique({ where: { slug: input.slug }, select: { id: true } });
    if (taken) return { ok: false, message: SLUG_TAKEN };
    // The ticked styles and specialties, checked against the lists as they are now.
    const chosen = await existingArtListIds({ styleIds: input.styleIds, specialtyIds: input.specialtyIds });
    if (chosen.styles.length === 0) return { ok: false, message: STYLE_NOT_IN_LIST };
    const agreedAt = confirmation ? confirmation.at : input.handMadeAgreed ? now : null;
    const agreedVersion = confirmation ? confirmation.version : input.handMadeAgreed ? HAND_MADE_AGREEMENT_VERSION : null;
    const artistId = await prisma.$transaction(async (tx) => {
      // No email, no phone, not ACTIVE, no role, no admin credential: not a sign-in.
      const user = await tx.user.create({ data: artistUserData(input.displayName), select: { id: true } });
      const creator = await tx.creatorProfile.create({
        data: { userId: user.id, slug: input.slug, displayName: input.displayName, bio: input.bio, status: "ACTIVE" },
        select: { id: true },
      });
      await details(tx).create({
        data: {
          creatorId: creator.id,
          ...detailData(input, legacyStyleCodes(chosen.styles)),
          visible: false,
          handMadeAgreedAt: agreedAt,
          handMadeAgreementVersion: agreedVersion,
        },
      });
      await writeArtistListIds(
        creator.id,
        { styleIds: chosen.styles.map((value) => value.id), specialtyIds: chosen.specialties.map((value) => value.id) },
        tx
      );
      return creator.id;
    });
    return { ok: true, artistId, slug: input.slug, hiddenDesigns: 0 };
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return { ok: false, message: SLUG_TAKEN };
    const missing = missingMigrationText(error);
    if (missing) return { ok: false, message: missing };
    throw error;
  }
}

/** A design a shopper can see: what "hide this artist's designs" looks for. */
const ON_SALE_WHERE = { OR: [{ status: "PUBLISHED" as const }, { visibility: "PUBLIC" as const }] };

/**
 * Saves an artist's form. The hand-made confirmation keeps its first date while the box
 * stays ticked. Unticking it clears the date and, in the same transaction, hides the artist
 * and every design of theirs that is shown in the shop (review M1): an artist's work is
 * never on sale without the recorded confirmation. This is the only place the confirmation
 * is cleared. `hiddenDesigns` says how many designs that was; they are published again by
 * hand, one at a time, once the confirmation is back.
 *
 * The address word of a shown artist is not changed (review L6): the artist has shared it.
 *
 * Unticking a confirmation that was on record is written down as the administrator's
 * withdrawal (who and when), and ticking the box again removes that record (review of stage
 * A2, L3): while it stands, the artist's own acceptance in the studio does not restore it.
 */
export async function updateArtist(
  artistId: string,
  input: ArtistInput,
  now: Date = new Date(),
  adminId: string | null = null
): Promise<ArtistWriteResult> {
  try {
    const current = await loadArtistForAdmin(artistId);
    if (!current) return { ok: false, message: "Artist not found." };
    const withdrawing = !input.handMadeAgreed && current.handMadeAgreedAt !== null;
    // Asked outside the transaction: without migration 0025 there is no studio, so nothing to guard.
    const recordWithdrawal = withdrawing || input.handMadeAgreed ? await withdrawalsReady() : false;
    if (input.slug !== current.slug) {
      if (current.visible) return { ok: false, message: ARTIST_SLUG_LOCKED_WHILE_SHOWN };
      const taken = await prisma.creatorProfile.findUnique({ where: { slug: input.slug }, select: { id: true } });
      if (taken && taken.id !== artistId) return { ok: false, message: SLUG_TAKEN };
    }
    const chosen = await existingArtListIds({ styleIds: input.styleIds, specialtyIds: input.specialtyIds });
    if (chosen.styles.length === 0) return { ok: false, message: STYLE_NOT_IN_LIST };
    const hiddenDesigns = await prisma.$transaction(async (tx) => {
      await tx.creatorProfile.update({
        where: { id: artistId },
        data: { slug: input.slug, displayName: input.displayName, bio: input.bio },
      });
      await details(tx).update({
        where: { creatorId: artistId },
        data: {
          ...detailData(input, legacyStyleCodes(chosen.styles)),
          handMadeAgreedAt: input.handMadeAgreed ? (current.handMadeAgreedAt ?? now) : null,
          handMadeAgreementVersion: input.handMadeAgreed
            ? (current.handMadeAgreementVersion ?? HAND_MADE_AGREEMENT_VERSION)
            : null,
          ...(input.handMadeAgreed ? {} : { visible: false }),
        },
      });
      await writeArtistListIds(
        artistId,
        { styleIds: chosen.styles.map((value) => value.id), specialtyIds: chosen.specialties.map((value) => value.id) },
        tx
      );
      if (recordWithdrawal) {
        if (withdrawing) {
          // The first withdrawal on record is kept: who took the confirmation back, and when.
          await withdrawals(tx).upsert({
            where: { creatorId: artistId },
            create: { creatorId: artistId, withdrawnBy: adminId, withdrawnAt: now },
            update: {},
          });
        } else if (input.handMadeAgreed) {
          await withdrawals(tx).deleteMany({ where: { creatorId: artistId } });
        }
      }
      if (input.handMadeAgreed) return 0;
      // No confirmation on record: nothing of this artist's stays in the shop.
      const hidden = await tx.design.updateMany({ where: { creatorId: artistId, ...ON_SALE_WHERE }, data: HIDDEN_DESIGN_DATA });
      return hidden.count;
    });
    forgetArtistsLinkAnswer();
    return { ok: true, artistId, slug: input.slug, hiddenDesigns };
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return { ok: false, message: SLUG_TAKEN };
    const missing = missingMigrationText(error);
    if (missing) return { ok: false, message: missing };
    throw error;
  }
}

/** Shows or hides an artist. The caller has checked that the artist may be shown. */
export async function setArtistVisible(artistId: string, visible: boolean): Promise<void> {
  await details().update({ where: { creatorId: artistId }, data: { visible } });
  forgetArtistsLinkAnswer();
}

/**
 * Records an artist's new picture: its public address and where the file is kept. Returns
 * the storage address of the picture it replaced, if any, so the caller can remove that file.
 */
export async function setArtistPicture(artistId: string, picture: { path: string; objectKey: string }): Promise<string | null> {
  const before = (await details().findUnique({ where: { creatorId: artistId }, select: { pictureObjectKey: true } })) as
    | { pictureObjectKey: string | null }
    | null;
  await details().update({ where: { creatorId: artistId }, data: { picturePath: picture.path, pictureObjectKey: picture.objectKey } });
  return before?.pictureObjectKey ?? null;
}

// ---------------------------------------------------------------- the studio (stage A2)

/** The profile text an approved change set writes (ProfileProposal in profileChange.ts). */
export interface ApprovedProfileText {
  displayName: string;
  displayNameVi: string | null;
  bio: string | null;
  bioVi: string | null;
  city: string | null;
  country: string | null;
  websiteUrl: string | null;
  links: ArtistLink[];
  styleIds: string[];
  specialtyIds: string[];
}

/**
 * Writes an approved profile change inside the caller's transaction: EXACTLY the text of the
 * change set and, when one was proposed, the picture. Never the address word, never "shown
 * on the site", never the hand-made confirmation, never the shop's own notes. Returns the
 * picture file the profile had before when a new one replaced it. "no-style" (nothing is to
 * be kept by the caller's transaction then) when none of the ticked styles is in the list.
 */
export async function writeApprovedProfile(
  artistId: string,
  text: ApprovedProfileText | null,
  picture: { path: string; objectKey: string } | null,
  tx: unknown
): Promise<{ ok: true; replacedPictureKey: string | null } | { ok: false; reason: "no-style" }> {
  if (text) {
    const chosen = await existingArtListIds({ styleIds: text.styleIds, specialtyIds: text.specialtyIds }, tx);
    if (chosen.styles.length === 0) return { ok: false, reason: "no-style" };
    await (tx as typeof prisma).creatorProfile.update({
      where: { id: artistId },
      data: { displayName: text.displayName, bio: text.bio },
    });
    await details(tx).update({
      where: { creatorId: artistId },
      data: {
        displayNameVi: text.displayNameVi,
        bioVi: text.bioVi,
        artStyles: legacyStyleCodes(chosen.styles),
        country: text.country,
        city: text.city,
        websiteUrl: text.websiteUrl,
        links: text.links,
      },
    });
    await writeArtistListIds(
      artistId,
      { styleIds: chosen.styles.map((value) => value.id), specialtyIds: chosen.specialties.map((value) => value.id) },
      tx
    );
  }
  let replacedPictureKey: string | null = null;
  if (picture) {
    const before = (await details(tx).findUnique({ where: { creatorId: artistId }, select: { pictureObjectKey: true } })) as
      | { pictureObjectKey: string | null }
      | null;
    replacedPictureKey = before?.pictureObjectKey ?? null;
    await details(tx).update({ where: { creatorId: artistId }, data: { picturePath: picture.path, pictureObjectKey: picture.objectKey } });
  }
  return { ok: true, replacedPictureKey };
}

/**
 * The agreement an artist accepted in the studio becomes their recorded confirmation when
 * none is recorded yet (an applicant's own or the administrator's tick stays as it is: the
 * first one on record is kept). Inside the caller's transaction.
 */
export async function recordConfirmationIfNone(artistId: string, at: Date, version: string, tx: unknown): Promise<void> {
  const row = (await details(tx).findUnique({ where: { creatorId: artistId }, select: { handMadeAgreedAt: true } })) as
    | { handMadeAgreedAt: Date | null }
    | null;
  if (!row || row.handMadeAgreedAt !== null) return;
  await details(tx).update({ where: { creatorId: artistId }, data: { handMadeAgreedAt: at, handMadeAgreementVersion: version } });
}

// ---------------------------------------------------------------- a design's artist and proof

export interface DesignProvenanceForAdmin {
  /** Ids of the work's styles and specialties (hidden values included); empty without migration 0023. */
  styleIds: string[];
  specialtyIds: string[];
  hasProof: boolean;
  proofUploadedAt: Date | null;
}

export type ProvenanceRead =
  | { ok: true; rows: Map<string, DesignProvenanceForAdmin> }
  | { ok: false; missing: boolean };

/** Admin's read of art style and proof, by design. Says when it failed. */
export async function loadProvenanceForAdmin(designIds: readonly string[]): Promise<ProvenanceRead> {
  const rows = new Map<string, DesignProvenanceForAdmin>();
  if (designIds.length === 0) return { ok: true, rows };
  try {
    const found = (await provenance().findMany({
      where: { designId: { in: [...designIds] } },
      select: PROVENANCE_ADMIN_SELECT,
    })) as ProvenanceRow[];
    let lists = new Map<string, ArtListIds>();
    try {
      lists = await readDesignListIds(designIds);
    } catch (error: unknown) {
      // Without migration 0023 a work shows no ticks. Any other failure is a failed read
      // (below), never "nothing ticked": saving an empty tick list would drop them (L9).
      if (!isArtListsMissing(error)) throw error;
    }
    for (const row of found) {
      rows.set(row.designId, {
        styleIds: lists.get(row.designId)?.styleIds ?? [],
        specialtyIds: lists.get(row.designId)?.specialtyIds ?? [],
        hasProof: Boolean(row.proofObjectKey),
        proofUploadedAt: row.proofUploadedAt,
      });
    }
    // A work can have styles before it has any other record here.
    for (const [designId, ids] of lists) {
      if (!rows.has(designId) && ids.styleIds.length + ids.specialtyIds.length > 0) {
        rows.set(designId, { styleIds: ids.styleIds, specialtyIds: ids.specialtyIds, hasProof: false, proofUploadedAt: null });
      }
    }
    return { ok: true, rows };
  } catch (error: unknown) {
    return { ok: false, missing: isArtistSchemaMissing(error) };
  }
}

export type PublishFactsRead = { ok: true; facts: ArtistPublishFacts } | { ok: false };

/**
 * What the publish rule needs to know about a design (artistPublishRefusal in artist.ts).
 * A design of the platform creator needs nothing and reads nothing. For any other owner the
 * artist records must be readable: when they are not, the answer is "not ok" and the design
 * is not published.
 */
export async function loadPublishFacts(designId: string, creatorId: string, platformCreatorId: string): Promise<PublishFactsRead> {
  if (creatorId === platformCreatorId) {
    return { ok: true, facts: { artistOwned: false, handMadeAgreed: true, hasArtStyle: true, hasProof: true } };
  }
  try {
    const [artist, mark] = await Promise.all([
      details().findUnique({ where: { creatorId }, select: { handMadeAgreedAt: true } }) as Promise<{ handMadeAgreedAt: Date | null } | null>,
      provenance().findUnique({ where: { designId }, select: PROVENANCE_ADMIN_SELECT }) as Promise<ProvenanceRow | null>,
    ]);
    // A style from the list (migration 0023). On a database that has 0021 without 0023 the
    // old column is the record; any other failure of this read is "not ok" below.
    let hasArtStyle: boolean;
    try {
      hasArtStyle = (await countDesignStyles(designId)) > 0;
    } catch (error: unknown) {
      if (!isArtListsMissing(error)) throw error;
      hasArtStyle = isArtStyle(mark?.artStyle);
    }
    return {
      ok: true,
      facts: {
        artistOwned: true,
        handMadeAgreed: Boolean(artist?.handMadeAgreedAt),
        hasArtStyle,
        hasProof: Boolean(mark?.proofObjectKey),
      },
    };
  } catch {
    return { ok: false };
  }
}

export const DESIGN_NEEDS_A_STYLE =
  "Tick at least one style for this work. (If you did, the list of styles changed since this page was drawn: reload the page and tick again.)";

export type SaveDesignListsResult = { ok: true } | { ok: false; message: string };

/**
 * Records a work's styles and specialties (and that it is hand-made artwork, reproduced), in
 * one transaction. The ids are checked against the lists as they are now; at least one
 * style must remain. Migration 0021's column keeps receiving the first matching old code.
 * Proof is kept. Throws when the tables cannot be written (the caller says so).
 */
export async function saveDesignLists(designId: string, ids: ArtListIds): Promise<SaveDesignListsResult> {
  const chosen = await existingArtListIds(ids);
  if (chosen.styles.length === 0) return { ok: false, message: DESIGN_NEEDS_A_STYLE };
  const artStyle = legacyStyleCodes(chosen.styles)[0] ?? null;
  await prisma.$transaction(async (tx) => {
    await provenance(tx).upsert({
      where: { designId },
      create: { designId, artStyle, handMadeKind: DEFAULT_HAND_MADE_KIND },
      update: { artStyle },
    });
    await writeDesignListIds(
      designId,
      { styleIds: chosen.styles.map((value) => value.id), specialtyIds: chosen.specialties.map((value) => value.id) },
      tx
    );
  });
  return { ok: true };
}

/** Records a design's proof file. Returns the storage address it replaced, if any. */
export async function saveDesignProof(
  designId: string,
  proof: { objectKey: string; mimeType: string; sha256: string },
  now: Date = new Date()
): Promise<string | null> {
  const before = (await provenance().findUnique({ where: { designId }, select: { proofObjectKey: true } })) as
    | { proofObjectKey: string | null }
    | null;
  const data = {
    proofObjectKey: proof.objectKey,
    proofMimeType: proof.mimeType,
    proofSha256: proof.sha256,
    proofUploadedAt: now,
  };
  await provenance().upsert({
    where: { designId },
    create: { designId, handMadeKind: DEFAULT_HAND_MADE_KIND, ...data },
    update: data,
  });
  return before?.proofObjectKey && before.proofObjectKey !== proof.objectKey ? before.proofObjectKey : null;
}

/** Where a design's proof file is stored, for the admin route that sends it. */
export async function loadDesignProofFile(designId: string): Promise<{ objectKey: string; mimeType: string } | null> {
  const row = (await provenance().findUnique({ where: { designId }, select: PROVENANCE_ADMIN_SELECT })) as ProvenanceRow | null;
  if (!row?.proofObjectKey || !row.proofMimeType) return null;
  return { objectKey: row.proofObjectKey, mimeType: row.proofMimeType };
}
