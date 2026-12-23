import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ARTWORK_COLOR_CODES,
  ARTWORK_SHAPES,
  artworkColorLabel,
  artworkShapeLabel,
  classifyRgbPixel,
  extractDominantArtworkColorsFromRgba,
  inferShapeFromDimensions,
} from "../src/lib/catalog/artworkColors";
import {
  buildNormalizedSearchText,
  foldVietnameseSearchText,
  matchesSearchQuery,
  sanitiseSearchQuery,
  tokenizeSearchQuery,
} from "../src/lib/catalog/shopSearch";
import {
  buildShopFilterHref,
  computeShopFacets,
  filterShopDesigns,
  hasActiveShopFilters,
  matchesShopFormat,
  parseShopFilters,
  visibleFacetOptions,
  type ShopFilterableDesign,
} from "../src/lib/catalog/shopFilters";
import { RESERVED_SEGMENTS } from "../src/lib/catalog/categoryRules";
import { safeQuery } from "../src/i18n/locale";
import { parsePersonalizeForm } from "../src/lib/custom-orders/personalize-form";
import { LIBRARY_VERSES, libraryVerseText } from "../src/lib/custom-orders/verses";
import {
  SHOP_COUNTER_DISPLAY_PATH,
  SHOP_PATH,
  SHOP_WALL_ART_PATH,
  shopStylePath,
} from "../src/lib/shop-paths";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function makeSolidRgba(r: number, g: number, b: number, a = 255, count = 64): Uint8Array {
  const buf = new Uint8Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

function makeDesignItem(overrides: Partial<ShopFilterableDesign> & { id: string; title: string }): ShopFilterableDesign {
  return {
    design: {
      id: overrides.id,
      slug: overrides.id,
      title: overrides.title,
      description: "",
      categoryName: "Wall Art",
      imageUrl: "/images/sample.jpg",
      imageKind: "ARTWORK",
      fromLabel: "$89.00",
      artist: overrides.artistSlug
        ? {
            id: `artist-${overrides.artistSlug}`,
            slug: overrides.artistSlug,
            name: overrides.artistLabel ?? overrides.artistSlug,
            handMade: true,
            styles: [],
            specialties: [],
          }
        : null,
    },
    divisionSlug: overrides.divisionSlug ?? "living",
    divisionName: overrides.divisionName ?? "Living",
    categorySlug: overrides.categorySlug ?? "wall-art",
    styleSlugs: overrides.styleSlugs ?? [],
    artistSlug: overrides.artistSlug ?? null,
    artistLabel: overrides.artistLabel ?? null,
    shape: overrides.shape ?? "PORTRAIT",
    colors: overrides.colors ?? ["black"],
    sizes: overrides.sizes ?? [{ slug: "medium", label: "Medium" }],
    searchText: overrides.searchText ?? buildNormalizedSearchText([overrides.title]),
  };
}

// ── 1. Migration 0027 & Prisma Schema Parity ──────────────────────────────────────────────

test("migration 0027: additive DesignAttribute table with CHECK constraints and Prisma parity", () => {
  const sql = read("prisma/migrations/0027_artwork_attributes/migration.sql");
  assert.match(sql, /CREATE TABLE "DesignAttribute"/);
  assert.match(sql, /"DesignAttribute_designId_fkey" FOREIGN KEY \("designId"\) REFERENCES "Design"\("id"\) ON DELETE CASCADE/);
  assert.match(sql, /"DesignAttribute_shape_check" CHECK/);
  assert.match(sql, /"DesignAttribute_colors_check" CHECK/);
  assert.match(sql, /CREATE INDEX "DesignAttribute_artworkColors_gin_idx" ON "DesignAttribute" USING GIN/);
  assert.equal(/\b(DROP TABLE|DROP COLUMN|TRUNCATE)\b/i.test(sql), false, "strictly additive");
  // No existing table is altered (only the newly created DesignAttribute table adds its FK).
  const alteredTables = [...sql.matchAll(/ALTER TABLE "([^"]+)"/gi)].map((m) => m[1]);
  assert.deepEqual(alteredTables, ["DesignAttribute"]);

  const schema = read("prisma/schema.prisma");
  assert.match(schema, /model DesignAttribute \{/);
  assert.match(schema, /attribute\s+DesignAttribute\?/);
  for (const col of ["designId", "shape", "artworkColors", "searchTextNormalized", "confirmedBy", "confirmedAt"]) {
    assert.match(schema, new RegExp(`\\b${col}\\b`), `DesignAttribute column ${col}`);
  }
});

// ── 2. Deterministic Pixel-Math Color Extractor (ZERO AI) ─────────────────────────────────

test("artworkColors: deterministic pixel math classifies editorial buckets and ignores transparency", () => {
  assert.equal(classifyRgbPixel(15, 15, 15), "black");
  assert.equal(classifyRgbPixel(250, 248, 245), "white");
  assert.equal(classifyRgbPixel(180, 28, 30), "red");
  assert.equal(classifyRgbPixel(212, 168, 52), "gold");
  assert.equal(classifyRgbPixel(32, 92, 180), "blue");
  assert.equal(classifyRgbPixel(42, 130, 68), "green");
  assert.equal(classifyRgbPixel(120, 88, 62), "earth");

  assert.deepEqual(extractDominantArtworkColorsFromRgba(makeSolidRgba(180, 28, 30), 8, 8), ["red"]);
  assert.deepEqual(extractDominantArtworkColorsFromRgba(makeSolidRgba(212, 168, 52), 8, 8), ["gold"]);
  assert.deepEqual(extractDominantArtworkColorsFromRgba(makeSolidRgba(180, 28, 30, 0), 8, 8), []);

  // Balanced multicolor image (4 equal chromatic buckets) resolves with multicolor tag.
  const multi = new Uint8Array(64 * 4);
  const swatches: Array<[number, number, number]> = [
    [185, 25, 25], // red
    [215, 170, 45], // gold
    [30, 90, 185], // blue
    [35, 135, 70], // green
  ];
  for (let i = 0; i < 64; i += 1) {
    const [r, g, b] = swatches[i % 4]!;
    multi[i * 4] = r;
    multi[i * 4 + 1] = g;
    multi[i * 4 + 2] = b;
    multi[i * 4 + 3] = 255;
  }
  const multiResult = extractDominantArtworkColorsFromRgba(multi, 8, 8);
  assert.ok(multiResult.includes("multicolor"), `expected multicolor in ${JSON.stringify(multiResult)}`);
  assert.ok(multiResult.length <= 3);

  // Shape inference covers portrait, landscape, square cleanly.
  assert.equal(inferShapeFromDimensions(1000, 1000), "SQUARE");
  assert.equal(inferShapeFromDimensions(1200, 1800), "PORTRAIT");
  assert.equal(inferShapeFromDimensions(1800, 1200), "LANDSCAPE");
  assert.equal(inferShapeFromDimensions(0, 1000), null);

  for (const c of ARTWORK_COLOR_CODES) {
    assert.ok(artworkColorLabel(c, "en") !== artworkColorLabel(c, "vi"), c);
  }
  for (const s of ARTWORK_SHAPES) {
    assert.ok(artworkShapeLabel(s, "en") !== artworkShapeLabel(s, "vi"), s);
  }
});

test("zero AI invariant: Wave 2 catalog & color modules never reference any AI SDK or endpoint", () => {
  const files = [
    "src/lib/catalog/artworkColors.ts",
    "src/lib/catalog/shopSearch.ts",
    "src/lib/catalog/shopFilters.ts",
    "src/lib/catalog/artworkAttributeStore.ts",
  ];
  for (const rel of files) {
    const content = read(rel);
    assert.equal(/@google\/genai|openai|anthropic|generateContent|translateDraft/i.test(content), false, rel);
  }
});

// ── 3. Diacritic-Insensitive Vietnamese Search (Zero ReDoS) ───────────────────────────────

test("shopSearch: diacritic-insensitive Vietnamese matching and bounded zero-ReDoS tokenisation", () => {
  assert.equal(foldVietnameseSearchText("Phúc Lộc Thọ"), "phuc loc tho");
  assert.equal(foldVietnameseSearchText("Đông Hồ · Thư Pháp"), "dong ho thu phap");
  assert.equal(foldVietnameseSearchText("Tân Gia Đại Cát"), "tan gia dai cat");

  const indexed = buildNormalizedSearchText([
    "Phúc Lộc Thọ — Calligraphy Scroll",
    "Thư pháp Đông Hồ của nghệ sĩ Minh Đạo",
  ]);
  assert.equal(matchesSearchQuery(indexed, "phuc loc tho"), true);
  assert.equal(matchesSearchQuery(indexed, "Phúc Lộc"), true);
  assert.equal(matchesSearchQuery(indexed, "dong ho thu phap"), true);
  assert.equal(matchesSearchQuery(indexed, "minh dao scroll"), true);
  assert.equal(matchesSearchQuery(indexed, "dong ho wedding"), false);

  // Length capping and zero dynamic RegExp.
  const longQuery = "a ".repeat(200);
  assert.ok(sanitiseSearchQuery(longQuery).length <= 120);
  assert.ok(tokenizeSearchQuery("a b c d e f g h i j k").length <= 8);
  assert.equal(/new RegExp/.test(read("src/lib/catalog/shopSearch.ts")), false);
});

// ── 4. Multi-Facet Filters, Hide-<2 Rule & Bilingual Query Preservation ───────────────────

test("shopFilters: parses facets (including artwork-color alias), hides facets with <2 options, builds clean URLs", () => {
  const parsed = parseShopFilters({
    q: "  Phúc Lộc  ",
    collection: "living",
    style: "calligraphy",
    artist: "minh-dao",
    shape: "portrait",
    "artwork-color": "gold",
    size: "medium",
  });
  assert.deepEqual(parsed, {
    q: "Phúc Lộc",
    collection: "living",
    style: "calligraphy",
    artist: "minh-dao",
    shape: "PORTRAIT",
    color: "gold",
    size: "medium",
  });

  // Rejects invalid/injection-like tokens cleanly.
  const bad = parseShopFilters({
    collection: "../etc",
    style: "Bad_Style!",
    shape: "HEXAGON",
    color: "neon-purple",
  });
  assert.deepEqual(bad, {});

  // < 2 options rule: hidden when 0 or 1 option unless active.
  assert.deepEqual(visibleFacetOptions([{ value: "gold", label: "Gold", count: 3 }]), []);
  assert.equal(visibleFacetOptions([{ value: "gold", label: "Gold", count: 3 }], "gold").length, 1);
  assert.equal(
    visibleFacetOptions([
      { value: "gold", label: "Gold", count: 3 },
      { value: "red", label: "Red", count: 1 },
    ]).length,
    2
  );

  // Filtering + facet computation.
  const items = [
    makeDesignItem({
      id: "d1",
      title: "Phúc Lộc Thọ",
      divisionSlug: "living",
      divisionName: "Living",
      styleSlugs: [{ slug: "calligraphy", label: "Calligraphy" }],
      artistSlug: "minh-dao",
      artistLabel: "Minh Đạo",
      shape: "PORTRAIT",
      colors: ["black", "gold"],
      sizes: [{ slug: "large", label: "Large" }],
    }),
    makeDesignItem({
      id: "d2",
      title: "Lotus Dawn",
      divisionSlug: "personal",
      divisionName: "Personal",
      styleSlugs: [{ slug: "painting", label: "Painting" }],
      artistSlug: "lan-anh",
      artistLabel: "Lan Anh",
      shape: "SQUARE",
      colors: ["red", "gold"],
      sizes: [{ slug: "small", label: "Small" }],
    }),
  ];

  const facets = computeShopFacets(items, {}, "en");
  assert.equal(facets.collections.length, 2);
  assert.equal(facets.styles.length, 2);
  assert.equal(facets.artists.length, 2);
  assert.equal(facets.shapes.length, 2);
  assert.equal(facets.colors.length, 3);
  assert.equal(facets.sizes.length, 2);

  assert.deepEqual(
    filterShopDesigns(items, { q: "phuc loc", color: "gold", style: "calligraphy" }).map((i) => i.design.id),
    ["d1"]
  );
  assert.equal(hasActiveShopFilters({}), false);
  assert.equal(hasActiveShopFilters({ color: "gold" }), true);

  const href = buildShopFilterHref(SHOP_PATH, { style: "calligraphy", color: "gold" }, { shape: "SQUARE" });
  assert.equal(href, "/shop?style=calligraphy&shape=square&color=gold");
  assert.equal(buildShopFilterHref(SHOP_PATH, { style: "calligraphy" }, { style: undefined }), "/shop");

  // LanguageSwitch query preservation keeps all discovery filters and still strips secrets.
  assert.equal(
    safeQuery("?q=phuc&style=calligraphy&artist=minh-dao&shape=square&color=gold&size=large&token=leak"),
    "?q=phuc&style=calligraphy&artist=minh-dao&shape=square&color=gold&size=large"
  );
});

// ── 5. SEO Canonical Hygiene & Sitemap Coverage ───────────────────────────────────────────

test("SEO: filtered shop/landing views use unfiltered canonical + noindex, and sitemap lists new landings", () => {
  for (const rel of [
    "src/app/shop/page.tsx",
    "src/app/shop/wall-art/page.tsx",
    "src/app/shop/counter-display/page.tsx",
    "src/app/shop/style/[style]/page.tsx",
  ]) {
    const src = read(rel);
    assert.match(src, /sectionAlternates\("shopping", requestLocale,/, `${rel} unfiltered canonical`);
    assert.match(src, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}/, `${rel} noindex on filtered/empty`);
  }

  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /SHOP_WALL_ART_PATH/);
  assert.match(sitemap, /SHOP_COUNTER_DISPLAY_PATH/);
  assert.match(sitemap, /loadActiveShopStyleSlugs/);
  assert.match(sitemap, /shopStylePath/);

  assert.equal(SHOP_WALL_ART_PATH, "/shop/wall-art");
  assert.equal(SHOP_COUNTER_DISPLAY_PATH, "/shop/counter-display");
  assert.equal(shopStylePath("calligraphy"), "/shop/style/calligraphy");
});

// ── 6. Personalize Form Optional Verse Library Picker ─────────────────────────────────────

test("personalize-form: accepts empty or valid LibraryVerse id, rejects unknown verseId and freeform verseText", () => {
  const base = {
    designSlug: "wedding-blessing",
    sizeChoice: "11111111-1111-4111-8111-111111111111",
    notes: "",
    customerName: "An Nguyen",
    email: "an@example.com",
    phone: "",
    uploadSession: "session-token",
    photoTickets: ["ticket-1"],
    consentRights: "on" as const,
    consentPhoto: "on" as const,
    consentTerms: "on" as const,
  };

  const withoutVerse = parsePersonalizeForm(base);
  assert.equal(withoutVerse.ok, true);
  if (withoutVerse.ok) assert.equal(withoutVerse.input.verseId, null);

  const knownVerse = LIBRARY_VERSES[0]!.id;
  const withValidVerse = parsePersonalizeForm({ ...base, verseId: knownVerse });
  assert.equal(withValidVerse.ok, true);
  if (withValidVerse.ok) assert.equal(withValidVerse.input.verseId, knownVerse);

  const withUnknownVerse = parsePersonalizeForm({ ...base, verseId: "not-a-real-verse" });
  assert.equal(withUnknownVerse.ok, false);
  if (!withUnknownVerse.ok) assert.ok(withUnknownVerse.fieldErrors.verseId);

  const withFreeformText = parsePersonalizeForm({ ...base, verseText: "Custom untrusted text" });
  assert.equal(withFreeformText.ok, false);
});

// ── 7. Wave 2 Audit Regressions (W2-H1, W2-M1..M7, W2-L1..L5) ────────────────────────────

test("Wave 2 audit regressions: H1 verseText snapshot, M1-M7 resilience/format/UX/SEO, L1-L5 parity", () => {
  // W2-H1: submit-personalized snapshots libraryVerseText into verseText so Admin & Studio never render "None".
  const submitPers = read("src/lib/custom-orders/submit-personalized.ts");
  assert.match(submitPers, /libraryVerseText\(selectedVerse, "both"\)/);
  assert.match(submitPers, /verseText: snappedVerseText/);
  assert.match(submitPers, /formWords\(locale\)\.verseFromList/);
  const sampleVerse = LIBRARY_VERSES[0]!;
  assert.ok(libraryVerseText(sampleVerse, "both").includes(sampleVerse.vi[0]!));
  assert.ok(libraryVerseText(sampleVerse, "both").includes(sampleVerse.en));

  // W2-M1 + W2-L5: /shop/style/[style] uses strict read (no false 404 on DB glitch) and marks redundant ?style= noindex.
  const stylePage = read("src/app/shop/style/[style]/page.tsx");
  assert.match(stylePage, /loadArtListsStrict\(\)/);
  assert.match(stylePage, /Boolean\(rawParams\.style\)/);

  // W2-M2 + W2-M4 + W2-M5 + W2-L4: artworkAttributeStore uses ACTIVE-only + sizeIsOffered, loadDesignChoicesForShop,
  // 60s missing-table backoff, current Vietnamese localizedText + DESIGN_REFERENCE, and React cache().
  const attrStore = read("src/lib/catalog/artworkAttributeStore.ts");
  assert.match(attrStore, /loadDesignChoicesForShop\(ids\)/);
  assert.equal(/designStyles:\s*\{/.test(attrStore), false, "no direct designStyles join (tolerates missing 0023)");
  assert.match(attrStore, /designAttributeSkipUntil/);
  assert.match(attrStore, /sizeIsOffered\(design\.imageKind/);
  assert.match(attrStore, /dp\.catalogProduct\.status !== "ACTIVE"/);
  assert.match(attrStore, /localizedText\(/);
  assert.match(attrStore, /DESIGN_REFERENCE\.get/);
  assert.match(attrStore, /cache\(/);

  // W2-M3: matchesShopFormat separates Wall Art vs Counter Display cleanly without dumping whole divisions.
  assert.equal(matchesShopFormat("wall-art", { divisionSlug: "living", categorySlug: "living-wall-art" }), true);
  assert.equal(matchesShopFormat("wall-art", { divisionSlug: "living", categorySlug: "living-poetry-calligraphy" }), true);
  assert.equal(matchesShopFormat("wall-art", { divisionSlug: "living", categorySlug: "living-tabletops" }), false);
  assert.equal(matchesShopFormat("wall-art", { divisionSlug: "living", categorySlug: "living-incense-burners" }), false);
  assert.equal(matchesShopFormat("wall-art", { divisionSlug: "living", categorySlug: "living-decorative-trays" }), false);
  assert.equal(matchesShopFormat("counter-display", { divisionSlug: "living", categorySlug: "living-tabletops" }), true);
  assert.equal(matchesShopFormat("counter-display", { divisionSlug: "personal", categorySlug: "personal-wedding-engagement" }), true);
  assert.equal(matchesShopFormat("counter-display", { divisionSlug: "business", categorySlug: "business-business-signage" }), true);
  assert.equal(matchesShopFormat("counter-display", { divisionSlug: "living", categorySlug: "living-wall-art" }), false);

  // W2-M6 + W2-L2: ShopFilterBar always renders active filter pills, uses useLocale(), MAX_SEARCH_QUERY_LENGTH, and font-label-caps pairs.
  const filterBar = read("src/components/catalog/ShopFilterBar.tsx");
  assert.match(filterBar, /const siteLocale = useLocale\(\);/);
  assert.match(filterBar, /maxLength=\{MAX_SEARCH_QUERY_LENGTH\}/);
  assert.match(filterBar, /activePills\.length > 0/);
  assert.match(filterBar, /filtersActiveCount/);
  assert.equal(/(?<!font-label-caps )text-label-caps/.test(filterBar), false, "every text-label-caps paired with font-label-caps");

  // W2-M7: empty format landings emit noindex, sitemap gates empty landings, and counter-display is reserved.
  assert.ok(RESERVED_SEGMENTS.includes("counter-display"));
  assert.match(read("src/app/shop/wall-art/page.tsx"), /catalog\.length === 0 \|\| hasActiveShopFilters/);
  assert.match(read("src/app/shop/counter-display/page.tsx"), /catalog\.length === 0 \|\| hasActiveShopFilters/);
  assert.match(read("src/app/sitemap.ts"), /wallArtDesigns\.length > 0/);
  assert.match(read("src/app/sitemap.ts"), /counterDisplayDesigns\.length > 0/);

  // W2-L1: PersonalizeForm localizes verse occasions and links aria-describedby.
  const persForm = read("src/components/custom/PersonalizeForm.tsx");
  assert.match(persForm, /dictionary\.verse\.occasions/);
  assert.match(persForm, /aria-describedby=\{errors\.verseId/);

  // W2-L3: prisma/schema.prisma models the GIN index created by migration 0027.
  assert.match(read("prisma/schema.prisma"), /@@index\(\[artworkColors\], map: "DesignAttribute_artworkColors_gin_idx", type: Gin\)/);
});
