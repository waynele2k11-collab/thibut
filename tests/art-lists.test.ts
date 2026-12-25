/**
 * Stage A1 of the artist area (docs/PHASE2_PLAN.md): the two lists the administrator manages
 * (style and specialty), the Artists page's filter and its addresses, the always-on menu
 * link, and migration 0023. The application form has its own file
 * (tests/artist-applications.test.ts); the artist records themselves are in tests/artists.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as nodeModule from "node:module";
import {
  ART_LISTS_MIGRATION_TEXT,
  ArtListsMissingError,
  LEGACY_STYLE_SLUG,
  NO_ART_LISTS,
  RESERVED_ART_LIST_SLUGS,
  artListIdsOf,
  artListName,
  artListNames,
  artListSlugFromName,
  artistsFilterChoices,
  artistsFilterPath,
  artistsMatching,
  chosenFrom,
  isArtListsMissing,
  isValidArtListSlug,
  legacyStyleCodes,
  parseArtListValueInput,
  tickedArtListIds,
  withArtListTick,
  type ArtListValue,
} from "@/lib/artists/artLists";
import { RESERVED_ARTIST_SLUGS, isValidArtistSlug } from "@/lib/artists/artist";
import { ARTISTS_APPLY_PATH, ARTISTS_APPLY_RECEIVED_PATH, artistsSpecialtyPath, artistsStylePath } from "@/lib/shop-paths";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";

const REPO_ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

// ── A stand-in for the database ──────────────────────────────────────────────────────────────

interface Option {
  id: string;
  slug: string;
  nameEn: string;
  nameVi: string;
  sortOrder: number;
  hidden: boolean;
}
type JoinName = "artistStyle" | "artistSpecialty" | "designStyle" | "designSpecialty";
interface World {
  /** "ok"; "no-model" (a client generated before 0023); "no-table" (0023 not applied); "down". */
  mode: "ok" | "no-model" | "no-table" | "down";
  style: Option[];
  specialty: Option[];
  joins: Record<JoinName, Array<Record<string, string>>>;
  reads: number;
}
const seed = (): Pick<World, "style" | "specialty" | "joins"> => ({
  style: [
    { id: "style-calligraphy", slug: "calligraphy", nameEn: "Calligraphy", nameVi: "Thư pháp", sortOrder: 10, hidden: false },
    { id: "style-painting", slug: "painting", nameEn: "Painting", nameVi: "Tranh", sortOrder: 20, hidden: false },
    { id: "style-illustration", slug: "illustration", nameEn: "Illustration", nameVi: "Minh họa", sortOrder: 30, hidden: false },
  ],
  specialty: [{ id: "specialty-wall-art", slug: "wall-art", nameEn: "Wall art", nameVi: "Tranh treo tường", sortOrder: 10, hidden: false }],
  joins: { artistStyle: [], artistSpecialty: [], designStyle: [], designSpecialty: [] },
});
const world: World = { mode: "ok", reads: 0, ...seed() };
const reset = (over: Partial<World> = {}) => Object.assign(world, { mode: "ok", reads: 0, ...seed() }, over);

function gate(): void {
  world.reads += 1;
  if (world.mode === "no-table") throw Object.assign(new Error("no table"), { code: "P2021" });
  if (world.mode === "down") throw Object.assign(new Error("connection lost"), { code: "P1001" });
}
function optionTable(kind: "style" | "specialty") {
  return {
    async findMany() {
      gate();
      return [...world[kind]].sort((a, b) => a.sortOrder - b.sortOrder || a.nameEn.localeCompare(b.nameEn));
    },
    async findUnique(args: { where: { id: string } }) {
      gate();
      return world[kind].find((row) => row.id === args.where.id) ?? null;
    },
    async create(args: { data: Option }) {
      gate();
      if (world[kind].some((row) => row.slug === args.data.slug)) throw Object.assign(new Error("unique"), { code: "P2002" });
      world[kind].push({ ...args.data });
    },
    async update(args: { where: { id: string }; data: Partial<Option> }) {
      gate();
      const row = world[kind].find((item) => item.id === args.where.id)!;
      const { slug, nameEn, nameVi, sortOrder, hidden } = { ...row, ...args.data };
      Object.assign(row, { slug, nameEn, nameVi, sortOrder, hidden });
    },
    async delete(args: { where: { id: string } }) {
      gate();
      world[kind] = world[kind].filter((row) => row.id !== args.where.id);
    },
  };
}
function joinTable(name: JoinName) {
  const hit = (row: Record<string, string>, where: Record<string, unknown>) =>
    Object.entries(where).every(([key, wanted]) =>
      typeof wanted === "string" ? row[key] === wanted : ((wanted as { in?: string[] }).in ?? []).includes(row[key]!)
    );
  return {
    async findMany(args: { where: Record<string, unknown> }) {
      gate();
      return world.joins[name].filter((row) => hit(row, args.where));
    },
    async count(args: { where: Record<string, unknown> }) {
      gate();
      return world.joins[name].filter((row) => hit(row, args.where)).length;
    },
    async deleteMany(args: { where: Record<string, unknown> }) {
      gate();
      world.joins[name] = world.joins[name].filter((row) => !hit(row, args.where));
    },
    async createMany(args: { data: Array<Record<string, string>> }) {
      gate();
      world.joins[name].push(...args.data);
    },
  };
}
const tables = {
  artStyleOption: optionTable("style"),
  artSpecialtyOption: optionTable("specialty"),
  artistStyle: joinTable("artistStyle"),
  artistSpecialty: joinTable("artistSpecialty"),
  designStyle: joinTable("designStyle"),
  designSpecialty: joinTable("designSpecialty"),
};
const db: Record<string, unknown> = {
  async $transaction<T>(run: (tx: unknown) => Promise<T>): Promise<T> {
    return run(db);
  },
};
for (const name of Object.keys(tables) as Array<keyof typeof tables>) {
  Object.defineProperty(db, name, { get: () => (world.mode === "no-model" ? undefined : tables[name]) });
}
(globalThis as unknown as { __artListDb: unknown }).__artListDb = db;

type Resolved = { url: string; shortCircuit?: boolean };
const { registerHooks } = nodeModule as unknown as {
  registerHooks: (hooks: {
    resolve: (specifier: string, context: unknown, nextResolve: (specifier: string, context: unknown) => Resolved) => Resolved;
  }) => void;
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/prisma") {
      return { url: "data:text/javascript," + encodeURIComponent("export default globalThis.__artListDb;"), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

async function store() {
  const loaded = await import("@/lib/artists/artListStore");
  loaded.resetArtListReadsForTests();
  return loaded;
}

const value = (id: string, slug: string, nameEn: string, nameVi: string): ArtListValue => ({ id, slug, nameEn, nameVi });
const CALLIGRAPHY = value("style-calligraphy", "calligraphy", "Calligraphy", "Thư pháp");
const PAINTING = value("style-painting", "painting", "Painting", "Tranh");
const ILLUSTRATION = value("style-illustration", "illustration", "Illustration", "Minh họa");
const WALL_ART = value("specialty-wall-art", "wall-art", "Wall art", "Tranh treo tường");
const T_SHIRT = value("specialty-t-shirt-design", "t-shirt-design", "T-shirt design", "Thiết kế áo thun");

// ── The rules of a list value ────────────────────────────────────────────────────────────────

test("a list value: two names and an address word; reserved and malformed words are refused; nothing is guessed", () => {
  assert.deepEqual(parseArtListValueInput({ nameEn: "  T-shirt   design ", nameVi: "Thiết kế áo thun", slug: "" }), {
    ok: true,
    input: { nameEn: "T-shirt design", nameVi: "Thiết kế áo thun", slug: "t-shirt-design" },
  });
  assert.deepEqual(parseArtListValueInput({ nameEn: "Logo and signage", nameVi: "Logo và bảng hiệu", slug: "Logo-Signage" }), {
    ok: true,
    input: { nameEn: "Logo and signage", nameVi: "Logo và bảng hiệu", slug: "logo-signage" },
  });
  const refused = (fields: Record<string, unknown>, pattern: RegExp) => {
    const result = parseArtListValueInput({ nameEn: "Seal carving", nameVi: "Khắc dấu", ...fields });
    assert.equal(result.ok, false, JSON.stringify(fields));
    assert.match(!result.ok ? result.message : "", pattern);
  };
  refused({ nameEn: "X" }, /English name/);
  refused({ nameVi: "" }, /Vietnamese name/);
  refused({ nameEn: "x".repeat(41) }, /English name/);
  refused({ slug: "bad word" }, /address word/);
  refused({ nameEn: "詩筆", slug: "" }, /address word/);
  for (const word of RESERVED_ART_LIST_SLUGS) refused({ slug: word }, /reserved word/);
  for (const good of ["calligraphy", "t-shirt-design", "ab", "style-2"]) assert.equal(isValidArtListSlug(good), true, good);
  for (const bad of ["", "a", "Art", "thư-pháp", "a--b", "-ab", "ab-", "a b", "a/b", "x".repeat(41), 7, null, ...RESERVED_ART_LIST_SLUGS]) {
    assert.equal(isValidArtListSlug(bad), false, String(bad));
  }
  assert.equal(artListSlugFromName("Thư pháp & Hội họa"), "thu-phap-hoi-hoa");
  // The names: each language its own, joined in the list's order.
  assert.deepEqual([artListName("en", CALLIGRAPHY), artListName("vi", CALLIGRAPHY)], ["Calligraphy", "Thư pháp"]);
  assert.equal(artListNames("vi", [CALLIGRAPHY, PAINTING]), "Thư pháp · Tranh");
});

test("ticks: only well-formed ids, without repeats, and only values that are in the list count", () => {
  const fields = {
    "style_style-painting": "on",
    "style_style-calligraphy": "on",
    "style_style-illustration": "",
    "style_../../etc": "on",
    "specialty_specialty-wall-art": "on",
    other: "on",
  };
  assert.deepEqual(tickedArtListIds(fields, "style"), ["style-painting", "style-calligraphy"]);
  assert.deepEqual(tickedArtListIds(fields, "specialty"), ["specialty-wall-art"]);
  assert.deepEqual(artListIdsOf(["style-painting", "style-painting", 5, null, "bad id"]), ["style-painting"]);
  assert.deepEqual(artListIdsOf("style-painting"), []);
  // One box ticked or unticked in a form that keeps the ids itself (the Buy Now upload form).
  assert.deepEqual(withArtListTick(["a", "b"], "c", true), ["a", "b", "c"]);
  assert.deepEqual(withArtListTick(["a", "b"], "a", true), ["b", "a"], "never twice");
  assert.deepEqual(withArtListTick(["a", "b"], "a", false), ["b"]);
  // An id that is not a value of the list is dropped; the list's own order is kept.
  assert.deepEqual(chosenFrom([CALLIGRAPHY, PAINTING, ILLUSTRATION], ["made-up", "style-painting", "style-calligraphy"]), [CALLIGRAPHY, PAINTING]);
});

test("the old style codes: the three seeded styles still write CALLIGRAPHY, ART and ILLUSTRATION; a new style writes none", () => {
  assert.deepEqual(LEGACY_STYLE_SLUG, { CALLIGRAPHY: "calligraphy", ART: "painting", ILLUSTRATION: "illustration" });
  assert.deepEqual(legacyStyleCodes([ILLUSTRATION, CALLIGRAPHY, PAINTING]), ["CALLIGRAPHY", "ART", "ILLUSTRATION"]);
  assert.deepEqual(legacyStyleCodes([{ slug: "seal-carving" }]), []);
  // So the CHECKs of migration 0021 hold whatever the lists grow to: the old columns only
  // ever receive those three codes, and the lists themselves live in the new tables.
  const artistStore = withoutComments(read("src/lib/artists/artistStore.ts"));
  assert.match(artistStore, /artStyles: \[\.\.\.legacyStyles\]|artStyles: legacyStyles/);
  assert.equal((artistStore.match(/detailData\(input, legacyStyleCodes\(chosen\.styles\)\)/g) ?? []).length, 2, "create and update");
});

// ── The filter ───────────────────────────────────────────────────────────────────────────────

test("the Artists filter: a value is offered only when a shown artist has it, with how many; the addresses", () => {
  const lists = { styles: [CALLIGRAPHY, PAINTING, ILLUSTRATION], specialties: [WALL_ART, T_SHIRT] };
  const artists = [
    { slug: "a", styles: [CALLIGRAPHY, ILLUSTRATION], specialties: [T_SHIRT] },
    { slug: "b", styles: [CALLIGRAPHY], specialties: [] },
  ];
  assert.deepEqual(
    artistsFilterChoices(lists, artists).map((choice) => `${choice.kind}:${choice.value.slug}:${choice.count}`),
    ["style:calligraphy:2", "style:illustration:1", "specialty:t-shirt-design:1"]
  );
  assert.deepEqual(artistsFilterChoices(NO_ART_LISTS, artists), []);
  assert.deepEqual(artistsMatching(artists, { kind: "all" }).map((a) => a.slug), ["a", "b"]);
  assert.deepEqual(artistsMatching(artists, { kind: "style", slug: "illustration" }).map((a) => a.slug), ["a"]);
  // "T-shirt design can be an illustration with calligraphy": one artist is under each of them.
  assert.deepEqual(artistsMatching(artists, { kind: "specialty", slug: "t-shirt-design" }).map((a) => a.slug), ["a"]);
  assert.deepEqual(artistsMatching(artists, { kind: "specialty", slug: "wall-art" }), []);
  assert.equal(artistsFilterPath({ kind: "all" }), "/artists");
  assert.equal(artistsFilterPath({ kind: "style", slug: "calligraphy" }), "/artists/style/calligraphy");
  assert.equal(artistsFilterPath({ kind: "specialty", slug: "t-shirt-design" }), "/artists/specialty/t-shirt-design");
  assert.equal(artistsStylePath("calligraphy"), "/artists/style/calligraphy");
  assert.equal(artistsSpecialtyPath("wall-art"), "/artists/specialty/wall-art");
  assert.deepEqual([ARTISTS_APPLY_PATH, ARTISTS_APPLY_RECEIVED_PATH], ["/artists/apply", "/artists/apply/received"]);
  // No artist can take the word of a page that sits beside the profiles.
  for (const word of ["style", "specialty", "apply", "received"]) {
    assert.ok((RESERVED_ARTIST_SLUGS as readonly string[]).includes(word), word);
    assert.equal(isValidArtistSlug(word), false, word);
  }
});

test("the filtered pages: an unknown or hidden value is 'not found'; canonical, hreflang and titles; an empty one is not indexed", () => {
  const index = withoutComments(read("src/app/artists/ArtistsIndex.tsx"));
  // The value must be in the visible lists; without migration 0023 there is no such page.
  assert.match(index, /const lists: ArtLists \| null = await loadArtListsStrict\(\);\s+if \(!lists\) notFound\(\);/);
  assert.match(index, /\.find\(\(value\) => value\.slug === filter\.slug\);\s+if \(!active\) notFound\(\);/);
  // A filtered page reads strictly: a failed read is an error, never "nobody" or "not found".
  assert.match(index, /const all = await loadVisibleArtistsStrict\(\);/);
  assert.match(index, /alternates: sectionAlternates\("shopping", requestLocale, path\),\s+openGraph: sectionCard\("shopping", requestLocale, path, title, description\),/);
  assert.match(index, /\.\.\.\(shown\.length === 0 \? \{ robots: \{ index: false, follow: true \} \} : \{\}\),/);
  assert.match(index, /fill\(filter\.kind === "style" \? a\.styleMetaTitle : a\.specialtyMetaTitle, \{ name \}\)/);
  assert.match(index, /data-artists-filter/);
  assert.match(index, /aria-current=\{isOn\(choice\) \? "page" : undefined\}/);
  assert.match(index, /href=\{ARTISTS_APPLY_PATH\}/, "the page always invites artists to apply");
  assert.equal(/loadArtistsForAdmin|loadArtListsForAdmin|payoutNote|taxFormOnFile|proof/i.test(index), false, "no admin read on a public page");
  for (const [kind, file] of [["style", "src/app/artists/style/[word]/page.tsx"], ["specialty", "src/app/artists/specialty/[word]/page.tsx"]] as const) {
    const page = withoutComments(read(file));
    assert.match(page, /if \(!isValidArtListSlug\(word\)\) notFound\(\);/);
    assert.match(page, new RegExp(`<ArtistsIndexView filter=\\{\\{ kind: "${kind}", slug: word \\}\\} \\/>`));
    assert.match(page, new RegExp(`artistsIndexMetadata\\(\\{ kind: "${kind}", slug: word \\}\\)`));
  }
  // The store's strict read of the visible lists hides hidden values.
  const listStore = withoutComments(read("src/lib/artists/artListStore.ts"));
  assert.match(listStore, /list\.filter\(\(row\) => !row\.hidden && isValidArtListSlug\(row\.slug\)\)/);
  // The profile and the design page name an artist's and a work's styles and specialties.
  const profile = withoutComments(read("src/app/artists/[slug]/page.tsx"));
  assert.match(profile, /artistsStylePath\(/);
  assert.match(profile, /artistsSpecialtyPath\(/);
  const design = withoutComments(read("src/app/shop/design/[slug]/page.tsx"));
  assert.match(design, /a\.stylesLabel/);
  assert.match(design, /a\.specialtiesLabel/);
  // The sentences, both languages.
  assert.equal(en.artists.styleMetaTitle, "Vietnamese {name} artists — ThiBút");
  assert.equal(vi.artists.filterAll, "Tất cả");
  assert.match(vi.artists.applyLead, /Bạn/);
  assert.match(vi.artists.applyLead, /vẽ tay/);
});

test("the menu: Artists is always in the header (Shop, Artists, How It Works) and the footer, with the apply link; the sitemap lists them", () => {
  const header = withoutComments(read("src/components/layout/Header.tsx"));
  assert.match(
    header,
    /const navLinks: readonly NavLinkItem\[\] = \[\s+\{ href: SHOP_PATH, label: t\.header\.shop \},\s+\{ href: ARTISTS_PATH, label: t\.header\.artists \},\s+\{ href: "\/how-it-works", label: t\.header\.howItWorks \},\s+\];/
  );
  const footer = withoutComments(read("src/components/layout/Footer.tsx"));
  assert.match(footer, /\{ label: t\.footer\.artists, href: ARTISTS_PATH \},\s+\{ label: t\.footer\.artistApply, href: ARTISTS_APPLY_PATH \},/);
  // No question is asked of the database for it: a slow or missing table cannot hide the link.
  for (const menu of [header, footer]) assert.equal(/anyArtistVisible|showArtists|loadVisibleArtists/.test(menu), false);
  assert.deepEqual([en.footer.artistApply, vi.footer.artistApply], ["Apply as an artist", "Đăng ký làm nghệ sĩ"]);
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /\.\.\.inBothLanguages\('shopping', ARTISTS_PATH, 'weekly', 0\.7\),\s+\.\.\.inBothLanguages\('shopping', ARTISTS_APPLY_PATH, 'monthly', 0\.5\),/);
  // A filtered page is listed only while a shown artist has the value (and an artist only
  // ever carries visible values).
  assert.match(sitemap, /\[\.\.\.new Set\(artists\.flatMap\(\(artist\) => artist\[list\]\.map\(\(value\) => value\.slug\)\)\)\]/);
  assert.match(sitemap, /\.\.\.styleWords\.flatMap\(\(word\) => inBothLanguages\('shopping', artistsStylePath\(word\), 'weekly', 0\.6\)\),/);
  assert.match(sitemap, /\.\.\.specialtyWords\.flatMap\(\(word\) => inBothLanguages\('shopping', artistsSpecialtyPath\(word\), 'weekly', 0\.6\)\),/);
  assert.equal(/received/i.test(sitemap), false, "the 'received' page is not listed");
});

// ── The lists, run ───────────────────────────────────────────────────────────────────────────

test("admin, run: add at the end, rename, reorder, hide; a value in use keeps its address word and cannot be deleted", async () => {
  const s = await store();
  reset();
  assert.deepEqual(await s.createArtListValue("specialty", { nameEn: "T-shirt design", nameVi: "Thiết kế áo thun", slug: "t-shirt-design" }), { ok: true, name: "T-shirt design" });
  assert.deepEqual(world.specialty.map((row) => [row.slug, row.sortOrder, row.hidden]), [["wall-art", 10, false], ["t-shirt-design", 20, false]]);
  const taken = await s.createArtListValue("specialty", { nameEn: "Wall art 2", nameVi: "Tranh 2", slug: "wall-art" });
  assert.equal(taken.ok, false);
  assert.match(!taken.ok ? taken.message : "", /already has that address word/);
  // The same word may be used in the other list: each list has its own addresses.
  assert.equal((await s.createArtListValue("style", { nameEn: "Wall art", nameVi: "Tranh tường", slug: "wall-art" })).ok, true);

  // Reorder: one place up, written as the whole list's order.
  assert.equal((await s.moveArtListValue("style", "style-illustration", "up")).ok, true);
  const admin = await s.loadArtListsForAdmin();
  assert.ok(admin.ok);
  assert.deepEqual(admin.styles.map((row) => row.slug), ["calligraphy", "illustration", "painting", "wall-art"]);
  assert.equal((await s.moveArtListValue("style", "style-calligraphy", "up")).ok, true, "the first stays first");
  assert.equal((await s.moveArtListValue("style", "nobody", "up")).ok, false);

  // In use: the names change, the address word does not, and it cannot be deleted.
  world.joins.artistStyle.push({ creatorId: "artist-1", styleId: "style-painting" });
  world.joins.designStyle.push({ designId: "d1", styleId: "style-painting" });
  assert.deepEqual(await s.artListValueUse("style", "style-painting"), { artists: 1, works: 1 });
  assert.deepEqual(await s.updateArtListValue("style", "style-painting", { nameEn: "Fine art", nameVi: "Mỹ thuật", slug: "painting" }), { ok: true, name: "Fine art" });
  assert.deepEqual(await s.updateArtListValue("style", "style-painting", { nameEn: "Fine art", nameVi: "Mỹ thuật", slug: "fine-art" }), { ok: false, message: s.ART_LIST_SLUG_LOCKED_IN_USE });
  assert.deepEqual(await s.deleteArtListValue("style", "style-painting"), { ok: false, message: s.ART_LIST_VALUE_IN_USE });
  assert.equal(world.style.find((row) => row.id === "style-painting")?.slug, "painting");
  // Hidden: on no public page or form, and nothing that uses it is changed.
  assert.equal((await s.setArtListValueHidden("style", "style-painting", true)).ok, true);
  assert.deepEqual((await s.loadArtListsForShop()).styles.map((row) => row.slug), ["calligraphy", "illustration", "wall-art"]);
  assert.deepEqual((await s.loadArtListsStrict())?.styles.map((row) => row.slug), ["calligraphy", "illustration", "wall-art"]);
  assert.equal(world.joins.artistStyle.length, 1);
  assert.deepEqual((await s.loadArtistChoicesForShop(["artist-1"])).get("artist-1"), { styles: [], specialties: [] }, "a hidden value is not named on the artist's page");
  // A hidden value the artist already has is kept by a later save; a made-up id never is.
  assert.deepEqual((await s.existingArtListIds({ styleIds: ["style-painting", "made-up"], specialtyIds: [] })).styles.map((row) => row.id), ["style-painting"]);
  // Not in use: the word can change and the value can be deleted.
  assert.equal((await s.updateArtListValue("style", "style-illustration", { nameEn: "Illustration", nameVi: "Minh họa", slug: "drawing" })).ok, true);
  assert.deepEqual(await s.deleteArtListValue("style", "style-illustration"), { ok: true, name: "Illustration" });
  assert.equal(world.style.some((row) => row.id === "style-illustration"), false);
  // An artist's and a work's values are replaced as a whole.
  await s.writeDesignListIds("d1", { styleIds: ["style-calligraphy"], specialtyIds: ["specialty-wall-art"] });
  assert.deepEqual(world.joins.designStyle, [{ designId: "d1", styleId: "style-calligraphy" }]);
  assert.equal(await s.countDesignStyles("d1"), 1);
  assert.equal(await s.countDesignStyles("d2"), 0);
});

test("a database without migration 0023, run: the shop goes on with no lists and holds its reads back; admin is told which migration", async () => {
  for (const mode of ["no-model", "no-table"] as const) {
    const s = await store();
    reset({ mode });
    assert.deepEqual(await s.loadArtListsForShop(), NO_ART_LISTS);
    const afterFirst = world.reads;
    assert.deepEqual(await s.loadArtListsForShop(), NO_ART_LISTS);
    assert.deepEqual([...(await s.loadArtistChoicesForShop(["artist-1"])).keys()], []);
    assert.deepEqual([...(await s.loadDesignChoicesForShop(["d1"])).keys()], []);
    assert.equal(world.reads, afterFirst, `${mode}: a missing table is not asked again on every page`);
    assert.equal(await s.loadArtListsStrict(), null, "a filtered page is then 'not found'");
    assert.deepEqual(await s.loadArtListsForAdmin(), { ok: false, missing: true, message: ART_LISTS_MIGRATION_TEXT });
    assert.deepEqual(await s.createArtListValue("style", { nameEn: "Seal carving", nameVi: "Khắc dấu", slug: "seal-carving" }), { ok: false, message: ART_LISTS_MIGRATION_TEXT });
    await assert.rejects(s.countDesignStyles("d1"), (error: unknown) => isArtListsMissing(error));
  }
  // Any other failure is not "no migration": the shop still shows no lists, but asks again,
  // and the strict reads throw.
  const s = await store();
  reset({ mode: "down" });
  assert.deepEqual(await s.loadArtListsForShop(), NO_ART_LISTS);
  const reads = world.reads;
  await s.loadArtListsForShop();
  assert.ok(world.reads > reads, "nothing is held back after an ordinary failure");
  await assert.rejects(s.loadArtListsStrict());
  assert.deepEqual(await s.loadArtListsForAdmin(), { ok: false, missing: false, message: "The styles and specialties could not be read just now. Reload this page." });
  // Only the dedicated error class and the two "not there" codes mean "no migration".
  assert.equal(isArtListsMissing(new ArtListsMissingError("artStyleOption")), true);
  assert.equal(isArtListsMissing({ code: "P2021" }), true);
  assert.equal(isArtListsMissing({ code: "P2022" }), true);
  assert.equal(isArtListsMissing({ code: "P1001" }), false);
  assert.equal(isArtListsMissing(new TypeError("x")), false);
  assert.match(ART_LISTS_MIGRATION_TEXT, /apply migration 0023 \(docs\/HANDOFF\.md\)/);
  const code = withoutComments(read("src/lib/artists/artListStore.ts"));
  assert.match(code, /if \(!found\) throw new ArtListsMissingError\(String\(name\)\);/);
  assert.equal(/new TypeError\(/.test(code), false);
  // Publishing an artist's work still has a rule to go by: the old column, read only then.
  assert.match(withoutComments(read("src/lib/artists/artistStore.ts")), /isArtListsMissing\(error\)/);
});

test("a failed read is never 'nothing ticked', run: a filtered Artists page is an error, and admin shows the failure instead of an empty tick list (review L9)", async () => {
  const s = await store();
  reset();
  world.joins.artistStyle.push({ creatorId: "artist-1", styleId: "style-calligraphy" });
  world.joins.artistSpecialty.push({ creatorId: "artist-1", specialtyId: "specialty-wall-art" });
  // Readable: the strict read gives the same answer as the loose one.
  const strict = await s.loadArtistChoicesStrict(["artist-1", "artist-2"]);
  assert.deepEqual(strict.get("artist-1"), { styles: [CALLIGRAPHY], specialties: [WALL_ART] });
  assert.deepEqual(strict.get("artist-2"), { styles: [], specialties: [] });
  assert.deepEqual(await s.loadArtistChoicesForShop(["artist-1"]), new Map([["artist-1", { styles: [CALLIGRAPHY], specialties: [WALL_ART] }]]));
  assert.deepEqual([...(await s.loadArtistChoicesStrict([])).keys()], []);
  // The lists are not there (migration 0023): no choices, for both.
  for (const mode of ["no-model", "no-table"] as const) {
    reset({ mode });
    const fresh = await store();
    assert.deepEqual([...(await fresh.loadArtistChoicesStrict(["artist-1"])).keys()], [], mode);
  }
  // A moment's trouble: the loose read shows none (a card without tags), the strict one
  // throws, so the page whose answer IS the styles is an error and never "no artists".
  reset({ mode: "down" });
  const down = await store();
  assert.deepEqual([...(await down.loadArtistChoicesForShop(["artist-1"])).keys()], []);
  await assert.rejects(down.loadArtistChoicesStrict(["artist-1"]), (error: unknown) => !isArtListsMissing(error));
  await assert.rejects(down.readArtistListIds(["artist-1"]));

  // The artists' store: the filtered page reads strictly; admin's tick lists are either the
  // real ticks, "no lists" (migration missing), or a failed read, never a silent empty list.
  const artists = withoutComments(read("src/lib/artists/artistStore.ts"));
  assert.match(artists, /const choices = strict \? await loadArtistChoicesStrict\(ids\) : await loadArtistChoicesForShop\(ids\);/);
  assert.match(artists, /return shopRead<PublicArtist\[\]>\(\[\], \(\) => readVisibleArtists\(true\), "throw"\);/);
  assert.match(artists, /return shopRead<PublicArtist\[\]>\(\[\], \(\) => readVisibleArtists\(\)\);/);
  const adminIds = artists.slice(artists.indexOf("async function adminListIds("), artists.indexOf("function toAdminArtist("));
  assert.match(adminIds, /\} catch \(error: unknown\) \{\s+if \(isArtListsMissing\(error\)\) return new Map\(\);\s+throw error;\s+\}/);
  const provenance = artists.slice(artists.indexOf("export async function loadProvenanceForAdmin("), artists.indexOf("export type PublishFactsRead"));
  assert.match(provenance, /lists = await readDesignListIds\(designIds\);\s+\} catch \(error: unknown\) \{\s+if \(!isArtListsMissing\(error\)\) throw error;\s+\}/);
  assert.match(provenance, /return \{ ok: false, missing: isArtistSchemaMissing\(error\) \};/);
  // The pages draw a tick list only from a read that succeeded.
  const artistPage = read("src/app/adm/admin/(panel)/artists/[id]/page.tsx");
  assert.match(artistPage, /artist = await loadArtistForAdmin\(id\);\s+\} catch \(problem: unknown\) \{\s+return \(/);
  assert.match(artistPage, /"The artist could not be read just now\. Reload this page\."/);
  const screen = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(screen, /\{artistsRead\.ok && provenanceRead\.ok && listsRead\.ok \? \(/);
  assert.match(read("src/app/artists/ArtistsIndex.tsx"), /const all = await loadVisibleArtistsStrict\(\);/);
});

// ── Migration 0023 and the admin wiring ──────────────────────────────────────────────────────

test("migration 0023: eight new tables, seeds and a carry-over; no existing table, column or CHECK is touched; it matches the schema", () => {
  const sql = read("prisma/migrations/0023_art_lists_and_applications/migration.sql").replace(/^--.*$/gm, "");
  const created = [...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(created, ["ArtStyleOption", "ArtSpecialtyOption", "ArtistStyle", "ArtistSpecialty", "DesignStyle", "DesignSpecialty", "ArtistApplication", "ArtistApplicationImage"]);
  // Only the new tables are altered (their foreign keys), and nothing is dropped or rewritten.
  for (const altered of [...sql.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1])) assert.ok(created.includes(altered), altered);
  assert.equal(/\bDROP\b|^\s*(UPDATE|DELETE)\b|ADD COLUMN|ALTER COLUMN|DROP CONSTRAINT/im.test(sql), false);
  // Rows are only ever added to the new tables.
  assert.deepEqual([...sql.matchAll(/^INSERT INTO "(\w+)"/gm)].map((m) => m[1]), ["ArtStyleOption", "ArtSpecialtyOption", "ArtistStyle", "DesignStyle"]);
  assert.equal((sql.match(/ON CONFLICT DO NOTHING;/g) ?? []).length, 4, "safe to meet rows that are already there");
  // The seeds: the founder's two lists, with fixed ids and both names.
  for (const row of [
    "('style-calligraphy', 'calligraphy', 'Calligraphy', 'Thư pháp', 10)",
    "('style-painting', 'painting', 'Painting', 'Tranh', 20)",
    "('style-illustration', 'illustration', 'Illustration', 'Minh họa', 30)",
    "('specialty-wall-art', 'wall-art', 'Wall art', 'Tranh treo tường', 10)",
    "('specialty-t-shirt-design', 't-shirt-design', 'T-shirt design', 'Thiết kế áo thun', 20)",
    "('specialty-logo-and-signage', 'logo-and-signage', 'Logo and signage', 'Logo và bảng hiệu', 30)",
  ]) {
    assert.ok(sql.includes(row), row);
  }
  // The carry-over: the old codes of 0021 become rows, by the same mapping the code uses.
  for (const [code, slug] of Object.entries(LEGACY_STYLE_SLUG)) {
    assert.equal((sql.match(new RegExp(`WHEN '${code}' THEN '${slug}'`, "g")) ?? []).length, 2, code);
  }
  assert.match(sql, /FROM "ArtistDetail" d\s+CROSS JOIN LATERAL unnest\(d\."artStyles"\) AS code/);
  assert.match(sql, /FROM "DesignProvenance" p[\s\S]+WHERE p\."artStyle" IS NOT NULL/);
  // 0021 and 0022 are as they were: their CHECKs still stand, and the code still obeys them.
  assert.match(read("prisma/migrations/0021_artist_profiles/migration.sql"), /CHECK \("artStyles" <@ ARRAY\['CALLIGRAPHY', 'ART', 'ILLUSTRATION'\]::TEXT\[\]\)/);
  // A value in use cannot be deleted in the database either; an owner's rows go with the owner.
  assert.equal((sql.match(/REFERENCES "Art(Style|Specialty)Option"\("id"\) ON DELETE RESTRICT/g) ?? []).length, 4);
  assert.equal((sql.match(/REFERENCES "(CreatorProfile|Design)"\("id"\) ON DELETE CASCADE/g) ?? []).length, 4);
  assert.match(sql, /"ArtistApplication_approvedCreatorId_fkey" FOREIGN KEY \("approvedCreatorId"\) REFERENCES "CreatorProfile"\("id"\) ON DELETE SET NULL/);
  assert.match(sql, /CHECK \("status" IN \('NEW', 'APPROVED', 'DECLINED', 'SPAM'\)\)/);
  assert.match(sql, /CHECK \("locale" IN \('en', 'vi'\)\)/);
  // It is the newest migration.
  const migrations = fs.readdirSync(path.join(REPO_ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  // 0024 (the applications switch, tests/artist-applications.test.ts) and 0025 (the artist
  // studio, tests/artist-studio.test.ts) came after it.
  assert.deepEqual(migrations.slice(migrations.indexOf("0023_art_lists_and_applications")), [
    "0023_art_lists_and_applications",
    "0024_artist_application_switch",
    "0025_artist_studio",
    "0026_artist_work_submissions",
    "0027_artwork_attributes",
    "0028_custom_order_payment_credits",
    "0029_production_jobs",
  ]);

  // Every column the SQL creates is in the model, and the other way round.
  const schema = read("prisma/schema.prisma");
  const model = (name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf("\n}", schema.indexOf(`model ${name} {`)));
  const columns = (name: string) =>
    [...model(name).matchAll(/^\s+(\w+)\s+([A-Z]\w*)(\?|\[\])?(\s|$)/gm)]
      .filter((m) => ["String", "Int", "Boolean", "DateTime", "Json"].includes(m[2]!))
      .map((m) => m[1])
      .sort();
  const sqlColumns = (table: string) => {
    const body = sql.slice(sql.indexOf(`CREATE TABLE "${table}" (`), sql.indexOf("\n);", sql.indexOf(`CREATE TABLE "${table}" (`)));
    return [...body.matchAll(/^\s+"(\w+)" [A-Z]/gm)].map((m) => m[1]).sort();
  };
  for (const table of created) assert.deepEqual(columns(table), sqlColumns(table), table);
  // The existing models gained relation fields only.
  assert.match(model("CreatorProfile"), /artistStyles\s+ArtistStyle\[\]/);
  assert.match(model("Design"), /designStyles\s+DesignStyle\[\]/);
  // The stores name the tables by hand: each is a model of the schema.
  const stores = read("src/lib/artists/artListStore.ts") + read("src/lib/artists/applicationStore.ts");
  for (const name of ["artStyleOption", "artSpecialtyOption", "artistStyle", "artistSpecialty", "designStyle", "designSpecialty", "artistApplication", "artistApplicationImage"]) {
    assert.ok(stores.includes(`${name}?:`), name);
    assert.ok(schema.includes(`model ${name[0]!.toUpperCase()}${name.slice(1)} {`), name);
  }
});

test("admin: Styles & specialties asks for the admin first everywhere; the artist form, the proof block and the upload form tick from the lists", () => {
  const page = withoutComments(read("src/app/adm/admin/(panel)/artists/styles/page.tsx"));
  assert.ok(page.indexOf("await requireAdmin();") > 0 && page.indexOf("await requireAdmin();") < page.search(/await (loadArtListsForAdmin|searchParams|artListValueUse)/));
  assert.match(page, /robots: \{ index: false, follow: false \}/);
  const actions = read("src/app/adm/admin/(panel)/artists/styles/actions.ts");
  assert.match(actions, /^"use server";/);
  const names = [...actions.matchAll(/^export async function (\w+)\(/gm)].map((m) => m[1]);
  assert.deepEqual(names, ["createArtListValueFormAction", "updateArtListValueFormAction", "setArtListValueHiddenFormAction", "moveArtListValueFormAction", "deleteArtListValueFormAction"]);
  for (const name of names) {
    const body = actions.slice(actions.indexOf(`export async function ${name}(`));
    assert.match(body.slice(0, body.indexOf("\n}\n")), /\{\n  await requireAdmin\(\);/, `${name}: the admin check is the first statement`);
  }
  const artists = read("src/app/adm/admin/(panel)/artists/page.tsx");
  assert.match(artists, /adminPath\("\/artists\/styles"\)/);
  assert.match(artists, /adminPath\("\/artists\/applications"\)/);
  // One component draws the ticks everywhere; a hidden value is offered only where it is already ticked.
  const ticks = read("src/components/admin/ArtListTicks.tsx");
  assert.match(ticks, /name=\{`\$\{prefix\}_\$\{value\.id\}`\}/);
  assert.match(ticks, /!value\.hidden \|\| chosen\.includes\(value\.id\)/);
  for (const file of ["src/components/admin/ArtistFormFields.tsx", "src/components/admin/DesignArtistBlock.tsx"]) assert.match(read(file), /<ArtListTicks/, file);
  // A work needs at least one style to be an artist's (and so to be published); a specialty is optional.
  const admin = withoutComments(read("src/lib/artists/artistAdmin.ts"));
  assert.match(admin, /saveDesignLists\(/);
  const artistStore = withoutComments(read("src/lib/artists/artistStore.ts"));
  assert.match(artistStore, /if \(chosen\.styles\.length === 0\) return \{ ok: false, message: DESIGN_NEEDS_A_STYLE \};/);
  assert.match(artistStore, /if \(chosen\.styles\.length === 0\) return \{ ok: false, message: STYLE_NOT_IN_LIST \};/);
});
