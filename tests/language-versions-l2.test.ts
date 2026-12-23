/**
 * English and Vietnamese versions, phase L2 (docs/LANGUAGE_VERSIONS_PLAN.md): the shopping
 * pages, Vietnamese text for catalog rows, the admin fields, the fill script and the sitemap.
 * (No database and no generated Prisma client here.)
 */
import { PAYMENTS_CLOSED_PUBLIC_MESSAGE } from "../src/lib/payments/online-payments";
import { ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE } from "../src/lib/payments/artistRoyaltyGuard";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cartErrorKey, cartErrorText } from "@/i18n/cartErrors";
import { fill } from "@/i18n/dictionaries";
import { en } from "@/i18n/en";
import { pageAlternates } from "@/i18n/locale";
import {
  RELEASED_VI_SECTIONS,
  VI_SECTIONS,
  isReleased,
  sectionAlternates,
  sectionLocale,
} from "@/i18n/release";
import { vi } from "@/i18n/vi";
import {
  updateDivision,
  updateSubcategory,
  createSubcategory,
  deleteSubcategory,
  type CategoryAdminDeps,
  type CategoryAdminStore,
  type CategoryRecord,
} from "@/lib/catalog/categoryAdmin";
import { CATEGORY_NAME_MAX } from "@/lib/catalog/categoryRules";
import { seedCategoryTree, buildCategoryTree } from "@/lib/catalog/categoryTree";
import { localizeCategoryTree, treeCategoryIds } from "@/lib/catalog/categoryTreeVi";
import { DIVISIONS } from "@/lib/catalog/divisions";
import { localizedSizeName, sidesLabel } from "@/lib/catalog/sizeNames";
import { STANDARD_KEEPSAKE_SIZES } from "@/lib/catalog/sizeLabel";
import { SIZE_NOT_OFFERED_MESSAGE } from "@/lib/catalog/uploadedDesign";
import {
  fillCatalogVietnamese,
  planCatalogVietnameseFill,
  type VietnameseFillDb,
} from "@/lib/catalog/vietnameseFill";
import {
  CATEGORY_REFERENCE,
  DESIGN_REFERENCE,
  PRODUCT_REFERENCE,
} from "@/lib/catalog/vietnameseReference";
import {
  VIETNAMESE_READ_HOLD_MS,
  VIETNAMESE_TABLE_MISSING_LOG,
  changeColumns,
  currentStored,
  hasVietnameseName,
  localized,
  localizedName,
  localizedText,
  newVietnameseReadState,
  planVietnameseChange,
  planVietnameseFill,
  readVietnameseForm,
  readVietnameseText,
  referenceVietnamese,
  storedIsStale,
  strictVietnameseRead,
  tidyText,
  vietnameseFailure,
  vietnameseFieldState,
  vietnameseNotSavedNote,
  vietnameseReadFailedLog,
  vietnameseUnavailableNote,
  type StoredVietnamese,
  type StoredVietnameseRow,
  type VietnameseChange,
  type VietnameseFormPost,
  type VietnameseTextKind,
} from "@/lib/catalog/vietnameseText";
import * as customerText from "@/lib/custom-orders/customer-text";
import { LIBRARY_VERSES } from "@/lib/custom-orders/verses";
import { SHOP_PATH, VERSES_PATH, categoryPath, designPath, divisionPath } from "@/lib/shop-paths";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

/** A stored row: Vietnamese text with the English each field was written for. */
function storedFor(
  name: string | null,
  nameFor: string | null,
  description: string | null = null,
  descriptionFor: string | null = null
): StoredVietnamese {
  return { name, nameFor, description, descriptionFor };
}

/** An admin form as posted: drawn with the fields, each field with what it was drawn with. */
function posted(
  name: { value?: string; was?: string; stale?: boolean; keep?: boolean } | null,
  description: { value?: string; was?: string; stale?: boolean; keep?: boolean } | null = { value: "", was: "" },
  loaded = true
): VietnameseFormPost {
  const field = (f: { value?: string; was?: string; stale?: boolean; keep?: boolean } | null) => ({
    posted: f ? f.value : undefined,
    was: f?.was ?? "",
    stale: f?.stale ?? false,
    keep: f?.keep ?? false,
  });
  return { loaded, name: field(name), description: field(description) };
}

// ---------------------------------------------------------------- choosing the text

test("localized: Vietnamese only on a Vietnamese page, and only when there is some", () => {
  assert.equal(localized("Personal", "Cá nhân", "en"), "Personal");
  assert.equal(localized("Personal", "Cá nhân", "vi"), "Cá nhân");
  assert.equal(localized("Personal", "", "vi"), "Personal");
  assert.equal(localized("Personal", "   ", "vi"), "Personal");
  assert.equal(localized("Personal", null, "vi"), "Personal");
  assert.equal(localized("Personal", undefined, "vi"), "Personal");
  assert.equal(localized(null, null, "vi"), null);
  assert.equal(localized(null, "Chỉ có tiếng Việt", "vi"), "Chỉ có tiếng Việt");
});

test("order of preference: stored text while still current, then the reviewed list, then English", () => {
  const reference = CATEGORY_REFERENCE.get("personal-wedding-engagement");
  assert.ok(reference);
  const english = { name: "Wedding & Engagement", description: "Couple photos, names, wedding date, verse." };
  // English page: always English, whatever is stored.
  assert.deepEqual(localizedText("en", english, storedFor("X", english.name, "Y", english.description), reference), english);
  // Nothing stored: the reviewed wording.
  assert.deepEqual(localizedText("vi", english, null, reference), {
    name: "Cưới hỏi & Đính hôn",
    description: "Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ.",
  });
  // Stored text wins while it was written for the English the row has now, field by field.
  assert.deepEqual(localizedText("vi", english, storedFor("Đám cưới", "Wedding & Engagement"), reference), {
    name: "Đám cưới",
    description: "Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ.",
  });
  // The founder renamed it in English and nothing is stored: the reviewed Vietnamese name no
  // longer fits, so English shows.
  assert.deepEqual(
    localizedText("vi", { name: "Weddings", description: english.description }, null, reference),
    { name: "Weddings", description: "Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ." }
  );
  // No reference and nothing stored: English.
  assert.deepEqual(localizedText("vi", { name: "New One", description: null }, null, null), {
    name: "New One",
    description: null,
  });
  assert.equal(localizedName("vi", "Living", null, CATEGORY_REFERENCE.get("living")), "Không gian");
  assert.equal(localizedName("en", "Living", storedFor("X", "Living"), CATEGORY_REFERENCE.get("living")), "Living");
  assert.equal(referenceVietnamese("  Personal ", { english: "Personal", vietnamese: "Cá nhân" }), "Cá nhân");
  assert.equal(referenceVietnamese("", { english: "", vietnamese: "x" }), null);
  assert.equal(referenceVietnamese(null, { english: "Personal", vietnamese: "Cá nhân" }), null);
});

test("L2-M2: stored Vietnamese text does not outlive a change of the English it was written for", () => {
  const reference = CATEGORY_REFERENCE.get("living-wall-art");
  // "Wall Art" was given a Vietnamese name; then the English name changed.
  const stored = storedFor("Tranh treo tường", "Wall Art", "Kích thước và chủ đề.", "Dimensions, theme.");
  assert.equal(localizedName("vi", "Wall Art", stored, reference), "Tranh treo tường");
  assert.equal(localizedName("vi", "Wall Sculptures", stored, reference), "Wall Sculptures", "English, not the old Vietnamese");
  assert.equal(currentStored(stored, "name", "Wall Sculptures"), null);
  assert.equal(storedIsStale(stored, "name", "Wall Sculptures"), true);
  assert.equal(storedIsStale(stored, "name", "Wall Art"), false);
  assert.equal(hasVietnameseName("Wall Sculptures", stored, reference), false);
  assert.equal(hasVietnameseName("Wall Art", null, reference), true);
  assert.equal(hasVietnameseName("Lamps", null, null), false);
  // Each field stands alone: the description is still current.
  assert.deepEqual(
    localizedText("vi", { name: "Wall Sculptures", description: "Dimensions, theme." }, stored, reference),
    { name: "Wall Sculptures", description: "Kích thước và chủ đề." }
  );
  // A stale stored text falls back as if nothing were stored: the reviewed wording applies
  // again when the English is put back to what that list has.
  const custom = storedFor("Tên riêng", "My Own Name");
  assert.equal(localizedName("vi", "Wall Art", custom, reference), "Tranh treo tường");
  // White space and the form of the marks do not make a text "changed".
  assert.equal(currentStored(storedFor("Đèn", " Table  Lamps "), "name", "Table Lamps"), "Đèn");
  // Text stored without a record of its English is never shown (it cannot be checked).
  assert.equal(localizedName("vi", "Lamps", storedFor("Đèn", null), null), "Lamps");
  // A Vietnamese description for a row with no English description is kept while there is still none.
  assert.equal(currentStored(storedFor(null, null, "Mô tả", ""), "description", null), "Mô tả");
  assert.equal(currentStored(storedFor(null, null, "Mô tả", ""), "description", "Now there is one"), null);
  // Stored in one fixed form: a letter typed as base + combining marks equals the precomposed one.
  const decomposed = "Tiếng Việt";
  assert.equal(tidyText(decomposed), "Tiếng Việt");
  assert.equal([...tidyText(decomposed)].length, 10);
  // What is written keeps each text with its English, and clears both together.
  assert.deepEqual(changeColumns({ name: { text: "Đèn", english: "Lamps" } }), { name: "Đèn", nameFor: "Lamps" });
  assert.deepEqual(changeColumns({ name: { text: null, english: "Lamps" } }), { name: null, nameFor: null });
  assert.deepEqual(changeColumns({ description: { text: "Mô tả", english: null } }), { description: "Mô tả", descriptionFor: "" });
  assert.deepEqual(changeColumns({}), {});
});

test("the reviewed list covers every collection and reference category, in real Vietnamese", () => {
  for (const division of DIVISIONS) {
    const root = CATEGORY_REFERENCE.get(division.slug);
    assert.ok(root, division.slug);
    assert.equal(root.name.english, division.name);
    assert.equal(root.description?.english, division.tagline);
    for (const sub of division.subcategories) {
      const entry = CATEGORY_REFERENCE.get(`${division.slug}-${sub.slug}`);
      assert.ok(entry, `${division.slug}-${sub.slug}`);
      assert.equal(entry.name.english, sub.name);
      assert.equal(entry.description?.english, sub.inputs);
    }
  }
  const count = DIVISIONS.reduce((sum, division) => sum + 1 + division.subcategories.length, 0);
  assert.equal(CATEGORY_REFERENCE.size, count);
  for (const map of [CATEGORY_REFERENCE, PRODUCT_REFERENCE, DESIGN_REFERENCE]) {
    for (const [key, entry] of map) {
      for (const pair of [entry.name, entry.description]) {
        if (!pair) continue;
        assert.ok(pair.vietnamese.trim().length > 0, key);
        assert.notEqual(pair.vietnamese, pair.english, key);
        assert.equal(pair.vietnamese, pair.vietnamese.normalize("NFC"), `${key}: tone marks must be precomposed`);
        // A Vietnamese sentence carries at least one letter English does not have.
        assert.match(pair.vietnamese, /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i, `${key}: ${pair.vietnamese}`);
      }
    }
  }
  // The names the founder was shown.
  assert.equal(CATEGORY_REFERENCE.get("personal")?.name.vietnamese, "Cá nhân");
  assert.equal(CATEGORY_REFERENCE.get("business")?.name.vietnamese, "Doanh nghiệp");
  assert.equal(CATEGORY_REFERENCE.get("living")?.name.vietnamese, "Không gian");
  assert.equal(CATEGORY_REFERENCE.get("personal-parents-family")?.name.vietnamese, "Cha mẹ & Gia đình");
  assert.equal(CATEGORY_REFERENCE.get("living-faith-blessings")?.name.vietnamese, "Tín ngưỡng & Phước lành");
  // The seeded products and designs are the ones the seed installs, word for word.
  const seed = read("scripts/seed-keepsakes.ts");
  for (const [, entry] of [...PRODUCT_REFERENCE, ...DESIGN_REFERENCE]) {
    assert.ok(seed.includes(JSON.stringify(entry.name.english)), entry.name.english);
  }
});

test("the category tree in Vietnamese: reviewed names by default, stored text first, English when renamed", () => {
  const tree = seedCategoryTree();
  assert.equal(localizeCategoryTree(tree, "en", new Map()), tree, "English is the tree as it is");
  const viTree = localizeCategoryTree(tree, "vi", new Map());
  assert.deepEqual(viTree.divisions.map((d) => d.name), ["Cá nhân", "Doanh nghiệp", "Không gian"]);
  assert.equal(viTree.divisions[0].description, "Cưới hỏi, tình yêu, gia đình, những cột mốc và tưởng nhớ.");
  assert.equal(viTree.divisions[0].subcategories[0].name, "Cưới hỏi & Đính hôn");
  // Addresses and ids never change with the language.
  assert.deepEqual(viTree.divisions.map((d) => d.slug), tree.divisions.map((d) => d.slug));
  assert.deepEqual(treeCategoryIds(viTree), treeCategoryIds(tree));
  assert.equal(treeCategoryIds(tree).length, CATEGORY_REFERENCE.size);

  const rows = [
    { id: "d1", slug: "personal", name: "Personal", description: null, active: true, sortOrder: 0, parentSlug: null },
    { id: "c1", slug: "personal-anniversary", name: "Anniversaries", description: "", active: true, sortOrder: 0, parentSlug: "personal" },
    { id: "c2", slug: "personal-graduation", name: "Graduation", description: null, active: true, sortOrder: 1, parentSlug: "personal" },
    { id: "c3", slug: "personal-our-own", name: "Our Own", description: "Anything", active: true, sortOrder: 2, parentSlug: "personal" },
  ];
  const stored = new Map<string, StoredVietnamese>([["c3", storedFor("Của riêng mình", "Our Own")]]);
  const [personal] = localizeCategoryTree(buildCategoryTree(rows), "vi", stored).divisions;
  assert.equal(personal.name, "Cá nhân");
  // Renamed in English: no reviewed name; an emptied description stays empty.
  assert.deepEqual(
    personal.subcategories.map((s) => [s.slug, s.name, s.description]),
    [
      ["anniversary", "Anniversaries", null],
      ["graduation", "Tốt nghiệp", "Ảnh tân khoa, trường, bằng cấp, năm tốt nghiệp."],
      ["our-own", "Của riêng mình", "Anything"],
    ]
  );
});

// ---------------------------------------------------------------- reading, tolerantly

test("the shop's read fails soft: a missing table is held for a minute, any other failure is not", async () => {
  const state = newVietnameseReadState();
  const lines: string[] = [];
  let calls = 0;
  let time = 1_000;
  const tableMissing = async (): Promise<never> => {
    calls += 1;
    throw Object.assign(new Error('relation "CatalogTextVi" does not exist'), { code: "P2021" });
  };
  const first = await readVietnameseText("CATEGORY", ["a", "b"], tableMissing, state, (l) => lines.push(l), () => time);
  assert.equal(first.size, 0);
  assert.deepEqual(lines, [VIETNAMESE_TABLE_MISSING_LOG]);
  // Within the minute it is not tried again and nothing more is logged.
  time += VIETNAMESE_READ_HOLD_MS - 1;
  await readVietnameseText("DESIGN", ["a"], tableMissing, state, (l) => lines.push(l), () => time);
  assert.equal(calls, 1);
  assert.equal(lines.length, 1);
  // After it, the read works again.
  time += 2;
  const seen: [VietnameseTextKind, readonly string[]][] = [];
  const found = await readVietnameseText(
    "PRODUCT",
    ["p1", "p1", null, undefined, "", "p2", "p3"],
    async (kind, ids) => {
      seen.push([kind, ids]);
      return [
        { rowId: "p1", name: "  Mặt bàn  resin ", nameFor: "Resin Tabletop", description: null, descriptionFor: null },
        { rowId: "p2", name: " ", nameFor: "x", description: "", descriptionFor: "y" },
        { rowId: "p3", name: null, nameFor: null, description: "Chỉ có mô tả", descriptionFor: "" },
      ];
    },
    state,
    (l) => lines.push(l),
    () => time
  );
  assert.deepEqual(seen, [["PRODUCT", ["p1", "p2", "p3"]]]);
  assert.deepEqual([...found], [
    ["p1", { name: "Mặt bàn resin", nameFor: "Resin Tabletop", description: null, descriptionFor: null }],
    ["p3", { name: null, nameFor: null, description: "Chỉ có mô tả", descriptionFor: "" }],
  ]);
  // Nothing asked for: no read at all.
  let asked = false;
  await readVietnameseText("CATEGORY", [], async () => ((asked = true), []), newVietnameseReadState(), () => {});
  assert.equal(asked, false);

  // L2-M1 / L2-L3: a failure that is NOT a missing table (a timeout, no permission) empties
  // this one read only. It is logged with its code and the next read is tried at once.
  const other = newVietnameseReadState();
  const otherLines: string[] = [];
  let otherCalls = 0;
  const timeout = async (): Promise<never> => {
    otherCalls += 1;
    throw Object.assign(new Error("Timed out fetching a connection: postgresql://user:secret@host/db"), { code: "P2024" });
  };
  assert.equal((await readVietnameseText("DESIGN", ["a"], timeout, other, (l) => otherLines.push(l), () => 5)).size, 0);
  assert.equal(other.skipUntil, 0, "not held");
  assert.equal((await readVietnameseText("DESIGN", ["a"], timeout, other, (l) => otherLines.push(l), () => 6)).size, 0);
  assert.equal(otherCalls, 2, "tried again straight away");
  assert.deepEqual(otherLines, [vietnameseReadFailedLog("P2024"), vietnameseReadFailedLog("P2024")]);
  for (const line of otherLines) assert.equal(/secret|postgresql|Timed out/.test(line), false, "only the code is logged");
  // What counts as "the table is not there".
  assert.deepEqual(vietnameseFailure({ code: "P2021" }), { code: "P2021", missing: true });
  assert.deepEqual(vietnameseFailure({ code: "P2022" }), { code: "P2022", missing: true });
  assert.deepEqual(vietnameseFailure({ code: "P1001" }), { code: "P1001", missing: false });
  assert.deepEqual(vietnameseFailure(new Error("boom")), { code: "unknown", missing: false });
  assert.deepEqual(vietnameseFailure({ code: "drop table; --" }), { code: "unknown", missing: false });
  // A database client generated before the model existed: the delegate is undefined.
  assert.equal(vietnameseFailure(new TypeError("Cannot read properties of undefined (reading 'findMany')")).missing, true);
});

test("L2-M1: admin's read says when it failed, and is never skipped", async () => {
  const rows: StoredVietnameseRow[] = [{ rowId: "d1", name: "Tên", nameFor: "Name", description: null, descriptionFor: null }];
  const ok = await strictVietnameseRead("DESIGN", ["d1", "d2"], async () => rows);
  assert.ok(ok.ok);
  assert.deepEqual([...ok.rows.keys()], ["d1"]);
  const failed = await strictVietnameseRead("DESIGN", ["d1"], async () => {
    throw Object.assign(new Error("x"), { code: "P2024" });
  });
  assert.deepEqual(failed, { ok: false, missing: false, code: "P2024" });
  const missing = await strictVietnameseRead("DESIGN", ["d1"], async () => {
    throw Object.assign(new Error("x"), { code: "P2021" });
  });
  assert.deepEqual(missing, { ok: false, missing: true, code: "P2021" });
  assert.deepEqual(await strictVietnameseRead("DESIGN", [], async () => { throw new Error("not called"); }), { ok: true, rows: new Map() });
  // What the admin page says in place of the fields.
  assert.match(vietnameseUnavailableNote({ missing: true }), /migration 0011/);
  assert.match(vietnameseUnavailableNote({ missing: false }), /Saving this form leaves it exactly as it is/);
  assert.match(vietnameseNotSavedNote({ missing: true, code: "P2021" }), /migration 0011/);
  assert.match(vietnameseNotSavedNote({ missing: false, code: "P2024" }), /error code P2024\). It is unchanged/);
  // The store keeps the two reads apart: admin pages use the strict one only.
  const store = withoutComments(read("src/lib/catalog/vietnameseTextStore.ts"));
  assert.match(store, /export async function loadVietnameseTextForAdmin\(/);
  assert.match(store, /const read = await strictVietnameseRead\(kind, ids, reader\);/);
  for (const page of ["catalog/page.tsx", "catalog/DesignsScreen.tsx", "catalog/categories/page.tsx"]) {
    const source = withoutComments(read(`src/app/adm/admin/(panel)/${page}`));
    assert.match(source, /await loadVietnameseTextForAdmin\(/, page);
    assert.equal(/\bloadVietnameseText\(/.test(source), false, `${page} must not use the shop's tolerant read`);
    // No fields when the read failed: one sentence instead, and no "loaded" mark in the form.
    assert.match(source, /vietnamese\.ok \? \(\s+<>\s+<VietnameseFieldsLoaded \/>/, page);
    assert.match(source, /<VietnameseUnavailable read=\{vietnamese\}/, page);
  }
  // Saving never deletes on its own: a row is removed only when its category is deleted.
  assert.equal(/deleteMany/.test(store.slice(store.indexOf("export async function saveVietnameseChange"), store.indexOf("export async function removeVietnameseText"))), false);
});

test("the storefront's own queries never name the new table; English pages never read it", () => {
  const catalog = withoutComments(read("src/lib/catalog/keepsakeCatalog.ts"));
  assert.equal(/catalogTextVi|CatalogTextVi/.test(catalog), false);
  assert.match(catalog, /return locale === "vi" \? loadVietnameseText\(kind, ids\) : Promise\.resolve\(NO_TEXT\);/);
  for (const reader of ["getCatalogDivision", "listDivisionDesigns", "listFeaturedDesigns", "getCatalogDesign", "getKeepsakePriceTable"]) {
    assert.match(catalog, new RegExp(`export async function ${reader}\\([^)]*locale: Locale = "en"`), reader);
  }
  const loader = withoutComments(read("src/lib/catalog/categoryTreeLoader.ts"));
  assert.match(loader, /if \(locale !== "vi"\) return tree;/);
  const cart = withoutComments(read("src/app/shop/cart/page.tsx"));
  assert.match(cart, /locale === "vi"\s*\? await Promise\.all\(\[\s*loadVietnameseText\("DESIGN"/);
  // The cart, the checkout and the design page read Design and CatalogProduct rows whole. A
  // new column on those tables would break them before the migration; a table of its own cannot.
  const schema = read("prisma/schema.prisma");
  for (const model of ["Category", "Design", "CatalogProduct", "CatalogVariant"]) {
    const body = new RegExp(`^model ${model} \\{\\n([\\s\\S]*?)\\n\\}`, "m").exec(schema);
    assert.ok(body, model);
    assert.equal(/Vi\b|vietnamese/i.test(body[1]), false, `${model} gets no Vietnamese column`);
  }
});

test("migration 0011 adds one table and changes nothing else; the hand-typed names match the schema", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  // 0011 follows 0010. (Batch B added 0012 after it: tests/language-versions-b.test.ts.)
  assert.equal(migrations[migrations.indexOf("0011_vietnamese_text") - 1], "0010_design_templates");
  const sql = read("prisma/migrations/0011_vietnamese_text/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["CatalogTextVi"]);
  assert.equal(/ALTER TABLE|DROP |UPDATE |INSERT |DELETE /i.test(sql), false);
  assert.match(sql, /CREATE UNIQUE INDEX "CatalogTextVi_kind_rowId_key" ON "CatalogTextVi"\("kind", "rowId"\);/);
  // L2-L5: only the three kinds; no unused column.
  assert.match(sql, /CONSTRAINT "CatalogTextVi_kind_check" CHECK \("kind" IN \('CATEGORY', 'DESIGN', 'PRODUCT'\)\)/);
  assert.equal(/subtitle/i.test(sql), false);
  for (const optional of ["name", "nameFor", "description", "descriptionFor"]) {
    assert.match(sql, new RegExp(`"${optional}" TEXT,`), `${optional} is nullable`);
  }
  const sqlColumns = [...sql.matchAll(/^\s{4}"(\w+)" /gm)].map((m) => m[1]);
  const model = /^model CatalogTextVi \{\n([\s\S]*?)\n\}/m.exec(read("prisma/schema.prisma"));
  assert.ok(model);
  const fields = new Map(
    [...model[1].matchAll(/^\s{2}(\w+)\s+(\w+\??)/gm)].map((m) => [m[1], m[2]] as const)
  );
  assert.deepEqual(
    [...fields],
    [["id", "String"], ["kind", "String"], ["rowId", "String"], ["name", "String?"], ["nameFor", "String?"], ["description", "String?"], ["descriptionFor", "String?"], ["updatedAt", "DateTime"]]
  );
  assert.deepEqual(sqlColumns, [...fields.keys()], "schema.prisma and the migration name the same columns, in the same order");
  assert.match(model[1], /@@unique\(\[kind, rowId\]\)/);
  // Every column the stores name by hand exists.
  for (const file of ["src/lib/catalog/vietnameseTextStore.ts", "scripts/vietnamese-fill-db.ts"]) {
    const code = read(file);
    assert.match(code, /catalogTextVi: \{/, file);
    assert.match(code, /kind_rowId: \{ kind, rowId \}/, file);
    const selects = [...code.matchAll(/select: \{ (rowId: true, name: true, nameFor: true, description: true, descriptionFor: true) \}/g)];
    assert.ok(selects.length >= 1, file);
    for (const column of selects) {
      for (const name of column[1].split(", ").map((part) => part.split(":")[0])) assert.ok(fields.has(name), name);
    }
  }
  for (const column of Object.keys(changeColumns({ name: { text: "a", english: "b" }, description: { text: "c", english: "d" } }))) {
    assert.ok(fields.has(column), column);
  }
});

// ---------------------------------------------------------------- admin

test("L2-M1: what a save does to the stored Vietnamese text, field by field", () => {
  const english = { name: "Wall Art", description: "Dimensions." };
  const plan = (form: VietnameseFormPost | undefined) => planVietnameseChange(form, english);
  // No Vietnamese fields in the form (an older page), or a form drawn without them because
  // the stored text could not be read: nothing is touched, whatever else it carries.
  assert.deepEqual(plan(undefined), { ok: true, change: {} });
  assert.deepEqual(plan(posted({ value: "", was: "Tranh" }, { value: "", was: "Mô tả" }, false)), { ok: true, change: {} });
  // A field that is not in the form is left as it is.
  assert.deepEqual(plan(posted(null, null)), { ok: true, change: {} });
  // Unchanged fields are not written: a save made for another reason rewrites nothing.
  assert.deepEqual(plan(posted({ value: "Tranh treo tường", was: "Tranh treo tường" })), { ok: true, change: {} });
  assert.deepEqual(plan(posted({ value: " Tranh  treo tường ", was: "Tranh treo tường" })), { ok: true, change: {} });
  assert.deepEqual(plan(posted({ value: "", was: "" }, { value: "", was: "" })), { ok: true, change: {} });
  // A changed field is stored for the English as it is after this save.
  assert.deepEqual(plan(posted({ value: " Tranh   tường ", was: "" })), {
    ok: true,
    change: { name: { text: "Tranh tường", english: "Wall Art" } },
  });
  // Only an explicit empty field, in a form that showed the stored text, clears it.
  assert.deepEqual(plan(posted({ value: "", was: "Tranh treo tường" })), {
    ok: true,
    change: { name: { text: null, english: "Wall Art" } },
  });
  assert.deepEqual(plan(posted(null, { value: "Kích thước.", was: "" })), {
    ok: true,
    change: { description: { text: "Kích thước.", english: "Dimensions." } },
  });
  // Stale text left alone stays stale; ticking "keep" stores it for the new English.
  assert.deepEqual(plan(posted({ value: "Tranh", was: "Tranh", stale: true })), { ok: true, change: {} });
  assert.deepEqual(plan(posted({ value: "Tranh", was: "Tranh", stale: true, keep: true })), {
    ok: true,
    change: { name: { text: "Tranh", english: "Wall Art" } },
  });
  assert.deepEqual(plan(posted({ value: "Tranh", was: "Tranh", keep: true })), { ok: true, change: {} }, "keep means nothing unless stale");
  // Bounds, counted in letters (a letter with its marks is one), checked before any write.
  assert.deepEqual(plan(posted({ value: "ă".repeat(141), was: "" })), {
    ok: false,
    message: "Keep the Vietnamese name to 140 characters.",
  });
  assert.equal(plan(posted({ value: "ă".repeat(140), was: "" })).ok, true);
  assert.equal(plan(posted(null, { value: "x".repeat(1001), was: "" })).ok, false);
  assert.deepEqual(planVietnameseChange(posted({ value: "abcdef", was: "" }), english, { nameMax: 5, nameLabel: "title" }), {
    ok: false,
    message: "Keep the Vietnamese title to 5 characters.",
  });

  // The form reader: "loaded" only when the page put the mark in; a missing field is absent.
  const form = new Map<string, unknown>([
    ["viLoaded", "1"],
    ["nameVi", "Đèn"],
    ["nameViWas", ""],
    ["descriptionVi", "Cũ"],
    ["descriptionViWas", "Cũ"],
    ["descriptionViStale", "1"],
    ["descriptionViKeep", "on"],
  ]);
  assert.deepEqual(readVietnameseForm((name) => form.get(name)), {
    loaded: true,
    name: { posted: "Đèn", was: "", stale: false, keep: false },
    description: { posted: "Cũ", was: "Cũ", stale: true, keep: true },
  });
  const bare = readVietnameseForm(() => null);
  assert.equal(bare.loaded, false);
  assert.equal(bare.name.posted, undefined);
  assert.deepEqual(planVietnameseChange(bare, english), { ok: true, change: {} });
});

test("admin fields hold only what is stored; the built-in wording is a hint, never a value", () => {
  const reference = CATEGORY_REFERENCE.get("living-feng-shui");
  // Nothing stored: empty field, and the wording the shop shows is named beside it.
  assert.deepEqual(vietnameseFieldState("name", "Feng Shui", null, reference), { value: "", stale: false, builtIn: "Phong thủy" });
  // Stored and current.
  assert.deepEqual(vietnameseFieldState("name", "Feng Shui", storedFor("Phong thuỷ học", "Feng Shui"), reference), {
    value: "Phong thuỷ học",
    stale: false,
    builtIn: "Phong thủy",
  });
  // The English changed: the old Vietnamese is offered for editing, marked stale.
  assert.deepEqual(vietnameseFieldState("name", "Luck & Flow", storedFor("Phong thủy", "Feng Shui"), reference), {
    value: "Phong thủy",
    stale: true,
    builtIn: null,
  });
  assert.deepEqual(vietnameseFieldState("description", null, null, null), { value: "", stale: false, builtIn: null });
  const fields = read("src/components/admin/VietnameseFields.tsx");
  assert.match(fields, /defaultValue: state\.value,/);
  assert.equal(/defaultValue[^\n]*builtIn/.test(fields), false);
  assert.match(fields, /name=\{`\$\{name\}Was`\} value=\{state\.value\}/);
  assert.match(fields, /name=\{`\$\{name\}Stale`\} value="1"/);
  assert.match(fields, /name=\{`\$\{name\}Keep`\}/);
  assert.match(fields, /name=\{VIETNAMESE_FORM_FIELDS\.loaded\} value="1"/);
  // The hints say what really happens (L2-L1).
  assert.match(fields, /Empty\. The Vietnamese pages show the built-in wording:/);
  assert.match(fields, /Empty\. The Vietnamese pages show the English text\./);
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function categoryStore(options: { saveFails?: string; withoutVietnamese?: boolean; removeFails?: boolean } = {}) {
  const rows: CategoryRecord[] = [
    { id: uuid(1), slug: "living", name: "Living", description: null, active: true, sortOrder: 0, version: 0, parentId: null, parentSlug: null },
    { id: uuid(2), slug: "living-wall-art", name: "Wall Art", description: null, active: true, sortOrder: 0, version: 0, parentId: uuid(1), parentSlug: "living" },
  ];
  const saved: [string, VietnameseChange][] = [];
  const removed: string[] = [];
  const events: string[] = [];
  const store: CategoryAdminStore = {
    findById: async (id) => rows.find((r) => r.id === id) ?? null,
    findBySlug: async (slug) => rows.find((r) => r.slug === slug) ?? null,
    listChildren: async (parentId) => rows.filter((r) => r.parentId === parentId),
    findRedirect: async () => null,
    countDesigns: async () => 0,
    countRequests: async () => 0,
    create: async (data) => {
      const record: CategoryRecord = { id: uuid(rows.length + 1), version: 0, parentSlug: "living", ...data };
      rows.push(record);
      events.push("create");
      return record;
    },
    update: async (id, version, data) => {
      const found = rows.find((r) => r.id === id);
      if (!found || found.version !== version) return false;
      Object.assign(found, data);
      found.version += 1;
      events.push("update");
      return true;
    },
    setOrder: async () => {},
    changeSlug: async () => "changed",
    moveDesigns: async () => [],
    remove: async (id) => {
      const at = rows.findIndex((r) => r.id === id);
      if (at === -1) return false;
      rows.splice(at, 1);
      events.push("remove");
      return true;
    },
    log: async () => {},
    ...(options.withoutVietnamese
      ? {}
      : {
          saveVietnamese: async (id: string, change: VietnameseChange) => {
            events.push("vietnamese");
            if (options.saveFails) throw Object.assign(new Error("database said no"), { code: options.saveFails });
            saved.push([id, change]);
          },
          removeVietnamese: async (id: string) => {
            events.push("remove-vietnamese");
            if (options.removeFails) return false;
            removed.push(id);
            return true;
          },
        }),
  };
  const deps: CategoryAdminDeps = { store, adminUserId: null };
  return { deps, rows, saved, removed, events };
}

test("category admin: Vietnamese text is stored after the version-checked save, never by a stale tab", async () => {
  const { deps, rows, saved, events } = categoryStore();
  const base = { id: uuid(2), version: "0", name: "Wall Art", description: "", active: true };
  const ok = await updateSubcategory(deps, { ...base, vietnamese: posted({ value: " Tranh treo tường ", was: "" }) });
  assert.deepEqual(ok, { ok: true, message: "Wall Art saved." });
  assert.deepEqual(saved, [[uuid(2), { name: { text: "Tranh treo tường", english: "Wall Art" } }]]);
  assert.deepEqual(events, ["update", "vietnamese"], "the category is saved first");
  // The same form sent again from an old tab (version 0): refused, and nothing Vietnamese is written.
  const stale = await updateSubcategory(deps, { ...base, vietnamese: posted({ value: "Khác", was: "" }) });
  assert.equal(stale.ok, false);
  assert.equal(saved.length, 1);
  assert.equal(rows[1].version, 1);
  // Too long: refused before anything is written.
  const long = await updateSubcategory(deps, { ...base, version: "1", vietnamese: posted({ value: "x".repeat(CATEGORY_NAME_MAX + 1), was: "" }) });
  assert.deepEqual(long, { ok: false, message: `Keep the Vietnamese name to ${CATEGORY_NAME_MAX} characters.` });
  assert.equal(rows[1].version, 1, "the English text was not saved either");
  // L2-M1: a form without the fields (an older page), a form drawn after a failed read, and a
  // form whose fields were not touched all leave the stored Vietnamese text alone.
  assert.equal((await updateSubcategory(deps, { ...base, version: "1" })).ok, true);
  assert.equal((await updateSubcategory(deps, { ...base, version: "2", vietnamese: posted({ value: "", was: "" }, { value: "", was: "" }, false) })).ok, true);
  assert.equal((await updateSubcategory(deps, { ...base, version: "3", vietnamese: posted({ value: "Tranh treo tường", was: "Tranh treo tường" }) })).ok, true);
  assert.equal(saved.length, 1, "three saves, no Vietnamese write");
  // L2-M2: the English name changes and the Vietnamese field is left as it was. Nothing is
  // written, so the stored text stays tied to "Wall Art" and stops being shown.
  assert.equal((await updateSubcategory(deps, { ...base, version: "4", name: "Wall Sculptures", vietnamese: posted({ value: "Tranh treo tường", was: "Tranh treo tường" }) })).ok, true);
  assert.equal(saved.length, 1);
  assert.equal(localizedName("vi", rows[1].name, storedFor("Tranh treo tường", "Wall Art"), CATEGORY_REFERENCE.get("living-wall-art")), "Wall Sculptures");
  // The founder then keeps it for the new name, or types a new one: stored for the new English.
  assert.equal((await updateSubcategory(deps, { ...base, version: "5", name: "Wall Sculptures", vietnamese: posted({ value: "Tranh treo tường", was: "Tranh treo tường", stale: true, keep: true }) })).ok, true);
  assert.deepEqual(saved[1], [uuid(2), { name: { text: "Tranh treo tường", english: "Wall Sculptures" } }]);
  // An emptied field, in a form that showed the stored text: cleared.
  assert.equal((await updateSubcategory(deps, { ...base, version: "6", name: "Wall Sculptures", vietnamese: posted({ value: "", was: "Tranh treo tường" }) })).ok, true);
  assert.deepEqual(saved[2], [uuid(2), { name: { text: null, english: "Wall Sculptures" } }]);
  // Divisions and new categories take the same fields; a description is stored for the
  // English description of the same save.
  assert.equal(
    (await updateDivision(deps, { id: uuid(1), version: "0", name: "Living", description: "Art for rooms.", active: true, vietnamese: posted({ value: "Không gian", was: "" }, { value: "Tranh cho căn phòng.", was: "" }) })).ok,
    true
  );
  assert.deepEqual(saved[3], [uuid(1), { name: { text: "Không gian", english: "Living" }, description: { text: "Tranh cho căn phòng.", english: "Art for rooms." } }]);
  const created = await createSubcategory(deps, { division: "living", name: "Lamps", description: "", address: "", active: true, position: "end", vietnamese: posted({ value: "Đèn", was: "" }) });
  assert.equal(created.ok, true);
  assert.deepEqual(saved[4], [rows[2].id, { name: { text: "Đèn", english: "Lamps" } }]);
});

test("category admin: a Vietnamese text that cannot be stored is said plainly, and the English change is kept", async () => {
  const base = { id: uuid(2), version: "0", name: "Wall Pieces", description: "", active: true };
  const missing = categoryStore({ saveFails: "P2021" });
  const result = await updateSubcategory(missing.deps, { ...base, vietnamese: posted({ value: "Tranh", was: "" }) });
  assert.equal(result.ok, false);
  assert.match(result.message, /^Wall Pieces was saved, but its Vietnamese text was not\. .*migration 0011/);
  assert.equal(missing.rows[1].name, "Wall Pieces");
  // Another kind of failure is not called a missing migration (L2-L3).
  const other = categoryStore({ saveFails: "P2024" });
  const failed = await updateSubcategory(other.deps, { ...base, vietnamese: posted({ value: "Tranh", was: "" }) });
  assert.match(failed.message, /error code P2024/);
  assert.equal(/migration/.test(failed.message), false);
  assert.equal(/database said no/.test(failed.message), false, "nothing from the database's message");
  // L2-L2: before the migration, a save where nothing Vietnamese was typed shows no error at all.
  const quiet = categoryStore({ saveFails: "P2021" });
  assert.deepEqual(await updateSubcategory(quiet.deps, { ...base }), { ok: true, message: "Wall Pieces saved." });
  assert.deepEqual(quiet.events, ["update"]);
  // A store that does not keep Vietnamese text at all (an older fake) is simply English only.
  const plain = categoryStore({ withoutVietnamese: true });
  assert.equal((await updateSubcategory(plain.deps, { ...base, vietnamese: posted({ value: "Tranh", was: "" }) })).ok, true);
});

test("L2-L5: deleting a category removes its Vietnamese text, and says so if it could not", async () => {
  const { deps, removed, events } = categoryStore();
  assert.deepEqual(await deleteSubcategory(deps, { id: uuid(2), version: "0", confirmed: true }), { ok: true, message: "Wall Art deleted." });
  assert.deepEqual(removed, [uuid(2)]);
  assert.deepEqual(events, ["remove", "remove-vietnamese"], "only after the category itself is gone");
  // Refused deletes remove nothing.
  const kept = categoryStore();
  assert.equal((await deleteSubcategory(kept.deps, { id: uuid(2), version: "0", confirmed: false })).ok, false);
  assert.deepEqual(kept.removed, []);
  // The clean-up failing does not hide or undo the delete; it is reported.
  const failing = categoryStore({ removeFails: true });
  const result = await deleteSubcategory(failing.deps, { id: uuid(2), version: "0", confirmed: true });
  assert.equal(result.ok, false);
  assert.match(result.message, /^Wall Art was deleted, but its stored Vietnamese text could not be removed\./);
  assert.equal(failing.rows.length, 1);
  const store = withoutComments(read("src/lib/catalog/vietnameseTextStore.ts"));
  assert.match(store, /if \(failure\.missing\) return true;/);
  assert.match(store, /could not be removed \(error code \$\{failure\.code\}\)/);
  assert.match(read("src/lib/catalog/categoryAdminStore.ts"), /removeVietnamese\(id\) \{\s+return removeVietnameseText\("CATEGORY", id\);/);
});

test("admin screens: Vietnamese fields beside the English ones, saved through the existing actions", () => {
  const categories = read("src/app/adm/admin/(panel)/catalog/categories/page.tsx");
  assert.equal((categories.match(/<VietnameseFieldsLoaded \/>/g) ?? []).length, 3, "add form, collection form, category form");
  assert.equal((categories.match(/<VietnameseField\b/g) ?? []).length, 6);
  assert.match(categories, /label="Vietnamese name \(optional\)"/);
  const action = read("src/app/actions/category-admin.ts");
  assert.equal((action.match(/vietnamese: readVietnameseForm\(\(name\) => formData\.get\(name\)\),/g) ?? []).length, 3);
  assert.equal((action.match(/await requireAdmin\(\);/g) ?? []).length >= 9, true);

  const designs = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(designs, /label="Vietnamese title \(optional\)"/);
  assert.match(designs, /label="Vietnamese description \(optional\)"/);
  const products = read("src/app/adm/admin/(panel)/catalog/page.tsx");
  assert.equal((products.match(/<VietnameseField\b/g) ?? []).length, 2);
  const keepsake = withoutComments(read("src/app/actions/keepsake-admin.ts"));
  // Checked before anything is written; stored after, on its own, with a plain message.
  const product = keepsake.slice(keepsake.indexOf("export async function updateProductSettingsFormAction"), keepsake.indexOf("export async function updateVariantFormAction"));
  assert.ok(product.indexOf("planVietnameseChange(") < product.indexOf("prisma.catalogProduct.update("));
  assert.ok(product.indexOf("prisma.catalogProduct.update(") < product.indexOf('saveVietnameseChange("PRODUCT"'));
  assert.match(product, /name: product\.name,\s+description: product\.description,/, "stored for the product's own English");
  const design = keepsake.slice(keepsake.indexOf("export async function saveCatalogDesignFormAction"), keepsake.indexOf("export async function updateOrderFulfillmentFormAction"));
  assert.ok(design.indexOf("planVietnameseChange(") < design.indexOf("saveCatalogDesign({"));
  assert.ok(design.indexOf("if (!result.ok) finish(") < design.indexOf('saveVietnameseChange("DESIGN", result.designId'));
  for (const body of [product, design]) {
    assert.match(body, /await requireAdmin\(\);/);
    assert.match(body, /readVietnameseForm\(\(name\) => formData\.get\(name\)\)/);
    assert.match(body, /vietnameseNotSavedNote\(failure\)/);
  }
  // Admin itself stays English: none of these screens reads the dictionaries.
  for (const source of [categories, designs, products]) assert.equal(/@\/i18n\/(server|LocaleProvider)/.test(source), false);
});

// ---------------------------------------------------------------- filling from the reviewed list

test("fill plan: only empty fields, only while the English still matches, never a replacement", () => {
  const reference = CATEGORY_REFERENCE.get("living-wall-art") ?? null;
  const english = { name: "Wall Art", description: "Dimensions, theme, colors, frame, layers." };
  const viDescription = "Kích thước, chủ đề, màu sắc, khung, số lớp.";
  const base = { kind: "CATEGORY" as const, label: "x", reference };
  const plan = planVietnameseFill([
    { ...base, rowId: "empty", english, stored: null },
    { ...base, rowId: "has-name", english, stored: storedFor("Tranh của tôi", "Wall Art") },
    { ...base, rowId: "full", english, stored: storedFor("A", "Wall Art", "B", english.description) },
    // Stored text written for an older English name is stale, and still never replaced.
    { ...base, rowId: "stale-name", english, stored: storedFor("Tên cũ", "Old Name", "B", english.description) },
    { ...base, rowId: "renamed", english: { ...english, name: "Wall Pieces" }, stored: null },
    { ...base, rowId: "all-changed", english: { name: "Other", description: "Other" }, stored: null },
    { ...base, rowId: "no-reference", english, stored: null, reference: null },
  ]);
  assert.deepEqual(
    plan.map((write) => [write.rowId, write.filled, write.change]),
    [
      ["empty", ["name", "description"], { name: { text: "Tranh treo tường", english: "Wall Art" }, description: { text: viDescription, english: english.description } }],
      // Only the empty field is written; the stored name is not in the change at all.
      ["has-name", ["description"], { description: { text: viDescription, english: english.description } }],
      ["renamed", ["description"], { description: { text: viDescription, english: english.description } }],
    ]
  );
});

function fillDb() {
  const text = new Map<string, StoredVietnamese>();
  const key = (kind: string, id: string) => `${kind}:${id}`;
  let saves = 0;
  const db: VietnameseFillDb = {
    categories: async () => [
      { id: "c-living", slug: "living", name: "Living", description: null },
      { id: "c-wall", slug: "living-wall-art", name: "Wall Art", description: "" },
      { id: "c-own", slug: "living-our-own", name: "Our Own", description: null },
    ],
    designs: async (slugs) => {
      assert.deepEqual([...slugs], [...DESIGN_REFERENCE.keys()]);
      return [{ id: "d-1", slug: "parents-nghia-me-cong-cha", title: "Nghĩa Mẹ · Công Cha — Parents Tribute", description: "Changed by the founder." }];
    },
    products: async () => [{ id: "p-1", slug: "resin-tabletop", name: "Tabletop", description: "Custom dimensions by quotation." }],
    stored: async (kind, ids) =>
      ids.flatMap((id) => {
        const found = text.get(key(kind, id));
        return found ? [{ rowId: id, ...found }] : [];
      }),
    // As the real stores do: only the named columns are written.
    save: async (kind, rowId, change) => {
      saves += 1;
      const before = text.get(key(kind, rowId)) ?? storedFor(null, null);
      text.set(key(kind, rowId), { ...before, ...changeColumns(change) });
    },
  };
  return { db, text, saves: () => saves };
}

test("fill script: a dry run writes nothing, --apply stores the list, a second run finds nothing to do", async () => {
  const { db, text, saves } = fillDb();
  text.set("CATEGORY:c-wall", storedFor("Tranh của tôi", "Wall Art"));
  const plan = await planCatalogVietnameseFill(db);
  assert.deepEqual(
    plan.map((write) => [write.label, write.filled]),
    [
      // A tagline nobody set shows the built-in English one, so its Vietnamese is filled too.
      ["category living", ["name", "description"]],
      // An emptied description stays empty; a stored name is never replaced.
      ["design parents-nghia-me-cong-cha", ["name"]],
      ["product resin-tabletop", ["name", "description"]],
    ]
  );
  assert.equal(saves(), 0);
  assert.equal((await fillCatalogVietnamese(db, { apply: false })).length, 3);
  assert.equal(saves(), 0, "a dry run writes nothing");
  assert.equal((await fillCatalogVietnamese(db, { apply: true })).length, 3);
  assert.equal(saves(), 3);
  // Each text is stored with the English it was written for (L2-M2).
  assert.deepEqual(text.get("CATEGORY:c-living"), {
    name: "Không gian",
    nameFor: "Living",
    description: "Tranh treo tường, mặt bàn, khay trang trí và nội thất thương mại.",
    descriptionFor: "Wall art, tabletops, decorative trays and commercial interiors.",
  });
  assert.deepEqual(text.get("CATEGORY:c-wall"), storedFor("Tranh của tôi", "Wall Art"), "never overwritten");
  assert.deepEqual(text.get("DESIGN:d-1"), storedFor("Nghĩa Mẹ · Công Cha — Tri ân cha mẹ", "Nghĩa Mẹ · Công Cha — Parents Tribute"));
  assert.deepEqual(await fillCatalogVietnamese(db, { apply: true }), []);
  assert.equal(saves(), 3);
  // So a later rename of "Living" stops the filled name being shown, as for any stored text.
  assert.equal(localizedName("vi", "Home & Living", text.get("CATEGORY:c-living"), CATEGORY_REFERENCE.get("living")), "Home & Living");

  const script = read("scripts/fill-vietnamese-text.ts");
  assert.match(script, /const apply = process\.argv\.includes\("--apply"\);/);
  assert.match(script, /if \(process\.env\.VERCEL\) \{/);
  assert.equal(/console\.(log|error)\([^)]*(DATABASE_URL\b(?!\))|password)/i.test(script.replace(/describeDatabase\(process\.env\.DATABASE_URL\)/, "")), false);
  assert.match(script, /node --env-file=\.env\.local --import \.\/scripts\/test-loader\.mjs scripts\/fill-vietnamese-text\.ts --apply/);
  // A failure names its code, and only a missing table is called a missing migration (L2-L3).
  assert.match(script, /const failure = vietnameseFailure\(error\);/);
  assert.match(script, /failure\.missing\s+\? "The Vietnamese text table is not in this database\. Apply migration 0011 first/);
  // The seed fills the same way and carries on when the table is not there yet.
  const seed = read("scripts/seed-keepsakes.ts");
  assert.match(seed, /try \{\s+const filled = await fillCatalogVietnamese\(vietnameseFillDb\(prisma\), \{ apply: true \}\);/);
  assert.match(seed, /const failure = vietnameseFailure\(error\);/);
});

// ---------------------------------------------------------------- fixed words and sentences

test("sizes and sides: the standard names are translated, any other name is shown as typed", () => {
  assert.deepEqual(
    STANDARD_KEEPSAKE_SIZES.map((size) => localizedSizeName(size.name, "vi")),
    ["Nhỏ", "Vừa", "Lớn", "Rất lớn"]
  );
  for (const size of STANDARD_KEEPSAKE_SIZES) assert.equal(localizedSizeName(size.name, "en"), size.name);
  assert.equal(localizedSizeName("extra-large", "vi"), "Rất lớn");
  assert.equal(localizedSizeName(" One size ", "vi"), "Một cỡ");
  assert.equal(localizedSizeName("Desk 5×7", "vi"), "Desk 5×7");
  assert.equal(sidesLabel("double", "en"), "Double-sided");
  assert.equal(sidesLabel("single", "vi"), "Một mặt");
  assert.equal(sidesLabel("double", "vi"), "Hai mặt");
  // The English words are exactly what the shop showed before (the browser test reads them).
  assert.deepEqual(
    [en.sizes.small, en.sizes.medium, en.sizes.large, en.sizes.extraLarge, en.purchase.doubleSided, en.sizes.doubleSided],
    ["Small", "Medium", "Large", "Extra Large", "Double-Sided", "Double-sided"]
  );
  // Prices are not translated: the page fills them in as they are.
  assert.equal(fill(vi.cart.unit, { option: "Hai mặt", price: "$238.40" }), "Hai mặt · Đơn giá: $238.40");
  assert.equal(fill(vi.purchase.buyAria, { title: "X", price: "$99.00" }), "Mua ngay X với giá $99.00");
});

test("lists have the same number of entries in both languages", () => {
  const lists = (dictionary: typeof en) => [
    dictionary.how.buySteps,
    dictionary.how.customSteps,
    dictionary.how.stages,
    dictionary.custom.singlePoints,
    dictionary.custom.doublePoints,
    dictionary.custom.occasions,
    dictionary.custom.steps,
  ];
  const english = lists(en);
  const vietnamese = lists(vi);
  english.forEach((list, index) => assert.equal(vietnamese[index].length, list.length, `list ${index}`));
  for (const pairs of [vi.how.stages, vi.custom.steps]) for (const pair of pairs) assert.equal(pair.length, 2);
  assert.equal(en.custom.steps.length, 6, "one icon per step on the Custom Design page");
  assert.match(read("src/app/custom/page.tsx"), /const STEP_ICONS = \[Gem, ImageUp, CreditCard, PenTool, ScanEye, PackageCheck\] as const;/);
  // Every verse has its occasion in both languages; the English is the verse list's own.
  for (const verse of LIBRARY_VERSES) {
    assert.equal((en.verse.occasions as Record<string, string>)[verse.id], verse.occasion, verse.id);
    assert.ok((vi.verse.occasions as Record<string, string>)[verse.id]?.trim(), verse.id);
  }
  assert.equal(Object.keys(en.verse.occasions).length, LIBRARY_VERSES.length);
});

test("promises read the same in English as before, and say the same thing in Vietnamese", () => {
  // One English wording of each promise: the dictionary equals customer-text.ts.
  assert.equal(en.design.personalizeButtonsNote, customerText.PERSONALIZE_BUTTONS_NOTE);
  assert.equal(en.design.personalizePriceNote, customerText.PERSONALIZE_PRICE_NOTE);
  // 18 Dec 2026: a made-to-order design page no longer says "being updated". Its quote and
  // approval steps ARE the Custom Design page's (the page reads custom.steps 3 and 5), so
  // each promise still has one English wording, checked on the next two lines.
  assert.equal(en.cartErrors.templateRefused, customerText.BUY_NOW_REFUSED_FOR_TEMPLATE);
  assert.deepEqual(en.custom.steps[2], [customerText.HOW_IT_WORKS_QUOTE_STEP.title, customerText.HOW_IT_WORKS_QUOTE_STEP.description]);
  assert.equal(en.custom.steps[4][1], customerText.HOW_IT_WORKS_REVIEW_STEP);
  // "Exactly as shown", "before production", "until you approve": each Vietnamese sentence
  // carries the same limit as its English.
  assert.match(en.purchase.note, /exactly as shown/);
  assert.match(vi.purchase.note, /đúng mẫu như hình/);
  assert.match(vi.purchase.note, /duyệt trước khi sản xuất/);
  assert.match(vi.design.personalizeButtonsNote, /đúng như hình/);
  assert.match(vi.design.personalizeButtonsNote, /giá cố định/);
  assert.match(vi.design.personalizeButtonsNote, /báo giá/);
  assert.match(vi.custom.lead, /không sản xuất gì cho đến khi bạn duyệt/);
  assert.match(vi.custom.steps[4][1], /Chúng tôi không sản xuất gì cho đến khi bạn duyệt\.$/);
  assert.match(vi.custom.steps[4][1], /báo số tiền trước khi/);
  assert.match(vi.custom.steps[2][1], /trước khi bạn trả bất kỳ khoản nào/);
  assert.match(vi.how.customNote, /khi chưa có sự đồng ý của bạn/);
  // 7 Dec 2026: catalog pictures are samples. The note promises approval only where the page
  // offers a path with that step; the made-to-order note promises none.
  assert.match(vi.design.renderNote, /^Mẫu tham khảo\. .*bạn duyệt trước khi chúng tôi làm\.$/);
  assert.match(vi.design.renderNoteMadeToOrder, /^Mẫu tham khảo\. /);
  assert.equal(/duyệt/.test(vi.design.renderNoteMadeToOrder), false);
  // 18 Dec 2026 (founder): one voice everywhere. The customer is "bạn" on transactional
  // pages too, and the formal form is gone from every sentence.
  for (const sentence of [vi.cart.emptyTitle, vi.cart.emptyBody, vi.purchase.note, vi.design.listPriceNote, vi.design.sendDetailsStep[0], vi.design.sendDetailsStep[1]]) {
    assert.match(sentence, /\bbạn\b/i);
  }
  for (const sentence of [vi.design.madeToOrderTitle, vi.design.fromPrice, vi.design.priceOnRequest, vi.design.listPriceNote, vi.design.nextStepsTitle, ...vi.design.sendDetailsStep, vi.design.requestFreeNote, ...Object.values(vi.cart), ...Object.values(vi.cartErrors), ...Object.values(vi.purchase)]) {
    assert.equal(/quý\s+khách|quý\s+vị/i.test(sentence), false, sentence);
  }
});

// ---------------------------------------------------------------- the cart's answers

test("cart refusals: every sentence Buy Now can answer has a Vietnamese wording", () => {
  const source = withoutComments(read("src/app/actions/cart.ts"));
  const buyNow = source.slice(source.indexOf("export async function addCatalogItemToCartAction"), source.indexOf("export async function addToCartAction"));
  // No refusal leaves the action without going through `say`.
  assert.equal(/error: (?!say\()/.test(buyNow.replace(/error:\n\s+say\(/g, "error: say(")), false);
  const literals = [...buyNow.matchAll(/say\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]);
  assert.equal(literals.length, 6);
  const constants: Record<string, string> = {
    ITEM_NOT_AVAILABLE_TO_ADD_MESSAGE: "This item is not available right now",
    BUY_NOW_REFUSED_FOR_TEMPLATE: customerText.BUY_NOW_REFUSED_FOR_TEMPLATE,
  };
  for (const name of Object.keys(constants)) assert.ok(buyNow.includes(`say(${name})`), name);
  // While online payments are closed (tests/online-payments-switch.test.ts runs it).
  constants.PAYMENTS_CLOSED_PUBLIC_MESSAGE = PAYMENTS_CLOSED_PUBLIC_MESSAGE;
  assert.ok(buyNow.includes("say(PAYMENTS_CLOSED_PUBLIC_MESSAGE)"));
  // A design made from an uploaded image, asked for in a size not switched on for it. The
  // sentence comes from the guard itself, which answers that one sentence or nothing
  // (tests/uploaded-design.test.ts runs it).
  assert.ok(buyNow.includes("if (sizeRefusal) return { success: false, error: say(sizeRefusal) };"));
  constants.SIZE_NOT_OFFERED_MESSAGE = SIZE_NOT_OFFERED_MESSAGE;
  assert.ok(buyNow.includes("if (liveArtistRefusal) {"));
  constants.ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE = ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE;
  assert.ok(source.includes('const ITEM_NOT_AVAILABLE_TO_ADD_MESSAGE = "This item is not available right now";'));
  const sentences = [...literals, ...Object.values(constants)];
  assert.equal(new Set(sentences.map((sentence) => cartErrorKey(sentence))).size, Object.keys(en.cartErrors).length, "each key is used once");
  for (const sentence of sentences) {
    const key = cartErrorKey(sentence);
    assert.ok(key, `"${sentence}" has no dictionary key`);
    assert.equal(cartErrorText(sentence, "en"), sentence, "English is unchanged");
    assert.equal(cartErrorText(sentence, "vi"), vi.cartErrors[key]);
    assert.notEqual(vi.cartErrors[key], sentence);
  }
  // A sentence the cart does not own (a pricing check's message) is never shown in English
  // on a Vietnamese page.
  assert.equal(cartErrorText("Quantity must be at least 1", "en"), "Quantity must be at least 1");
  assert.equal(cartErrorText("Quantity must be at least 1", "vi"), vi.cartErrors.addFailed);
  // The language is the proxy's mark, read where the action runs; never a value in the payload.
  assert.match(buyNow, /const say = await cartSayer\(\);/);
  // Vietnamese only while the shopping pages are released in Vietnamese.
  assert.match(source, /const locale = sectionLocale\("shopping", await actionLocale\(\)\);/);
  const locale = withoutComments(read("src/i18n/actionLocale.ts"));
  assert.match(locale, /marks\.get\(LOCALE_HEADER\) === "vi" \? "vi" : "en"/);
  assert.match(locale, /import \* as requestScope from "next\/headers";/, "a test that replaces next/headers still loads the cart");
  assert.match(locale, /catch \{\s+return "en";/);
  assert.equal(/locale/i.test(read("src/app/actions/cart.ts").match(/AddCatalogItemInputSchema = z[\s\S]*?\}\);/)?.[0] ?? ""), false);
  const panel = read("src/components/catalog/DesignPurchasePanel.tsx");
  assert.match(panel, /setError\(result\.error \?\? p\.addFailed\);/);
  assert.match(panel, /router\.push\(toLocalePath\(CART_PATH\)\);/);
});

// ---------------------------------------------------------------- pages and search engines

test("a translated page names its twin: canonical in its own language, hreflang for both", () => {
  assert.deepEqual(pageAlternates("en", "/personal"), {
    canonical: "/personal",
    languages: { en: "/personal", vi: "/vi/personal", "x-default": "/personal" },
  });
  assert.deepEqual(pageAlternates("vi", "/design/a-b"), {
    canonical: "/vi/design/a-b",
    languages: { en: "/design/a-b", vi: "/vi/design/a-b", "x-default": "/design/a-b" },
  });
  const pages: Record<string, RegExp> = {
    // The shop's addresses are named in src/lib/shop-paths.ts (moved under /shop, 19 Dec 2026).
    "src/app/shop/page.tsx": /alternates: sectionAlternates\("shopping", requestLocale, SHOP_PATH\)/,
    "src/app/shop/[division]/page.tsx": /alternates: sectionAlternates\("shopping", requestLocale, divisionPath\(found\.slug\)\)/,
    "src/app/shop/[division]/[category]/page.tsx": /alternates: sectionAlternates\("shopping", requestLocale, categoryPath\(division, category\)\)/,
    "src/app/shop/design/[slug]/page.tsx": /alternates: sectionAlternates\("shopping", requestLocale, designPath\(design\.slug\)\)/,
    "src/app/verses/page.tsx": /alternates: sectionAlternates\("shopping", requestLocale, VERSES_PATH\)/,
    "src/app/how-it-works/page.tsx": /alternates: sectionAlternates\("shopping", requestLocale, "\/how-it-works"\)/,
    "src/app/custom/page.tsx": /alternates: sectionAlternates\("shopping", requestLocale, "\/custom"\)/,
  };
  for (const [file, rule] of Object.entries(pages)) {
    const source = read(file);
    assert.match(source, rule, file);
    assert.match(source, /export async function generateMetadata\(/, file);
    assert.equal(/export const metadata\b/.test(source), false, `${file}: the title follows the language`);
  }
  assert.deepEqual(pageAlternates("vi", designPath("a-b")), {
    canonical: "/vi/shop/design/a-b",
    languages: { en: "/shop/design/a-b", vi: "/vi/shop/design/a-b", "x-default": "/shop/design/a-b" },
  });
  // The cart is never indexed, in either language.
  assert.match(read("src/app/shop/cart/page.tsx"), /robots: \{ index: false, follow: false \}/);
});

test("Q1: one line holds a section's Vietnamese back; its /vi pages then behave as untranslated ones", () => {
  // As shipped: every section is released (the founder reads the text on the preview).
  // "info" is Batch A (tests/language-versions-a.test.ts).
  assert.deepEqual([...RELEASED_VI_SECTIONS], ["foundation", "shopping", "info", "request"]);
  // "request" is Batch B, released 17 Dec 2026 on the founder's instruction
  // (tests/language-versions-b.test.ts).
  assert.deepEqual([...VI_SECTIONS], ["foundation", "shopping", "info", "request"]);
  assert.match(read("src/i18n/release.ts"), /^export const RELEASED_VI_SECTIONS: readonly ViSection\[\] = \["foundation", "shopping", "info", "request"\];$/m, "one line to change");
  assert.equal(sectionLocale("shopping", "vi"), "vi");
  assert.equal(sectionLocale("shopping", "en"), "en");
  assert.deepEqual(sectionAlternates("shopping", "vi", "/personal"), pageAlternates("vi", "/personal"));

  // Held back: remove "shopping" from the list.
  const held = ["foundation"] as const;
  assert.equal(isReleased("shopping", held), false);
  assert.equal(isReleased("foundation", held), true);
  // English text on its /vi pages...
  assert.equal(sectionLocale("shopping", "vi", held), "en");
  assert.equal(sectionLocale("foundation", "vi", held), "vi", "the header and home page stay Vietnamese");
  // ...the English address as canonical and no alternates, in both languages...
  assert.deepEqual(sectionAlternates("shopping", "vi", "/personal", held), { canonical: "/personal" });
  assert.deepEqual(sectionAlternates("shopping", "en", "/personal", held), { canonical: "/personal" });
  assert.equal(sectionLocale("shopping", "vi", []), "en");

  // ...and every place that speaks for the shopping section goes through the switch.
  const server = read("src/i18n/server.ts");
  assert.match(server, /const locale = sectionLocale\(section, requestLocale\);\n\s+return \{ requestLocale, locale, t: getDictionary\(locale\) \};/);
  assert.match(server, /const locale = sectionLocale\("foundation", await getLocale\(\)\);/);
  for (const file of ["src/app/shop/page.tsx", "src/app/shop/[division]/page.tsx", "src/app/shop/[division]/[category]/page.tsx", "src/app/shop/design/[slug]/page.tsx", "src/app/verses/page.tsx", "src/app/how-it-works/page.tsx", "src/app/custom/page.tsx", "src/app/shop/cart/page.tsx"]) {
    const source = withoutComments(read(file));
    assert.match(source, /await getSectionDictionary\("shopping"\)/, file);
    assert.equal(/getLocaleDictionary|getLocale\(\)|pageAlternates\(/.test(source), false, `${file} must not read the language past the switch`);
  }
  assert.match(read("src/components/catalog/DesignPurchasePanel.tsx"), /const t = useSectionDictionary\("shopping"\);/);
  assert.match(read("src/i18n/LocaleProvider.tsx"), /return getDictionary\(sectionLocale\(section, useLocale\(\)\)\);/);
  // The header names no collection since 19 Dec 2026 (Shop, Artists, How It Works); the
  // footer and the home page still do, and the Shop page lists them in its own section's
  // language.
  for (const file of ["src/components/layout/Footer.tsx", "src/app/page.tsx"]) {
    assert.match(read(file), /const tree = await inLocale\(englishTree, sectionLocale\("shopping", locale\)\);/, file);
  }
  assert.equal(/loadCategoryTree|division/.test(withoutComments(read("src/components/layout/Header.tsx"))), false);
  assert.match(read("src/app/shop/page.tsx"), /const divisions = \(await inLocale\(englishTree, locale\)\)\.divisions;/);
  assert.match(read("src/app/page.tsx"), /listFeaturedDesigns\(6, sectionLocale\("shopping", locale\)\)/);
  // Links are not part of the switch: they keep the visitor under /vi either way.
  assert.equal(/release/.test(read("src/i18n/Link.tsx")), false);
  assert.match(read("src/components/catalog/DesignPurchasePanel.tsx"), /router\.push\(toLocalePath\(CART_PATH\)\);/);
  assert.match(read("src/app/shop/[division]/[category]/page.tsx"), /permanentRedirect\(localePath\(requestLocale, movedTo\)\);/);
  // The sitemap lists a /vi twin only for a released section.
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /if \(!isReleased\(section\) \|\| !hasVietnamese\) return \[englishOnly\(path, changeFrequency, priority\)\];/);
});

test("the sitemap lists both addresses of each translated page, and English-only pages once", () => {
  const sitemap = read("src/app/sitemap.ts");
  // The second argument as written: a quoted address, or the name from src/lib/shop-paths.ts
  // for an address that moved under /shop on 19 Dec 2026.
  const both = [...sitemap.matchAll(/inBothLanguages\(\s*'(\w+)',\s*((?:[^,()]|\([^()]*\))+),/g)].map((m) => [m[1], m[2].trim().replace(/^'|'$/g, "")]);
  assert.deepEqual(both, [
    ["foundation", "/"],
    ["shopping", "/custom"],
    ["shopping", "SHOP_PATH"],
    ["shopping", "SHOP_WALL_ART_PATH"],
    ["shopping", "SHOP_COUNTER_DISPLAY_PATH"],
    ["shopping", "shopStylePath(slug)"],
    ["shopping", "divisionPath(division.slug)"],
    ["shopping", "categoryPath(division.slug, sub.slug)"],
    // Every design a shopper can open from a list (tests/shop-addresses.test.ts).
    ["shopping", "design.path"],
    // The artists' pages: the list and the application form always, a filtered page while
    // an artist is on it, and each shown artist (tests/artists.test.ts, tests/art-lists.test.ts).
    ["shopping", "ARTISTS_PATH"],
    ["shopping", "ARTISTS_APPLY_PATH"],
    ["shopping", "artistsStylePath(word)"],
    ["shopping", "artistsSpecialtyPath(word)"],
    ["shopping", "artistProfilePath(artist.slug)"],
    ["shopping", "/how-it-works"],
    ["shopping", "VERSES_PATH"],
    // Batch A: translated since, so listed at both addresses.
    ["info", "/business-partners"],
    ["info", "/support"],
  ]);
  assert.equal(SHOP_PATH, "/shop");
  assert.equal(VERSES_PATH, "/verses");
  assert.equal(divisionPath("living"), "/shop/living");
  assert.equal(categoryPath("living", "wall-art"), "/shop/living/wall-art");
  // No page is listed in English only by name any more; the helper still lists a held-back
  // section's pages once.
  const once = [...sitemap.matchAll(/^\s+englishOnly\('([^']+)'/gm)].map((m) => m[1]);
  assert.deepEqual(once, []);
  // Pages with no /vi entry: the request form (not translated yet), About (nothing links to
  // it), Terms and Legal (they stay English), and the cart (never indexed).
  for (const path of ["/custom/request", "/about", "/terms", "/legal", "/cart", "/shop/cart", "/shop/checkout"]) {
    assert.equal(sitemap.includes(`'${path}'`), false, path);
  }
  assert.equal(/CART_PATH|CHECKOUT_PATH/.test(sitemap), false, "the cart and checkout are never listed");
  // L2-L8: each pair names the English address as the default; a collection or category with
  // no Vietnamese name (its /vi page would carry an English heading) is listed in English only.
  assert.match(sitemap, /const languages = \{ en: at\(path\), vi: at\(localePath\('vi', path\)\), 'x-default': at\(path\) \};/);
  assert.match(sitemap, /const vietnameseTree = await inLocale\(tree, 'vi'\);/);
  assert.match(sitemap, /vietnameseTree\.divisions\[d\]\?\.subcategories\[s\]\?\.name !== sub\.name/);
  assert.match(sitemap, /vietnameseTree\.divisions\[d\]\?\.name !== division\.name/);
  // The rule those two lines rely on: no stored and no built-in name means the English name.
  const [living] = localizeCategoryTree(
    buildCategoryTree([
      { id: "d", slug: "living", name: "Living", description: null, active: true, sortOrder: 0, parentSlug: null },
      { id: "a", slug: "living-lamps", name: "Lamps", description: null, active: true, sortOrder: 0, parentSlug: "living" },
      { id: "b", slug: "living-wall-art", name: "Wall Art", description: null, active: true, sortOrder: 1, parentSlug: "living" },
    ]),
    "vi",
    new Map()
  ).divisions;
  assert.deepEqual(living.subcategories.map((sub) => sub.name), ["Lamps", "Tranh treo tường"]);
});

test("the shopping pages take every sentence from the dictionaries and keep the visitor's language", () => {
  const pages = [
    "src/app/shop/[division]/page.tsx",
    "src/app/shop/[division]/[category]/page.tsx",
    "src/app/shop/design/[slug]/page.tsx",
    "src/app/verses/page.tsx",
    "src/app/how-it-works/page.tsx",
    "src/app/custom/page.tsx",
    "src/app/shop/cart/page.tsx",
  ];
  // Sentences these pages used to carry in English. None may be written in a page again.
  const before = [
    "Not Found", "Categories", "Designs", "are being prepared", "Start a Custom Design", "coming soon",
    "For a custom design we work from", "alternate view", "Concept render, not a photo", "Sample design.",
    "priced by quotation", "not available to buy online", "Request a Quote",
    "Verse Library", "Vietnamese · English", "Use a Verse", "How It Works", "Made to Order",
    "From Order to Delivery", "Ways to order", "Choose Your Format", "Sizes &amp; Pricing",
    "Ready to Begin", "Ask a Question", "Start a Custom Order", "See sample designs",
    "Your cart is empty", "Browse Designs", "View Past Orders", "Your Cart", "made to order",
    "Add Another Design", "Decrease quantity", "Increase quantity", "Edit in Studio", "Remove",
    "Subtotal", "Estimated", "Proceed to Secure Checkout", "Encrypted Checkout", "Single-sided",
    "Double-sided", "Single-Sided", "Double-Sided", "Placement:", "Unit:",
  ];
  for (const file of pages) {
    const source = withoutComments(read(file)).replace(/^import[\s\S]*?;$/gm, "");
    assert.match(source, /await getSectionDictionary\("shopping"\)/, file);
    for (const sentence of before) {
      // As words of their own: "Categories" in a sentence, not inside stockedCategories.
      const asWords = new RegExp(`(?<![A-Za-z.])${sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z])`);
      assert.equal(asWords.test(source), false, `${file} still says "${sentence}"`);
    }
    // Internal links go through the language-keeping link, never next/link.
    assert.equal(/from "next\/link"/.test(read(file)), false, file);
  }
  const panel = withoutComments(read("src/components/catalog/DesignPurchasePanel.tsx"));
  for (const sentence of ["Buy Now", "Adding…", "Artwork sides", "Custom Design With Your Photos", "Shipping and tax", "exactly as shown", "Unable to add"]) {
    assert.equal(panel.includes(sentence), false, `the purchase panel still says "${sentence}"`);
  }
  // The pages ask the catalog in the page's language.
  assert.match(read("src/app/shop/[division]/page.tsx"), /getCatalogDivision\(divisionSlug, locale\),\s+listDivisionDesigns\(divisionSlug, undefined, locale\),/);
  assert.match(read("src/app/shop/[division]/[category]/page.tsx"), /listDivisionDesigns\(divisionSlug, categorySlug, locale\)/);
  assert.match(read("src/app/shop/design/[slug]/page.tsx"), /const design = await getCatalogDesign\(slug, locale\);\n\s+if \(!design\) notFound\(\);/);
  // A category whose address was changed: the redirect keeps the visitor's language.
  assert.match(read("src/app/shop/[division]/[category]/page.tsx"), /permanentRedirect\(localePath\(requestLocale, movedTo\)\);/);
  // L2-L7: the quote e-mail's subject is for the studio, so it is English in both languages
  // and names the design by its stored title and its address.
  assert.match(read("src/app/shop/design/[slug]/page.tsx"), /href=\{orderMailto\(`Quote request — \$\{design\.englishTitle\} \(\$\{design\.slug\}\)`\)\}/);
  assert.equal("quoteSubject" in en.design || "quoteSubject" in vi.design, false);
  const catalogSource = read("src/lib/catalog/keepsakeCatalog.ts");
  assert.match(catalogSource, /englishTitle: row\.title,/);
  // L2-L4: the page and its generateMetadata share one read of the design and of the division.
  assert.match(catalogSource, /const designOnce = cache\(readCatalogDesign\);/);
  assert.match(catalogSource, /const divisionOnce = cache\(readCatalogDivision\);/);
  assert.match(catalogSource, /export async function getCatalogDesign\([^)]*\): Promise<CatalogDesignDetail \| null> \{\n\s+return designOnce\(slug, locale\);/);
  // Q2 (founder to confirm): "base price" is the starting price, not a price before discount.
  assert.equal(vi.custom.singlePriceNote, "Giá khởi điểm theo kích thước bạn chọn");
  // The Vietnamese line of a verse leads in both languages; each line names its language.
  const verses = read("src/app/verses/page.tsx");
  assert.ok(verses.indexOf('lang="vi"') > 0 && verses.indexOf('lang="vi"') < verses.indexOf('lang="en"'));
});
