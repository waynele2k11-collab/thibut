/**
 * Artist profiles (step 2a-2 of docs/PHASE2_PLAN.md, founder's decisions of 19 December
 * 2026): the artists whose hand-made work the shop reproduces, the artist line and hand-made
 * mark on their designs, and the admin's Artists section. No real database and no browser:
 * the store runs against a small stand-in, the rest is read from the source.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as nodeModule from "node:module";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import {
  ADMIN_ONLY_ARTIST_COLUMNS,
  ARTISTS_MIGRATION_TEXT,
  ARTIST_PICTURE_FOLDER,
  ARTIST_PICTURE_MAX_BYTES,
  ARTIST_PROOF_FOLDER,
  ARTIST_SLUG_LOCKED_WHILE_SHOWN,
  ASSIGN_NEEDS_UPLOADED_ARTWORK,
  ASSIGNED_WITH_EARLIER_VIETNAMESE,
  ArtistSchemaMissingError,
  HAND_MADE_AGREEMENT_VERSION,
  REPLACED_IMAGE_PROOF_REMINDER,
  TRANSLATE_OWNER_MISSING,
  TRANSLATE_OWNER_UNREADABLE,
  artistPicturePath,
  parseTranslateOwner,
  storedArtistPicturePath,
  unconfirmedArtistNotice,
  ARTIST_SHOW_NEEDS_AGREEMENT,
  ARTIST_USER_STATUS,
  ARTIST_WORK_AI_REFUSAL,
  ARTIST_TEXT_TRANSLATE_NOTE,
  ART_STYLES,
  HAND_MADE_AGREEMENT_SENTENCE,
  HAND_MADE_KINDS,
  PUBLIC_ARTIST_COLUMNS,
  PUBLISH_NEEDS_AGREEMENT,
  PUBLISH_NEEDS_PROOF,
  PUBLISH_NEEDS_STYLE,
  RESERVED_ARTIST_SLUGS,
  artStylesOf,
  artistBio,
  artistLinksOf,
  artistName,
  artistPlace,
  artistPublishRefusal,
  artistShowRefusal,
  artistSlugFromName,
  artistUserData,
  artistWorkAiRefusal,
  artworkJsonLd,
  isArtistSchemaMissing,
  isValidArtistSlug,
  jsonLdText,
  parseArtistInput,
  personJsonLd,
  safeHttpsUrl,
  toPublicArtist,
  type PublicArtistRow,
} from "@/lib/artists/artist";
import {
  ARTIST_PICTURE_ADMIN_CACHE,
  ARTIST_PICTURE_PUBLIC_CACHE,
  isWebp,
  saveArtistPictureWith,
  serveArtistPicture,
  type SaveArtistPictureDeps,
  type ServeArtistPictureDeps,
} from "@/lib/artists/artistPicture";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { isCatalogImageObjectKey, objectKeyInFolder } from "@/lib/catalog/catalogImages";
import { ARTISTS_PATH, artistProfilePath } from "@/lib/shop-paths";
import nextConfig from "../next.config";

const REPO_ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

function listFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) listFiles(rel, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(rel);
  }
  return out;
}

// ── A stand-in for the database, in place of @/lib/prisma for this file ──────────────────────

interface FakeArtist {
  creatorId: string;
  slug: string;
  displayName: string;
  bio: string | null;
  displayNameVi: string | null;
  bioVi: string | null;
  artStyles: string[];
  country: string | null;
  city: string | null;
  websiteUrl: string | null;
  links: unknown;
  picturePath: string | null;
  pictureObjectKey: string | null;
  visible: boolean;
  handMadeAgreedAt: Date | null;
  handMadeAgreementVersion: string | null;
  taxFormOnFile: boolean;
  payoutNote: string | null;
}
interface FakeDesign {
  id: string;
  creatorId: string;
  creatorSlug: string;
  status?: string;
  visibility?: string;
}
interface FakeProvenance {
  designId: string;
  artStyle: string | null;
  handMadeKind: string;
  proofObjectKey: string | null;
  proofMimeType: string | null;
  proofUploadedAt: Date | null;
}
interface FakeOption {
  id: string;
  slug: string;
  nameEn: string;
  nameVi: string;
  sortOrder: number;
  hidden: boolean;
}
type JoinName = "artistStyle" | "artistSpecialty" | "designStyle" | "designSpecialty";
interface FakeWorld {
  /** "ok", or how every artist read fails. */
  mode: "ok" | "no-model" | "no-table" | "down";
  /** The style and specialty lists of migration 0023: "missing" is a database without it. */
  lists: "ok" | "missing";
  styleOptions: FakeOption[];
  specialtyOptions: FakeOption[];
  joins: Record<JoinName, Array<Record<string, string>>>;
  artists: FakeArtist[];
  provenance: FakeProvenance[];
  designs: FakeDesign[];
  /** True while a transaction's writes are being collected (see $transaction below). */
  writes: string[];
  /** Every select an artist read asked for, to show what a public read may see. */
  selects: Array<Record<string, unknown>>;
  reads: number;
}

/** The lists as migration 0023 seeds them. */
const seededStyles = (): FakeOption[] => [
  { id: "style-calligraphy", slug: "calligraphy", nameEn: "Calligraphy", nameVi: "Thư pháp", sortOrder: 10, hidden: false },
  { id: "style-painting", slug: "painting", nameEn: "Painting", nameVi: "Tranh", sortOrder: 20, hidden: false },
  { id: "style-illustration", slug: "illustration", nameEn: "Illustration", nameVi: "Minh họa", sortOrder: 30, hidden: false },
];
const seededSpecialties = (): FakeOption[] => [
  { id: "specialty-wall-art", slug: "wall-art", nameEn: "Wall art", nameVi: "Tranh treo tường", sortOrder: 10, hidden: false },
  { id: "specialty-t-shirt-design", slug: "t-shirt-design", nameEn: "T-shirt design", nameVi: "Thiết kế áo thun", sortOrder: 20, hidden: false },
];
const noJoins = (): FakeWorld["joins"] => ({ artistStyle: [], artistSpecialty: [], designStyle: [], designSpecialty: [] });
const freshWorld = () => ({
  mode: "ok" as const,
  lists: "ok" as const,
  styleOptions: seededStyles(),
  specialtyOptions: seededSpecialties(),
  joins: noJoins(),
  artists: [],
  provenance: [],
  designs: [],
  selects: [],
  reads: 0,
  writes: [],
});
const world: FakeWorld = freshWorld();
(globalThis as unknown as { __artistWorld: FakeWorld }).__artistWorld = world;

function pick(row: Record<string, unknown>, select: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(select)) {
    if (key === "creator") {
      out.creator = { id: row.creatorId, slug: row.slug, displayName: row.displayName, bio: row.bio };
    } else {
      out[key] = row[key];
    }
  }
  return out;
}

function matches(row: FakeArtist, where: Record<string, unknown> | undefined): boolean {
  if (!where) return true;
  if (where.visible === true && !row.visible) return false;
  if (where.handMadeAgreedAt && row.handMadeAgreedAt === null) return false;
  if (typeof where.picturePath === "string" && row.picturePath !== where.picturePath) return false;
  const creator = where.creator as { slug?: string } | undefined;
  if (creator?.slug !== undefined && row.slug !== creator.slug) return false;
  const ids = where.creatorId as { in?: string[] } | string | undefined;
  if (typeof ids === "string" && row.creatorId !== ids) return false;
  if (typeof ids === "object" && ids?.in && !ids.in.includes(row.creatorId)) return false;
  return true;
}

function fail(): never {
  if (world.mode === "no-table") throw Object.assign(new Error("no table"), { code: "P2021" });
  throw Object.assign(new Error("connection lost"), { code: "P1001" });
}

const artistDetail = {
  async findMany(args: { where?: Record<string, unknown>; select: Record<string, unknown> }) {
    world.reads += 1;
    if (world.mode !== "ok") fail();
    world.selects.push(args.select);
    return world.artists.filter((row) => matches(row, args.where)).map((row) => pick(row as unknown as Record<string, unknown>, args.select));
  },
  async findFirst(args: { where: Record<string, unknown>; select: Record<string, unknown> }) {
    return (await artistDetail.findMany(args))[0] ?? null;
  },
  async findUnique(args: { where: { creatorId: string }; select: Record<string, unknown> }) {
    return (await artistDetail.findMany({ where: { creatorId: args.where.creatorId }, select: args.select }))[0] ?? null;
  },
  async update(args: { where: { creatorId: string }; data: Record<string, unknown> }) {
    if (world.mode !== "ok") fail();
    const row = world.artists.find((item) => item.creatorId === args.where.creatorId);
    if (!row) throw Object.assign(new Error("no row"), { code: "P2025" });
    Object.assign(row, args.data);
    world.writes.push(`artistDetail.update:${args.where.creatorId}`);
    return row;
  },
};
const designProvenance = {
  async findMany(args: { where: { designId: { in: string[] } }; select: Record<string, unknown> }) {
    world.reads += 1;
    if (world.mode !== "ok") fail();
    return world.provenance
      .filter((row) => args.where.designId.in.includes(row.designId))
      .map((row) => Object.fromEntries(Object.keys(args.select).map((key) => [key, (row as unknown as Record<string, unknown>)[key]])));
  },
  async findUnique(args: { where: { designId: string }; select: Record<string, unknown> }) {
    return (await designProvenance.findMany({ where: { designId: { in: [args.where.designId] } }, select: args.select }))[0] ?? null;
  },
};
/** One list table of migration 0023 (ArtStyleOption or ArtSpecialtyOption). */
function optionTable(rows: () => FakeOption[]) {
  return {
    async findMany() {
      if (world.mode === "down") fail();
      return [...rows()].sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn));
    },
    async findUnique(args: { where: { id: string } }) {
      return rows().find((row) => row.id === args.where.id) ?? null;
    },
  };
}
/** One join table of migration 0023: who (an artist or a design) has which value. */
function joinTable(name: JoinName) {
  const hit = (row: Record<string, string>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, wanted]) =>
      typeof wanted === "string" ? row[key] === wanted : ((wanted as { in?: string[] }).in ?? []).includes(row[key]!)
    );
  return {
    async findMany(args: { where: Record<string, unknown> }) {
      if (world.mode === "down") fail();
      return world.joins[name].filter((row) => hit(row, args.where));
    },
    async count(args: { where: Record<string, unknown> }) {
      if (world.mode === "down") fail();
      return world.joins[name].filter((row) => hit(row, args.where)).length;
    },
    async deleteMany(args: { where: Record<string, unknown> }) {
      world.joins[name] = world.joins[name].filter((row) => !hit(row, args.where));
      world.writes.push(`${name}.deleteMany`);
    },
    async createMany(args: { data: Array<Record<string, string>> }) {
      world.joins[name].push(...args.data);
      world.writes.push(`${name}.createMany:${args.data.length}`);
    },
  };
}
const listTables = {
  artStyleOption: optionTable(() => world.styleOptions),
  artSpecialtyOption: optionTable(() => world.specialtyOptions),
  artistStyle: joinTable("artistStyle"),
  artistSpecialty: joinTable("artistSpecialty"),
  designStyle: joinTable("designStyle"),
  designSpecialty: joinTable("designSpecialty"),
};
const listTable = <K extends keyof typeof listTables>(name: K) => (world.lists === "missing" ? undefined : listTables[name]);
(globalThis as unknown as { __artistDb: unknown }).__artistDb = {
  get artStyleOption() {
    return listTable("artStyleOption");
  },
  get artSpecialtyOption() {
    return listTable("artSpecialtyOption");
  },
  get artistStyle() {
    return listTable("artistStyle");
  },
  get artistSpecialty() {
    return listTable("artistSpecialty");
  },
  get designStyle() {
    return listTable("designStyle");
  },
  get designSpecialty() {
    return listTable("designSpecialty");
  },
  get artistDetail() {
    return world.mode === "no-model" ? undefined : artistDetail;
  },
  get designProvenance() {
    return world.mode === "no-model" ? undefined : designProvenance;
  },
  design: {
    async findUnique(args: { where: { id: string } }) {
      if (world.mode === "down") fail();
      const design = world.designs.find((row) => row.id === args.where.id);
      return design ? { creator: { slug: design.creatorSlug } } : null;
    },
    async updateMany(args: { where: { creatorId: string; OR: Array<{ status?: string; visibility?: string }> }; data: { status: string; visibility: string } }) {
      if (world.mode !== "ok") fail();
      const hit = world.designs.filter(
        (row) => row.creatorId === args.where.creatorId && args.where.OR.some((either) => (either.status !== undefined && row.status === either.status) || (either.visibility !== undefined && row.visibility === either.visibility))
      );
      for (const row of hit) Object.assign(row, args.data);
      world.writes.push(`design.updateMany:${args.where.creatorId}:${hit.length}`);
      return { count: hit.length };
    },
  },
  creatorProfile: {
    async findUnique(args: { where: { slug: string } }) {
      const row = world.artists.find((item) => item.slug === args.where.slug);
      return row ? { id: row.creatorId } : null;
    },
    async update(args: { where: { id: string }; data: { slug: string; displayName: string; bio: string | null } }) {
      if (world.mode !== "ok") fail();
      const row = world.artists.find((item) => item.creatorId === args.where.id);
      if (!row) throw Object.assign(new Error("no row"), { code: "P2025" });
      Object.assign(row, args.data);
      world.writes.push(`creatorProfile.update:${args.where.id}`);
      return row;
    },
  },
  // One transaction: the callback gets this same stand-in, and a failure inside it puts
  // every row back, as the database would.
  async $transaction<T>(run: (tx: unknown) => Promise<T>): Promise<T> {
    const before = JSON.stringify({ artists: world.artists, designs: world.designs, joins: world.joins });
    try {
      return await run((globalThis as unknown as { __artistDb: unknown }).__artistDb);
    } catch (error: unknown) {
      const kept = JSON.parse(before, (key, value) => (key === "handMadeAgreedAt" && typeof value === "string" ? new Date(value) : value)) as Pick<FakeWorld, "artists" | "designs" | "joins">;
      world.joins = kept.joins;
      world.artists = kept.artists;
      world.designs = kept.designs;
      throw error;
    }
  },
};

type Resolved = { url: string; shortCircuit?: boolean };
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: {
    resolve: (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => Resolved) => Resolved;
  }) => void;
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/prisma") {
      return { url: "data:text/javascript," + encodeURIComponent("export default globalThis.__artistDb;"), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const AGREED = new Date("2026-12-20T00:00:00Z");
const PICTURE_ID = "1a2b3c4d-1111-4111-8111-11111111abcd";
const PICTURE_PATH = `/artist-picture/${PICTURE_ID}`;
const PICTURE_KEY = `https://store.blob.vercel-storage.com/${ARTIST_PICTURE_FOLDER}/one-abc.webp`;
const HIDDEN_PICTURE_ID = "2a2b3c4d-2222-4222-8222-22222222abcd";
const HIDDEN_PICTURE_PATH = `/artist-picture/${HIDDEN_PICTURE_ID}`;
const HIDDEN_PICTURE_KEY = `https://store.blob.vercel-storage.com/${ARTIST_PICTURE_FOLDER}/two-def.webp`;
/** The first bytes of a WebP file and of a PNG file, long enough for the sniffers. */
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 0, 0, 0, 0]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);
function artist(over: Partial<FakeArtist> = {}): FakeArtist {
  return {
    creatorId: "artist-1",
    slug: "nguyen-van-duc",
    displayName: "Nguyen Van Duc",
    bio: "Calligrapher from Hue.",
    displayNameVi: "Nguyễn Văn Đức",
    bioVi: "Nhà thư pháp ở Huế.",
    artStyles: ["CALLIGRAPHY"],
    country: "Vietnam",
    city: "Huế",
    websiteUrl: "https://example.com/duc",
    links: [{ label: "Facebook", url: "https://facebook.com/duc" }],
    picturePath: PICTURE_PATH,
    pictureObjectKey: PICTURE_KEY,
    visible: true,
    handMadeAgreedAt: AGREED,
    handMadeAgreementVersion: "2026-12-19",
    taxFormOnFile: true,
    payoutNote: "Paid by bank transfer, private.",
    ...over,
  };
}

async function store() {
  const loaded = await import("@/lib/artists/artistStore");
  loaded.resetArtistReadsForTests();
  (await import("@/lib/artists/artListStore")).resetArtListReadsForTests();
  return loaded;
}

function reset(over: Partial<FakeWorld> = {}): void {
  Object.assign(world, freshWorld(), over);
}

// ── The address word ─────────────────────────────────────────────────────────────────────────

test("the address word: made from a Vietnamese name without its marks; reserved and malformed words are refused", () => {
  assert.equal(artistSlugFromName("Nguyễn Văn Đức"), "nguyen-van-duc");
  assert.equal(artistSlugFromName("Trần Thị Thu Hằng"), "tran-thi-thu-hang");
  assert.equal(artistSlugFromName("  Lê  Quốc   Việt "), "le-quoc-viet");
  assert.equal(artistSlugFromName("Đỗ Đình Ánh"), "do-dinh-anh");
  assert.equal(artistSlugFromName("Phạm & Sons, Studio #2"), "pham-sons-studio-2");
  assert.equal(artistSlugFromName("詩筆"), "");
  assert.equal(artistSlugFromName("x".repeat(90)).length, 60);
  assert.equal(artistSlugFromName(`${"ab ".repeat(30)}`).endsWith("-"), false);
  for (const good of ["nguyen-van-duc", "le-2", "ab"]) assert.equal(isValidArtistSlug(good), true, good);
  for (const bad of ["", "a", "Nguyen", "nguyễn", "a--b", "-ab", "ab-", "a b", "a/b", "x".repeat(61), 7, null, ...RESERVED_ARTIST_SLUGS]) {
    assert.equal(isValidArtistSlug(bad), false, String(bad));
  }
  // The platform creator's own word can never be an artist's.
  assert.ok((RESERVED_ARTIST_SLUGS as readonly string[]).includes(PLATFORM_CREATOR_SLUG));
  assert.equal(artistProfilePath("nguyen-van-duc"), "/artists/nguyen-van-duc");
  assert.equal(ARTISTS_PATH, "/artists");
});

// ── The admin form ───────────────────────────────────────────────────────────────────────────

test("the artist form: plain text within limits, https links only, at least one style; nothing is guessed", () => {
  const good = parseArtistInput({
    displayName: "  Nguyen   Van Duc ",
    displayNameVi: "Nguyễn Văn Đức",
    slug: "",
    bio: "Line one.\r\n\u0007Line two.",
    bioVi: "",
    "style_style-calligraphy": "on",
    "style_style-painting": "on",
    "style_not an id!": "on",
    "specialty_specialty-wall-art": "on",
    "specialty_specialty-t-shirt-design": "",
    country: "Vietnam",
    city: "Huế",
    websiteUrl: "https://example.com/duc",
    linkLabel1: "Facebook",
    linkUrl1: "https://facebook.com/duc",
    handMadeAgreed: "on",
    payoutNote: "Bank transfer",
  });
  assert.ok(good.ok);
  assert.deepEqual(good.input, {
    displayName: "Nguyen Van Duc",
    displayNameVi: "Nguyễn Văn Đức",
    slug: "nguyen-van-duc",
    bio: "Line one.\nLine two.",
    bioVi: null,
    styleIds: ["style-calligraphy", "style-painting"],
    specialtyIds: ["specialty-wall-art"],
    country: "Vietnam",
    city: "Huế",
    websiteUrl: "https://example.com/duc",
    links: [{ label: "Facebook", url: "https://facebook.com/duc" }],
    handMadeAgreed: true,
    taxFormOnFile: false,
    payoutNote: "Bank transfer",
  });
  const base = { displayName: "Nguyen Van Duc", "style_style-painting": "on" };
  const refused = (fields: Record<string, unknown>, pattern: RegExp) => {
    const result = parseArtistInput({ ...base, ...fields });
    assert.equal(result.ok, false, JSON.stringify(fields));
    assert.match(!result.ok ? result.message : "", pattern);
  };
  refused({ displayName: "D" }, /name must be 2 to 80/);
  refused({ displayNameVi: "x".repeat(81) }, /Vietnamese name/);
  refused({ slug: "thibut-studio" }, /address word/);
  refused({ slug: "Bad Word" }, /address word/);
  refused({ displayName: "詩筆" }, /address word/);
  refused({ bio: "x".repeat(2001) }, /bio must be/);
  refused({ "style_style-painting": undefined }, /Tick at least one style\./);
  refused({ websiteUrl: "http://example.com" }, /https:\/\//);
  refused({ websiteUrl: "javascript:alert(1)" }, /https:\/\//);
  refused({ linkLabel1: "Site", linkUrl1: "ftp://example.com" }, /Link 1/);
  refused({ linkLabel2: "", linkUrl2: "https://example.com" }, /Link 2/);
  refused({ payoutNote: "x".repeat(501) }, /payout note/);
  // A tick is only a tick: any other value leaves the box unticked.
  const unticked = parseArtistInput({ ...base, handMadeAgreed: "yes please", taxFormOnFile: "0" });
  assert.ok(unticked.ok);
  assert.deepEqual([unticked.input.handMadeAgreed, unticked.input.taxFormOnFile], [false, false]);

  for (const ok of ["https://example.com", "https://sub.example.com/path?x=1"]) assert.ok(safeHttpsUrl(ok), ok);
  for (const bad of ["", "example.com", "http://example.com", "https://user:pw@example.com", "https://localhost", "https://exa mple.com", `https://example.com/${"a".repeat(200)}`, "data:text/html,x", null, 5]) {
    assert.equal(safeHttpsUrl(bad), null, String(bad));
  }
  // Stored links are checked again when read: a bad one is dropped, and five is the most.
  assert.deepEqual(
    artistLinksOf([{ label: "A", url: "https://a.example" }, { label: "", url: "https://b.example" }, { label: "C", url: "javascript:1" }, "x", null]),
    [{ label: "A", url: "https://a.example/" }]
  );
  assert.equal(artistLinksOf(Array.from({ length: 9 }, (_, n) => ({ label: `L${n}`, url: `https://x${n}.example` }))).length, 5);
  assert.deepEqual(artStylesOf(["ILLUSTRATION", "nonsense", "ART", "ART"]), ["ART", "ILLUSTRATION"]);
  assert.deepEqual([...ART_STYLES], ["CALLIGRAPHY", "ART", "ILLUSTRATION"]);
  assert.deepEqual([...HAND_MADE_KINDS], ["HAND_ARTWORK_REPRODUCED", "HAND_OBJECT"]);
  assert.match(HAND_MADE_AGREEMENT_SENTENCE, /made by hand by them, with no AI generation, and that they hold the rights to it and license it to Thi Bút non-exclusively\.$/);
});

// ── What the public may read ─────────────────────────────────────────────────────────────────

function publicRow(over: Partial<FakeArtist> = {}): PublicArtistRow {
  const row = artist(over);
  return { ...row, creator: { id: row.creatorId, slug: row.slug, displayName: row.displayName, bio: row.bio } };
}

test("the public view: hidden, unconfirmed and platform rows are no artist; the shop's own notes are never in it", () => {
  const shown = toPublicArtist(publicRow(), PLATFORM_CREATOR_SLUG);
  assert.ok(shown);
  assert.deepEqual(Object.keys(shown).sort(), ["bio", "bioVi", "city", "country", "id", "links", "name", "nameVi", "picturePath", "slug", "specialties", "styles", "websiteUrl"]);
  assert.equal(JSON.stringify(shown).includes("private"), false, "the payout note is not in the public view");
  assert.equal(toPublicArtist(publicRow({ visible: false }), PLATFORM_CREATOR_SLUG), null);
  assert.equal(toPublicArtist(publicRow({ handMadeAgreedAt: null }), PLATFORM_CREATOR_SLUG), null);
  assert.equal(toPublicArtist(publicRow({ slug: PLATFORM_CREATOR_SLUG }), PLATFORM_CREATOR_SLUG), null);
  assert.equal(toPublicArtist(publicRow({ slug: "Bad Slug" }), PLATFORM_CREATOR_SLUG), null);
  // A row edited by hand cannot put a bad link or a foreign picture on a page.
  const odd = toPublicArtist(publicRow({ websiteUrl: "http://plain.example", picturePath: "https://elsewhere.example/a.png", links: [{ label: "x", url: "javascript:1" }] }), PLATFORM_CREATOR_SLUG);
  assert.deepEqual([odd?.websiteUrl, odd?.picturePath, odd?.links], [null, null, []]);
  // A picture's public address is /artist-picture/<id> and nothing else: not a catalog
  // picture's address, and never where the file is kept.
  assert.equal(shown.picturePath, PICTURE_PATH);
  assert.equal(JSON.stringify(shown).includes("blob.vercel-storage.com"), false, "the storage address is not in the public view");
  assert.equal(toPublicArtist(publicRow({ picturePath: "/catalog-image/abc-12345678-800x800.webp" }), PLATFORM_CREATOR_SLUG)?.picturePath, null);
  assert.equal(toPublicArtist(publicRow({ picturePath: PICTURE_KEY }), PLATFORM_CREATOR_SLUG)?.picturePath, null);
  assert.equal(artistPicturePath(PICTURE_ID), PICTURE_PATH);
  for (const bad of ["", "abc", `${PICTURE_ID}.webp`, `../${PICTURE_ID}`, PICTURE_ID.toUpperCase(), 5, null]) assert.equal(artistPicturePath(bad), null, String(bad));
  assert.equal(storedArtistPicturePath(`${PICTURE_PATH}?w=240`), null);
  // Names and bios by language, each falling back to the other.
  assert.equal(artistName("vi", shown), "Nguyễn Văn Đức");
  assert.equal(artistName("en", shown), "Nguyen Van Duc");
  assert.equal(artistName("vi", { name: "Duc", nameVi: null }), "Duc");
  assert.equal(artistBio("vi", { bio: "English", bioVi: null }), "English");
  assert.equal(artistBio("en", { bio: null, bioVi: "Tiếng Việt" }), "Tiếng Việt");
  assert.equal(artistBio("en", { bio: null, bioVi: null }), null);
  assert.equal(artistPlace({ city: "Huế", country: "Vietnam" }), "Huế, Vietnam");
  assert.equal(artistPlace({ city: null, country: null }), null);
  // The two lists of columns do not overlap, and the store's public select is the public list.
  for (const column of ADMIN_ONLY_ARTIST_COLUMNS) assert.equal((PUBLIC_ARTIST_COLUMNS as readonly string[]).includes(column), false, column);
  const source = withoutComments(read("src/lib/artists/artistStore.ts"));
  const publicSelect = source.slice(source.indexOf("const PUBLIC_SELECT = {"), source.indexOf("} as const;", source.indexOf("const PUBLIC_SELECT = {")));
  for (const column of PUBLIC_ARTIST_COLUMNS) assert.match(publicSelect, new RegExp(`\\b${column}: true`), column);
  for (const column of [...ADMIN_ONLY_ARTIST_COLUMNS, "handMadeAgreementVersion", "proofObjectKey"]) assert.equal(publicSelect.includes(column), false, column);
});

test("the shop's reads, run: only shown artists, by slug or all; a hidden artist is nowhere; admin notes are never selected", async () => {
  const s = await store();
  reset({
    artists: [
      artist(),
      artist({ creatorId: "artist-2", slug: "tran-thu", displayName: "Tran Thu", displayNameVi: null, visible: false, picturePath: HIDDEN_PICTURE_PATH, pictureObjectKey: HIDDEN_PICTURE_KEY }),
      artist({ creatorId: "artist-3", slug: "le-an", displayName: "Le An", handMadeAgreedAt: null }),
    ],
    provenance: [
      { designId: "d1", artStyle: "CALLIGRAPHY", handMadeKind: "HAND_ARTWORK_REPRODUCED", proofObjectKey: "x", proofMimeType: "image/webp", proofUploadedAt: AGREED },
      { designId: "d4", artStyle: "nonsense", handMadeKind: "nonsense", proofObjectKey: null, proofMimeType: null, proofUploadedAt: null },
    ],
    // One style is hidden in admin: it is on no public page, though the artist still has it.
    styleOptions: seededStyles().map((row) => (row.id === "style-illustration" ? { ...row, hidden: true } : row)),
    joins: {
      ...noJoins(),
      artistStyle: [
        { creatorId: "artist-1", styleId: "style-painting" },
        { creatorId: "artist-1", styleId: "style-calligraphy" },
        { creatorId: "artist-1", styleId: "style-illustration" },
        { creatorId: "artist-2", styleId: "style-calligraphy" },
      ],
      artistSpecialty: [{ creatorId: "artist-1", specialtyId: "specialty-wall-art" }],
      designStyle: [{ designId: "d1", styleId: "style-calligraphy" }],
      designSpecialty: [{ designId: "d1", specialtyId: "specialty-t-shirt-design" }],
    },
  });
  const CALLIGRAPHY = { id: "style-calligraphy", slug: "calligraphy", nameEn: "Calligraphy", nameVi: "Thư pháp" };
  const PAINTING = { id: "style-painting", slug: "painting", nameEn: "Painting", nameVi: "Tranh" };
  const WALL_ART = { id: "specialty-wall-art", slug: "wall-art", nameEn: "Wall art", nameVi: "Tranh treo tường" };
  const T_SHIRT = { id: "specialty-t-shirt-design", slug: "t-shirt-design", nameEn: "T-shirt design", nameVi: "Thiết kế áo thun" };
  // An artist's styles and specialties: the visible ones, in the list's own order.
  const [listed] = await s.loadVisibleArtists();
  assert.deepEqual([listed?.styles, listed?.specialties], [[CALLIGRAPHY, PAINTING], [WALL_ART]]);
  assert.deepEqual((await s.loadVisibleArtistsStrict()).map((a) => a.styles.map((style) => style.slug)), [["calligraphy", "painting"]]);
  assert.deepEqual((await s.loadVisibleArtists()).map((a) => a.slug), ["nguyen-van-duc"]);
  assert.equal((await s.loadVisibleArtistBySlug("nguyen-van-duc"))?.name, "Nguyen Van Duc");
  assert.equal(await s.loadVisibleArtistBySlug("tran-thu"), null, "hidden");
  assert.equal(await s.loadVisibleArtistBySlug("le-an"), null, "no confirmation recorded");
  assert.equal(await s.loadVisibleArtistBySlug("nobody"), null);
  assert.equal(await s.anyArtistVisible(), true);
  // Bylines: a shown artist's designs only. A hidden artist's design and the shop's own say nothing.
  const bylines = await s.loadDesignBylines([
    { id: "d1", creatorId: "artist-1" },
    { id: "d2", creatorId: "artist-1" },
    { id: "d3", creatorId: "artist-2" },
    { id: "d4", creatorId: "artist-1" },
    { id: "d5", creatorId: "platform" },
  ]);
  assert.deepEqual([...bylines.keys()].sort(), ["d1", "d2", "d4"]);
  assert.deepEqual(bylines.get("d1"), { artist: { id: "artist-1", slug: "nguyen-van-duc", name: "Nguyen Van Duc", nameVi: "Nguyễn Văn Đức" }, handMadeKind: "HAND_ARTWORK_REPRODUCED", styles: [CALLIGRAPHY], specialties: [T_SHIRT] });
  assert.deepEqual([bylines.get("d2")?.handMadeKind, bylines.get("d4")?.handMadeKind, bylines.get("d4")?.styles], [null, null, []], "no mark without a well-formed record");
  // The profile page's own read gives the same answers when the records can be read.
  assert.equal((await s.loadArtistProfileBySlug("nguyen-van-duc"))?.name, "Nguyen Van Duc");
  assert.equal(await s.loadArtistProfileBySlug("tran-thu"), null, "hidden");
  // No read above asked for a column that is the shop's own note, or for where a picture is kept.
  assert.ok(world.selects.length > 0);
  for (const select of world.selects) {
    for (const column of ADMIN_ONLY_ARTIST_COLUMNS) assert.equal(column in select, false, column);
  }
  // The picture route's read: the record behind a public address, and whether the artist is shown.
  assert.deepEqual(await s.loadArtistPictureRecord(PICTURE_PATH), { objectKey: PICTURE_KEY, shown: true });
  assert.deepEqual(await s.loadArtistPictureRecord(HIDDEN_PICTURE_PATH), { objectKey: HIDDEN_PICTURE_KEY, shown: false });
  assert.equal(await s.loadArtistPictureRecord(`/artist-picture/33333333-3333-4333-8333-333333333333`), null);
  const asked = world.reads;
  assert.equal(await s.loadArtistPictureRecord("/catalog-image/abc-12345678-800x800.webp"), null);
  assert.equal(await s.loadArtistPictureRecord(PICTURE_KEY), null);
  assert.equal(world.reads, asked, "an address of another shape is not looked up at all");
});

test("a database without the artist migrations, run: the shop shows no artist, reads are held back, and nothing throws", async () => {
  for (const mode of ["no-model", "no-table"] as const) {
    const s = await store();
    reset({ mode, artists: [artist()] });
    assert.deepEqual(await s.loadVisibleArtists(), []);
    const afterFirst = world.reads;
    assert.equal(await s.loadVisibleArtistBySlug("nguyen-van-duc"), null);
    assert.equal(await s.anyArtistVisible(), false);
    assert.deepEqual([...(await s.loadDesignBylines([{ id: "d1", creatorId: "artist-1" }])).keys()], []);
    assert.equal(await s.loadArtistProfileBySlug("nguyen-van-duc"), null, "no table: the profile is 'not found', not an error");
    assert.equal(world.reads, afterFirst, `${mode}: a missing table is not asked again on every page`);
    // The picture route's read throws, and the route answers "not found" (see the files test).
    await assert.rejects(s.loadArtistPictureRecord(PICTURE_PATH), (error: unknown) => isArtistSchemaMissing(error));
    // Admin is told, never shown "no artists".
    const admin = await s.loadArtistsForAdmin();
    assert.deepEqual(admin, { ok: false, missing: true, message: ARTISTS_MIGRATION_TEXT });
    assert.deepEqual(await s.managedArtistIds(), []);
    assert.equal(await s.isManagedArtist("artist-1"), false);
  }
  // Any other failure: still no artist and no throw, but the next page reads again, the
  // clean-up does not conclude "unused", and an artist's design is not published.
  const s = await store();
  reset({ mode: "down", artists: [artist()] });
  assert.deepEqual(await s.loadVisibleArtists(), []);
  const reads = world.reads;
  assert.deepEqual(await s.loadVisibleArtists(), []);
  assert.equal(world.reads, reads + 1, "a dropped connection is tried again");
  // A page about something else shows no artist; the artist's own profile page is an error,
  // never "this artist does not exist" (review L4).
  assert.equal(await s.loadVisibleArtistBySlug("nguyen-van-duc"), null);
  await assert.rejects(s.loadArtistProfileBySlug("nguyen-van-duc"), (error: unknown) => error instanceof s.ArtistReadError);
  const afterStrict = world.reads;
  await assert.rejects(s.loadArtistProfileBySlug("nguyen-van-duc"), (error: unknown) => error instanceof s.ArtistReadError);
  assert.equal(world.reads, afterStrict + 1, "and it is read again on the next request: nothing is held back");
  await assert.rejects(s.loadArtistPictureRecord(PICTURE_PATH));
  assert.deepEqual(await s.loadArtistsForAdmin(), { ok: false, missing: false, message: "The artists could not be read just now. Reload this page." });
  assert.deepEqual(await s.loadPublishFacts("d1", "artist-1", "platform"), { ok: false });
  // Only a missing table, a missing column or a client without the models is "no migration".
  // A mistake in the code (a plain TypeError) is a failure like any other.
  assert.equal(isArtistSchemaMissing(new ArtistSchemaMissingError("artistDetail")), true);
  assert.equal(isArtistSchemaMissing(new TypeError("x")), false);
  const storeCode = withoutComments(read("src/lib/artists/artistStore.ts"));
  assert.equal(/new TypeError\(/.test(storeCode), false);
  assert.match(storeCode, /if \(!found\) throw new ArtistSchemaMissingError\("artistDetail"\);/);
  assert.match(storeCode, /if \(!found\) throw new ArtistSchemaMissingError\("designProvenance"\);/);
  assert.equal(isArtistSchemaMissing({ code: "P2021" }), true);
  assert.equal(isArtistSchemaMissing({ code: "P2022" }), true);
  assert.equal(isArtistSchemaMissing({ code: "P1001" }), false);
  assert.equal(isArtistSchemaMissing(new Error("x")), false);
});

test("the menu's question, run: asked at most once a minute, and 'no' whenever it cannot tell", async () => {
  const s = await store();
  reset({ artists: [artist({ visible: false })] });
  assert.equal(await s.anyArtistVisible(), false, "a hidden artist does not open the menu");
  const reads = world.reads;
  world.artists = [artist()];
  assert.equal(await s.anyArtistVisible(), false, "the answer is kept for a minute");
  assert.equal(world.reads, reads);
  s.forgetArtistsLinkAnswer();
  assert.equal(await s.anyArtistVisible(), true, "an admin change is noticed at once");
  // With no shown artist a list of designs costs no read at all.
  const quiet = await store();
  reset({ artists: [artist({ visible: false })] });
  await quiet.anyArtistVisible();
  const before = world.reads;
  assert.equal((await quiet.loadDesignBylines([{ id: "d1", creatorId: "artist-1" }])).size, 0);
  assert.equal(world.reads, before);
  // The menus do not ask it any more: Artists is always shown (founder, 20 December 2026),
  // with or without an artist to show (tests/art-lists.test.ts).
  const header = withoutComments(read("src/components/layout/Header.tsx"));
  assert.match(header, /\{ href: SHOP_PATH, label: t\.header\.shop \},\s+\{ href: ARTISTS_PATH, label: t\.header\.artists \},\s+\{ href: "\/how-it-works", label: t\.header\.howItWorks \},/);
  const footer = withoutComments(read("src/components/layout/Footer.tsx"));
  assert.match(footer, /\{ label: t\.footer\.artists, href: ARTISTS_PATH \},\s+\{ label: t\.footer\.artistApply, href: ARTISTS_APPLY_PATH \},/);
  for (const menu of [header, footer]) assert.equal(/anyArtistVisible|showArtists/.test(menu), false);
});

// ── The artist's user record ─────────────────────────────────────────────────────────────────

test("an artist cannot sign in: no email, no phone, not ACTIVE, no role, no credential; and there are no customer accounts", () => {
  assert.deepEqual(artistUserData("Nguyen Van Duc"), { name: "Nguyen Van Duc", email: null, phoneNumber: null, status: "CLOSED" });
  assert.equal(ARTIST_USER_STATUS, "CLOSED");
  const source = withoutComments(read("src/lib/artists/artistStore.ts"));
  const create = source.slice(source.indexOf("export async function createArtist"), source.indexOf("export async function updateArtist"));
  // The one user row an artist gets is exactly artistUserData; nothing else is written for it.
  assert.match(create, /await tx\.user\.create\(\{ data: artistUserData\(input\.displayName\), select: \{ id: true \} \}\);/);
  assert.equal((source.match(/\buser\.(create|update|upsert)\(/g) ?? []).length, 1);
  for (const never of ["adminCredential", "userRole", "role.", "adminRecoveryCode", "adminSession", "passwordHash", "email:"]) {
    assert.equal(source.includes(never), false, `the artist store never writes ${never}`);
  }
  // The admin sign-in finds a person by email only, through an admin credential...
  const adminStore = read("src/lib/auth/admin-store.ts");
  assert.match(adminStore, /findFirst\(args: \{\s+where: \{ user: \{ email: string \} \};/);
  // ...and every admin check asks for an ACTIVE user with the ADMIN role.
  const guard = read("src/utils/admin/auth.ts");
  assert.match(guard, /if \(!dbUser \|\| dbUser\.status !== "ACTIVE"\) \{\s+return \{ ok: false, status: 401, reason: "unauthenticated" \};/);
  assert.match(guard, /const isAdmin = dbUser\.roles\.some\(\(r\) => r\.role\.code === "ADMIN"\);/);
  assert.match(read("src/lib/catalog/catalogImageStore.ts"), /return user\?\.status === "ACTIVE" && user\.roles\.some\(\(r\) => r\.role\.code === "ADMIN"\);/);
  // There is no other sign-in: customers have no accounts.
  assert.match(read("src/lib/auth/session.ts"), /export async function getSessionUser\(\): Promise<SessionUser \| null> \{\n  return null;\n\}/);
  // The schema allows such a row.
  const schema = read("prisma/schema.prisma");
  const user = schema.slice(schema.indexOf("model User {"), schema.indexOf("}", schema.indexOf("model User {")));
  assert.match(user, /email\s+String\?\s+@unique/);
  assert.match(user, /phoneNumber\s+String\?\s+@unique/);
  assert.match(schema, /enum UserStatus \{[\s\S]*?\bCLOSED\b[\s\S]*?\}/);
});

// ── Showing and publishing ───────────────────────────────────────────────────────────────────

test("showing and publishing: an artist needs the hand-made confirmation; their design also an art style and a proof", async () => {
  assert.equal(artistShowRefusal({ handMadeAgreed: true }), null);
  assert.equal(artistShowRefusal({ handMadeAgreed: false }), ARTIST_SHOW_NEEDS_AGREEMENT);
  const ready = { artistOwned: true, handMadeAgreed: true, hasArtStyle: true, hasProof: true };
  assert.equal(artistPublishRefusal(ready), null);
  assert.equal(artistPublishRefusal({ ...ready, handMadeAgreed: false }), PUBLISH_NEEDS_AGREEMENT);
  assert.equal(artistPublishRefusal({ ...ready, hasArtStyle: false }), PUBLISH_NEEDS_STYLE);
  assert.equal(artistPublishRefusal({ ...ready, hasProof: false }), PUBLISH_NEEDS_PROOF);
  // The shop's own designs are not asked for any of it.
  assert.equal(artistPublishRefusal({ artistOwned: false, handMadeAgreed: false, hasArtStyle: false, hasProof: false }), null);

  // The facts, run: read for an artist's design only.
  const s = await store();
  reset({
    artists: [artist(), artist({ creatorId: "artist-3", slug: "le-an", handMadeAgreedAt: null })],
    provenance: [
      { designId: "d1", artStyle: "ART", handMadeKind: "HAND_ARTWORK_REPRODUCED", proofObjectKey: "k", proofMimeType: "image/webp", proofUploadedAt: AGREED },
      { designId: "d2", artStyle: "ART", handMadeKind: "HAND_ARTWORK_REPRODUCED", proofObjectKey: null, proofMimeType: null, proofUploadedAt: null },
      { designId: "d3", artStyle: "ART", handMadeKind: "HAND_ARTWORK_REPRODUCED", proofObjectKey: null, proofMimeType: null, proofUploadedAt: null },
    ],
    // A work's styles are the rows of migration 0023 (d3 has none, whatever its old column says).
    joins: { ...noJoins(), designStyle: [{ designId: "d1", styleId: "style-painting" }, { designId: "d2", styleId: "style-painting" }] },
  });
  const before = world.reads;
  assert.deepEqual(await s.loadPublishFacts("d9", "platform", "platform"), { ok: true, facts: { artistOwned: false, handMadeAgreed: true, hasArtStyle: true, hasProof: true } });
  assert.equal(world.reads, before, "nothing is read for one of the shop's own designs");
  assert.deepEqual(await s.loadPublishFacts("d1", "artist-1", "platform"), { ok: true, facts: ready });
  assert.deepEqual(await s.loadPublishFacts("d2", "artist-1", "platform"), { ok: true, facts: { ...ready, hasProof: false } });
  assert.deepEqual(await s.loadPublishFacts("d3", "artist-1", "platform"), { ok: true, facts: { ...ready, hasArtStyle: false, hasProof: false } });
  assert.deepEqual(await s.loadPublishFacts("d1", "artist-3", "platform"), { ok: true, facts: { ...ready, handMadeAgreed: false } });

  // Every way to publish goes through saveCatalogDesign, and the rule sits before anything is written.
  const save = withoutComments(read("src/lib/catalog/saveCatalogDesign.ts"));
  const gate = save.indexOf("if (published && existing && existing.creatorId !== creator.id) {");
  assert.ok(gate > 0 && gate < save.indexOf("const write = (slug: string) => prisma.$transaction("));
  assert.match(save, /const read = await loadPublishFacts\(existing\.id, existing\.creatorId, creator\.id\);\s+const refusal = read\.ok \? artistPublishRefusal\(read\.facts\) : PUBLISH_FACTS_UNREADABLE;\s+if \(refusal\) return refuse\(refusal\);/);
  assert.match(save, /published: true,\s+slug: "",\s+adminId: input\.adminId,/, "Publish on the Buy Now tab is a save");
  // The catalog manages the shop's own designs and the admin's artists' designs, nobody else's.
  assert.match(save, /if \(designId && \(!existing \|\| \(existing\.creatorId !== creator\.id && !\(await isManagedArtist\(existing\.creatorId\)\)\)\)\) \{\s+return refuse\("Design not found\."\);/);
  // A new design is always created as the shop's own; an artist is chosen in a step of its own.
  assert.match(save, /creatorId: creator\.id,\s+slug,/);
  // Giving a published design to an artist needs everything publishing needs.
  const admin = withoutComments(read("src/lib/artists/artistAdmin.ts"));
  const assign = admin.slice(admin.indexOf("export async function assignDesignArtist"));
  assert.match(assign, /if \(published\) \{\s+const read = await loadPublishFacts\(design\.id, input\.artistId, platform\.id\);/);
  assert.ok(assign.indexOf("if (refusal) {") < assign.indexOf("await prisma.design.update({ where: { id: design.id }, data: { creatorId: input.artistId } });"));
  assert.match(assign, /if \(!\(await isManagedArtist\(input\.artistId\)\)\) return \{ ok: false, message: "Choose an artist from the list\." \};/);
  // Only artwork uploaded in Catalog, Buy Now can be an artist's: a Studio sample or a seeded
  // design (which may be AI-made) is refused before anything is read or written (review L2).
  const kindGate = assign.indexOf("if (design.imageKind !== ARTWORK_IMAGE_KIND) return { ok: false, message: ASSIGN_NEEDS_UPLOADED_ARTWORK };");
  assert.ok(kindGate > 0, "the kind is checked");
  assert.ok(kindGate > assign.indexOf("if (toShop) {"), "a design can always go back to being the shop's own");
  for (const later of ["await isManagedArtist(input.artistId)", "await saveDesignLists(", "data: { creatorId: input.artistId }"]) {
    assert.ok(kindGate < assign.indexOf(later), later);
  }
  assert.match(assign, /select: \{ id: true, title: true, creatorId: true, status: true, visibility: true, imageKind: true \},/);
  assert.match(ASSIGN_NEEDS_UPLOADED_ARTWORK, /Only artwork uploaded in Catalog, Buy Now can be given to an artist/);
  const block = read("src/components/admin/DesignArtistBlock.tsx");
  assert.match(block, /if \(!assignable && ownerArtistId === null\) \{/, "the form is not drawn for a Studio sample");
  assert.match(read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx"), /assignable=\{isUpload\}/);
  // Showing an artist: the action asks first; unticking the confirmation hides the artist.
  const actions = withoutComments(read("src/app/adm/admin/(panel)/artists/actions.ts"));
  assert.match(actions, /if \(show\) \{\s+const refusal = artistShowRefusal\(\{ handMadeAgreed: artist\.handMadeAgreedAt !== null \}\);\s+if \(refusal\) back\(here, "error", refusal\);\s+\}\s+await setArtistVisible\(artistId, show\);/);
  const storeSource = withoutComments(read("src/lib/artists/artistStore.ts"));
  assert.match(storeSource, /\.\.\.\(input\.handMadeAgreed \? \{\} : \{ visible: false \}\),/);
  assert.match(storeSource, /visible: false,\s+handMadeAgreedAt: agreedAt,/, "a new artist starts hidden");
  // The date is now, by the admin's tick, or the applicant's own confirmation on approval (stage A1).
  assert.match(storeSource, /const agreedAt = confirmation \? confirmation\.at : input\.handMadeAgreed \? now : null;/);
  // The database refuses a shown artist without the confirmation, whatever the code does.
  assert.match(read("prisma/migrations/0021_artist_profiles/migration.sql"), /CHECK \("visible" = false OR "handMadeAgreedAt" IS NOT NULL\)/);
});

test("the confirmation, run: unticking it hides the artist and every design of theirs on sale, in one transaction (review M1)", async () => {
  const s = await store();
  const form = (over: Record<string, unknown> = {}) => {
    const parsed = parseArtistInput({ displayName: "Nguyen Van Duc", slug: "nguyen-van-duc", "style_style-calligraphy": "on", handMadeAgreed: "on", ...over });
    assert.ok(parsed.ok);
    return parsed.input;
  };
  const designs = (): FakeDesign[] => [
    { id: "d1", creatorId: "artist-1", creatorSlug: "nguyen-van-duc", status: "PUBLISHED", visibility: "PUBLIC" },
    { id: "d2", creatorId: "artist-1", creatorSlug: "nguyen-van-duc", status: "PUBLISHED", visibility: "PUBLIC" },
    { id: "d3", creatorId: "artist-1", creatorSlug: "nguyen-van-duc", status: "PAUSED", visibility: "PRIVATE" },
    { id: "d4", creatorId: "artist-2", creatorSlug: "tran-thu", status: "PUBLISHED", visibility: "PUBLIC" },
    { id: "d5", creatorId: "platform", creatorSlug: PLATFORM_CREATOR_SLUG, status: "PUBLISHED", visibility: "PUBLIC" },
  ];
  const state = (id: string) => {
    const row = world.designs.find((design) => design.id === id);
    return `${row?.status}/${row?.visibility}`;
  };

  // Ticked: nothing of the artist's is touched, and the first date and wording are kept.
  reset({ artists: [artist(), artist({ creatorId: "artist-2", slug: "tran-thu", displayName: "Tran Thu" })], designs: designs() });
  const kept = await s.updateArtist("artist-1", form(), new Date("2027-01-05T00:00:00Z"));
  assert.deepEqual(kept, { ok: true, artistId: "artist-1", slug: "nguyen-van-duc", hiddenDesigns: 0 });
  assert.deepEqual(world.writes, ["creatorProfile.update:artist-1", "artistDetail.update:artist-1", "artistStyle.deleteMany", "artistStyle.createMany:1", "artistSpecialty.deleteMany"]);
  assert.equal(world.artists[0]!.handMadeAgreedAt?.toISOString(), AGREED.toISOString());
  assert.equal(world.artists[0]!.visible, true);
  assert.deepEqual(["d1", "d2", "d3"].map(state), ["PUBLISHED/PUBLIC", "PUBLISHED/PUBLIC", "PAUSED/PRIVATE"]);

  // Unticked: the artist is hidden, the confirmation is cleared, and both designs on sale
  // are hidden with it. Another artist's design and the shop's own are not touched.
  reset({ artists: [artist(), artist({ creatorId: "artist-2", slug: "tran-thu", displayName: "Tran Thu" })], designs: designs() });
  const cleared = await s.updateArtist("artist-1", form({ handMadeAgreed: "" }));
  assert.deepEqual(cleared, { ok: true, artistId: "artist-1", slug: "nguyen-van-duc", hiddenDesigns: 2 });
  assert.deepEqual(world.writes, ["creatorProfile.update:artist-1", "artistDetail.update:artist-1", "artistStyle.deleteMany", "artistStyle.createMany:1", "artistSpecialty.deleteMany", "design.updateMany:artist-1:2"]);
  assert.deepEqual([world.artists[0]!.visible, world.artists[0]!.handMadeAgreedAt, world.artists[0]!.handMadeAgreementVersion], [false, null, null]);
  assert.deepEqual(["d1", "d2", "d3", "d4", "d5"].map(state), ["PAUSED/PRIVATE", "PAUSED/PRIVATE", "PAUSED/PRIVATE", "PUBLISHED/PUBLIC", "PUBLISHED/PUBLIC"]);
  assert.equal(world.artists[1]!.visible, true);
  // Ticking it again later does not put the designs back: each is published by hand.
  const back = await s.updateArtist("artist-1", form(), new Date("2027-02-01T00:00:00Z"));
  assert.equal(back.ok && back.hiddenDesigns, 0);
  assert.deepEqual(["d1", "d2"].map(state), ["PAUSED/PRIVATE", "PAUSED/PRIVATE"]);
  assert.equal(world.artists[0]!.handMadeAgreementVersion, HAND_MADE_AGREEMENT_VERSION, "a new confirmation records the current wording");
  assert.equal(world.artists[0]!.visible, false, "and the artist stays hidden until shown again by hand");

  // One transaction: when hiding the designs fails, the artist keeps the confirmation and stays shown.
  reset({ artists: [artist()], designs: designs() });
  const db = (globalThis as unknown as { __artistDb: { design: { updateMany: unknown } } }).__artistDb;
  const realUpdateMany = db.design.updateMany;
  db.design.updateMany = async () => {
    throw Object.assign(new Error("connection lost"), { code: "P1001" });
  };
  try {
    await assert.rejects(s.updateArtist("artist-1", form({ handMadeAgreed: "" })));
  } finally {
    db.design.updateMany = realUpdateMany;
  }
  assert.deepEqual([world.artists[0]!.visible, world.artists[0]!.handMadeAgreedAt !== null], [true, true], "nothing was half done");
  assert.deepEqual(["d1", "d2"].map(state), ["PUBLISHED/PUBLIC", "PUBLISHED/PUBLIC"]);

  // The wiring: one place clears the confirmation, inside the transaction, with the hidden state Hide uses.
  const code = withoutComments(read("src/lib/artists/artistStore.ts"));
  assert.equal((code.match(/handMadeAgreedAt: (?:input\.handMadeAgreed \? [^:]+: )?null/g) ?? []).length, 1, "the update only; a new artist has no design yet");
  const update = code.slice(code.indexOf("export async function updateArtist"), code.indexOf("export async function setArtistVisible"));
  assert.match(update, /const hiddenDesigns = await prisma\.\$transaction\(async \(tx\) => \{/);
  assert.match(update, /if \(input\.handMadeAgreed\) return 0;\s+const hidden = await tx\.design\.updateMany\(\{ where: \{ creatorId: artistId, \.\.\.ON_SALE_WHERE \}, data: HIDDEN_DESIGN_DATA \}\);\s+return hidden\.count;/);
  assert.match(code, /const ON_SALE_WHERE = \{ OR: \[\{ status: "PUBLISHED" as const \}, \{ visibility: "PUBLIC" as const \}\] \};/);
  assert.match(code, /import \{ HIDDEN_DESIGN_DATA \} from "@\/lib\/catalog\/buyNow";/);
  // The admin is told how many, in plain words.
  const actions = withoutComments(read("src/app/adm/admin/(panel)/artists/actions.ts"));
  assert.match(actions, /parsed\.input\.handMadeAgreed \? "Saved\." : unconfirmedArtistNotice\(result\.hiddenDesigns\)/);
  assert.match(unconfirmedArtistNotice(0), /this artist is hidden\. None of their designs was shown in the shop\./);
  assert.match(unconfirmedArtistNotice(1), /1 of their designs was shown in the shop and is now hidden too\./);
  assert.match(unconfirmedArtistNotice(3), /3 of their designs were shown in the shop and are now hidden too\. No design of theirs can be published until the confirmation is ticked again/);
  assert.match(read("src/components/admin/ArtistFormFields.tsx"), /Unticking this and saving hides the artist and every design of theirs that is shown in the shop\./);
});

test("the address word, run: it cannot be changed while the artist is shown (review L6)", async () => {
  const s = await store();
  const form = (slug: string) => {
    const parsed = parseArtistInput({ displayName: "Nguyen Van Duc", slug, "style_style-calligraphy": "on", handMadeAgreed: "on" });
    assert.ok(parsed.ok);
    return parsed.input;
  };
  reset({ artists: [artist(), artist({ creatorId: "artist-2", slug: "tran-thu", displayName: "Tran Thu", visible: false })] });
  // Shown: refused, with the reason and what to do; nothing is written.
  assert.deepEqual(await s.updateArtist("artist-1", form("nguyen-duc")), { ok: false, message: ARTIST_SLUG_LOCKED_WHILE_SHOWN });
  assert.deepEqual(world.writes, []);
  assert.equal(world.artists[0]!.slug, "nguyen-van-duc");
  assert.match(ARTIST_SLUG_LOCKED_WHILE_SHOWN, /Hide from the site/);
  assert.match(ARTIST_SLUG_LOCKED_WHILE_SHOWN, /Old links to the earlier address will no longer work\./);
  // The same word saved again is no change, so a shown artist's other fields can be saved.
  assert.equal((await s.updateArtist("artist-1", form("nguyen-van-duc"))).ok, true);
  // Hidden: the word can be changed, unless another artist has it.
  const moved = await s.updateArtist("artist-2", form("tran-thi-thu"));
  assert.deepEqual([moved.ok, world.artists[1]!.slug], [true, "tran-thi-thu"]);
  const taken = await s.updateArtist("artist-2", form("nguyen-van-duc"));
  assert.equal(taken.ok, false);
  assert.match(taken.ok ? "" : taken.message, /already has that address word/);
  // The form says so and does not offer the field for a shown artist.
  const fields = read("src/components/admin/ArtistFormFields.tsx");
  assert.match(fields, /readOnly=\{artist\?\.visible \?\? false\}/);
  assert.match(fields, /It cannot be changed while the artist is shown on the site/);
});

// ── AI ───────────────────────────────────────────────────────────────────────────────────────

test("AI: an artist's artwork is never sent and no image service takes a design or a picture; the artist's text may be drafted by the admin's button press, and nothing is sent on a guess", async () => {
  assert.equal(artistWorkAiRefusal({ artistOwned: true }), ARTIST_WORK_AI_REFUSAL);
  assert.equal(artistWorkAiRefusal({ artistOwned: false }), null);
  // What a form must say about itself. Anything else is no statement at all (review L1).
  assert.deepEqual(parseTranslateOwner({ form: "new-design", artistId: "" }), { form: "new-design", artistId: "" });
  assert.deepEqual(parseTranslateOwner({ form: "new-design", artistId: " artist-1 " }), { form: "new-design", artistId: "artist-1" });
  assert.deepEqual(parseTranslateOwner({ form: "design", designId: " d-own " }), { form: "design", designId: "d-own" });
  assert.deepEqual(parseTranslateOwner({ form: "artist-bio", artistId: " artist-1 " }), { form: "artist-bio", artistId: "artist-1" });
  assert.deepEqual(parseTranslateOwner({ form: "artist-bio", artistId: "" }), { form: "artist-bio", artistId: "" }, "an artist being added");
  for (const none of [undefined, null, {}, "new-design", { designId: "d-own" }, { artistId: "" }, { form: "design" }, { form: "design", designId: "" }, { form: "design", designId: "  " }, { form: "new-design" }, { form: "new-design", artistId: 5 }, { form: "other", designId: "d" }, { form: "design", designId: "x".repeat(101) }, { form: "artist-bio" }, { form: "artist-bio", artistId: 5 }, { form: "artist-bio", artistId: "x".repeat(101) }]) {
    assert.equal(parseTranslateOwner(none), null, JSON.stringify(none));
  }
  // Run: whose work a form is about.
  const s = await store();
  reset({ designs: [{ id: "d-own", creatorId: "platform", creatorSlug: PLATFORM_CREATOR_SLUG }, { id: "d-art", creatorId: "artist-1", creatorSlug: "nguyen-van-duc" }] });
  assert.equal(await s.translateOwnerKind({ form: "new-design", artistId: "" }), "shop");
  assert.equal(await s.translateOwnerKind({ form: "new-design", artistId: "artist-1" }), "artist", "an artist chosen in the upload form");
  assert.equal(await s.translateOwnerKind({ form: "design", designId: "d-own" }), "shop");
  assert.equal(await s.translateOwnerKind({ form: "design", designId: "d-art" }), "artist");
  assert.equal(await s.translateOwnerKind({ form: "design", designId: "nobody" }), "unknown", "a design that cannot be found is not taken for the shop's own");
  // An artist's bio: an artist being added, or one the admin manages; never a guess.
  world.artists = [artist()];
  assert.equal(await s.translateOwnerKind({ form: "artist-bio", artistId: "" }), "artist");
  assert.equal(await s.translateOwnerKind({ form: "artist-bio", artistId: world.artists[0]!.creatorId }), "artist");
  assert.equal(await s.translateOwnerKind({ form: "artist-bio", artistId: "nobody" }), "unknown", "an artist that cannot be found: nothing is sent");
  world.mode = "down";
  assert.equal(await s.translateOwnerKind({ form: "design", designId: "d-own" }), "unknown", "when it cannot tell, nothing is sent");
  assert.equal(await s.translateOwnerKind({ form: "artist-bio", artistId: world.artists[0]!.creatorId }), "unknown");

  // "Translate to Vietnamese": after the admin check, and before anything is sent, the form's
  // statement is required and what it names must be found. The shop's own design and an
  // artist's design both get a draft (founder's decision, 19 December 2026, evening: Thi Bút
  // provides the translation for its artists); "unknown" sends nothing.
  const action = withoutComments(read("src/app/adm/admin/(panel)/catalog/translate-actions.ts"));
  const order = [
    "await requireAdmin()",
    "const stated = parseTranslateOwner(owner);",
    "if (!stated || stated.form === \"artist-bio\") return { ok: false, code: \"refused\", message: TRANSLATE_OWNER_MISSING };",
    "const kind = await translateOwnerKind(stated);",
    "if (kind === \"unknown\") return { ok: false, code: \"refused\", message: TRANSLATE_OWNER_UNREADABLE };",
    "translateCatalogText(translateDeps()",
  ].map((needle) => action.indexOf(needle));
  assert.ok(order.every((at, index) => at > 0 && (index === 0 || order[index - 1]! < at)), JSON.stringify(order));
  assert.equal(/ARTIST_WORK_AI_REFUSAL/.test(action), false, "an artist's title and description are no longer refused");
  assert.match(action, /input: \{ title: string; description: string \},\s+owner: unknown\s+\): Promise<TranslateResult>/, "the statement is not optional");
  assert.equal(/owner|stated|kind/.test(action.slice(action.indexOf("const fields ="))), false, "the owner is never passed on");
  assert.match(TRANSLATE_OWNER_MISSING, /nothing was sent\. Reload the page/);
  assert.match(TRANSLATE_OWNER_UNREADABLE, /nothing was sent/);
  // Both forms say what they are, and the button has no way to leave it out.
  const button = read("src/components/admin/TranslateToVietnamese.tsx");
  assert.match(button, /\n  owner: TranslateOwner;\n/);
  assert.match(button, /\{ title: english\.title, description: english\.description \},\s+props\.owner\s+\);/);
  assert.equal(/designId\?: string|artistId\?: string/.test(button), false);
  // The upload form: "Made by" is chosen before anything is typed, so before any draft.
  const upload = read("src/components/admin/UploadDesignForm.tsx");
  assert.match(upload, /owner=\{\{ form: "new-design", artistId \}\}/);
  const madeBy = upload.indexOf("htmlFor={`${id}-artist`}");
  assert.ok(madeBy > 0 && madeBy < upload.indexOf("htmlFor={`${id}-title`}") && madeBy < upload.indexOf("<TranslateToVietnamese"), "Made by comes first");
  // A design given to an artist after it had Vietnamese text: not blocked, and the admin is told.
  const adminCode = withoutComments(read("src/lib/artists/artistAdmin.ts"));
  assert.match(adminCode, /const hadVietnamese = design\.creatorId === platform\.id && \(await designHasVietnameseText\(design\.id\)\);/);
  assert.ok(adminCode.indexOf("const hadVietnamese =") < adminCode.indexOf("data: { creatorId: input.artistId }"), "asked while the design is still the shop's own");
  const artistActions = withoutComments(read("src/app/adm/admin/(panel)/artists/actions.ts"));
  assert.match(artistActions, /note: result\.hadVietnamese \? ASSIGNED_WITH_EARLIER_VIETNAMESE : null/);
  assert.match(artistActions, /result\.hadVietnamese \? ` \$\{ASSIGNED_WITH_EARLIER_VIETNAMESE\}` : ""/);
  assert.match(upload, /\.\.\.\(artistNote \? \[artistNote\] : \[\]\),/);
  assert.match(ASSIGNED_WITH_EARLIER_VIETNAMESE, /drafted before the design was an artist’s/);
  // The button is drawn for an artist's design too, in both catalog forms, with a note that
  // only the words are sent; "Made by" still comes first (above).
  const screen = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.equal(/is not offered/.test(screen) || /is not offered/.test(upload), false);
  assert.match(screen, /\{artistOwned && \(\s+<p[^>]*>\{ARTIST_TEXT_TRANSLATE_NOTE\}<\/p>\s+\)\}/);
  assert.match(screen, /artistOwned=\{artistOf\(design\.creatorId\) !== null\}/);
  assert.match(screen, /owner=\{design \? \{ form: "design", designId: design\.id \} : \{ form: "new-design", artistId: "" \}\}/);
  assert.match(upload, /\{artistId !== "" && \(\s+\/\/[^\n]*\n\s+<p[^>]*>\{ARTIST_TEXT_TRANSLATE_NOTE\}<\/p>\s+\)\}/);
  assert.match(ARTIST_TEXT_TRANSLATE_NOTE, /only the words typed here are sent for the draft, never the artwork, the proof or the artist’s name/);
  assert.match(ARTIST_WORK_AI_REFUSAL, /artwork and proof pictures are never sent to an AI service/);
  // The artist's bio: its own action, which requires the artist form's statement and an
  // artist that can be found, and sends the bio alone (tests/buy-now-tab.test.ts runs it).
  const bioAction = withoutComments(read("src/app/adm/admin/(panel)/artists/translate-bio-actions.ts"));
  const bioOrder = [
    "await requireAdmin()",
    "const stated = parseTranslateOwner(owner);",
    "if (!stated || stated.form !== \"artist-bio\") return { ok: false, code: \"refused\", message: TRANSLATE_OWNER_MISSING };",
    "const kind = await translateOwnerKind(stated);",
    "if (kind !== \"artist\") return { ok: false, code: \"refused\", message: TRANSLATE_OWNER_UNREADABLE };",
    "translateBioText(translateDeps()",
  ].map((needle) => bioAction.indexOf(needle));
  assert.ok(bioOrder.every((at, index) => at > 0 && (index === 0 || bioOrder[index - 1]! < at)), JSON.stringify(bioOrder));
  assert.equal(/owner|stated|kind/.test(bioAction.slice(bioAction.indexOf("const fields ="))), false, "the owner is never passed on");
  // The artist form: the bio button and nothing else of AI. The name has no button, and the
  // button reads only the two bio fields.
  const fields = read("src/components/admin/ArtistFormFields.tsx");
  assert.match(fields, /<TranslateBioToVietnamese\s+className="md:col-span-2"\s+artistId=\{artist\?\.id \?\? ""\}\s+ids=\{\{ bio: id\("bio"\), bioVi: id\("bioVi"\) \}\}\s+\/>/);
  assert.equal((fields.match(/<TranslateBioToVietnamese/g) ?? []).length, 1);
  assert.equal(/TranslateToVietnamese\b|translateCatalogText|design-help|genai|openai|fal\b/i.test(withoutComments(fields).replace(/TranslateBioToVietnamese/g, "")), false);
  // The other artist screens, and the picture and proof uploads, name no AI module at all.
  for (const file of ["src/app/adm/admin/(panel)/artists/page.tsx", "src/app/adm/admin/(panel)/artists/[id]/page.tsx", "src/app/adm/admin/(panel)/artists/actions.ts", "src/components/admin/DesignArtistBlock.tsx", "src/components/admin/AdminPictureUpload.tsx", "src/app/api/admin/artists/[id]/picture/route.ts", "src/app/api/admin/catalog/designs/[id]/proof/route.ts", "src/lib/artists/artistPicture.ts"]) {
    assert.equal(/Translate(Bio)?ToVietnamese|translateCatalogText|translateBioText|design-help|genai|openai|fal\b/i.test(withoutComments(read(file))), false, file);
  }
  // Nothing in the artist code reaches an AI module, and no AI module reaches the artist's files.
  for (const file of listFiles("src/lib/artists")) {
    assert.equal(/design-help|google-client|genai|openai|@fal-ai/.test(read(file)), false, file);
  }
  for (const file of listFiles("src/lib/design-help")) {
    assert.equal(/artists\/|ARTIST_PROOF_FOLDER|artist-proofs|designProvenance|artistDetail/.test(read(file)), false, file);
  }
  // The image services take a few typed fields and ids of their own generated images: no
  // catalog design, no artist and no picture can be named to them at all.
  const request = read("src/lib/design-help/background-request.ts");
  assert.match(request, /const ALLOWED_KEYS = \["mood", "style", "palette", "pieceWmm", "pieceHmm", "requestId", "provider"\] as const;/);
  for (const route of ["src/app/api/admin/design-help/backgrounds/route.ts", "src/app/api/admin/design-help/upscale/route.ts"]) {
    const source = withoutComments(read(route));
    assert.match(source, /if \(!isJsonBody\(request\.headers\)\) \{/, `${route} takes no file`);
    assert.equal(/designId|creatorId|artist|formData\(/.test(source), false, route);
  }
});

// ── Files ────────────────────────────────────────────────────────────────────────────────────

test("files: the proof is private and admin-only; the admin routes ask for the admin first", () => {
  // The proof folder is not the catalog-image folder, so the public picture route cannot read it.
  const proofKey = `https://store.blob.vercel-storage.com/${ARTIST_PROOF_FOLDER}/abc.webp`;
  assert.equal(objectKeyInFolder(proofKey, ARTIST_PROOF_FOLDER), true);
  assert.equal(isCatalogImageObjectKey(proofKey), false);
  assert.equal(objectKeyInFolder("https://store.public.blob.vercel-storage.com/artist-proofs/abc.webp", ARTIST_PROOF_FOLDER), false, "never a public store");
  const admin = withoutComments(read("src/lib/artists/artistAdmin.ts"));
  const readProof = admin.slice(admin.indexOf("export async function readDesignProof"), admin.indexOf("export type AssignArtistResult"));
  assert.match(readProof, /if \(!file \|\| !objectKeyInFolder\(file\.objectKey, ARTIST_PROOF_FOLDER\)\) return null;/);
  assert.match(admin, /UploadService\.uploadImage\(bytes, "proof", ARTIST_PROOF_FOLDER, \{/);
  assert.match(admin, /if \(!objectKeyInFolder\(stored\.objectKey, ARTIST_PROOF_FOLDER\)\) \{/);
  assert.equal(/access: "public"/.test(read("src/lib/services/UploadService.ts").replace(/^\s*\*.*$/gm, "")), false);
  // The only readers of a proof are the admin module and the admin route.
  const everything = [...listFiles("src/app"), ...listFiles("src/lib"), ...listFiles("src/components")];
  const users = (needle: RegExp) => everything.filter((file) => needle.test(withoutComments(read(file)))).sort();
  assert.deepEqual(users(/\breadDesignProof\(/), ["src/app/api/admin/catalog/designs/[id]/proof/route.ts", "src/lib/artists/artistAdmin.ts"]);
  assert.deepEqual(users(/\bloadDesignProofFile\(/), ["src/lib/artists/artistAdmin.ts", "src/lib/artists/artistStore.ts"]);
  assert.deepEqual(users(/proofObjectKey/), [
    "src/lib/artists/artistStore.ts",
    "src/lib/artists/workSubmission.ts",
    "src/lib/artists/workSubmissionStore.ts",
    "src/lib/catalog/publishArtistWork.ts",
  ]);
  // Both routes: the admin session first, then the same-site check for a write, a capped body.
  for (const [file, cap] of [
    ["src/app/api/admin/catalog/designs/[id]/proof/route.ts", "ARTIST_PROOF_MAX_BYTES + 64 * 1024"],
    ["src/app/api/admin/artists/[id]/picture/route.ts", "ARTIST_PICTURE_MAX_BYTES + 64 * 1024"],
  ] as const) {
    const route = withoutComments(read(file));
    const post = route.slice(route.indexOf("export async function POST"));
    const order = ["await assertAdminApi()", "if (!sameOrigin(request)) return", `await readFormDataCapped(request, ${cap})`].map((needle) => post.indexOf(needle));
    assert.ok(order.every((at) => at > 0) && order[0]! < order[1]! && order[1]! < order[2]!, `${file} ${JSON.stringify(order)}`);
  }
  const proofRoute = withoutComments(read("src/app/api/admin/catalog/designs/[id]/proof/route.ts"));
  const get = proofRoute.slice(proofRoute.indexOf("export async function GET"), proofRoute.indexOf("export async function POST"));
  assert.ok(get.indexOf("await assertAdminApi()") > 0 && get.indexOf("await assertAdminApi()") < get.indexOf("await readDesignProof(id)"));
  assert.match(get, /"Cache-Control": "private, no-store",/);
  assert.match(get, /if \(error instanceof AdminAuthError\) return NOT_FOUND\(\);/, "a visitor gets the same 'not found' as for no proof");
});

test("an artist's picture, run: one WebP file in its own folder, recorded on the artist; never a catalog picture (review M2)", async () => {
  function pictureWorld(over: Partial<SaveArtistPictureDeps> = {}) {
    const log: string[] = [];
    const deps: SaveArtistPictureDeps = {
      async artistExists(artistId) {
        log.push(`exists:${artistId}`);
        return artistId === "artist-1";
      },
      async encode(bytes) {
        log.push(`encode:${bytes.byteLength}`);
        return WEBP;
      },
      async store(bytes) {
        log.push(`store:${bytes.byteLength}`);
        return PICTURE_KEY;
      },
      async remove(objectKey) {
        log.push(`remove:${objectKey}`);
      },
      async record(artistId, picture) {
        log.push(`record:${artistId}:${picture.path}:${picture.objectKey}`);
        return null;
      },
      newId: () => PICTURE_ID,
      ...over,
    };
    return { deps, log };
  }
  // A picture: checked, written again, stored, recorded, in that order.
  const fine = pictureWorld();
  assert.deepEqual(await saveArtistPictureWith(fine.deps, "artist-1", PNG), { ok: true });
  assert.deepEqual(fine.log, ["exists:artist-1", `encode:${PNG.byteLength}`, `store:${WEBP.byteLength}`, `record:artist-1:${PICTURE_PATH}:${PICTURE_KEY}`]);
  // The picture it replaces is removed, and only if it is a file of the artist-picture folder.
  const replacing = pictureWorld({ record: async () => HIDDEN_PICTURE_KEY });
  assert.equal((await saveArtistPictureWith(replacing.deps, "artist-1", PNG)).ok, true);
  assert.deepEqual(replacing.log.slice(-1), [`remove:${HIDDEN_PICTURE_KEY}`]);
  const foreign = pictureWorld({ record: async () => "https://store.blob.vercel-storage.com/catalog-images/x.webp" });
  assert.equal((await saveArtistPictureWith(foreign.deps, "artist-1", PNG)).ok, true);
  assert.equal(foreign.log.some((line) => line.startsWith("remove:")), false, "a file of another folder is never removed here");
  // Every refusal, and what was done before it.
  const cases: Array<[string, Partial<SaveArtistPictureDeps>, string, Uint8Array, number, string[]]> = [
    ["too large", {}, "artist-1", new Uint8Array(ARTIST_PICTURE_MAX_BYTES + 1), 413, []],
    ["not a picture", {}, "artist-1", new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"), 400, []],
    ["a PDF", {}, "artist-1", new TextEncoder().encode("%PDF-1.7 ........................"), 400, []],
    ["unknown artist", {}, "nobody", PNG, 404, ["exists:nobody"]],
    ["artists unreadable", { artistExists: async () => { throw Object.assign(new Error("down"), { code: "P1001" }); } }, "artist-1", PNG, 503, []],
    ["cannot be decoded", { encode: async () => null }, "artist-1", PNG, 400, ["exists:artist-1"]],
    ["the encoder answered something that is not WebP", { encode: async () => PNG }, "artist-1", PNG, 400, ["exists:artist-1"]],
    ["storage is down", { store: async () => null }, "artist-1", PNG, 503, ["exists:artist-1", `encode:${PNG.byteLength}`]],
  ];
  for (const [name, over, artistId, bytes, status, log] of cases) {
    const world = pictureWorld(over);
    const result = await saveArtistPictureWith(world.deps, artistId, bytes);
    assert.equal(result.ok ? 200 : result.status, status, name);
    assert.deepEqual(world.log, log, name);
    assert.equal(world.log.some((line) => line.startsWith("record:")), false, `${name}: nothing is recorded`);
  }
  // A file the storage put anywhere but the artist-picture folder is removed and not recorded.
  for (const elsewhere of ["https://store.blob.vercel-storage.com/catalog-images/x.webp", "https://store.public.blob.vercel-storage.com/artist-pictures/x.webp", "https://elsewhere.example/artist-pictures/x.webp"]) {
    const world = pictureWorld({ store: async () => elsewhere });
    const result = await saveArtistPictureWith(world.deps, "artist-1", PNG);
    assert.equal(result.ok ? 200 : result.status, 500, elsewhere);
    assert.deepEqual(world.log.slice(-1), [`remove:${elsewhere}`]);
  }
  // A failed record leaves no file behind.
  const unrecorded = pictureWorld({ record: async () => { throw Object.assign(new Error("no column"), { code: "P2022" }); } });
  assert.deepEqual(await saveArtistPictureWith(unrecorded.deps, "artist-1", PNG), { ok: false, status: 503, message: ARTISTS_MIGRATION_TEXT });
  assert.deepEqual(unrecorded.log.slice(-1), [`remove:${PICTURE_KEY}`]);
  assert.equal(isWebp(WEBP), true);
  assert.equal(isWebp(PNG), false);
  assert.equal(isWebp(new Uint8Array(4)), false);

  // The wiring: decoded and written again, stored in the artist-picture folder of the private
  // store, and recorded on the artist with its storage address.
  const admin = withoutComments(read("src/lib/artists/artistAdmin.ts"));
  assert.match(admin, /const made = await webpRendition\(bytes, ARTIST_PICTURE_WIDTH, ARTIST_PICTURE_QUALITY, ARTIST_PICTURE_MAX_INPUT_PIXELS\);/);
  assert.match(admin, /store: \(bytes\) => putPrivateObject\(bytes, ARTIST_PICTURE_FOLDER, "webp", ARTIST_PICTURE_MIME\),/);
  assert.match(admin, /if \(objectKeyInFolder\(objectKey, ARTIST_PICTURE_FOLDER\)\) await privateFileStore\.remove\(objectKey\);/);
  assert.match(admin, /return saveArtistPictureWith\(artistPictureDeps, artistId, bytes\);/);
  assert.equal(/access: "public"/.test(withoutComments(read("src/lib/catalog/catalogObjects.ts"))), false);
  assert.equal(objectKeyInFolder(PICTURE_KEY, ARTIST_PICTURE_FOLDER), true);
  assert.equal(isCatalogImageObjectKey(PICTURE_KEY), false, "not the catalog-image folder: the catalog's picture route can never read it");
  assert.notEqual(ARTIST_PICTURE_FOLDER, ARTIST_PROOF_FOLDER);

  // Why no clean-up can delete it, in this code or in any older code sharing the database.
  // The clean-ups of unused pictures read two tables, CatalogImage and CatalogImageVariant,
  // and remove only files those rows name. An artist's picture has no row in either:
  //  1. nothing in the artist code writes to, or reads, the catalog's picture tables or store;
  for (const file of listFiles("src/lib/artists")) {
    const code = withoutComments(read(file));
    assert.equal(/catalogImage\b|catalogImageVariant|catalogImageStore|saveSampleDeps|recordImage|ensureCatalogImageVariants|catalogImagePath|CATALOG_IMAGE_FOLDER/.test(code), false, file);
  }
  assert.equal(/catalogImage|saveSampleDeps/.test(withoutComments(read("src/app/api/admin/artists/[id]/picture/route.ts"))), false);
  //  2. the catalog's picture code knows nothing about artists, so it is the same clean-up
  //     that ran before artists existed, and it selects rows of its own two tables only;
  const images = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  assert.equal(/artist/i.test(images), false, "no artist code in the catalog's picture store");
  const sweep = images.slice(images.indexOf("export async function sweepOrphanCatalogImages"), images.indexOf("export async function liveCatalogImagePath"));
  assert.deepEqual([...new Set([...sweep.matchAll(/\.(\w+)\.(?:findMany|updateMany|deleteMany|update|delete)\(/g)].map((m) => m[1]))].sort(), ["catalogImage"]);
  assert.match(sweep, /where: \{ designId: null, deletedAt: null, createdAt: \{ lt: new Date\(now\.getTime\(\) - ORPHAN_IMAGE_AGE_MS\) \} \},/);
  assert.match(images, /async isListedByPublishedDesign\(path\) \{[\s\S]{0,400}?return design !== null;\s+\},/, "the catalog picture route sends a published design's pictures and nothing else");
  //  3. and nothing in this site lists the file store, so a file no row names is never found.
  for (const file of [...listFiles("src/lib"), ...listFiles("src/app"), ...listFiles("scripts")]) {
    const code = read(file);
    if (!/@vercel\/blob/.test(code)) continue;
    assert.equal(/\blist\b/.test(code.replace(/^\s*(\*|\/\/).*$/gm, "")), false, `${file} lists the file store`);
  }
  // Where the file is kept is read by the server-only store and written by the admin's
  // upload: no page, component or other module names the column.
  const everything = [...listFiles("src/app"), ...listFiles("src/lib"), ...listFiles("src/components")];
  // Since stage A2 a picture an artist proposes waits on a change set: the studio's server-only
  // modules name that column too. Still no page, component or route.
  assert.deepEqual(everything.filter((file) => /pictureObjectKey/.test(withoutComments(read(file)))).sort(), [
    "src/lib/artists/artist.ts",
    "src/lib/artists/artistStore.ts",
    "src/lib/artists/profileChange.ts",
    "src/lib/artists/studioRuntime.ts",
    "src/lib/artists/studioStore.ts",
  ]);
});

test("an artist's picture, sent: to the public only while the artist is shown; a hidden one to an administrator only", async () => {
  function serveWorld(record: { objectKey: string | null; shown: boolean } | null | Error, over: Partial<ServeArtistPictureDeps> = {}, admin = false) {
    const log: string[] = [];
    const deps: ServeArtistPictureDeps = {
      async find(path) {
        log.push(`find:${path}`);
        if (record instanceof Error) throw record;
        return record;
      },
      async isAdmin() {
        log.push("isAdmin");
        return admin;
      },
      async read(objectKey) {
        log.push(`read:${objectKey}`);
        return WEBP;
      },
      ...over,
    };
    return { deps, log };
  }
  const etag = `"ap-${PICTURE_ID}"`;
  // A shown artist: the file, cacheable for five minutes, with no admin question asked.
  const shown = serveWorld({ objectKey: PICTURE_KEY, shown: true });
  assert.deepEqual(await serveArtistPicture(shown.deps, PICTURE_ID, null), {
    ok: true,
    notModified: false,
    etag,
    cacheControl: ARTIST_PICTURE_PUBLIC_CACHE,
    contentType: "image/webp",
    bytes: WEBP,
  });
  assert.deepEqual(shown.log, [`find:${PICTURE_PATH}`, `read:${PICTURE_KEY}`]);
  assert.match(ARTIST_PICTURE_PUBLIC_CACHE, /^public, max-age=300/);
  // "Not modified" is answered only after the artist was found to be still shown.
  const again = serveWorld({ objectKey: PICTURE_KEY, shown: true });
  assert.deepEqual(await serveArtistPicture(again.deps, PICTURE_ID, etag), { ok: true, notModified: true, etag, cacheControl: ARTIST_PICTURE_PUBLIC_CACHE });
  assert.deepEqual(again.log, [`find:${PICTURE_PATH}`]);
  // A hidden artist: "not found" for the public, even with the tag of a copy kept earlier.
  for (const tag of [null, etag]) {
    const hidden = serveWorld({ objectKey: PICTURE_KEY, shown: false });
    assert.deepEqual(await serveArtistPicture(hidden.deps, PICTURE_ID, tag), { ok: false });
    assert.deepEqual(hidden.log, [`find:${PICTURE_PATH}`, "isAdmin"], "the file is not even read");
  }
  // ...and the file, never to be kept, for an administrator.
  const preview = serveWorld({ objectKey: PICTURE_KEY, shown: false }, {}, true);
  const sent = await serveArtistPicture(preview.deps, PICTURE_ID, etag);
  assert.ok(sent.ok && !sent.notModified);
  assert.equal(sent.cacheControl, ARTIST_PICTURE_ADMIN_CACHE);
  assert.equal(ARTIST_PICTURE_ADMIN_CACHE, "private, no-store");
  // Everything else is the same plain "not found".
  const nothing: Array<[string, ReturnType<typeof serveWorld>, string]> = [
    ["no artist uses the address", serveWorld(null), PICTURE_ID],
    ["the artist has no file", serveWorld({ objectKey: null, shown: true }), PICTURE_ID],
    ["the records cannot be read", serveWorld(Object.assign(new Error("down"), { code: "P1001" })), PICTURE_ID],
    ["no artist tables", serveWorld(new ArtistSchemaMissingError("artistDetail")), PICTURE_ID],
    ["a file outside the artist-picture folder", serveWorld({ objectKey: "https://store.blob.vercel-storage.com/artist-proofs/x.webp", shown: true }), PICTURE_ID],
    ["a catalog picture's file", serveWorld({ objectKey: "https://store.blob.vercel-storage.com/catalog-images/x.webp", shown: true }), PICTURE_ID],
    ["a public store", serveWorld({ objectKey: "https://store.public.blob.vercel-storage.com/artist-pictures/x.webp", shown: true }), PICTURE_ID],
    ["the file is gone", serveWorld({ objectKey: PICTURE_KEY, shown: true }, { read: async () => null }), PICTURE_ID],
    ["the file is not a WebP picture", serveWorld({ objectKey: PICTURE_KEY, shown: true }, { read: async () => new TextEncoder().encode("<html><script>1</script></html>") }), PICTURE_ID],
    ["the admin check fails", serveWorld({ objectKey: PICTURE_KEY, shown: false }, { isAdmin: async () => { throw new Error("no session store"); } }), PICTURE_ID],
  ];
  for (const [name, world, id] of nothing) assert.deepEqual(await serveArtistPicture(world.deps, id, null), { ok: false }, name);
  // A malformed id is refused before anything is looked up.
  for (const bad of ["", "abc", `${PICTURE_ID}.webp`, `..%2f${PICTURE_ID}`, PICTURE_ID.toUpperCase(), "catalog-image"]) {
    const world = serveWorld({ objectKey: PICTURE_KEY, shown: true });
    assert.deepEqual(await serveArtistPicture(world.deps, bad, null), { ok: false }, bad);
    assert.deepEqual(world.log, [], bad);
  }

  // The route: only GET, the rules above, and safe headers. It exists once, never under /vi.
  const route = withoutComments(read("src/app/artist-picture/[id]/route.ts"));
  assert.deepEqual([...route.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]), ["GET"]);
  assert.match(route, /find: \(path\) => loadArtistPictureRecord\(path\),/);
  assert.match(route, /isAdmin: \(\) => serveCatalogImageDeps\.isAdmin\(\),/);
  assert.match(route, /result = await serveArtistPicture\(deps, id, request\.headers\.get\("if-none-match"\)\);/);
  assert.match(route, /if \(!result\.ok\) return notFound\(\);/);
  assert.match(route, /"X-Content-Type-Options": "nosniff",\s+"Content-Disposition": "inline",/);
  assert.match(route, /bucket: "artist-picture-ip",/);
  assert.equal(/params\b[^;]*objectKey|searchParams/.test(route), false, "nothing about where the file is kept comes from the caller");
  const locale = await import("@/i18n/locale");
  assert.equal(locale.isUnprefixedArea(PICTURE_PATH), true);
  // Pages draw it with a plain <img>, never the image optimizer (which would keep a public copy).
  const portrait = read("src/components/artists/ArtistPortrait.tsx");
  assert.match(portrait, /const src = storedArtistPicturePath\(picturePath\);/);
  assert.match(portrait, /<img\s+src=\{src\}/);
  assert.equal(/next\/image|CatalogPicture/.test(withoutComments(portrait)), false);
  assert.equal(JSON.stringify((nextConfig.images?.localPatterns ?? []).map((pattern) => pattern.pathname)).includes("artist-picture"), false);
  assert.match(read("src/app/artists/[slug]/page.tsx"), /image: artist\.picturePath \? `\$\{SITE\}\$\{artist\.picturePath\}` : null,/);
});

// ── Pages ────────────────────────────────────────────────────────────────────────────────────

test("pages: the list and the profile show shown artists only; an unknown or hidden one is 'not found'; nothing redirects /artists", async () => {
  const profile = withoutComments(read("src/app/artists/[slug]/page.tsx"));
  // The profile's own read: "not found" only when there is no such shown artist; a read that
  // failed throws, so the page is an error and never "this artist does not exist" (review L4).
  assert.match(profile, /const artist = await loadArtistProfileBySlug\(slug\);\s+if \(!artist\) notFound\(\);/);
  assert.equal(/loadVisibleArtistBySlug/.test(profile), false);
  assert.equal(/try \{|catch \(/.test(profile), false, "the page does not swallow the failure");
  assert.match(withoutComments(read("src/app/shop/design/[slug]/page.tsx")), /loadVisibleArtistBySlug\(byArtist\.slug\)/, "a design page still shows without its artist card");
  assert.match(profile, /if \(!artist\) return \{ title: t\.pageMeta\.notFound, robots: \{ index: false \} \};/);
  assert.match(profile, /alternates: sectionAlternates\("shopping", requestLocale, path\),\s+openGraph: sectionCard\("shopping", requestLocale, path, title, description\),/);
  // The artist's own pages: https only (checked when read), a new tab, no opener, followable.
  assert.match(profile, /<a\s+href=\{link\.url\}\s+target="_blank"\s+rel="noopener"/);
  assert.equal(/nofollow/.test(profile), false);
  assert.match(profile, /<CopyLinkButton\s+url=\{pageUrl\}/);
  assert.match(profile, /data-hand-made-statement/);
  // Plain text only: the bio is never set as markup.
  assert.equal((profile.match(/dangerouslySetInnerHTML/g) ?? []).length, 1);
  assert.match(profile, /dangerouslySetInnerHTML=\{\{ __html: jsonLdText\(data\) \}\}/);
  // The list and its filtered addresses are one view (stage A1; tests/art-lists.test.ts).
  assert.match(withoutComments(read("src/app/artists/page.tsx")), /return <ArtistsIndexView filter=\{\{ kind: "all" \}\} \/>;/);
  const list = withoutComments(read("src/app/artists/ArtistsIndex.tsx"));
  assert.match(list, /const \[all, lists\] = await Promise\.all\(\[loadVisibleArtists\(\), loadArtListsForShop\(\)\]\);/);
  // The menu always offers the list, and with no artist yet it invites artists to apply, so
  // it is listed by search engines; a filtered address with nobody under it is not.
  assert.match(list, /\.\.\.\(shown\.length === 0 \? \{ robots: \{ index: false, follow: true \} \} : \{\}\),/);
  assert.match(list, /alternates: sectionAlternates\("shopping", requestLocale, ARTISTS_PATH\),/);
  for (const page of [profile, list]) {
    assert.equal(/loadArtistsForAdmin|loadArtistForAdmin|payoutNote|taxFormOnFile|proof/i.test(page), false, "no admin read on a public page");
    assert.match(page, /getSectionDictionary\("shopping"\)/, "a released section: /vi shows Vietnamese");
  }
  // No public file reads the admin's artist functions at all.
  const publicFiles = [
    ...listFiles("src/app").filter((file) => !file.startsWith("src/app/adm/") && !file.startsWith("src/app/api/admin/")),
    ...listFiles("src/components").filter((file) => !file.startsWith("src/components/admin/")),
  ];
  for (const file of publicFiles) {
    assert.equal(/artists\/artistAdmin|loadArtistsForAdmin|loadArtistForAdmin|loadProvenanceForAdmin|managedArtistIds/.test(read(file)), false, file);
  }
  // /artists is a page: no rule sends it anywhere, in either language.
  const rules = await nextConfig.redirects!();
  assert.equal(rules.some((rule) => /^\/(vi\/)?artists(\/|$)/.test(rule.source)), false);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, "src/app/artists/page.tsx")), true);
  // The sitemap: shown artists only, and the list page only while there is one.
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /const artists = \(await loadVisibleArtists\(\)\)\.filter\(\(artist\) => isValidArtistSlug\(artist\.slug\)\);/);
  assert.match(sitemap, /\.\.\.inBothLanguages\('shopping', ARTISTS_PATH, 'weekly', 0\.7\),\s+\.\.\.inBothLanguages\('shopping', ARTISTS_APPLY_PATH, 'monthly', 0\.5\),/, "always listed, as the menu always links to it");
  assert.match(sitemap, /\.\.\.artists\.flatMap\(\(artist\) => inBothLanguages\('shopping', artistProfilePath\(artist\.slug\), 'weekly', 0\.7\)\),/);
});

test("designs: the artist line and the hand-made mark only for a shown artist's design; the shop's own look as before", () => {
  const card = withoutComments(read("src/components/catalog/DesignCard.tsx"));
  assert.match(card, /\{design\.artist && \(/);
  assert.match(card, /\{design\.artist\.handMade && \(/);
  assert.equal((card.match(/<Link\b/g) ?? []).length, 1, "the card is one link: no link inside a link");
  const page = withoutComments(read("src/app/shop/design/[slug]/page.tsx"));
  assert.match(page, /const byArtist = design\.artist;/);
  assert.match(page, /\{byArtist && \(\s+<div data-design-artist/);
  assert.match(page, /href=\{artistProfilePath\(byArtist\.slug\)\}/);
  assert.match(page, /\{byArtist\.handMade && \(\s+<p data-hand-made/);
  assert.match(page, /\{byArtist && \(\s+<section\s+aria-labelledby="about-the-artist"/);
  assert.match(page, /\{byArtist && moreFromArtist\.length > 0 && \(/);
  assert.match(page, /const moreFromArtist = artistWorks\.filter\(\(other\) => other\.id !== design\.id\)\.slice\(0, MORE_FROM_ARTIST\);/);
  assert.match(page, /\{artworkData && \(\s+<script type="application\/ld\+json"/);
  // The catalog's own queries are unchanged: who made a design is read apart, tolerantly.
  const catalog = withoutComments(read("src/lib/catalog/keepsakeCatalog.ts"));
  assert.match(catalog, /loadDesignBylines\(rows\.map\(\(row\) => \(\{ id: row\.id, creatorId: row\.creatorId \}\)\)\),/);
  assert.match(catalog, /artist: toDesignArtist\(text\.locale, text\.bylines\.get\(row\.id\)\),/);
  assert.match(catalog, /function toDesignArtist\(locale: Locale, byline: DesignByline \| undefined\): CatalogDesignArtist \| null \{\s+if \(!byline\) return null;/);
  assert.equal(/artistDetail|designProvenance/.test(catalog), false, "no join on the new tables in the shop's queries");
  assert.match(catalog, /where: \{ \.\.\.PUBLIC_DESIGN_WHERE, \.\.\.LISTED_CATEGORY_WHERE, creatorId: artistId \},/);
});

test("structured data: a Person and a creative work, truthful, safe inside a script element, with nothing private", () => {
  const person = personJsonLd({ name: "Nguyen Van Duc", url: "https://thibut.com/artists/nguyen-van-duc", description: "Calligrapher.", image: null, sameAs: ["https://example.com/duc"] });
  assert.deepEqual(person, { "@context": "https://schema.org", "@type": "Person", name: "Nguyen Van Duc", url: "https://thibut.com/artists/nguyen-van-duc", description: "Calligrapher.", sameAs: ["https://example.com/duc"] });
  assert.deepEqual(Object.keys(personJsonLd({ name: "A B", url: "https://thibut.com/artists/a-b", description: null, image: null, sameAs: [] })), ["@context", "@type", "name", "url"]);
  const work = artworkJsonLd({ name: "Tân Gia", url: "https://thibut.com/shop/design/tan-gia", description: null, image: "https://thibut.com/catalog-image/x.webp?w=1600", creator: { name: "Nguyen Van Duc", url: "https://thibut.com/artists/nguyen-van-duc" } });
  assert.equal(work["@type"], "CreativeWork");
  assert.deepEqual(work.creator, { "@type": "Person", name: "Nguyen Van Duc", url: "https://thibut.com/artists/nguyen-van-duc" });
  // No price, stock, rating or review is ever claimed.
  for (const data of [person, work]) assert.equal(/offers|price|rating|review|availability/i.test(JSON.stringify(data)), false);
  const text = jsonLdText({ name: "</script><script>alert(1)</script> & co" });
  assert.equal(/[<>&]/.test(text), false);
  assert.deepEqual(JSON.parse(text), { name: "</script><script>alert(1)</script> & co" });
});

// ── Words ────────────────────────────────────────────────────────────────────────────────────

function keysOf(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) => keysOf(inner, prefix ? `${prefix}.${key}` : key));
}
function sentences(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(sentences);
}

test("words: every artist sentence exists in both languages with the same blanks; Vietnamese says 'bạn' and never the formal form", () => {
  assert.deepEqual(keysOf(vi.artists).sort(), keysOf(en.artists).sort());
  const blanks = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  const english = en.artists as unknown as Record<string, unknown>;
  const vietnamese = vi.artists as unknown as Record<string, unknown>;
  for (const key of keysOf(en.artists)) {
    const at = (source: Record<string, unknown>) => key.split(".").reduce<unknown>((value, part) => (value as Record<string, unknown>)[part], source) as string;
    assert.deepEqual(blanks(at(vietnamese)), blanks(at(english)), key);
    assert.notEqual(at(vietnamese), at(english), `${key} is translated`);
  }
  for (const sentence of sentences(vi.artists)) assert.equal(/quý khách/i.test(sentence), false, sentence);
  assert.equal(en.footer.artists, "Artists");
  assert.equal(vi.footer.artists, "Nghệ sĩ");
  // The names of styles and specialties are the admin's own lists now (migration 0023), not sentences here.
  assert.equal("styles" in en.artists || "styles" in vi.artists, false);
  assert.equal(vi.footer.artistApply, "Đăng ký làm nghệ sĩ");
  assert.equal(en.artists.handMadeMark, "Hand-made artwork, reproduced");
  assert.equal(vi.artists.handMadeMark, "Tác phẩm vẽ tay, in lại theo đơn");
  // The hand-made statement promises what the founder decided, in both languages: made by
  // hand by the artist, not generated by AI, reproduced to order.
  assert.match(en.artists.handMadeStatement, /made by hand by \{name\}\. Nothing here was generated by AI\./);
  assert.match(vi.artists.handMadeStatement, /do chính \{name\} vẽ tay\. Không có tác phẩm nào do AI tạo ra\./);
});

// ── Schema and admin wiring ──────────────────────────────────────────────────────────────────

test("the statement and the confirmation say the same thing (review L3); a replaced image asks for a fresh proof (review L7)", () => {
  // What the admin ticks is what the public page says: hand-made, no AI, and the artist's own rights.
  assert.equal(
    HAND_MADE_AGREEMENT_SENTENCE,
    "The artist confirmed in writing that every work is made by hand by them, with no AI generation, and that they hold the rights to it and license it to Thi Bút non-exclusively."
  );
  assert.equal(HAND_MADE_AGREEMENT_VERSION, "2026-12-19.2", "a changed sentence is a new version");
  assert.match(en.artists.handMadeStatement, /and the artist keeps the rights to it\.$/);
  assert.match(vi.artists.handMadeStatement, /nghệ sĩ vẫn giữ bản quyền tác phẩm\.$/);
  // Nothing the confirmation does not cover is promised: not who holds the original.
  for (const sentence of [en.artists.handMadeStatement, en.artists.handMadeNote, en.artists.handMadeMark]) assert.equal(/\boriginal\b/i.test(sentence), false, sentence);
  for (const sentence of [vi.artists.handMadeStatement, vi.artists.handMadeNote, vi.artists.handMadeMark]) assert.equal(/bản gốc/i.test(sentence), false, sentence);
  assert.equal(vi.artists.basedIn, "Tại {place}");
  assert.equal(en.artists.basedIn, "Based in {place}");
  // "Replace image" on an artist's design: a reminder, never a refusal.
  const upload = read("src/components/admin/UploadDesignForm.tsx");
  assert.match(upload, /\.\.\.\(props\.mode === "replace" && props\.artistOwned \? \[REPLACED_IMAGE_PROOF_REMINDER\] : \[\]\),/);
  const screen = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(screen, /<UploadDesignForm\s+mode="replace"\s+designId=\{design\.id\}\s+sizes=\{uploadSizes\}\s+artistOwned=\{artistOf\(design\.creatorId\) !== null\}\s+\/>/);
  assert.match(REPLACED_IMAGE_PROOF_REMINDER, /store a new proof picture under “Artist and proof”/);
});

test("migrations 0021 and 0022: two new tables and one column on one of them, nothing existing altered; the hand-typed names match the schema", () => {
  const sql = read("prisma/migrations/0021_artist_profiles/migration.sql").replace(/^--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["ArtistDetail", "DesignProvenance"]);
  assert.deepEqual([...sql.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]), ["ArtistDetail", "DesignProvenance"], "only the new tables get their foreign keys");
  // No statement drops, rewrites or fills anything ("ON DELETE CASCADE" is part of a foreign key).
  assert.equal(/\bDROP\b|^\s*(UPDATE|DELETE|INSERT)\b|ADD COLUMN|ALTER COLUMN/im.test(sql), false);
  assert.match(sql, /"ArtistDetail_creatorId_fkey" FOREIGN KEY \("creatorId"\) REFERENCES "CreatorProfile"\("id"\) ON DELETE CASCADE/);
  assert.match(sql, /"DesignProvenance_designId_fkey" FOREIGN KEY \("designId"\) REFERENCES "Design"\("id"\) ON DELETE CASCADE/);
  assert.match(sql, /CHECK \("artStyles" <@ ARRAY\['CALLIGRAPHY', 'ART', 'ILLUSTRATION'\]::TEXT\[\]\)/);
  assert.match(sql, /CHECK \("handMadeKind" IN \('HAND_ARTWORK_REPRODUCED', 'HAND_OBJECT'\)\)/);
  assert.match(sql, /"visible" BOOLEAN NOT NULL DEFAULT false,/);
  // 0022 (review M2): where an artist's picture file is kept. One nullable column on the
  // table 0021 created; no existing table is touched, nothing is dropped, rewritten or filled.
  const later = read("prisma/migrations/0022_artist_picture_file/migration.sql").replace(/^--.*$/gm, "");
  assert.deepEqual(later.split(";").map((part) => part.trim()).filter(Boolean), ['ALTER TABLE "ArtistDetail" ADD COLUMN "pictureObjectKey" TEXT']);
  // They come right before the lists of stage A1 (0023, tests/art-lists.test.ts), which leaves them as they are.
  const migrations = fs.readdirSync(path.join(REPO_ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.deepEqual(migrations.slice(21, 24), ["0021_artist_profiles", "0022_artist_picture_file", "0023_art_lists_and_applications"]);
  assert.match(ARTISTS_MIGRATION_TEXT, /apply migrations 0021 and 0022/);
  const schema = read("prisma/schema.prisma");
  const model = (name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf("\n}", schema.indexOf(`model ${name} {`)));
  const columns = (name: string) => [...model(name).matchAll(/^\s+(\w+)\s+[A-Z]\w*(\?|\[\])?\s/gm)].map((m) => m[1]);
  // Every column the SQL creates is in the model, and the other way round.
  const sqlColumns = (table: string) => {
    const body = sql.slice(sql.indexOf(`CREATE TABLE "${table}" (`), sql.indexOf(");", sql.indexOf(`CREATE TABLE "${table}" (`)));
    return [...body.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]).sort();
  };
  assert.deepEqual(columns("ArtistDetail").filter((c) => c !== "creator").sort(), [...sqlColumns("ArtistDetail"), "pictureObjectKey"].sort());
  assert.deepEqual(columns("DesignProvenance").filter((c) => c !== "design").sort(), sqlColumns("DesignProvenance"));
  // The store names the tables and columns by hand: each must exist.
  const store = read("src/lib/artists/artistStore.ts");
  for (const column of [...PUBLIC_ARTIST_COLUMNS, ...ADMIN_ONLY_ARTIST_COLUMNS, "handMadeAgreementVersion"]) assert.ok(columns("ArtistDetail").includes(column), column);
  for (const column of ["designId", "artStyle", "handMadeKind", "proofObjectKey", "proofMimeType", "proofSha256", "proofUploadedAt"]) {
    assert.ok(columns("DesignProvenance").includes(column), column);
    assert.ok(store.includes(column), column);
  }
  assert.match(store, /\(client as ArtistDb\)\.artistDetail;/);
  assert.match(store, /\(client as ArtistDb\)\.designProvenance;/);
  // The existing models gained a relation field only (no column of their own).
  assert.match(model("CreatorProfile"), /artistDetail ArtistDetail\?/);
  assert.match(model("Design"), /provenance\s+DesignProvenance\?/);
});

test("admin: Artists is in the sidebar, every page and action asks for the admin first, and the catalog offers the artist", () => {
  assert.match(read("src/components/admin/AdminSidebar.tsx"), /\{ name: "Artists", href: adminPath\("\/artists"\), icon: Users \},/);
  for (const file of ["src/app/adm/admin/(panel)/artists/page.tsx", "src/app/adm/admin/(panel)/artists/[id]/page.tsx"]) {
    const page = withoutComments(read(file));
    assert.ok(page.indexOf("await requireAdmin();") > 0 && page.indexOf("await requireAdmin();") < page.search(/await (loadArtistsForAdmin|loadArtistForAdmin|params|searchParams)/), file);
    assert.match(page, /robots: \{ index: false, follow: false \}/);
  }
  const actions = read("src/app/adm/admin/(panel)/artists/actions.ts");
  assert.match(actions, /^"use server";/);
  const names = [...actions.matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]);
  assert.deepEqual(names, ["createArtistFormAction", "updateArtistFormAction", "setArtistVisibleFormAction", "assignDesignArtistAction", "assignDesignArtistFormAction"]);
  for (const name of names) {
    const body = actions.slice(actions.indexOf(`export async function ${name}(`));
    assert.match(body.slice(0, body.indexOf("\n}\n")), /\{\n  (?:const admin = )?await requireAdmin\(\);/, `${name}: the admin check is the first statement`);
  }
  // The catalog: the artist's designs are listed with the shop's own, each with its block.
  const screen = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(screen, /OR: \[\{ creator: \{ slug: PLATFORM_CREATOR_SLUG \} \}, \.\.\.\(artistIds\.length > 0 \? \[\{ creatorId: \{ in: artistIds \} \}\] : \[\]\)\],/);
  assert.match(screen, /<DesignArtistBlock\s+designId=\{design\.id\}/);
  assert.match(screen, /artists=\{provenanceRead\.ok && listsRead\.ok \? artists : \[\]\}/);
  const block = read("src/components/admin/DesignArtistBlock.tsx");
  assert.match(block, /<form action=\{assignDesignArtistFormAction\}/);
  assert.match(block, /endpoint=\{`\/api\/admin\/catalog\/designs\/\$\{designId\}\/proof`\}/);
  // The upload form: the artist and art style, then the proof, then (only if both went in) publishing.
  const form = withoutComments(read("src/components/admin/UploadDesignForm.tsx"));
  const order = ["await assignDesignArtistAction(designId, artistId, styleIds, specialtyIds)", "await sendProof(designId, proof)", "publish: publish && artistProblem === null"].map((needle) => form.indexOf(needle));
  assert.ok(order.every((at) => at > 0) && order[0]! < order[1]! && order[1]! < order[2]!, JSON.stringify(order));
  assert.match(form, /if \(publish && !proof\) \{/);
});
