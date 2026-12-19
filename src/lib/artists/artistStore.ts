import "server-only";
import prisma from "@/lib/prisma";
import { catalogImageIdOf } from "@/lib/catalog/catalogImages";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { LISTED_CATEGORY_WHERE } from "@/lib/catalog/listedDesigns";
import {
  ARTISTS_MIGRATION_TEXT,
  DEFAULT_HAND_MADE_KIND,
  HAND_MADE_AGREEMENT_VERSION,
  artStylesOf,
  artistLinksOf,
  artistUserData,
  handMadeKindOr,
  isArtStyle,
  isArtistSchemaMissing,
  toPublicArtist,
  type ArtStyle,
  type ArtistInput,
  type ArtistLink,
  type ArtistPublishFacts,
  type DesignByline,
  type PublicArtist,
  type PublicArtistRow,
} from "./artist";

/**
 * The ArtistDetail and DesignProvenance tables (migration 0021), named by hand so this file
 * type-checks against a database client generated before the tables existed.
 * tests/artists.test.ts checks the names against prisma/schema.prisma.
 *
 * Public reads select PUBLIC_SELECT only: the shop's own notes about an artist
 * (taxFormOnFile, payoutNote) and a design's proof file are read by the admin functions at
 * the bottom of this file and by nothing else.
 */

const PUBLIC_SELECT = {
  creatorId: true,
  displayNameVi: true,
  bioVi: true,
  artStyles: true,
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
}

interface ArtistDb {
  artistDetail?: {
    findMany(args: { where?: Record<string, unknown>; select: Record<string, unknown>; orderBy?: unknown }): Promise<unknown[]>;
    findUnique(args: { where: { creatorId: string }; select: Record<string, unknown> }): Promise<unknown>;
    findFirst(args: { where: Record<string, unknown>; select: Record<string, unknown> }): Promise<unknown>;
    create(args: { data: ArtistDetailData & { creatorId: string } }): Promise<unknown>;
    update(args: { where: { creatorId: string }; data: Partial<ArtistDetailData> }): Promise<unknown>;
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
  if (!found) throw new TypeError("artistDetail is not available");
  return found;
}

function provenance(client: unknown = prisma): NonNullable<ArtistDb["designProvenance"]> {
  const found = (client as ArtistDb).designProvenance;
  if (!found) throw new TypeError("designProvenance is not available");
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

/**
 * Runs one of the shop's reads. Never throws: a failed read gives `empty`, so a page shows
 * no artist rather than an error. Only a missing table holds further reads back for a minute
 * (it will not appear by itself); any other failure is logged and the next page reads again.
 */
async function shopRead<T>(empty: T, read: () => Promise<T>): Promise<T> {
  if (Date.now() < skipUntil) return empty;
  try {
    return await read();
  } catch (error: unknown) {
    if (isArtistSchemaMissing(error)) {
      skipUntil = Date.now() + ARTISTS_READ_HOLD_MS;
      console.error(ARTISTS_SKIPPED_LOG);
    } else {
      console.error(ARTISTS_READ_FAILED_LOG);
    }
    return empty;
  }
}

const VISIBLE_WHERE = { visible: true, handMadeAgreedAt: { not: null } } as const;

function publicArtists(rows: unknown[]): PublicArtist[] {
  return (rows as PublicArtistRow[])
    .map((row) => toPublicArtist(row, PLATFORM_CREATOR_SLUG))
    .filter((artist): artist is PublicArtist => artist !== null);
}

/** Every artist the shop shows, by name. Empty when there is none or the read failed. */
export function loadVisibleArtists(): Promise<PublicArtist[]> {
  return shopRead<PublicArtist[]>([], async () => {
    const rows = await details().findMany({ where: VISIBLE_WHERE, select: PUBLIC_SELECT });
    return publicArtists(rows).sort((a, b) => a.name.localeCompare(b.name, "en"));
  });
}

/** One shown artist by address word; null for an unknown or hidden one. */
export function loadVisibleArtistBySlug(slug: string): Promise<PublicArtist | null> {
  return shopRead<PublicArtist | null>(null, async () => {
    const row = await details().findFirst({ where: { ...VISIBLE_WHERE, creator: { slug } }, select: PUBLIC_SELECT });
    return row ? (publicArtists([row])[0] ?? null) : null;
  });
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
    for (const design of owned) {
      const artist = artists.get(design.creatorId);
      if (!artist) continue;
      const mark = markOf.get(design.id);
      found.set(design.id, {
        artist: { id: artist.id, slug: artist.slug, name: artist.name, nameVi: artist.nameVi },
        handMadeKind: mark ? handMadeKindOr(mark.handMadeKind) : null,
        artStyle: mark && isArtStyle(mark.artStyle) ? mark.artStyle : null,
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
 * True when a stored picture is a shown artist's profile picture: the one case, besides a
 * published design's own pictures, in which the public picture route may send a file.
 */
export function isShownArtistPicture(path: string): Promise<boolean> {
  return shopRead<boolean>(false, async () => {
    const row = await details().findFirst({ where: { ...VISIBLE_WHERE, picturePath: path }, select: { creatorId: true } });
    return row !== null;
  });
}

/**
 * For the clean-up of unused pictures: "yes" when any artist (shown or hidden) uses this
 * picture, "no" when none does, "unknown" when that could not be read. The clean-up removes
 * a picture only on "no".
 */
export async function artistPictureInUse(path: string): Promise<"yes" | "no" | "unknown"> {
  try {
    const row = await details().findFirst({ where: { picturePath: path }, select: { creatorId: true } });
    return row === null ? "no" : "yes";
  } catch (error: unknown) {
    // No table: no artist can be using it.
    return isArtistSchemaMissing(error) ? "no" : "unknown";
  }
}

/**
 * For the one AI action that takes text from a catalog form ("Translate to Vietnamese"):
 * true when the form is about an artist's work, so nothing may be sent. That is: an artist
 * is chosen in the upload form, or the design being edited is not one of the shop's own.
 * When that cannot be read the answer is "yes": nothing is sent on a guess.
 */
export async function formIsAboutArtistWork(
  owner: { designId?: string; artistId?: string } | undefined
): Promise<boolean> {
  if (typeof owner?.artistId === "string" && owner.artistId.trim() !== "") return true;
  const designId = typeof owner?.designId === "string" ? owner.designId.trim() : "";
  if (designId === "") return false;
  try {
    const design = await prisma.design.findUnique({
      where: { id: designId },
      select: { creator: { select: { slug: true } } },
    });
    return design !== null && design.creator.slug !== PLATFORM_CREATOR_SLUG;
  } catch {
    return true;
  }
}

/**
 * For the clean-up of unused pictures: the stored-picture ids every artist (shown or hidden)
 * uses. Empty when the tables are missing (no artist can be using a picture). Throws for any
 * other failure, so the clean-up is skipped rather than run without knowing.
 */
export async function artistPictureImageIds(): Promise<string[]> {
  try {
    const rows = (await details().findMany({ select: { picturePath: true } })) as Array<{ picturePath: string | null }>;
    return rows
      .map((row) => catalogImageIdOf(row.picturePath))
      .filter((id): id is string => id !== null);
  } catch (error: unknown) {
    if (isArtistSchemaMissing(error)) return [];
    throw error;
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
  artStyles: ArtStyle[];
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

function toAdminArtist(row: AdminArtistRow): AdminArtist {
  return {
    id: row.creator.id,
    slug: row.creator.slug,
    displayName: row.creator.displayName,
    displayNameVi: row.displayNameVi,
    bio: row.creator.bio,
    bioVi: row.bioVi,
    artStyles: artStylesOf(row.artStyles),
    country: row.country,
    city: row.city,
    websiteUrl: row.websiteUrl,
    links: artistLinksOf(row.links),
    picturePath: row.picturePath,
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
    const rows = (await details().findMany({ select: ADMIN_SELECT })) as AdminArtistRow[];
    const artists = rows
      .filter((row) => row.creator.slug !== PLATFORM_CREATOR_SLUG)
      .map(toAdminArtist)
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
  return toAdminArtist(row);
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

export type ArtistWriteResult = { ok: true; artistId: string; slug: string } | { ok: false; message: string };

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

const SLUG_TAKEN = "Another artist or creator already has that address word. Change it and save again.";

function detailData(input: ArtistInput): ArtistDetailData {
  return {
    displayNameVi: input.displayNameVi,
    bioVi: input.bioVi,
    artStyles: input.artStyles,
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
export async function createArtist(input: ArtistInput, now: Date = new Date()): Promise<ArtistWriteResult> {
  try {
    const taken = await prisma.creatorProfile.findUnique({ where: { slug: input.slug }, select: { id: true } });
    if (taken) return { ok: false, message: SLUG_TAKEN };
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
          ...detailData(input),
          visible: false,
          handMadeAgreedAt: input.handMadeAgreed ? now : null,
          handMadeAgreementVersion: input.handMadeAgreed ? HAND_MADE_AGREEMENT_VERSION : null,
        },
      });
      return creator.id;
    });
    return { ok: true, artistId, slug: input.slug };
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return { ok: false, message: SLUG_TAKEN };
    if (isArtistSchemaMissing(error)) return { ok: false, message: ARTISTS_MIGRATION_TEXT };
    throw error;
  }
}

/**
 * Saves an artist's form. The hand-made confirmation keeps its first date while the box
 * stays ticked; unticking it clears the date and hides the artist (an artist is never shown
 * without it).
 */
export async function updateArtist(artistId: string, input: ArtistInput, now: Date = new Date()): Promise<ArtistWriteResult> {
  try {
    const current = await loadArtistForAdmin(artistId);
    if (!current) return { ok: false, message: "Artist not found." };
    if (input.slug !== current.slug) {
      const taken = await prisma.creatorProfile.findUnique({ where: { slug: input.slug }, select: { id: true } });
      if (taken && taken.id !== artistId) return { ok: false, message: SLUG_TAKEN };
    }
    await prisma.$transaction(async (tx) => {
      await tx.creatorProfile.update({
        where: { id: artistId },
        data: { slug: input.slug, displayName: input.displayName, bio: input.bio },
      });
      await details(tx).update({
        where: { creatorId: artistId },
        data: {
          ...detailData(input),
          handMadeAgreedAt: input.handMadeAgreed ? (current.handMadeAgreedAt ?? now) : null,
          handMadeAgreementVersion: input.handMadeAgreed
            ? (current.handMadeAgreementVersion ?? HAND_MADE_AGREEMENT_VERSION)
            : null,
          ...(input.handMadeAgreed ? {} : { visible: false }),
        },
      });
    });
    forgetArtistsLinkAnswer();
    return { ok: true, artistId, slug: input.slug };
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return { ok: false, message: SLUG_TAKEN };
    if (isArtistSchemaMissing(error)) return { ok: false, message: ARTISTS_MIGRATION_TEXT };
    throw error;
  }
}

/** Shows or hides an artist. The caller has checked that the artist may be shown. */
export async function setArtistVisible(artistId: string, visible: boolean): Promise<void> {
  await details().update({ where: { creatorId: artistId }, data: { visible } });
  forgetArtistsLinkAnswer();
}

export async function setArtistPicture(artistId: string, picturePath: string | null): Promise<void> {
  await details().update({ where: { creatorId: artistId }, data: { picturePath } });
}

// ---------------------------------------------------------------- a design's artist and proof

export interface DesignProvenanceForAdmin {
  artStyle: ArtStyle | null;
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
    for (const row of found) {
      rows.set(row.designId, {
        artStyle: isArtStyle(row.artStyle) ? row.artStyle : null,
        hasProof: Boolean(row.proofObjectKey),
        proofUploadedAt: row.proofUploadedAt,
      });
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
    return {
      ok: true,
      facts: {
        artistOwned: true,
        handMadeAgreed: Boolean(artist?.handMadeAgreedAt),
        hasArtStyle: isArtStyle(mark?.artStyle),
        hasProof: Boolean(mark?.proofObjectKey),
      },
    };
  } catch {
    return { ok: false };
  }
}

/** Records a design's art style (and that it is hand-made artwork, reproduced). Proof is kept. */
export async function saveDesignArtStyle(designId: string, artStyle: ArtStyle): Promise<void> {
  await provenance().upsert({
    where: { designId },
    create: { designId, artStyle, handMadeKind: DEFAULT_HAND_MADE_KIND },
    update: { artStyle },
  });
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
