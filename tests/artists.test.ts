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
  ARTIST_PROOF_FOLDER,
  ARTIST_SHOW_NEEDS_AGREEMENT,
  ARTIST_USER_STATUS,
  ARTIST_WORK_AI_REFUSAL,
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
  visible: boolean;
  handMadeAgreedAt: Date | null;
  handMadeAgreementVersion: string | null;
  taxFormOnFile: boolean;
  payoutNote: string | null;
}
interface FakeProvenance {
  designId: string;
  artStyle: string | null;
  handMadeKind: string;
  proofObjectKey: string | null;
  proofMimeType: string | null;
  proofUploadedAt: Date | null;
}
interface FakeWorld {
  /** "ok", or how every artist read fails. */
  mode: "ok" | "no-model" | "no-table" | "down";
  artists: FakeArtist[];
  provenance: FakeProvenance[];
  designs: Array<{ id: string; creatorId: string; creatorSlug: string }>;
  /** Every select an artist read asked for, to show what a public read may see. */
  selects: Array<Record<string, unknown>>;
  reads: number;
}

const world: FakeWorld = { mode: "ok", artists: [], provenance: [], designs: [], selects: [], reads: 0 };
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
(globalThis as unknown as { __artistDb: unknown }).__artistDb = {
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
    picturePath: "/catalog-image/abc-12345678-800x800.webp",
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
  return loaded;
}

function reset(over: Partial<FakeWorld> = {}): void {
  Object.assign(world, { mode: "ok", artists: [], provenance: [], designs: [], selects: [], reads: 0 }, over);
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
    style_CALLIGRAPHY: "on",
    style_ART: "on",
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
    artStyles: ["CALLIGRAPHY", "ART"],
    country: "Vietnam",
    city: "Huế",
    websiteUrl: "https://example.com/duc",
    links: [{ label: "Facebook", url: "https://facebook.com/duc" }],
    handMadeAgreed: true,
    taxFormOnFile: false,
    payoutNote: "Bank transfer",
  });
  const base = { displayName: "Nguyen Van Duc", style_ART: "on" };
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
  refused({ style_ART: undefined }, /at least one art style/);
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
  assert.match(HAND_MADE_AGREEMENT_SENTENCE, /made by hand by them, with no AI generation\.$/);
});

// ── What the public may read ─────────────────────────────────────────────────────────────────

function publicRow(over: Partial<FakeArtist> = {}): PublicArtistRow {
  const row = artist(over);
  return { ...row, creator: { id: row.creatorId, slug: row.slug, displayName: row.displayName, bio: row.bio } };
}

test("the public view: hidden, unconfirmed and platform rows are no artist; the shop's own notes are never in it", () => {
  const shown = toPublicArtist(publicRow(), PLATFORM_CREATOR_SLUG);
  assert.ok(shown);
  assert.deepEqual(Object.keys(shown).sort(), ["artStyles", "bio", "bioVi", "city", "country", "id", "links", "name", "nameVi", "picturePath", "slug", "websiteUrl"]);
  assert.equal(JSON.stringify(shown).includes("private"), false, "the payout note is not in the public view");
  assert.equal(toPublicArtist(publicRow({ visible: false }), PLATFORM_CREATOR_SLUG), null);
  assert.equal(toPublicArtist(publicRow({ handMadeAgreedAt: null }), PLATFORM_CREATOR_SLUG), null);
  assert.equal(toPublicArtist(publicRow({ slug: PLATFORM_CREATOR_SLUG }), PLATFORM_CREATOR_SLUG), null);
  assert.equal(toPublicArtist(publicRow({ slug: "Bad Slug" }), PLATFORM_CREATOR_SLUG), null);
  // A row edited by hand cannot put a bad link or a foreign picture on a page.
  const odd = toPublicArtist(publicRow({ websiteUrl: "http://plain.example", picturePath: "https://elsewhere.example/a.png", links: [{ label: "x", url: "javascript:1" }] }), PLATFORM_CREATOR_SLUG);
  assert.deepEqual([odd?.websiteUrl, odd?.picturePath, odd?.links], [null, null, []]);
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
      artist({ creatorId: "artist-2", slug: "tran-thu", displayName: "Tran Thu", displayNameVi: null, visible: false, picturePath: "/catalog-image/hidden-12345678-10x10.webp" }),
      artist({ creatorId: "artist-3", slug: "le-an", displayName: "Le An", handMadeAgreedAt: null }),
    ],
    provenance: [
      { designId: "d1", artStyle: "CALLIGRAPHY", handMadeKind: "HAND_ARTWORK_REPRODUCED", proofObjectKey: "x", proofMimeType: "image/webp", proofUploadedAt: AGREED },
      { designId: "d4", artStyle: "nonsense", handMadeKind: "nonsense", proofObjectKey: null, proofMimeType: null, proofUploadedAt: null },
    ],
  });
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
  assert.deepEqual(bylines.get("d1"), { artist: { id: "artist-1", slug: "nguyen-van-duc", name: "Nguyen Van Duc", nameVi: "Nguyễn Văn Đức" }, handMadeKind: "HAND_ARTWORK_REPRODUCED", artStyle: "CALLIGRAPHY" });
  assert.deepEqual([bylines.get("d2")?.handMadeKind, bylines.get("d4")?.handMadeKind, bylines.get("d4")?.artStyle], [null, null, null], "no mark without a well-formed record");
  // The picture route: a shown artist's picture is public, a hidden artist's is not; the
  // clean-up keeps both.
  assert.equal(await s.isShownArtistPicture("/catalog-image/abc-12345678-800x800.webp"), true);
  assert.equal(await s.isShownArtistPicture("/catalog-image/hidden-12345678-10x10.webp"), false);
  assert.equal(await s.artistPictureInUse("/catalog-image/hidden-12345678-10x10.webp"), "yes");
  assert.equal(await s.artistPictureInUse("/catalog-image/unused-12345678-10x10.webp"), "no");
  // No read above asked for a column that is the shop's own note.
  for (const select of world.selects) {
    for (const column of ADMIN_ONLY_ARTIST_COLUMNS) assert.equal(column in select, false, column);
  }
});

test("a database without migration 0021, run: the shop shows no artist, reads are held back, and nothing throws", async () => {
  for (const mode of ["no-model", "no-table"] as const) {
    const s = await store();
    reset({ mode, artists: [artist()] });
    assert.deepEqual(await s.loadVisibleArtists(), []);
    const afterFirst = world.reads;
    assert.equal(await s.loadVisibleArtistBySlug("nguyen-van-duc"), null);
    assert.equal(await s.anyArtistVisible(), false);
    assert.deepEqual([...(await s.loadDesignBylines([{ id: "d1", creatorId: "artist-1" }])).keys()], []);
    assert.equal(await s.isShownArtistPicture("/catalog-image/abc-12345678-800x800.webp"), false);
    assert.equal(world.reads, afterFirst, `${mode}: a missing table is not asked again on every page`);
    // The clean-up: with no table no artist can be using a picture.
    assert.equal(await s.artistPictureInUse("/catalog-image/abc-12345678-800x800.webp"), "no");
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
  assert.equal(await s.artistPictureInUse("/catalog-image/abc-12345678-800x800.webp"), "unknown");
  assert.deepEqual(await s.loadArtistsForAdmin(), { ok: false, missing: false, message: "The artists could not be read just now. Reload this page." });
  assert.deepEqual(await s.loadPublishFacts("d1", "artist-1", "platform"), { ok: false });
  assert.equal(isArtistSchemaMissing(new TypeError("x")), true);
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
  const header = withoutComments(read("src/components/layout/Header.tsx"));
  assert.match(header, /\.\.\.\(showArtists \? \[\{ href: ARTISTS_PATH, label: t\.header\.artists \}\] : \[\]\),/);
  const footer = withoutComments(read("src/components/layout/Footer.tsx"));
  assert.match(footer, /\.\.\.\(showArtists \? \[\{ label: t\.footer\.artists, href: ARTISTS_PATH \}\] : \[\]\),/);
  assert.match(footer, /anyArtistVisible\(\),/);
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
    ],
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
  // Showing an artist: the action asks first; unticking the confirmation hides the artist.
  const actions = withoutComments(read("src/app/adm/admin/(panel)/artists/actions.ts"));
  assert.match(actions, /if \(show\) \{\s+const refusal = artistShowRefusal\(\{ handMadeAgreed: artist\.handMadeAgreedAt !== null \}\);\s+if \(refusal\) back\(here, "error", refusal\);\s+\}\s+await setArtistVisible\(artistId, show\);/);
  const storeSource = withoutComments(read("src/lib/artists/artistStore.ts"));
  assert.match(storeSource, /\.\.\.\(input\.handMadeAgreed \? \{\} : \{ visible: false \}\),/);
  assert.match(storeSource, /visible: false,\s+handMadeAgreedAt: input\.handMadeAgreed \? now : null,/, "a new artist starts hidden");
  // The database refuses a shown artist without the confirmation, whatever the code does.
  assert.match(read("prisma/migrations/0021_artist_profiles/migration.sql"), /CHECK \("visible" = false OR "handMadeAgreedAt" IS NOT NULL\)/);
});

// ── AI ───────────────────────────────────────────────────────────────────────────────────────

test("AI: an artist's work and words are never sent; the one text action refuses, and no image service takes a design or a picture", async () => {
  assert.equal(artistWorkAiRefusal({ artistOwned: true }), ARTIST_WORK_AI_REFUSAL);
  assert.equal(artistWorkAiRefusal({ artistOwned: false }), null);
  // Run: which forms are about an artist's work.
  const s = await store();
  reset({ designs: [{ id: "d-own", creatorId: "platform", creatorSlug: PLATFORM_CREATOR_SLUG }, { id: "d-art", creatorId: "artist-1", creatorSlug: "nguyen-van-duc" }] });
  assert.equal(await s.formIsAboutArtistWork(undefined), false);
  assert.equal(await s.formIsAboutArtistWork({}), false);
  assert.equal(await s.formIsAboutArtistWork({ designId: "d-own" }), false);
  assert.equal(await s.formIsAboutArtistWork({ designId: "d-art" }), true);
  assert.equal(await s.formIsAboutArtistWork({ artistId: "artist-1" }), true, "an artist chosen in the upload form");
  assert.equal(await s.formIsAboutArtistWork({ designId: "d-own", artistId: " artist-1 " }), true);
  world.mode = "down";
  assert.equal(await s.formIsAboutArtistWork({ designId: "d-own" }), true, "when it cannot tell, nothing is sent");

  // "Translate to Vietnamese": the refusal comes after the admin check and before anything is sent.
  const action = withoutComments(read("src/app/adm/admin/(panel)/catalog/translate-actions.ts"));
  const order = ["await requireAdmin()", "if (await formIsAboutArtistWork(owner)) return { ok: false, code: \"refused\", message: ARTIST_WORK_AI_REFUSAL };", "translateCatalogText(translateDeps()"].map((needle) => action.indexOf(needle));
  assert.ok(order.every((at) => at > 0) && order[0]! < order[1]! && order[1]! < order[2]!, JSON.stringify(order));
  assert.equal(/owner/.test(action.slice(action.indexOf("const fields ="))), false, "the owner is never passed on");
  // The button is not drawn for an artist's design, in either catalog form.
  const screen = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(screen, /\{artistOwned \? \(\s+<p[^>]*>\s+This design belongs to an artist, so “Translate to Vietnamese” is not offered/);
  assert.match(screen, /artistOwned=\{artistOf\(design\.creatorId\) !== null\}/);
  assert.match(read("src/components/admin/UploadDesignForm.tsx"), /\{artistId === "" \? \(\s+<TranslateToVietnamese/);
  // The artist's own name and bio: typed by hand; the form has no such button and names no AI module.
  for (const file of ["src/components/admin/ArtistFormFields.tsx", "src/app/adm/admin/(panel)/artists/page.tsx", "src/app/adm/admin/(panel)/artists/[id]/page.tsx", "src/app/adm/admin/(panel)/artists/actions.ts", "src/components/admin/DesignArtistBlock.tsx", "src/components/admin/AdminPictureUpload.tsx"]) {
    assert.equal(/TranslateToVietnamese|translateCatalogText|design-help|genai|openai|fal\b/i.test(withoutComments(read(file))), false, file);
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

test("files: the proof is private and admin-only; an artist's picture is public only while the artist is shown", () => {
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
  assert.deepEqual(users(/proofObjectKey/), ["src/lib/artists/artistStore.ts"]);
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
  // The picture: stored like every catalog picture, and public only for a shown artist.
  assert.match(admin, /const stored = await saveSampleDeps\.storeImage\(bytes\);/);
  const images = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  assert.match(images, /if \(design !== null\) return true;\s+return isShownArtistPicture\(path\);/);
  assert.match(images, /if \(\(await artistPictureInUse\(path\)\) !== "no"\) continue;/, "the clean-up never removes a picture an artist uses");
});

// ── Pages ────────────────────────────────────────────────────────────────────────────────────

test("pages: the list and the profile show shown artists only; an unknown or hidden one is 'not found'; nothing redirects /artists", async () => {
  const profile = withoutComments(read("src/app/artists/[slug]/page.tsx"));
  assert.match(profile, /const artist = await loadVisibleArtistBySlug\(slug\);\s+if \(!artist\) notFound\(\);/);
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
  const list = withoutComments(read("src/app/artists/page.tsx"));
  assert.match(list, /const artists = await loadVisibleArtists\(\);/);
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
  assert.match(sitemap, /\.\.\.\(artists\.length > 0 \? inBothLanguages\('shopping', ARTISTS_PATH, 'weekly', 0\.7\) : \[\]\),/);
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
  for (const style of ART_STYLES) {
    assert.ok(en.artists.styles[style]);
    assert.ok(vi.artists.styles[style]);
  }
  assert.equal(en.artists.handMadeMark, "Hand-made artwork, reproduced");
  assert.equal(vi.artists.handMadeMark, "Tác phẩm làm bằng tay, in lại theo đơn");
  // The hand-made statement promises what the founder decided, in both languages: made by
  // hand by the artist, not generated by AI, reproduced to order.
  assert.match(en.artists.handMadeStatement, /made by hand by \{name\}\. Nothing here was generated by AI\./);
  assert.match(vi.artists.handMadeStatement, /do chính \{name\} làm bằng tay\. Không có tác phẩm nào do AI tạo ra\./);
});

// ── Schema and admin wiring ──────────────────────────────────────────────────────────────────

test("migration 0021: two new tables, nothing existing altered; the hand-typed names match the schema", () => {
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
  // It is the newest migration, and the earlier ones are untouched by this step.
  const migrations = fs.readdirSync(path.join(REPO_ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations.at(-1), "0021_artist_profiles");
  const schema = read("prisma/schema.prisma");
  const model = (name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf("\n}", schema.indexOf(`model ${name} {`)));
  const columns = (name: string) => [...model(name).matchAll(/^\s+(\w+)\s+[A-Z]\w*(\?|\[\])?\s/gm)].map((m) => m[1]);
  // Every column the SQL creates is in the model, and the other way round.
  const sqlColumns = (table: string) => {
    const body = sql.slice(sql.indexOf(`CREATE TABLE "${table}" (`), sql.indexOf(");", sql.indexOf(`CREATE TABLE "${table}" (`)));
    return [...body.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]).sort();
  };
  assert.deepEqual(columns("ArtistDetail").filter((c) => c !== "creator").sort(), sqlColumns("ArtistDetail"));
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
    assert.match(body.slice(0, body.indexOf("\n}\n")), /\{\n  await requireAdmin\(\);/, `${name}: the admin check is the first statement`);
  }
  // The catalog: the artist's designs are listed with the shop's own, each with its block.
  const screen = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(screen, /OR: \[\{ creator: \{ slug: PLATFORM_CREATOR_SLUG \} \}, \.\.\.\(artistIds\.length > 0 \? \[\{ creatorId: \{ in: artistIds \} \}\] : \[\]\)\],/);
  assert.match(screen, /<DesignArtistBlock\s+designId=\{design\.id\}/);
  assert.match(screen, /artists=\{provenanceRead\.ok \? artists : \[\]\}/);
  const block = read("src/components/admin/DesignArtistBlock.tsx");
  assert.match(block, /<form action=\{assignDesignArtistFormAction\}/);
  assert.match(block, /endpoint=\{`\/api\/admin\/catalog\/designs\/\$\{designId\}\/proof`\}/);
  // The upload form: the artist and art style, then the proof, then (only if both went in) publishing.
  const form = withoutComments(read("src/components/admin/UploadDesignForm.tsx"));
  const order = ["await assignDesignArtistAction(designId, artistId, artStyle)", "await sendProof(designId, proof)", "publish: publish && artistProblem === null"].map((needle) => form.indexOf(needle));
  assert.ok(order.every((at) => at > 0) && order[0]! < order[1]! && order[1]! < order[2]!, JSON.stringify(order));
  assert.match(form, /if \(publish && !proof\) \{/);
});
