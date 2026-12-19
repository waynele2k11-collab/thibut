/**
 * Category management, review fixes (docs/CATEGORY_MANAGEMENT_REVIEW.md): the public custom
 * request checked against the live tree, a storefront that survives a database without
 * migration 0008, the one listing rule, descriptions that stay empty, the seed installing
 * its reference set once, and reserved addresses.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { categoryIsListed, LISTED_CATEGORY_WHERE } from "@/lib/catalog/listedDesigns";
import {
  categorySegmentFromText,
  checkTypedSegment,
  isReservedSegment,
} from "@/lib/catalog/categoryRules";
import {
  buildCategoryTree,
  findTreeSubcategory,
  occasionIndex,
  occasionsStamp,
  referenceDescription,
  type CategoryTreeRow,
} from "@/lib/catalog/categoryTree";
import {
  CATEGORY_REDIRECT_SKIPPED_LOG,
  CATEGORY_TREE_FALLBACK_LOG,
  CATEGORY_TREE_LEGACY_LOG,
  LEGACY_READ_HOLD_MS,
  newTreeReadState,
  readCategoryTree,
  resolveCategoryRedirectPath,
} from "@/lib/catalog/categoryTreeRead";
import { DIVISION_SLUGS } from "@/lib/catalog/divisions";
import { referenceSeedDecision, SEED_INSTALLED_ACTION } from "@/lib/catalog/referenceSeed";
import {
  OCCASIONS_CHANGED_MESSAGE,
  parseCustomRequestForm,
} from "@/lib/custom-orders/request-form";
import { validForm } from "./helpers/custom-order-fakes";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

function row(over: Partial<CategoryTreeRow> & { slug: string }): CategoryTreeRow {
  return {
    id: `id-${over.slug}`,
    name: over.slug,
    description: null,
    active: true,
    sortOrder: 0,
    parentSlug: null,
    ...over,
  };
}

const ROWS: CategoryTreeRow[] = [
  row({ slug: "personal", name: "Personal" }),
  row({ slug: "business", name: "Business", sortOrder: 1 }),
  row({ slug: "living", name: "Living", sortOrder: 2 }),
  row({ slug: "personal-parents-family", name: "Parents & Family", parentSlug: "personal" }),
  row({ slug: "personal-le-vu-quy", name: "Lễ Vu Quy", parentSlug: "personal", sortOrder: 1 }),
  row({ slug: "personal-memorial", name: "Memorial", parentSlug: "personal", sortOrder: 2, active: false }),
];

// ---------------------------------------------------------------- CM-H1

test("CM-H1: the public request action checks the occasion against the live tree", () => {
  const action = read("src/app/custom/request/actions.ts");
  assert.match(action, /occasionIndex\(await loadCategoryTree\(\)\)/, "the loader the form page uses");
  const calls = [...action.matchAll(/parseCustomRequestForm\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(calls.length > 0);
  for (const args of calls) assert.match(args, /,\s*occasions\b/, "never the built-in list by default");
  // No other production caller relies on the built-in default either.
  const submit = read("src/lib/custom-orders/submit-request.ts");
  for (const m of submit.matchAll(/parseCustomRequestForm\(([^)]*)\)/g)) assert.match(m[1], /,/);

  const live = occasionIndex(buildCategoryTree(ROWS));
  // Created in admin (unknown to the built-in list): accepted.
  const added = parseCustomRequestForm(validForm({ division: "personal", occasion: "le-vu-quy" }), live);
  assert.ok(added.ok && added.input.occasion === "le-vu-quy");
  // Hidden in admin (still in the built-in list): refused.
  const hidden = parseCustomRequestForm(validForm({ division: "personal", occasion: "memorial" }), live);
  assert.ok(!hidden.ok && hidden.fieldErrors.occasion);
});

test("CM-L5: a form drawn before the categories changed is told to reload", () => {
  const before = occasionIndex(buildCategoryTree(ROWS.map((r) => (r.slug === "personal-memorial" ? { ...r, active: true } : r))));
  const now = occasionIndex(buildCategoryTree(ROWS));
  assert.notEqual(occasionsStamp(before), occasionsStamp(now));
  assert.equal(occasionsStamp(now), occasionsStamp(occasionIndex(buildCategoryTree(ROWS))), "stable for the same list");
  assert.match(occasionsStamp(now), /^[0-9a-f]{8}$/);

  const stale = parseCustomRequestForm(
    validForm({ division: "personal", occasion: "memorial", occasionsStamp: occasionsStamp(before) }),
    now
  );
  assert.ok(!stale.ok);
  assert.equal(stale.fieldErrors.occasion, OCCASIONS_CHANGED_MESSAGE);
  // The list did not change: the ordinary message.
  const wrong = parseCustomRequestForm(
    validForm({ division: "personal", occasion: "nope", occasionsStamp: occasionsStamp(now) }),
    now
  );
  assert.ok(!wrong.ok);
  assert.equal(wrong.fieldErrors.occasion, "Choose an occasion.");
  // A changed list does not disturb a choice that is still valid.
  const fine = parseCustomRequestForm(
    validForm({ division: "personal", occasion: "le-vu-quy", occasionsStamp: occasionsStamp(before) }),
    now
  );
  assert.ok(fine.ok);
  assert.match(read("src/components/custom/CustomRequestForm.tsx"), /name="occasionsStamp"/);
  assert.match(read("src/app/custom/request/page.tsx"), /occasionsStamp=\{occasionsStamp\(occasionIndex\(tree\)\)\}/);
});

// ---------------------------------------------------------------- CM-H2

test("CM-H2: without migration 0008 the tree is read from the older columns, logged once a minute", async () => {
  const logs: string[] = [];
  let clock = 1_000;
  let fullCalls = 0;
  let legacyCalls = 0;
  const readers = {
    full: async (): Promise<CategoryTreeRow[]> => {
      fullCalls += 1;
      throw new Error('column "description" does not exist');
    },
    legacy: async () => {
      legacyCalls += 1;
      return ROWS;
    },
  };
  const state = newTreeReadState();
  const log = (line: string) => logs.push(line);
  const first = await readCategoryTree(readers, state, log, () => clock);
  assert.equal(first.source, "database");
  assert.deepEqual(first.divisions.map((d) => d.slug), ["personal", "business", "living"]);
  assert.equal(
    findTreeSubcategory(first, "personal", "parents-family")?.description,
    referenceDescription("personal", "parents-family"),
    "no description column: the reference text"
  );
  assert.equal(findTreeSubcategory(first, "personal", "le-vu-quy")?.description, null);
  assert.deepEqual(logs, [CATEGORY_TREE_LEGACY_LOG]);
  assert.equal(logs[0].includes("does not exist"), false, "a fixed line, nothing from the error");

  // Within the hold the failing query is not repeated and nothing more is logged.
  clock += LEGACY_READ_HOLD_MS - 1;
  await readCategoryTree(readers, state, log, () => clock);
  assert.equal(fullCalls, 1);
  assert.equal(legacyCalls, 2);
  assert.equal(logs.length, 1);
  // After it, the full read is tried again (the migration may have been applied).
  clock += 2;
  readers.full = async () => {
    fullCalls += 1;
    return ROWS.map((r) => (r.slug === "personal-le-vu-quy" ? { ...r, description: "Tên cô dâu." } : r));
  };
  const healed = await readCategoryTree(readers, state, log, () => clock);
  assert.equal(fullCalls, 2);
  assert.equal(findTreeSubcategory(healed, "personal", "le-vu-quy")?.description, "Tên cô dâu.");
  assert.equal(logs.length, 1);
});

test("CM-H2: a database that cannot be read at all gives the built-in list, never an error", async () => {
  const logs: string[] = [];
  const boom = async (): Promise<CategoryTreeRow[]> => {
    throw new Error("secret connection string");
  };
  const tree = await readCategoryTree({ full: boom, legacy: boom }, newTreeReadState(), (l) => logs.push(l));
  assert.equal(tree.source, "seed");
  assert.deepEqual(tree.divisions.map((d) => d.slug), [...DIVISION_SLUGS]);
  assert.deepEqual(logs, [CATEGORY_TREE_LEGACY_LOG, CATEGORY_TREE_FALLBACK_LOG]);
  assert.equal(logs.join(" ").includes("secret"), false);
});

test("CM-H2: a missing redirect table means no redirect, not an error page", async () => {
  const logs: string[] = [];
  const loadTree = async () => buildCategoryTree(ROWS);
  const missing = await resolveCategoryRedirectPath(
    {
      findTarget: async () => {
        throw new Error('relation "CategorySlugRedirect" does not exist');
      },
      loadTree,
    },
    "living",
    "wall-art",
    (l) => logs.push(l)
  );
  assert.equal(missing, null);
  assert.deepEqual(logs, [CATEGORY_REDIRECT_SKIPPED_LOG]);

  const found = await resolveCategoryRedirectPath(
    { findTarget: async () => ({ division: "personal", storedSlug: "personal-le-vu-quy" }), loadTree },
    "living",
    "old-name",
    (l) => logs.push(l)
  );
  assert.equal(found, "/shop/personal/le-vu-quy");
  // Bad input never reaches the database.
  let asked = 0;
  const counting = { findTarget: async () => ((asked += 1), null), loadTree };
  for (const [division, segment] of [["garden", "x"], ["living", "../x"], ["living", "x".repeat(81)], ["living", ""]]) {
    assert.equal(await resolveCategoryRedirectPath(counting, division, segment, () => {}), null);
  }
  assert.equal(asked, 0);
  assert.equal(logs.length, 1);
});

test("CM-H2: storefront queries name only the columns that existed before 0008", () => {
  const catalog = read("src/lib/catalog/keepsakeCatalog.ts");
  // Reading a whole Category row selects every column of the generated client, the new
  // ones too. Every Category read here is an explicit select.
  assert.equal(/\b(category|parent|children): true\b/.test(catalog), false, "a whole Category row is never read");
  assert.equal(/\b(category|parent|children): \{\s*(include|where: [^\n]*\n\s*include)/.test(catalog), false);
  assert.equal(/\b(description|version|updatedAt)\b/.test(catalog.slice(catalog.indexOf("export async function getCatalogDivision"), catalog.indexOf("export async function listDivisionDesigns"))), false);
  assert.equal(/\bcategory: true\b/.test(read("src/app/studio/page.tsx")), false);
  const store = read("src/lib/catalog/categoryAdminStore.ts");
  const legacy = /LEGACY_CATEGORY_COLUMNS = \[([\s\S]*?)\] as const/.exec(store);
  assert.ok(legacy);
  const names = [...legacy[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  for (const added of ["description", "version", "updatedAt"]) assert.equal(names.includes(added), false, added);
  const baseline = read("prisma/migrations/0000_baseline/migration.sql");
  const table = /CREATE TABLE "Category" \(([\s\S]*?)\n\);/.exec(baseline);
  assert.ok(table);
  for (const name of names) assert.ok(table[1].includes(`"${name}"`), `${name} is a baseline column`);
});

// ---------------------------------------------------------------- CM-M1

test("CM-M1: one listing rule, used by every listing; the design page stays reachable", () => {
  assert.equal(categoryIsListed(null), true, "no category: listed");
  assert.equal(categoryIsListed({ active: true, parent: { active: true } }), true);
  assert.equal(categoryIsListed({ active: false, parent: { active: true } }), false);
  assert.equal(categoryIsListed({ active: true, parent: { active: false } }), false);
  assert.deepEqual(LISTED_CATEGORY_WHERE, {
    OR: [
      { categoryId: null },
      { category: { active: true, OR: [{ parentId: null }, { parent: { active: true } }] } },
    ],
  });

  const catalog = read("src/lib/catalog/keepsakeCatalog.ts");
  const featured = catalog.slice(catalog.indexOf("export async function listFeaturedDesigns"), catalog.indexOf("export async function getCatalogDesign"));
  assert.match(featured, /LISTED_CATEGORY_WHERE/);
  const division = catalog.slice(catalog.indexOf("export async function listDivisionDesigns"), catalog.indexOf("export async function listFeaturedDesigns"));
  assert.match(division, /active: true,\s*parent: \{ slug: divisionSlug, active: true \}/);
  const design = catalog.slice(catalog.indexOf("export async function getCatalogDesign"));
  assert.match(design, /categoryIsListed\(/, "a hidden category is not linked from the design page");
  assert.equal(/where: \{ slug, \.\.\.PUBLIC_DESIGN_WHERE, \.\.\.LISTED/.test(design), false, "the design itself stays reachable");
  assert.match(read("src/lib/custom-orders/request-store.ts"), /LISTED_CATEGORY_WHERE/);

  const page = read("src/app/adm/admin/(panel)/catalog/categories/page.tsx");
  assert.match(page, /Hiding a category removes it from listings\. Its designs keep their own pages\./);
  // CM-L9: with every collection hidden the home page leaves the section out.
  assert.match(read("src/app/page.tsx"), /\{divisions\.length > 0 && \(\s*<section\s+aria-labelledby="home-divisions"/);
});

// ---------------------------------------------------------------- CM-M2

test("CM-M2: a description saved empty stays empty; one never set shows the reference text", () => {
  const reference = referenceDescription("personal", "parents-family");
  assert.ok(reference);
  const tree = (description: string | null) =>
    buildCategoryTree(ROWS.map((r) => (r.slug === "personal-parents-family" ? { ...r, description } : r)));
  assert.equal(findTreeSubcategory(tree(null), "personal", "parents-family")?.description, reference);
  assert.equal(findTreeSubcategory(tree(""), "personal", "parents-family")?.description, null, "cleared on purpose");
  assert.equal(findTreeSubcategory(tree("   "), "personal", "parents-family")?.description, null);
  assert.equal(findTreeSubcategory(tree("Tên cha mẹ."), "personal", "parents-family")?.description, "Tên cha mẹ.");
  // The same for a collection's tagline.
  const cleared = buildCategoryTree(ROWS.map((r) => (r.slug === "personal" ? { ...r, description: "" } : r)));
  assert.equal(cleared.divisions[0].description, null);
  // The seed only fills a description that was never set.
  const seed = read("scripts/seed-keepsakes.ts");
  assert.equal(/description: ""/.test(seed), false);
  assert.match(seed, /where: \{ slug: division\.slug, description: null \}/);
});

// ---------------------------------------------------------------- CM-M3

test("CM-M3: the seed installs the reference set once and never throws over a moved category", () => {
  assert.equal(referenceSeedDecision({ markerExists: false, childCount: 0 }), "install");
  assert.equal(referenceSeedDecision({ markerExists: false, childCount: 4 }), "mark-only");
  // Emptied on purpose after the first run: nothing comes back.
  assert.equal(referenceSeedDecision({ markerExists: true, childCount: 0 }), "skip");
  assert.equal(referenceSeedDecision({ markerExists: true, childCount: 9 }), "skip");
  assert.equal(SEED_INSTALLED_ACTION, "SEED_INSTALLED");

  const seed = read("scripts/seed-keepsakes.ts");
  const step = seed.slice(seed.indexOf("async function seedCategories"), seed.indexOf("async function findSeedCategoryId"));
  assert.match(step, /referenceSeedDecision\(/);
  assert.match(step, /if \(decision === "skip"\) continue;/);
  assert.match(step, /action: SEED_INSTALLED_ACTION/);
  assert.match(step, /skipDuplicates: true/, "an address already in use is skipped, not an error");
  assert.equal(/update: \{\s*\w/.test(step), false, "upserts never update an existing row");
  assert.equal(/OrThrow/.test(seed), false, "a category that moved or was deleted never stops the seed");
  assert.match(seed, /categorySlugRedirect\.findUnique\(/, "a changed address is followed through its redirect");
  // The marker needs no schema change: CategoryChange already has these columns.
  const migration = read("prisma/migrations/0008_category_management/migration.sql");
  for (const column of ["categoryId", "categorySlug", "action", "detail"]) assert.ok(migration.includes(`"${column}"`));
});

// ---------------------------------------------------------------- lows

test("CM-L3 / CM-L4: reserved addresses are refused; full-width letters are kept", () => {
  for (const word of [...DIVISION_SLUGS, "admin", "adm", "api", "cart", "checkout", "custom", "design", "studio", "sitemap"]) {
    assert.equal(isReservedSegment(word), true, word);
    assert.equal(checkTypedSegment(word).ok, false, word);
  }
  assert.equal(isReservedSegment("wall-art"), false);
  const division = checkTypedSegment("Business");
  assert.ok(!division.ok);
  assert.match(division.message, /collection/);
  const route = checkTypedSegment("Cart");
  assert.ok(!route.ok);
  assert.match(route.message, /another page of the shop/);

  assert.equal(categorySegmentFromText("Ａｂｃ ﬁne"), "abc-fine");
  assert.equal(categorySegmentFromText("ＷＡＬＬ　ＡＲＴ"), "wall-art");
  assert.equal(categorySegmentFromText("Đám Cưới"), "dam-cuoi", "Vietnamese still handled");
});
