/**
 * English and Vietnamese versions, phase L2 (docs/LANGUAGE_VERSIONS_PLAN.md): the shopping
 * pages, Vietnamese text for catalog rows, the admin fields, the fill script and the sitemap.
 * (No database and no generated Prisma client here.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { cartErrorKey, cartErrorText } from "@/i18n/cartErrors";
import { fill } from "@/i18n/dictionaries";
import { en } from "@/i18n/en";
import { pageAlternates } from "@/i18n/locale";
import { vi } from "@/i18n/vi";
import {
  updateDivision,
  updateSubcategory,
  createSubcategory,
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
  VIETNAMESE_TEXT_SKIPPED_LOG,
  checkVietnameseInput,
  localized,
  localizedName,
  localizedText,
  newVietnameseReadState,
  planVietnameseFill,
  readVietnameseText,
  referenceVietnamese,
  type VietnameseText,
  type VietnameseTextKind,
} from "@/lib/catalog/vietnameseText";
import * as customerText from "@/lib/custom-orders/customer-text";
import { LIBRARY_VERSES } from "@/lib/custom-orders/verses";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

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

test("order of preference: stored text, then the reviewed list while the English is unchanged, then English", () => {
  const reference = CATEGORY_REFERENCE.get("personal-wedding-engagement");
  assert.ok(reference);
  const english = { name: "Wedding & Engagement", description: "Couple photos, names, wedding date, verse." };
  // English page: always English, whatever is stored.
  assert.deepEqual(localizedText("en", english, { name: "X", description: "Y" }, reference), english);
  // Nothing stored: the reviewed wording.
  assert.deepEqual(localizedText("vi", english, null, reference), {
    name: "Cưới hỏi & Đính hôn",
    description: "Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ.",
  });
  // Stored text wins, field by field.
  assert.deepEqual(localizedText("vi", english, { name: "Đám cưới", description: null }, reference), {
    name: "Đám cưới",
    description: "Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ.",
  });
  // The founder renamed it in English: the reviewed Vietnamese name no longer fits, so English shows.
  assert.deepEqual(
    localizedText("vi", { name: "Weddings", description: english.description }, null, reference),
    { name: "Weddings", description: "Ảnh cô dâu chú rể, tên, ngày cưới, câu thơ." }
  );
  // No reference and nothing stored: English.
  assert.deepEqual(localizedText("vi", { name: "New One", description: null }, null, null), {
    name: "New One",
    description: null,
  });
  assert.equal(localizedName("vi", "Living", null, CATEGORY_REFERENCE.get("living")), "Không gian sống");
  assert.equal(localizedName("en", "Living", { name: "X", description: null }, CATEGORY_REFERENCE.get("living")), "Living");
  assert.equal(referenceVietnamese("  Personal ", { english: "Personal", vietnamese: "Cá nhân" }), "Cá nhân");
  assert.equal(referenceVietnamese("", { english: "", vietnamese: "x" }), null);
  assert.equal(referenceVietnamese(null, { english: "Personal", vietnamese: "Cá nhân" }), null);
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
  assert.equal(CATEGORY_REFERENCE.get("living")?.name.vietnamese, "Không gian sống");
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
  assert.deepEqual(viTree.divisions.map((d) => d.name), ["Cá nhân", "Doanh nghiệp", "Không gian sống"]);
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
  const stored = new Map<string, VietnameseText>([["c3", { name: "Của riêng mình", description: null }]]);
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

test("migration 0011 not applied: the read fails soft, logs once and waits a minute", async () => {
  const state = newVietnameseReadState();
  const lines: string[] = [];
  let calls = 0;
  let time = 1_000;
  const broken = async (): Promise<never> => {
    calls += 1;
    throw new Error('relation "CatalogTextVi" does not exist');
  };
  const first = await readVietnameseText("CATEGORY", ["a", "b"], broken, state, (l) => lines.push(l), () => time);
  assert.equal(first.size, 0);
  assert.deepEqual(lines, [VIETNAMESE_TEXT_SKIPPED_LOG]);
  // Within the minute it is not tried again and nothing more is logged.
  time += VIETNAMESE_READ_HOLD_MS - 1;
  await readVietnameseText("DESIGN", ["a"], broken, state, (l) => lines.push(l), () => time);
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
        { rowId: "p1", name: "  Mặt bàn  resin ", description: null },
        { rowId: "p2", name: " ", description: "" },
        { rowId: "p3", name: null, description: "Chỉ có mô tả" },
      ];
    },
    state,
    (l) => lines.push(l),
    () => time
  );
  assert.deepEqual(seen, [["PRODUCT", ["p1", "p2", "p3"]]]);
  assert.deepEqual([...found], [
    ["p1", { name: "Mặt bàn resin", description: null }],
    ["p3", { name: null, description: "Chỉ có mô tả" }],
  ]);
  // Nothing asked for: no read at all.
  let asked = false;
  await readVietnameseText("CATEGORY", [], async () => ((asked = true), []), newVietnameseReadState(), () => {});
  assert.equal(asked, false);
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
  const cart = withoutComments(read("src/app/cart/page.tsx"));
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
  assert.equal(migrations[migrations.length - 1], "0011_vietnamese_text");
  assert.equal(migrations[migrations.length - 2], "0010_design_templates");
  const sql = read("prisma/migrations/0011_vietnamese_text/migration.sql").replace(/^\s*--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]), ["CatalogTextVi"]);
  assert.equal(/ALTER TABLE|DROP |UPDATE |INSERT |DELETE /i.test(sql), false);
  assert.match(sql, /CREATE UNIQUE INDEX "CatalogTextVi_kind_rowId_key" ON "CatalogTextVi"\("kind", "rowId"\);/);
  for (const optional of ["name", "subtitle", "description"]) {
    assert.match(sql, new RegExp(`"${optional}" TEXT,`), `${optional} is nullable`);
  }
  const model = /^model CatalogTextVi \{\n([\s\S]*?)\n\}/m.exec(read("prisma/schema.prisma"));
  assert.ok(model);
  const fields = new Map(
    [...model[1].matchAll(/^\s{2}(\w+)\s+(\w+\??)/gm)].map((m) => [m[1], m[2]] as const)
  );
  assert.deepEqual(
    [...fields],
    [["id", "String"], ["kind", "String"], ["rowId", "String"], ["name", "String?"], ["subtitle", "String?"], ["description", "String?"], ["updatedAt", "DateTime"]]
  );
  assert.match(model[1], /@@unique\(\[kind, rowId\]\)/);
  // Every column the stores name by hand exists.
  for (const file of ["src/lib/catalog/vietnameseTextStore.ts", "scripts/vietnamese-fill-db.ts"]) {
    const code = read(file);
    assert.match(code, /catalogTextVi: \{/, file);
    assert.match(code, /kind_rowId: \{ kind, rowId \}/, file);
    for (const column of code.matchAll(/select: \{ (rowId: true, name: true, description: true) \}/g)) {
      for (const name of column[1].split(", ").map((part) => part.split(":")[0])) assert.ok(fields.has(name), name);
    }
  }
});

// ---------------------------------------------------------------- admin

test("admin input: both Vietnamese fields are optional, tidied and bounded", () => {
  assert.deepEqual(checkVietnameseInput("", ""), { ok: true, value: { name: null, description: null } });
  assert.deepEqual(checkVietnameseInput(undefined, null), { ok: true, value: { name: null, description: null } });
  assert.deepEqual(checkVietnameseInput("  Cá   nhân ", " Một\ndòng "), {
    ok: true,
    value: { name: "Cá nhân", description: "Một dòng" },
  });
  assert.deepEqual(checkVietnameseInput("ă".repeat(141), ""), {
    ok: false,
    message: "Keep the Vietnamese name to 140 characters.",
  });
  assert.equal(checkVietnameseInput("ă".repeat(140), "").ok, true, "letters with marks count once");
  assert.equal(checkVietnameseInput("", "x".repeat(1001)).ok, false);
  assert.equal(checkVietnameseInput("abcdef", "", { nameMax: 5 }).ok, false);
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function categoryStore(options: { vietnameseFails?: boolean; withoutVietnamese?: boolean } = {}) {
  const rows: CategoryRecord[] = [
    { id: uuid(1), slug: "living", name: "Living", description: null, active: true, sortOrder: 0, version: 0, parentId: null, parentSlug: null },
    { id: uuid(2), slug: "living-wall-art", name: "Wall Art", description: null, active: true, sortOrder: 0, version: 0, parentId: uuid(1), parentSlug: "living" },
  ];
  const saved: [string, VietnameseText][] = [];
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
    remove: async () => true,
    log: async () => {},
    ...(options.withoutVietnamese
      ? {}
      : {
          saveVietnamese: async (id: string, text: VietnameseText) => {
            events.push("vietnamese");
            if (options.vietnameseFails) throw new Error("no such table");
            saved.push([id, text]);
          },
        }),
  };
  const deps: CategoryAdminDeps = { store, adminUserId: null };
  return { deps, rows, saved, events };
}

test("category admin: Vietnamese text is stored after the version-checked save, never by a stale tab", async () => {
  const { deps, rows, saved, events } = categoryStore();
  const base = { id: uuid(2), version: "0", name: "Wall Art", description: "", active: true };
  const ok = await updateSubcategory(deps, { ...base, nameVi: " Tranh treo tường ", descriptionVi: "" });
  assert.deepEqual(ok, { ok: true, message: "Wall Art saved." });
  assert.deepEqual(saved, [[uuid(2), { name: "Tranh treo tường", description: null }]]);
  assert.deepEqual(events, ["update", "vietnamese"], "the category is saved first");
  // The same form sent again from an old tab (version 0): refused, and nothing Vietnamese is written.
  const stale = await updateSubcategory(deps, { ...base, nameVi: "Khác", descriptionVi: "" });
  assert.equal(stale.ok, false);
  assert.equal(saved.length, 1);
  assert.equal(rows[1].version, 1);
  // Too long: refused before anything is written.
  const long = await updateSubcategory(deps, { ...base, version: "1", nameVi: "x".repeat(CATEGORY_NAME_MAX + 1), descriptionVi: "" });
  assert.deepEqual(long, { ok: false, message: `Keep the Vietnamese name to ${CATEGORY_NAME_MAX} characters.` });
  assert.equal(rows[1].version, 1, "the English text was not saved either");
  // A form without the two fields (an older page still open) leaves the Vietnamese text alone.
  assert.equal((await updateSubcategory(deps, { ...base, version: "1" })).ok, true);
  assert.equal(saved.length, 1);
  // Both emptied: stored as "none", which shows the English text.
  assert.equal((await updateSubcategory(deps, { ...base, version: "2", nameVi: "", descriptionVi: " " })).ok, true);
  assert.deepEqual(saved[1], [uuid(2), { name: null, description: null }]);
  // Divisions and new categories take the same two fields.
  assert.equal(
    (await updateDivision(deps, { id: uuid(1), version: "0", name: "Living", description: "", active: true, nameVi: "Không gian sống", descriptionVi: "Tranh và mặt bàn." })).ok,
    true
  );
  assert.deepEqual(saved[2], [uuid(1), { name: "Không gian sống", description: "Tranh và mặt bàn." }]);
  const created = await createSubcategory(deps, { division: "living", name: "Lamps", description: "", address: "", active: true, position: "end", nameVi: "Đèn", descriptionVi: "" });
  assert.equal(created.ok, true);
  assert.deepEqual(saved[3], [rows[2].id, { name: "Đèn", description: null }]);
});

test("category admin: without migration 0011 the English change is kept and the admin is told", async () => {
  const { deps, rows } = categoryStore({ vietnameseFails: true });
  const result = await updateSubcategory(deps, { id: uuid(2), version: "0", name: "Wall Pieces", description: "", active: true, nameVi: "Tranh", descriptionVi: "" });
  assert.equal(result.ok, false);
  assert.match(result.message, /^Wall Pieces was saved, but its Vietnamese text was not\. .*migration 0011/);
  assert.equal(rows[1].name, "Wall Pieces");
  // A store that does not keep Vietnamese text at all (an older fake) is simply English only.
  const plain = categoryStore({ withoutVietnamese: true });
  assert.equal((await updateSubcategory(plain.deps, { id: uuid(2), version: "0", name: "Wall Art", description: "", active: true, nameVi: "Tranh", descriptionVi: "" })).ok, true);
});

test("admin screens: Vietnamese fields beside the English ones, saved through the existing actions", () => {
  const categories = read("src/app/adm/admin/(panel)/catalog/categories/page.tsx");
  assert.equal((categories.match(/name="nameVi"/g) ?? []).length, 3, "add form, collection form, category form");
  assert.equal((categories.match(/name="descriptionVi"/g) ?? []).length, 3);
  assert.match(categories, /Vietnamese name \(optional\)/);
  const action = read("src/app/actions/category-admin.ts");
  assert.equal((action.match(/nameVi: text\(formData, "nameVi"\),\n\s+descriptionVi: text\(formData, "descriptionVi"\),/g) ?? []).length, 3);
  assert.equal((action.match(/await requireAdmin\(\);/g) ?? []).length >= 9, true);

  const designs = read("src/app/adm/admin/(panel)/catalog/designs/page.tsx");
  assert.match(designs, /name="titleVi"/);
  assert.match(designs, /name="descriptionVi"/);
  const products = read("src/app/adm/admin/(panel)/catalog/page.tsx");
  assert.match(products, /name="nameVi"/);
  assert.match(products, /name="descriptionVi"/);
  const keepsake = withoutComments(read("src/app/actions/keepsake-admin.ts"));
  // Checked before anything is written; stored after, on its own, with a plain message.
  const product = keepsake.slice(keepsake.indexOf("export async function updateProductSettingsFormAction"), keepsake.indexOf("export async function updateVariantFormAction"));
  assert.ok(product.indexOf("checkVietnameseInput(") < product.indexOf("prisma.catalogProduct.update("));
  assert.ok(product.indexOf("prisma.catalogProduct.update(") < product.indexOf('saveVietnameseText("PRODUCT"'));
  const design = keepsake.slice(keepsake.indexOf("export async function saveCatalogDesignFormAction"), keepsake.indexOf("export async function updateOrderFulfillmentFormAction"));
  assert.ok(design.indexOf("checkVietnameseInput(") < design.indexOf("saveCatalogDesign({"));
  assert.ok(design.indexOf("if (!result.ok) finish(") < design.indexOf('saveVietnameseText("DESIGN", result.designId'));
  for (const body of [product, design]) assert.match(body, /await requireAdmin\(\);/);
  // Admin itself stays English: none of these screens reads the dictionaries.
  for (const source of [categories, designs, products]) assert.equal(/@\/i18n\/(server|LocaleProvider)/.test(source), false);
});

// ---------------------------------------------------------------- filling from the reviewed list

test("fill plan: only empty fields, only while the English still matches, never a replacement", () => {
  const reference = CATEGORY_REFERENCE.get("living-wall-art") ?? null;
  const english = { name: "Wall Art", description: "Dimensions, theme, colors, frame, layers." };
  const base = { kind: "CATEGORY" as const, label: "x", reference };
  const plan = planVietnameseFill([
    { ...base, rowId: "empty", english, stored: null },
    { ...base, rowId: "has-name", english, stored: { name: "Tranh của tôi", description: null } },
    { ...base, rowId: "full", english, stored: { name: "A", description: "B" } },
    { ...base, rowId: "renamed", english: { ...english, name: "Wall Pieces" }, stored: null },
    { ...base, rowId: "all-changed", english: { name: "Other", description: "Other" }, stored: null },
    { ...base, rowId: "no-reference", english, stored: null, reference: null },
  ]);
  assert.deepEqual(
    plan.map((write) => [write.rowId, write.filled, write.text]),
    [
      ["empty", ["name", "description"], { name: "Tranh treo tường", description: "Kích thước, chủ đề, màu sắc, khung, số lớp." }],
      ["has-name", ["description"], { name: "Tranh của tôi", description: "Kích thước, chủ đề, màu sắc, khung, số lớp." }],
      ["renamed", ["description"], { name: null, description: "Kích thước, chủ đề, màu sắc, khung, số lớp." }],
    ]
  );
});

function fillDb() {
  const text = new Map<string, VietnameseText>();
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
    products: async () => [{ id: "p-1", slug: "resin-tabletop", name: "Resin Tabletop", description: "Custom dimensions by quotation." }],
    stored: async (kind, ids) =>
      ids.flatMap((id) => {
        const found = text.get(key(kind, id));
        return found ? [{ rowId: id, ...found }] : [];
      }),
    save: async (kind, rowId, value) => {
      saves += 1;
      text.set(key(kind, rowId), value);
    },
  };
  return { db, text, saves: () => saves };
}

test("fill script: a dry run writes nothing, --apply stores the list, a second run finds nothing to do", async () => {
  const { db, text, saves } = fillDb();
  text.set("CATEGORY:c-wall", { name: "Tranh của tôi", description: null });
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
  assert.deepEqual(text.get("CATEGORY:c-living"), { name: "Không gian sống", description: "Tranh treo tường, mặt bàn, khay trang trí và nội thất thương mại." });
  assert.deepEqual(text.get("CATEGORY:c-wall"), { name: "Tranh của tôi", description: null }, "never overwritten");
  assert.deepEqual(text.get("DESIGN:d-1"), { name: "Nghĩa Mẹ · Công Cha — Tri ân cha mẹ", description: null });
  assert.deepEqual(await fillCatalogVietnamese(db, { apply: true }), []);
  assert.equal(saves(), 3);

  const script = read("scripts/fill-vietnamese-text.ts");
  assert.match(script, /const apply = process\.argv\.includes\("--apply"\);/);
  assert.match(script, /if \(process\.env\.VERCEL\) \{/);
  assert.equal(/console\.(log|error)\([^)]*(DATABASE_URL\b(?!\))|password)/i.test(script.replace(/describeDatabase\(process\.env\.DATABASE_URL\)/, "")), false);
  assert.match(script, /node --env-file=\.env\.local --import \.\/scripts\/test-loader\.mjs scripts\/fill-vietnamese-text\.ts --apply/);
  // The seed fills the same way and carries on when the table is not there yet.
  const seed = read("scripts/seed-keepsakes.ts");
  assert.match(seed, /try \{\s+const filled = await fillCatalogVietnamese\(vietnameseFillDb\(prisma\), \{ apply: true \}\);/);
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
  assert.equal(en.design.beingUpdated, customerText.DESIGN_BEING_UPDATED);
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
  assert.match(vi.design.renderNote, /không phải ảnh chụp sản phẩm đã hoàn thiện/);
  // Transactional pages address the customer as "quý khách"; browsing pages are warmer.
  for (const sentence of [vi.cart.emptyTitle, vi.cart.emptyBody, vi.purchase.note, vi.cartErrors.tooMany, vi.design.beingUpdated]) {
    assert.match(sentence, /quý khách/i);
  }
  for (const sentence of [...Object.values(vi.cart), ...Object.values(vi.cartErrors), ...Object.values(vi.purchase)]) {
    assert.equal(/\bbạn\b/.test(sentence), false, sentence);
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
  const locale = withoutComments(read("src/i18n/actionLocale.ts"));
  assert.match(locale, /marks\.get\(LOCALE_HEADER\) === "vi" \? "vi" : "en"/);
  assert.match(locale, /import \* as requestScope from "next\/headers";/, "a test that replaces next/headers still loads the cart");
  assert.match(locale, /catch \{\s+return "en";/);
  assert.equal(/locale/i.test(read("src/app/actions/cart.ts").match(/AddCatalogItemInputSchema = z[\s\S]*?\}\);/)?.[0] ?? ""), false);
  const panel = read("src/components/catalog/DesignPurchasePanel.tsx");
  assert.match(panel, /setError\(result\.error \?\? p\.addFailed\);/);
  assert.match(panel, /router\.push\(toLocalePath\("\/cart"\)\);/);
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
    "src/app/[division]/page.tsx": /alternates: pageAlternates\(locale, `\/\$\{found\.slug\}`\)/,
    "src/app/[division]/[category]/page.tsx": /alternates: pageAlternates\(locale, `\/\$\{division\}\/\$\{category\}`\)/,
    "src/app/design/[slug]/page.tsx": /alternates: pageAlternates\(locale, `\/design\/\$\{design\.slug\}`\)/,
    "src/app/verse-library/page.tsx": /alternates: pageAlternates\(locale, "\/verse-library"\)/,
    "src/app/how-it-works/page.tsx": /alternates: pageAlternates\(locale, "\/how-it-works"\)/,
    "src/app/custom/page.tsx": /alternates: pageAlternates\(locale, "\/custom"\)/,
  };
  for (const [file, rule] of Object.entries(pages)) {
    const source = read(file);
    assert.match(source, rule, file);
    assert.match(source, /export async function generateMetadata\(/, file);
    assert.equal(/export const metadata\b/.test(source), false, `${file}: the title follows the language`);
  }
  // The cart is never indexed, in either language.
  assert.match(read("src/app/cart/page.tsx"), /robots: \{ index: false, follow: false \}/);
});

test("the sitemap lists both addresses of each translated page, and English-only pages once", () => {
  const sitemap = read("src/app/sitemap.ts");
  const both = [...sitemap.matchAll(/inBothLanguages\((?:'([^']+)'|`([^`]+)`)/g)].map((m) => m[1] ?? m[2]);
  assert.deepEqual(both, ["/", "/custom", "/${division.slug}", "/${division.slug}/${sub.slug}", "/how-it-works", "/verse-library"]);
  const once = [...sitemap.matchAll(/englishOnly\('([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(once, ["/business-partners"]);
  // Pages that are not translated yet have no /vi entry: the request form, Support, About.
  for (const path of ["/custom/request", "/support", "/about", "/terms", "/legal", "/cart"]) {
    assert.equal(sitemap.includes(`'${path}'`), false, path);
  }
});

test("the shopping pages take every sentence from the dictionaries and keep the visitor's language", () => {
  const pages = [
    "src/app/[division]/page.tsx",
    "src/app/[division]/[category]/page.tsx",
    "src/app/design/[slug]/page.tsx",
    "src/app/verse-library/page.tsx",
    "src/app/how-it-works/page.tsx",
    "src/app/custom/page.tsx",
    "src/app/cart/page.tsx",
  ];
  // Sentences these pages used to carry in English. None may be written in a page again.
  const before = [
    "Not Found", "Categories", "Designs", "are being prepared", "Start a Custom Design", "coming soon",
    "For a custom design we work from", "alternate view", "Concept render, not a photo",
    "priced by quotation", "not available to buy online", "Request a Quote", "Quote request",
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
    assert.match(source, /await getLocaleDictionary\(\)/, file);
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
  assert.match(read("src/app/[division]/page.tsx"), /getCatalogDivision\(divisionSlug, locale\),\s+listDivisionDesigns\(divisionSlug, undefined, locale\),/);
  assert.match(read("src/app/[division]/[category]/page.tsx"), /listDivisionDesigns\(divisionSlug, categorySlug, locale\)/);
  assert.match(read("src/app/design/[slug]/page.tsx"), /const design = await getCatalogDesign\(slug, locale\);\n\s+if \(!design\) notFound\(\);/);
  assert.match(read("src/app/page.tsx"), /listFeaturedDesigns\(6, locale\)/);
  for (const file of ["src/components/layout/Header.tsx", "src/components/layout/Footer.tsx", "src/app/page.tsx"]) {
    assert.match(read(file), /const tree = await inLocale\(englishTree, locale\);/, file);
  }
  // A category whose address was changed: the redirect keeps the visitor's language.
  assert.match(read("src/app/[division]/[category]/page.tsx"), /permanentRedirect\(localePath\(locale, movedTo\)\);/);
  // The Vietnamese line of a verse leads in both languages; each line names its language.
  const verses = read("src/app/verse-library/page.tsx");
  assert.ok(verses.indexOf('lang="vi"') > 0 && verses.indexOf('lang="vi"') < verses.indexOf('lang="en"'));
});
