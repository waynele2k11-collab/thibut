/**
 * The Bàn Thờ group (15 December 2026): nine subcategories under Living with the founder's
 * own English and Vietnamese names, migration 0019 that adds them to a database seeded
 * before they existed, and the Personalized sample design in Memorial Portraits.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DIVISIONS, DIVISION_SLUGS, categorySlug } from "@/lib/catalog/divisions";
import { checkTypedSegment, isReservedSegment } from "@/lib/catalog/categoryRules";
import { CATEGORY_REFERENCE, DESIGN_REFERENCE } from "@/lib/catalog/vietnameseReference";

const ROOT = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

/** Exactly as the founder wrote them. */
const FOUNDER_LIST: ReadonlyArray<readonly [slug: string, vietnamese: string, english: string]> = [
  ["memorial-portraits", "Di Ảnh", "Memorial Portraits"],
  ["ancestral-altars", "Bàn Thờ Gia Tiên", "Ancestral Altars"],
  ["buddhist-altars", "Bàn Thờ Phật", "Buddhist Altars"],
  ["catholic-altars", "Bàn Thờ Công Giáo", "Catholic Altars"],
  ["incense-burners", "Lư Nhang", "Incense Burners"],
  ["flower-vases", "Bình Hoa", "Flower Vases"],
  ["altar-lamps", "Đèn Thờ", "Altar Lamps"],
  ["altar-sets", "Bộ Đồ Thờ", "Altar Sets"],
  ["altar-accessories", "Phụ Kiện Thờ Cúng", "Altar Accessories"],
];

const SAMPLE_SLUG = "di-anh-memorial-portrait";

test("the nine are Living subcategories, after Faith & Blessings, and there is no fourth division", () => {
  assert.deepEqual([...DIVISION_SLUGS], ["personal", "business", "living"]);
  const living = DIVISIONS.find((division) => division.slug === "living");
  assert.ok(living);
  const slugs = living.subcategories.map((sub) => sub.slug);
  const start = slugs.indexOf("faith-blessings") + 1;
  assert.deepEqual(slugs.slice(start), FOUNDER_LIST.map(([slug]) => slug));
  for (const [slug, , english] of FOUNDER_LIST) {
    const found: { name: string; inputs: string } | undefined = living.subcategories.find((entry) => entry.slug === slug);
    assert.equal(found?.name, english);
    assert.ok((found?.inputs ?? "").trim().length > 0, slug);
    // The address rules the admin's own create form applies.
    const typed = checkTypedSegment(slug);
    assert.deepEqual(typed, { ok: true, value: slug });
    assert.equal(isReservedSegment(slug), false);
  }
  const all = DIVISIONS.flatMap((d) => d.subcategories.map((s) => categorySlug(d.slug, s.slug)));
  assert.equal(new Set(all).size, all.length);
});

test("the Vietnamese names are the founder's, written for the English beside them", () => {
  for (const [slug, vietnamese, english] of FOUNDER_LIST) {
    const entry = CATEGORY_REFERENCE.get(`living-${slug}`);
    assert.ok(entry, slug);
    assert.equal(entry.name.vietnamese, vietnamese);
    assert.equal(entry.name.english, english);
    assert.ok(entry.description && entry.description.vietnamese.trim().length > 0, slug);
  }
});

test("migration 0019 adds the same nine to a seeded database, only where the address is free", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.indexOf("0018_online_payments_switch") + 1], "0019_altar_categories");
  const sql = read("prisma/migrations/0019_altar_categories/migration.sql");
  const code = sql.replace(/^\s*--.*$/gm, "");
  // Data only.
  assert.equal(/\b(CREATE|ALTER|DROP|UPDATE|DELETE)\b/i.test(code), false);
  assert.equal((code.match(/INSERT INTO/g) ?? []).length, 1);
  const living = DIVISIONS.find((division) => division.slug === "living");
  assert.ok(living);
  for (const [slug, , english] of FOUNDER_LIST) {
    const inputs = living.subcategories.find((sub) => sub.slug === slug)?.inputs;
    assert.ok(inputs);
    assert.ok(code.includes(`'living-${slug}', '${english}'`), slug);
    assert.ok(code.includes(`'${inputs}'`), `${slug}: the description is the one in divisions.ts`);
  }
  assert.match(code, /living\."slug" = 'living'/);
  assert.match(code, /living\."parentId" IS NULL/);
  assert.match(code, /NOT EXISTS \(SELECT 1 FROM "Category" existing WHERE existing\."slug" = added\."slug"\)/);
  assert.match(code, /NOT EXISTS \(SELECT 1 FROM "CategorySlugRedirect" moved WHERE moved\."fromSlug" = added\."slug"\)/);
  const ids = code.match(/'c0a80019-[0-9a-f-]+'/g) ?? [];
  assert.equal(ids.length, 9);
  assert.equal(new Set(ids).size, 9);
});

test("the seed still never re-installs a division's categories, and never overwrites a row", () => {
  const seed = read("scripts/seed-keepsakes.ts");
  const categories = seed.slice(seed.indexOf("async function seedCategories"), seed.indexOf("async function findSeedCategoryId"));
  assert.match(categories, /referenceSeedDecision/);
  assert.match(categories, /if \(decision === "skip"\) continue;/);
  assert.equal(/update: \{\s*[a-zA-Z]/.test(seed), false);
});

test("the sample is seeded with its template switched on, in one transaction, so it is never sold as shown", () => {
  const seed = read("scripts/seed-keepsakes.ts");
  const config = seed.slice(seed.indexOf(`slug: "${SAMPLE_SLUG}"`), seed.indexOf("] as const;"));
  assert.match(config, /division: "living"/);
  assert.match(config, /subcategory: "memorial-portraits"/);
  assert.match(config, /images: \["\/keepsakes\/altar-memorial-portrait\.webp"\]/);
  assert.match(config, /personalized: true/);
  assert.ok(fs.existsSync(path.join(ROOT, "public/keepsakes/altar-memorial-portrait.webp")));

  const create = seed.slice(seed.indexOf("async function seedPersonalizedDesign"), seed.indexOf("/**\n * Categories are managed"));
  assert.match(create, /prisma\.\$transaction/);
  assert.match(create, /tx\.design\.create/);
  assert.match(create, /imageKind: "CONCEPT_RENDER"/);
  assert.match(create, /designTemplate\.create\(\{\s*data: \{ designId: design\.id, sides: "single", active: true \}/);
  // An existing design is left alone; a missing template table creates nothing.
  assert.match(create, /findUnique\(\{ where: \{ slug: data\.slug \}/);
  assert.match(create, /return false;/);
  const designs = seed.slice(seed.indexOf("async function seedDesigns"));
  assert.ok(designs.indexOf("seedPersonalizedDesign(") < designs.indexOf("prisma.design.upsert("));
  assert.match(designs, /if \(!ready\) continue;/);
});

test("the sample's wording: the family's own photo, an example portrait, and what is not included", () => {
  const entry = DESIGN_REFERENCE.get(SAMPLE_SLUG);
  assert.ok(entry?.description);
  const seed = read("scripts/seed-keepsakes.ts");
  // The Vietnamese is shown only while the English still reads as seeded.
  assert.ok(seed.includes(`title: "${entry.name.english}"`));
  assert.ok(seed.includes(`"${entry.description.english}"`));
  assert.match(entry.description.english, /your family's own photo/);
  assert.match(entry.description.english, /The portrait in the picture is an example\./);
  assert.match(entry.description.english, /altar, flowers, candles and incense burner are shown for illustration and are not included/);
  assert.match(entry.description.vietnamese, /hình mẫu/);
  assert.match(entry.description.vietnamese, /chỉ để minh họa, không đi kèm sản phẩm/);
  // No material is claimed: the shop's material is not settled.
  for (const text of [entry.name.english, entry.name.vietnamese, entry.description.english, entry.description.vietnamese]) {
    assert.equal(/crystal|pha lê|acrylic|resin/i.test(text), false, text);
  }
});
