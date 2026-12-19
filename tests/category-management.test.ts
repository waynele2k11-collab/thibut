/**
 * Category management: the category tree read model, the admin's create / update / move /
 * delete rules (against an in-memory store), the custom request form and the Studio save
 * checked against the live tree, the guard on every action, and migration 0008 against
 * schema.prisma and the columns the database store names.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  changeSubcategoryAddress,
  createSubcategory,
  deleteSubcategory,
  MOVE_NEEDS_CONFIRMATION,
  moveCategoryDesigns,
  moveDivisionPosition,
  moveSubcategoryPosition,
  reviewMoveCategoryDesigns,
  updateDivision,
  updateSubcategory,
  type CategoryAdminDeps,
  type CategoryAdminStore,
  type CategoryChangeEntry,
  type CategoryRecord,
} from "@/lib/catalog/categoryAdmin";
import {
  CATEGORY_DESCRIPTION_MAX,
  CATEGORY_NAME_MAX,
  CATEGORY_SEGMENT_FALLBACK,
  CATEGORY_SEGMENT_MAX,
  categorySegmentCandidate,
  categorySegmentFromText,
  checkCategoryDescription,
  checkCategoryName,
  checkTypedSegment,
  deleteDecision,
  reorderIds,
} from "@/lib/catalog/categoryRules";
import {
  SEED_OCCASION_INDEX,
  buildCategoryTree,
  findTreeDivision,
  findTreeSubcategory,
  occasionIndex,
  seedCategoryTree,
  subcategorySegment,
  type CategoryTreeRow,
} from "@/lib/catalog/categoryTree";
import { DIVISIONS, DIVISION_SLUGS } from "@/lib/catalog/divisions";
import { parseCustomRequestForm } from "@/lib/custom-orders/request-form";
import { validForm } from "./helpers/custom-order-fakes";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

// ---------------------------------------------------------------- tree read model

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

test("tree: the seed tree is the reference list, unchanged", () => {
  const tree = seedCategoryTree();
  assert.equal(tree.source, "seed");
  assert.deepEqual(tree.divisions.map((d) => d.slug), [...DIVISION_SLUGS]);
  for (const [index, division] of DIVISIONS.entries()) {
    assert.deepEqual(
      tree.divisions[index].subcategories.map((s) => [s.slug, s.name, s.description]),
      division.subcategories.map((s) => [s.slug, s.name, s.inputs])
    );
    assert.equal(tree.divisions[index].description, division.tagline);
  }
  const faith = findTreeSubcategory(tree, "living", "faith-blessings");
  assert.equal(faith?.name, "Faith & Blessings");
  assert.equal(faith?.fullSlug, "living-faith-blessings");
});

test("tree: built from rows in shop order, hidden rows left out, admin text wins", () => {
  const tree = buildCategoryTree([
    row({ slug: "living", name: "Home", sortOrder: 0, description: "Admin tagline" }),
    row({ slug: "personal", name: "Personal", sortOrder: 1 }),
    row({ slug: "business", name: "Business", sortOrder: 2, active: false }),
    row({ slug: "living-wall-art", name: "Wall Art", sortOrder: 5, parentSlug: "living" }),
    row({ slug: "living-tranh-chu", name: "Tranh chữ", sortOrder: 1, parentSlug: "living", description: "Chữ, khổ tranh." }),
    row({ slug: "living-tabletops", name: "Tabletops", sortOrder: 2, parentSlug: "living", active: false }),
    row({ slug: "business-signage", name: "Signage", sortOrder: 0, parentSlug: "business" }),
    row({ slug: "living-stray", name: "Stray", sortOrder: 0, parentSlug: "personal" }),
    row({ slug: "orphan", name: "Not a division", sortOrder: 0 }),
  ]);
  assert.equal(tree.source, "database");
  assert.deepEqual(tree.divisions.map((d) => d.slug), ["living", "personal"], "hidden division left out, order from the table");
  const living = tree.divisions[0];
  assert.equal(living.name, "Home");
  assert.equal(living.description, "Admin tagline");
  assert.deepEqual(living.subcategories.map((s) => s.slug), ["tranh-chu", "wall-art"]);
  assert.equal(living.subcategories[0].description, "Chữ, khổ tranh.");
  // A seeded category with no description yet shows the reference text; an admin-made one has none.
  assert.equal(living.subcategories[1].description, DIVISIONS[2].subcategories.find((s) => s.slug === "wall-art")!.inputs);
  assert.equal(tree.divisions[1].description, DIVISIONS[0].tagline);
  assert.deepEqual(tree.divisions[1].subcategories, [], "a row filed under the wrong parent is not listed");

  assert.equal(findTreeDivision(tree, "business"), null);
  assert.equal(findTreeSubcategory(tree, "business", "signage"), null, "a hidden division hides its categories");
  assert.equal(findTreeSubcategory(tree, "living", "tabletops"), null);
  assert.equal(findTreeSubcategory(tree, "living", "faith-blessings"), null, "not in the table, so not in the tree");
  assert.equal(findTreeSubcategory(tree, "living", "tranh-chu")?.id, "id-living-tranh-chu");
  assert.equal(subcategorySegment("living", "living-wall-art"), "wall-art");
});

test("tree: no division rows at all means the seed list; the loader never crashes", () => {
  assert.equal(buildCategoryTree([]).source, "seed");
  assert.equal(buildCategoryTree([row({ slug: "orphan" })]).source, "seed");
  // Every division hidden is a real answer from the database, not a reason to fall back.
  const allHidden = buildCategoryTree(DIVISION_SLUGS.map((slug) => row({ slug, active: false })));
  assert.equal(allHidden.source, "database");
  assert.deepEqual(allHidden.divisions, []);

  const loader = read("src/lib/catalog/categoryTreeLoader.ts");
  assert.match(loader, /import "server-only"/);
  assert.match(loader, /export const loadCategoryTree = cache\(/, "one read per request");
  assert.match(loader, /readCategoryTree\(/, "the tolerant reader, which never throws");
  assert.match(loader, /resolveCategoryRedirectPath\(/);
  assert.match(loader, /const logLine = \(line: string\) => console\.error\(line\);/, "fixed lines only, nothing from the error");
});

test("tree: every live surface reads the tree, none reads the hard-coded subcategory lists", () => {
  const surfaces = [
    "src/app/page.tsx",
    "src/app/shop/[division]/page.tsx",
    "src/app/shop/[division]/[category]/page.tsx",
    "src/app/sitemap.ts",
    "src/app/custom/request/page.tsx",
    // The header lists Shop, Artists and How It Works since 19 Dec 2026; the collections
    // are listed by the Shop page, which reads the tree in its place.
    "src/app/shop/page.tsx",
    "src/components/layout/Footer.tsx",
  ];
  for (const rel of surfaces) {
    const source = read(rel);
    assert.match(source, /loadCategoryTree\(\)/, `${rel} reads the tree`);
    assert.equal(/\bDIVISIONS\b/.test(source), false, `${rel} must not read the hard-coded list`);
  }
  const subcategoryPage = read("src/app/shop/[division]/[category]/page.tsx");
  assert.match(subcategoryPage, /findCategoryRedirectPath/);
  assert.match(subcategoryPage, /permanentRedirect\(/);
  assert.match(subcategoryPage, /notFound\(\)/);
  assert.match(read("src/lib/custom-orders/runtime.ts"), /loadOccasions: async \(\) => occasionIndex\(await loadCategoryTree\(\)\)/);
  assert.match(read("src/lib/custom-orders/submit-request.ts"), /deps\.loadOccasions/);
  assert.match(read("src/lib/studio/sample/catalog-options.ts"), /buildCategoryTree/);
});

// ---------------------------------------------------------------- rules

test("rules: names and descriptions are trimmed, NFC and capped", () => {
  const name = checkCategoryName("  Trân   trọng ​ ");
  assert.ok(name.ok);
  assert.equal(name.value, name.value.normalize("NFC"));
  assert.equal(/​/.test(name.value), false);
  assert.equal(/\s{2}/.test(name.value), false);
  for (const bad of ["", " ", "A", "x".repeat(CATEGORY_NAME_MAX + 1), 7, null, undefined, ["a", "b"]]) {
    assert.equal(checkCategoryName(bad).ok, false, String(bad).slice(0, 20));
  }
  assert.deepEqual(checkCategoryDescription("   "), { ok: true, value: null });
  assert.deepEqual(checkCategoryDescription(undefined), { ok: true, value: null });
  assert.equal(checkCategoryDescription("x".repeat(CATEGORY_DESCRIPTION_MAX + 1)).ok, false);
  const description = checkCategoryDescription("  Chữ, khổ tranh.  ");
  assert.ok(description.ok && description.value === "Chữ, khổ tranh.");
});

test("rules: addresses are made Vietnamese-aware and never empty", () => {
  assert.equal(categorySegmentFromText("Đám Cưới & Lễ Đính Hôn"), "dam-cuoi-le-dinh-hon");
  assert.equal(categorySegmentFromText("Thư pháp – Chữ Phúc"), "thu-phap-chu-phuc");
  assert.equal(categorySegmentFromText("Faith & Blessings"), "faith-blessings");
  assert.equal(categorySegmentFromText("福"), CATEGORY_SEGMENT_FALLBACK);
  assert.equal(categorySegmentFromText("!!!"), CATEGORY_SEGMENT_FALLBACK);
  const long = categorySegmentFromText("từ ".repeat(80));
  assert.ok(long.length <= CATEGORY_SEGMENT_MAX);
  assert.equal(/^-|-$/.test(long), false);
  assert.equal(categorySegmentCandidate("wall-art", 0), "wall-art");
  assert.equal(categorySegmentCandidate("wall-art", 1), "wall-art-2");
  assert.ok(categorySegmentCandidate("x".repeat(CATEGORY_SEGMENT_MAX), 11).length <= CATEGORY_SEGMENT_MAX);

  assert.deepEqual(checkTypedSegment(""), { ok: true, value: null });
  assert.deepEqual(checkTypedSegment(undefined), { ok: true, value: null });
  assert.deepEqual(checkTypedSegment(" Quà Tặng "), { ok: true, value: "qua-tang" });
  assert.equal(checkTypedSegment("///").ok, false);
  assert.equal(checkTypedSegment("living").ok, false, "a division's own name is not a category address");
});

test("rules: reordering and the delete decision", () => {
  assert.deepEqual(reorderIds(["a", "b", "c"], "b", "up"), ["b", "a", "c"]);
  assert.deepEqual(reorderIds(["a", "b", "c"], "b", "down"), ["a", "c", "b"]);
  assert.equal(reorderIds(["a", "b", "c"], "a", "up"), null);
  assert.equal(reorderIds(["a", "b", "c"], "c", "down"), null);
  assert.equal(reorderIds(["a", "b"], "zzz", "up"), null);

  assert.deepEqual(deleteDecision({ designs: 0, requests: 0 }), { allowed: true });
  const withDesigns = deleteDecision({ designs: 3, requests: 9 });
  assert.ok(!withDesigns.allowed && withDesigns.reason === "has-designs");
  assert.match(withDesigns.message, /3 designs/);
  assert.match(withDesigns.message, /Hide it instead/);
  assert.match(withDesigns.message, /move its designs to another category/);
  const withRequests = deleteDecision({ designs: 0, requests: 1 });
  assert.ok(!withRequests.allowed && withRequests.reason === "has-requests");
  assert.match(withRequests.message, /Hide it instead/);
});

// ---------------------------------------------------------------- use cases

interface FakeState {
  rows: CategoryRecord[];
  redirects: Map<string, string>;
  /** Category id to the ids of the designs filed in it. */
  designs: Map<string, string[]>;
  requests: { division: string; occasion: string }[];
  log: CategoryChangeEntry[];
  /** Make the next create() report a unique clash, as a concurrent insert would. */
  clashNextCreate: boolean;
  /** Make the next changeSlug() lose the unique-slug race, as a concurrent insert would. */
  clashNextChange: boolean;
  /** A design or request filed in the category between the admin's check and the delete. */
  beforeRemove: (() => void) | null;
}

/** Category ids are UUIDs; anything else is refused before the store is asked. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function fakeStore(): { deps: CategoryAdminDeps; state: FakeState; byslug: (slug: string) => CategoryRecord } {
  let nextId = 1;
  const state: FakeState = {
    rows: [],
    redirects: new Map(),
    designs: new Map(),
    requests: [],
    log: [],
    clashNextCreate: false,
    clashNextChange: false,
    beforeRemove: null,
  };
  const add = (slug: string, name: string, parent: CategoryRecord | null, sortOrder: number) => {
    const record: CategoryRecord = {
      id: uuid(nextId++),
      slug,
      name,
      description: null,
      active: true,
      sortOrder,
      version: 0,
      parentId: parent?.id ?? null,
      parentSlug: parent?.slug ?? null,
    };
    state.rows.push(record);
    return record;
  };
  const personal = add("personal", "Personal", null, 0);
  add("business", "Business", null, 1);
  const living = add("living", "Living", null, 2);
  add("living-wall-art", "Wall Art", living, 0);
  add("living-tabletops", "Tabletops", living, 1);
  add("living-feng-shui", "Feng Shui", living, 2);
  add("personal-memorial", "Memorial & Pet Memorial", personal, 0);

  const copy = (r: CategoryRecord) => ({ ...r });
  const store: CategoryAdminStore = {
    async findById(id) {
      const found = state.rows.find((r) => r.id === id);
      return found ? copy(found) : null;
    },
    async findBySlug(slug) {
      const found = state.rows.find((r) => r.slug === slug);
      return found ? copy(found) : null;
    },
    async listChildren(parentId) {
      return state.rows
        .filter((r) => r.parentId === parentId)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(copy);
    },
    async findRedirect(fromSlug) {
      const categoryId = state.redirects.get(fromSlug);
      return categoryId ? { categoryId } : null;
    },
    async countDesigns(categoryId) {
      return state.designs.get(categoryId)?.length ?? 0;
    },
    async countRequests(division, segment) {
      return state.requests.filter((r) => r.division === division && r.occasion === segment).length;
    },
    async create(data) {
      if (state.clashNextCreate) {
        state.clashNextCreate = false;
        return null;
      }
      if (state.rows.some((r) => r.slug === data.slug)) return null;
      const parent = state.rows.find((r) => r.id === data.parentId)!;
      const record: CategoryRecord = {
        id: uuid(nextId++),
        slug: data.slug,
        name: data.name,
        description: data.description,
        active: data.active,
        sortOrder: data.sortOrder,
        version: 0,
        parentId: parent.id,
        parentSlug: parent.slug,
      };
      state.rows.push(record);
      return copy(record);
    },
    async update(id, version, data) {
      const found = state.rows.find((r) => r.id === id);
      if (!found || found.version !== version) return false;
      Object.assign(found, data);
      found.version += 1;
      return true;
    },
    async setOrder(orderedIds) {
      orderedIds.forEach((id, index) => {
        const found = state.rows.find((r) => r.id === id);
        if (found) found.sortOrder = index;
      });
    },
    async changeSlug(change) {
      const found = state.rows.find((r) => r.id === change.id);
      if (!found || found.version !== change.version) return "stale";
      if (state.clashNextChange) {
        state.clashNextChange = false;
        return "taken";
      }
      state.redirects.delete(change.toSlug);
      state.redirects.set(change.fromSlug, found.id);
      found.slug = change.toSlug;
      if (change.newParentId) {
        const parent = state.rows.find((r) => r.id === change.newParentId)!;
        found.parentId = parent.id;
        found.parentSlug = parent.slug;
      }
      if (change.newSortOrder !== null) found.sortOrder = change.newSortOrder;
      found.version += 1;
      for (const request of state.requests) {
        if (request.division === change.requestsFrom.division && request.occasion === change.requestsFrom.segment) {
          request.division = change.requestsTo.division;
          request.occasion = change.requestsTo.segment;
        }
      }
      return "changed";
    },
    async moveDesigns(fromId, toId) {
      const moved = state.designs.get(fromId) ?? [];
      if (moved.length === 0) return [];
      state.designs.set(toId, [...(state.designs.get(toId) ?? []), ...moved]);
      state.designs.delete(fromId);
      return [...moved];
    },
    async remove(id, version, requests) {
      state.beforeRemove?.();
      state.beforeRemove = null;
      const index = state.rows.findIndex((r) => r.id === id);
      if (index < 0 || state.rows[index].version !== version) return false;
      if ((state.designs.get(id)?.length ?? 0) > 0) return false;
      if (state.requests.some((r) => r.division === requests.division && r.occasion === requests.segment)) return false;
      state.rows.splice(index, 1);
      for (const [from, target] of state.redirects) if (target === id) state.redirects.delete(from);
      return true;
    },
    async log(entry) {
      state.log.push(entry);
    },
  };
  const byslug = (slug: string) => {
    const found = state.rows.find((r) => r.slug === slug);
    assert.ok(found, `row ${slug}`);
    return found;
  };
  return { deps: { store, adminUserId: "admin-1" }, state, byslug };
}

const NEW = { division: "living", name: "Quà Tặng Tân Gia", description: "", address: "", active: true, position: "end" };
const livingOrder = (state: FakeState) =>
  state.rows
    .filter((r) => r.parentSlug === "living")
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((r) => r.slug);

test("create: address is made from the name, placed last or first, and logged", async () => {
  const { deps, state, byslug } = fakeStore();
  const created = await createSubcategory(deps, { ...NEW, description: "  Tên gia chủ, ngày tân gia. " });
  assert.ok(created.ok, created.message);
  const made = byslug("living-qua-tang-tan-gia");
  assert.equal(made.name, "Quà Tặng Tân Gia");
  assert.equal(made.description, "Tên gia chủ, ngày tân gia.");
  assert.equal(made.active, true);
  assert.equal(livingOrder(state).at(-1), "living-qua-tang-tan-gia");
  assert.equal(state.log.at(-1)?.action, "CREATED");
  assert.equal(state.log.at(-1)?.adminUserId, "admin-1");

  const first = await createSubcategory(deps, { ...NEW, name: "Lobby Art", position: "start", active: false });
  assert.ok(first.ok);
  assert.equal(livingOrder(state)[0], "living-lobby-art");
  assert.equal(byslug("living-lobby-art").active, false);
  // Positions stay a clean 0..n run
  assert.deepEqual(
    state.rows.filter((r) => r.parentSlug === "living").map((r) => r.sortOrder).sort((a, b) => a - b),
    [0, 1, 2, 3, 4]
  );
});

test("create: a clash on an address the admin never typed is solved quietly; a typed clash is named", async () => {
  const { deps, state, byslug } = fakeStore();
  // Same name as an existing category: no address field was shown as wrong, so no error about it.
  const same = await createSubcategory(deps, { ...NEW, name: "Wall Art" });
  assert.ok(same.ok, same.message);
  assert.equal(byslug("living-wall-art-2").name, "Wall Art");
  const again = await createSubcategory(deps, { ...NEW, name: "Wall Art" });
  assert.ok(again.ok);
  byslug("living-wall-art-3");
  // The same segment in another division is a different stored slug, so it is free.
  const elsewhere = await createSubcategory(deps, { ...NEW, division: "business", name: "Wall Art" });
  assert.ok(elsewhere.ok);
  byslug("business-wall-art");
  // A name with no Latin letters still gets an address.
  const han = await createSubcategory(deps, { ...NEW, name: "福禄寿" });
  assert.ok(han.ok, han.message);
  byslug(`living-${CATEGORY_SEGMENT_FALLBACK}`);

  const typed = await createSubcategory(deps, { ...NEW, name: "Table art", address: "Tabletops" });
  assert.deepEqual(typed, { ok: false, message: "That address is already used in this division. Type another, or leave it empty." });
  // An old address that still redirects somewhere is not handed out again by accident.
  state.redirects.set("living-old-home", byslug("living-wall-art").id);
  const overRedirect = await createSubcategory(deps, { ...NEW, name: "Old Home" });
  assert.ok(overRedirect.ok);
  byslug("living-old-home-2");
  const typedOverRedirect = await createSubcategory(deps, { ...NEW, name: "Another", address: "old-home" });
  assert.equal(typedOverRedirect.ok, false);
  // A concurrent insert that takes the address between the check and the write is reported, not thrown.
  state.clashNextCreate = true;
  const raced = await createSubcategory(deps, { ...NEW, name: "Raced" });
  assert.deepEqual(raced, { ok: false, message: "That address was just taken. Try again." });
});

test("create: bad input is refused before anything is written", async () => {
  const { deps, state } = fakeStore();
  const before = state.rows.length;
  for (const bad of [
    { ...NEW, division: "garden" },
    { ...NEW, division: undefined },
    { ...NEW, name: "" },
    { ...NEW, name: "x".repeat(CATEGORY_NAME_MAX + 1) },
    { ...NEW, description: "x".repeat(CATEGORY_DESCRIPTION_MAX + 1) },
    { ...NEW, address: "///" },
    { ...NEW, address: "living" },
    { ...NEW, name: { toString: () => "Object" } },
  ]) {
    const result = await createSubcategory(deps, bad);
    assert.equal(result.ok, false, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal(state.rows.length, before);
  assert.deepEqual(state.log, []);
});

test("update: renaming keeps the address; hide and show are logged; a stale tab is refused", async () => {
  const { deps, state, byslug } = fakeStore();
  const wall = byslug("living-wall-art");
  const renamed = await updateSubcategory(deps, {
    id: wall.id,
    version: "0",
    name: "Tranh Treo Tường",
    description: "Khổ, chủ đề.",
    active: true,
  });
  assert.ok(renamed.ok, renamed.message);
  assert.equal(wall.slug, "living-wall-art", "the address does not move on a rename");
  assert.equal(wall.name, "Tranh Treo Tường");
  assert.equal(wall.description, "Khổ, chủ đề.");
  assert.equal(state.redirects.size, 0);
  assert.equal(state.log.at(-1)?.action, "UPDATED");

  // The first tab's form still carries version 0
  const stale = await updateSubcategory(deps, { id: wall.id, version: "0", name: "Old tab", description: "", active: true });
  assert.deepEqual(stale, { ok: false, message: "This category was changed in another tab. Reload the page and try again." });
  assert.equal(wall.name, "Tranh Treo Tường");

  const hidden = await updateSubcategory(deps, { id: wall.id, version: "1", name: wall.name, description: "Khổ, chủ đề.", active: false });
  assert.ok(hidden.ok);
  assert.equal(wall.active, false);
  assert.equal(state.log.at(-1)?.action, "HIDDEN");
  const shown = await updateSubcategory(deps, { id: wall.id, version: "2", name: wall.name, description: "", active: true });
  assert.ok(shown.ok);
  assert.equal(wall.description, "", "a cleared description is saved as empty, not as never set");
  assert.equal(state.log.at(-1)?.action, "SHOWN");

  for (const version of ["", "abc", "-1", "1.5", undefined]) {
    assert.equal((await updateSubcategory(deps, { id: wall.id, version, name: "Nope", description: "", active: true })).ok, false);
  }
  // A division is not a subcategory, and an unknown id is not found.
  assert.equal((await updateSubcategory(deps, { id: byslug("living").id, version: "0", name: "Nope", description: "", active: true })).ok, false);
  assert.equal((await updateSubcategory(deps, { id: uuid(999), version: "0", name: "Nope", description: "", active: true })).ok, false);
  assert.equal(byslug("living").name, "Living");
});

test("change address: the old address redirects, custom requests follow, clashes are refused", async () => {
  const { deps, state, byslug } = fakeStore();
  const wall = byslug("living-wall-art");
  state.requests.push({ division: "living", occasion: "wall-art" }, { division: "living", occasion: "tabletops" });

  const changed = await changeSubcategoryAddress(deps, { id: wall.id, version: "0", address: "Tranh Tường", division: "" });
  assert.ok(changed.ok, changed.message);
  assert.equal(wall.slug, "living-tranh-tuong");
  assert.equal(state.redirects.get("living-wall-art"), wall.id);
  assert.deepEqual(state.requests[0], { division: "living", occasion: "tranh-tuong" });
  assert.deepEqual(state.requests[1], { division: "living", occasion: "tabletops" });
  assert.equal(state.log.at(-1)?.action, "ADDRESS_CHANGED");

  // Going back to its own old address is allowed and clears that redirect.
  const back = await changeSubcategoryAddress(deps, { id: wall.id, version: "1", address: "wall-art", division: "" });
  assert.ok(back.ok, back.message);
  assert.equal(wall.slug, "living-wall-art");
  assert.equal(state.redirects.has("living-wall-art"), false);
  assert.equal(state.redirects.get("living-tranh-tuong"), wall.id);

  // Another category cannot take an address that still redirects to this one, or a live one.
  const tabletops = byslug("living-tabletops");
  const taken = await changeSubcategoryAddress(deps, { id: tabletops.id, version: "0", address: "tranh-tuong", division: "" });
  assert.deepEqual(taken, { ok: false, message: "That address is already used. Type another." });
  const live = await changeSubcategoryAddress(deps, { id: tabletops.id, version: "0", address: "feng-shui", division: "" });
  assert.equal(live.ok, false);
  const same = await changeSubcategoryAddress(deps, { id: tabletops.id, version: "0", address: "tabletops", division: "" });
  assert.equal(same.ok, false);
  assert.equal(tabletops.slug, "living-tabletops");

  // Left empty: the address is made from the current name.
  await updateSubcategory(deps, { id: tabletops.id, version: "0", name: "Mặt Bàn", description: "", active: true });
  const fromName = await changeSubcategoryAddress(deps, { id: tabletops.id, version: "1", address: "", division: "" });
  assert.ok(fromName.ok, fromName.message);
  assert.equal(tabletops.slug, "living-mat-ban");
  assert.equal(state.redirects.get("living-tabletops"), tabletops.id);

  const stale = await changeSubcategoryAddress(deps, { id: tabletops.id, version: "1", address: "elsewhere", division: "" });
  assert.equal(stale.ok, false);
  assert.equal(tabletops.slug, "living-mat-ban");
});

test("move to another division: new address, redirect, last in the new division, requests follow", async () => {
  const { deps, state, byslug } = fakeStore();
  const feng = byslug("living-feng-shui");
  state.designs.set(feng.id, ["d1", "d2", "d3", "d4"]);
  state.requests.push({ division: "living", occasion: "feng-shui" });

  const moved = await changeSubcategoryAddress(deps, { id: feng.id, version: "0", address: "", division: "personal" });
  assert.ok(moved.ok, moved.message);
  assert.equal(feng.slug, "personal-feng-shui");
  assert.equal(feng.parentSlug, "personal");
  assert.equal(feng.parentId, byslug("personal").id);
  assert.equal(state.redirects.get("living-feng-shui"), feng.id);
  assert.deepEqual(state.requests[0], { division: "personal", occasion: "feng-shui" });
  assert.equal(state.designs.get(feng.id)?.length, 4, "its designs stay with it");
  assert.equal(state.log.at(-1)?.action, "MOVED_DIVISION");
  const personalOrder = state.rows.filter((r) => r.parentSlug === "personal").sort((a, b) => a.sortOrder - b.sortOrder);
  assert.equal(personalOrder.at(-1)?.slug, "personal-feng-shui");

  // A segment already used in the target division gets the next free one instead of an error.
  const memorialTwin = await createSubcategory(deps, { ...NEW, name: "Memorial", address: "memorial" });
  assert.ok(memorialTwin.ok);
  const twin = byslug("living-memorial");
  const twinMoved = await changeSubcategoryAddress(deps, { id: twin.id, version: "0", address: "", division: "personal" });
  assert.ok(twinMoved.ok, twinMoved.message);
  assert.equal(twin.slug, "personal-memorial-2");

  assert.equal((await changeSubcategoryAddress(deps, { id: twin.id, version: "1", address: "", division: "garden" })).ok, false);
});

test("reorder: up and down swap neighbours; the ends say so", async () => {
  const { deps, state, byslug } = fakeStore();
  const tabletops = byslug("living-tabletops");
  assert.ok((await moveSubcategoryPosition(deps, { id: tabletops.id, direction: "up" })).ok);
  assert.deepEqual(livingOrder(state), ["living-tabletops", "living-wall-art", "living-feng-shui"]);
  assert.equal(state.log.at(-1)?.action, "REORDERED");
  const atTop = await moveSubcategoryPosition(deps, { id: tabletops.id, direction: "up" });
  assert.deepEqual(atTop, { ok: false, message: "Tabletops is already first." });
  assert.ok((await moveSubcategoryPosition(deps, { id: tabletops.id, direction: "down" })).ok);
  assert.ok((await moveSubcategoryPosition(deps, { id: tabletops.id, direction: "down" })).ok);
  assert.deepEqual(livingOrder(state), ["living-wall-art", "living-feng-shui", "living-tabletops"]);
  assert.equal((await moveSubcategoryPosition(deps, { id: tabletops.id, direction: "down" })).ok, false);
  assert.equal((await moveSubcategoryPosition(deps, { id: tabletops.id, direction: "sideways" })).ok, false);
  assert.equal((await moveSubcategoryPosition(deps, { id: byslug("living").id, direction: "up" })).ok, false);
});

test("delete: refused while designs or requests refer to it; bulk move, then delete works", async () => {
  const { deps, state, byslug } = fakeStore();
  const wall = byslug("living-wall-art");
  const tabletops = byslug("living-tabletops");
  state.designs.set(wall.id, ["design-a", "design-b"]);
  state.designs.set(tabletops.id, ["design-c"]);
  const rowsBefore = state.rows.length;

  const unconfirmed = await deleteSubcategory(deps, { id: wall.id, version: "0", confirmed: false });
  assert.deepEqual(unconfirmed, { ok: false, message: "Tick the box to confirm before deleting." });

  const refused = await deleteSubcategory(deps, { id: wall.id, version: "0", confirmed: true });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /2 designs/);
  assert.match(refused.message, /Hide it instead/);
  assert.match(refused.message, /move its designs/);
  assert.equal(state.rows.length, rowsBefore);
  assert.equal(state.designs.get(wall.id)?.length, 2, "designs are never deleted with a category");

  // Bulk move: every design goes to the target, none is lost.
  const yes = { confirmed: true };
  assert.equal((await moveCategoryDesigns(deps, { fromId: wall.id, toId: wall.id, ...yes })).ok, false);
  assert.equal((await moveCategoryDesigns(deps, { fromId: wall.id, toId: uuid(999), ...yes })).ok, false);
  assert.equal((await moveCategoryDesigns(deps, { fromId: wall.id, toId: "'; DROP TABLE", ...yes })).ok, false);
  assert.equal((await moveCategoryDesigns(deps, { fromId: wall.id, toId: "", ...yes })).ok, false, "no target is preselected");
  assert.equal((await moveCategoryDesigns(deps, { fromId: wall.id, toId: byslug("living").id, ...yes })).ok, false, "a division holds no designs");

  // The review step names both categories and the count, and changes nothing.
  const review = await reviewMoveCategoryDesigns(deps, { fromId: wall.id, toId: tabletops.id });
  assert.ok(review.ok);
  assert.deepEqual([review.fromName, review.toName, review.count], ["Wall Art", "Tabletops", 2]);
  assert.equal((await reviewMoveCategoryDesigns(deps, { fromId: wall.id, toId: wall.id })).ok, false);
  assert.equal((await reviewMoveCategoryDesigns(deps, { fromId: tabletops.id, toId: "" })).ok, false);
  // Without the tick nothing moves and nothing is logged.
  const logBefore = state.log.length;
  const unticked = await moveCategoryDesigns(deps, { fromId: wall.id, toId: tabletops.id, confirmed: false });
  assert.deepEqual(unticked, { ok: false, message: MOVE_NEEDS_CONFIRMATION });
  assert.deepEqual(state.designs.get(wall.id), ["design-a", "design-b"]);
  assert.equal(state.log.length, logBefore);

  const moved = await moveCategoryDesigns(deps, { fromId: wall.id, toId: tabletops.id, ...yes });
  assert.ok(moved.ok, moved.message);
  assert.deepEqual(state.designs.get(tabletops.id), ["design-c", "design-a", "design-b"]);
  assert.equal(state.designs.get(wall.id), undefined);
  const moveEntry = state.log.at(-1)!;
  assert.equal(moveEntry.action, "DESIGNS_MOVED");
  // Enough to reverse the move by hand: both categories and every design id.
  for (const part of ["Wall Art", "living-wall-art", "Tabletops", "living-tabletops", "design-a", "design-b"]) {
    assert.ok(moveEntry.detail.includes(part), part);
  }
  assert.equal(moveEntry.detail.includes("design-c"), false, "only the designs that moved");
  assert.equal((await moveCategoryDesigns(deps, { fromId: wall.id, toId: tabletops.id, ...yes })).ok, false, "nothing left to move");

  // A custom request still names it: refused, with hiding offered.
  state.requests.push({ division: "living", occasion: "wall-art" });
  const requested = await deleteSubcategory(deps, { id: wall.id, version: "0", confirmed: true });
  assert.equal(requested.ok, false);
  assert.match(requested.message, /1 custom request names this category/);
  assert.match(requested.message, /Hide it instead/);
  state.requests.length = 0;

  assert.equal((await deleteSubcategory(deps, { id: wall.id, version: "7", confirmed: true })).ok, false, "stale version");
  const deleted = await deleteSubcategory(deps, { id: wall.id, version: "0", confirmed: true });
  assert.ok(deleted.ok, deleted.message);
  assert.equal(state.rows.some((r) => r.id === wall.id), false);
  assert.equal(state.rows.length, rowsBefore - 1);
  assert.equal(state.designs.get(tabletops.id)?.length, 3);
  const entry = state.log.at(-1)!;
  assert.equal(entry.action, "DELETED");
  assert.equal(entry.categorySlug, "living-wall-art");

  // A design attached between the check and the delete: the store refuses, nothing is lost.
  const feng = byslug("living-feng-shui");
  const racing: CategoryAdminDeps = {
    ...deps,
    store: { ...deps.store, countDesigns: async () => 0 },
  };
  state.designs.set(feng.id, ["design-late"]);
  const raced = await deleteSubcategory(racing, { id: feng.id, version: "0", confirmed: true });
  assert.equal(raced.ok, false);
  assert.ok(state.rows.some((r) => r.id === feng.id));
  assert.deepEqual(state.designs.get(feng.id), ["design-late"], "the design keeps its category");

  // A custom request sent between the check and the delete: same answer, the category stays.
  const memorial = byslug("personal-memorial");
  state.beforeRemove = () => state.requests.push({ division: "personal", occasion: "memorial" });
  const racedRequest = await deleteSubcategory(deps, { id: memorial.id, version: "0", confirmed: true });
  assert.equal(racedRequest.ok, false);
  assert.ok(state.rows.some((r) => r.id === memorial.id));
  assert.equal(state.log.some((e) => e.action === "DELETED" && e.categoryId === memorial.id), false);

  // Divisions cannot be deleted through this at all.
  assert.equal((await deleteSubcategory(deps, { id: byslug("living").id, version: "0", confirmed: true })).ok, false);
  assert.ok(state.rows.some((r) => r.slug === "living"));
});

test("divisions: rename, describe, hide and reorder; never a subcategory through the division path", async () => {
  const { deps, state, byslug } = fakeStore();
  const living = byslug("living");
  const renamed = await updateDivision(deps, { id: living.id, version: "0", name: "Nhà & Không Gian", description: "Tranh, mặt bàn.", active: true });
  assert.ok(renamed.ok, renamed.message);
  assert.equal(living.slug, "living", "a division's address never changes");
  assert.equal(living.name, "Nhà & Không Gian");
  assert.equal(living.description, "Tranh, mặt bàn.");
  const hidden = await updateDivision(deps, { id: living.id, version: "1", name: living.name, description: "", active: false });
  assert.ok(hidden.ok);
  assert.equal(living.active, false);
  assert.equal(state.log.at(-1)?.action, "HIDDEN");
  assert.equal((await updateDivision(deps, { id: living.id, version: "0", name: "Stale", description: "", active: true })).ok, false);
  assert.equal((await updateDivision(deps, { id: byslug("living-wall-art").id, version: "0", name: "Nope", description: "", active: true })).ok, false);
  assert.equal((await updateDivision(deps, { id: living.id, version: "2", name: "", description: "", active: true })).ok, false);

  const order = () => state.rows.filter((r) => r.parentId === null).sort((a, b) => a.sortOrder - b.sortOrder).map((r) => r.slug);
  assert.ok((await moveDivisionPosition(deps, { id: living.id, direction: "up" })).ok);
  assert.deepEqual(order(), ["personal", "living", "business"]);
  assert.equal((await moveDivisionPosition(deps, { id: byslug("personal").id, direction: "up" })).ok, false);
  assert.equal((await moveDivisionPosition(deps, { id: byslug("living-wall-art").id, direction: "up" })).ok, false);

  // There is no use case, action or store method that adds or removes a division.
  const useCases = read("src/lib/catalog/categoryAdmin.ts");
  assert.equal(/export async function (createDivision|deleteDivision)/.test(useCases), false);
  const page = read("src/app/adm/admin/(panel)/catalog/categories/page.tsx");
  assert.match(page, /but not add or delete one/);
});

// ---------------------------------------------------------------- custom request form against the live tree

test("custom form: the occasion and division are checked against the live tree, not the built-in list", () => {
  const tree = buildCategoryTree([
    row({ slug: "personal", name: "Personal" }),
    row({ slug: "living", name: "Living", sortOrder: 1 }),
    row({ slug: "business", name: "Business", sortOrder: 2, active: false }),
    row({ slug: "personal-parents-family", name: "Parents & Family", parentSlug: "personal" }),
    row({ slug: "personal-le-vu-quy", name: "Lễ Vu Quy", parentSlug: "personal", sortOrder: 1 }),
    row({ slug: "personal-memorial", name: "Memorial", parentSlug: "personal", sortOrder: 2, active: false }),
    row({ slug: "business-signage", name: "Signage", parentSlug: "business" }),
  ]);
  const live = occasionIndex(tree);
  assert.deepEqual(Object.keys(live), ["personal", "living"]);
  assert.deepEqual(live.personal, ["parents-family", "le-vu-quy"]);

  // The helper's form is valid against both lists.
  assert.equal(parseCustomRequestForm(validForm()).ok, true);
  assert.equal(parseCustomRequestForm(validForm(), live).ok, true);

  // Added in admin: accepted live, unknown to the built-in list.
  const added = parseCustomRequestForm(validForm({ division: "personal", occasion: "le-vu-quy" }), live);
  assert.ok(added.ok && added.input.occasion === "le-vu-quy");
  assert.equal(parseCustomRequestForm(validForm({ division: "personal", occasion: "le-vu-quy" })).ok, false);

  // Hidden or deleted in admin: refused live even though the built-in list still names it.
  for (const occasion of ["memorial", "graduation"]) {
    assert.equal(parseCustomRequestForm(validForm({ division: "personal", occasion })).ok, true, occasion);
    const refused = parseCustomRequestForm(validForm({ division: "personal", occasion }), live);
    assert.ok(!refused.ok && refused.fieldErrors.occasion, occasion);
  }
  // A hidden division is refused with the division's own message.
  const hiddenDivision = parseCustomRequestForm(validForm({ division: "business", occasion: "other" }), live);
  assert.ok(!hiddenDivision.ok);
  assert.equal(hiddenDivision.fieldErrors.division, "Choose what the piece is for.");
  // "Something else" is always allowed in a visible division, including one with no categories.
  const other = parseCustomRequestForm(validForm({ division: "living", occasion: "other" }), live);
  assert.ok(other.ok && other.input.occasion === null);
  // An occasion of another division is not this division's.
  assert.equal(parseCustomRequestForm(validForm({ division: "living", occasion: "parents-family" }), live).ok, false);
  // Prototype names are not divisions.
  for (const division of ["__proto__", "constructor", "toString"]) {
    assert.equal(parseCustomRequestForm(validForm({ division, occasion: "other" }), live).ok, false, division);
  }
  assert.deepEqual(Object.keys(SEED_OCCASION_INDEX), [...DIVISION_SLUGS]);
});

// ---------------------------------------------------------------- guard, wiring, migration

test("every category action checks the administrator first, validates on the server and refreshes the shop", () => {
  const source = read("src/app/actions/category-admin.ts");
  assert.match(source, /^"use server";/);
  const starts = [...source.matchAll(/^export async function (\w+)/gm)];
  assert.deepEqual(
    starts.map((m) => m[1]).sort(),
    [
      "changeSubcategoryAddressFormAction",
      "createSubcategoryFormAction",
      "deleteSubcategoryFormAction",
      "moveCategoryDesignsFormAction",
      "moveDivisionPositionFormAction",
      "moveSubcategoryPositionFormAction",
      "reviewMoveCategoryDesignsFormAction",
      "updateDivisionFormAction",
      "updateSubcategoryFormAction",
    ]
  );
  starts.forEach((match, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].index! : source.length;
    const body = source.slice(match.index!, end);
    const firstStatement = body.slice(body.indexOf("{") + 1).trim();
    assert.match(firstStatement, /^const admin = await requireAdmin\(\);/, `${match[1]}: guard is the first statement`);
    // The review step changes nothing, so it has nothing to log.
    if (match[1] !== "reviewMoveCategoryDesignsFormAction") {
      assert.match(body, /admin\.id/, `${match[1]}: the change is logged against the administrator`);
    }
  });
  assert.match(source, /revalidatePath\("\/", "layout"\)/);
  // The old unguarded-by-version category actions are gone.
  const old = read("src/app/actions/keepsake-admin.ts");
  assert.equal(/export async function (createCategoryFormAction|updateCategoryFormAction)/.test(old), false);

  const page = read("src/app/adm/admin/(panel)/catalog/categories/page.tsx");
  assert.ok(page.indexOf("await requireAdmin();") > 0);
  assert.ok(page.indexOf("await requireAdmin();") < page.indexOf("await loadAdminCategoryListing("), "guard before any read");
  for (const action of starts.map((m) => m[1])) assert.match(page, new RegExp(`action=\\{${action}\\}`), action);
  assert.match(page, /name="version"/);
  assert.match(page, /name="confirm"/);
  assert.match(page, /aria-label=\{`Move \$\{category\.name\} up`\}/);
  assert.equal(/onClick|"use client"/.test(page), false, "plain forms: every control works from the keyboard without script");
});

function schemaFields(schema: string, model: string) {
  const block = new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
  assert.ok(block, `model ${model}`);
  const fields: { name: string; type: string; optional: boolean; rest: string }[] = [];
  for (const line of block[1].split("\n")) {
    const match = /^\s+(\w+)\s+(\w+)(\?)?(\[\])?(.*)$/.exec(line);
    if (!match || match[4]) continue;
    if (!["String", "Int", "Boolean", "DateTime"].includes(match[2])) continue;
    fields.push({ name: match[1], type: match[2], optional: Boolean(match[3]), rest: match[5] });
  }
  return fields;
}

const SQL_TYPE: Record<string, RegExp> = {
  String: /^TEXT\b/,
  Int: /^INTEGER\b/,
  Boolean: /^BOOLEAN\b/,
  DateTime: /^TIMESTAMP\(3\)/,
};

function listed(store: string, constant: string): string[] {
  const found = new RegExp(`${constant} = \\[([\\s\\S]*?)\\] as const`).exec(store);
  assert.ok(found, constant);
  return [...found[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
}

test("migration 0008 is additive and matches schema.prisma and the columns the store names", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read("prisma/migrations/0008_category_management/migration.sql");
  const store = read("src/lib/catalog/categoryAdminStore.ts");

  // Additive only: nothing is dropped, renamed or retyped, and earlier migrations are untouched.
  assert.equal(/\bDROP\b|\bRENAME\b|ALTER COLUMN|\bTRUNCATE\b|\bDELETE FROM\b/i.test(migration), false);
  for (const earlier of ["0006", "0007"]) {
    const dir = fs.readdirSync(path.join(REPO_ROOT, "prisma/migrations")).find((name) => name.startsWith(earlier));
    assert.ok(dir, `migration ${earlier} still present`);
    assert.equal(/CategorySlugRedirect|CategoryChange/.test(read(`prisma/migrations/${dir}/migration.sql`)), false);
  }

  // New Category columns
  const added: Record<string, string> = {};
  for (const match of migration.matchAll(/^ALTER TABLE "Category" ADD COLUMN\s+"(\w+)"\s+([^;\n]+);$/gm)) {
    added[match[1]] = match[2].trim();
  }
  assert.equal([...migration.matchAll(/^ALTER TABLE "(\w+)" ADD COLUMN/gm)].every((m) => m[1] === "Category"), true);
  assert.deepEqual(Object.keys(added).sort(), ["description", "updatedAt", "version"]);
  const categoryFields = schemaFields(schema, "Category");
  for (const name of Object.keys(added)) {
    const field = categoryFields.find((f) => f.name === name);
    assert.ok(field, `Category.${name} in schema`);
    assert.match(added[name], SQL_TYPE[field.type], name);
    assert.equal(/NOT NULL/.test(added[name]), !field.optional, `${name}: nullability`);
    // A NOT NULL column added to a table with rows needs a default.
    if (!field.optional) assert.match(added[name], / DEFAULT /, `${name}: default for existing rows`);
  }
  assert.deepEqual(listed(store, "CATEGORY_COLUMNS").sort(), categoryFields.map((f) => f.name).sort());

  // New tables
  for (const [model, constant] of [
    ["CategorySlugRedirect", "CATEGORY_REDIRECT_COLUMNS"],
    ["CategoryChange", "CATEGORY_CHANGE_COLUMNS"],
  ] as const) {
    const fields = schemaFields(schema, model);
    const table = new RegExp(`CREATE TABLE "${model}" \\(([\\s\\S]*?)\\n\\);`).exec(migration);
    assert.ok(table, `CREATE TABLE ${model}`);
    const columns: Record<string, string> = {};
    for (const line of table[1].split("\n")) {
      const column = /^\s+"(\w+)"\s+(.+?),?$/.exec(line);
      if (column) columns[column[1]] = column[2];
    }
    assert.deepEqual(Object.keys(columns).sort(), fields.map((f) => f.name).sort(), `${model}: columns`);
    for (const field of fields) {
      assert.match(columns[field.name], SQL_TYPE[field.type], `${model}.${field.name}`);
      assert.equal(/NOT NULL/.test(columns[field.name]), !field.optional, `${model}.${field.name}: nullability`);
    }
    assert.match(migration, new RegExp(`CONSTRAINT "${model}_pkey" PRIMARY KEY \\("id"\\)`));
    assert.deepEqual(listed(store, constant).sort(), fields.map((f) => f.name).sort(), `${constant}`);
    const block = new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`).exec(schema)![1];
    for (const match of block.matchAll(/@@index\(\[([^\]]+)\]\)/g)) {
      const names = match[1].split(",").map((part) => part.trim());
      assert.ok(
        migration.includes(`CREATE INDEX "${model}_${names.join("_")}_idx" ON "${model}"(${names.map((n) => `"${n}"`).join(", ")})`),
        `${model}: index on ${names.join(", ")}`
      );
    }
  }
  assert.ok(migration.includes('CREATE UNIQUE INDEX "CategorySlugRedirect_fromSlug_key" ON "CategorySlugRedirect"("fromSlug")'));
  // A redirect goes with its category; designs are never cascade-deleted with one.
  assert.match(migration, /"CategorySlugRedirect_categoryId_fkey" FOREIGN KEY \("categoryId"\) REFERENCES "Category"\("id"\) ON DELETE CASCADE/);
  assert.match(
    read("prisma/migrations/0000_baseline/migration.sql"),
    /"Design_categoryId_fkey" FOREIGN KEY \("categoryId"\) REFERENCES "Category"\("id"\) ON DELETE SET NULL/
  );
  assert.equal(/Design_categoryId_fkey/.test(migration), false, "the design link is left as it is");
  // The store's delete is conditional on the version and on no design being attached.
  const remove = store.slice(store.indexOf("async remove("));
  assert.match(remove.slice(0, 1600), /version/);
  assert.match(remove.slice(0, 1600), /designs: \{ none: \{\} \}/);
  assert.match(remove.slice(0, 1600), /isolationLevel: "Serializable"/, "the checks and the delete are one transaction");
  assert.equal(/"CategoryChange_categoryId_fkey"/.test(migration), false, "the log outlives a deleted category");
});

