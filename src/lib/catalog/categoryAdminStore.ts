import "server-only";
/**
 * Database behind category administration and the category tree. The delegates are typed
 * by hand so the tables and columns this file relies on are visible in one place;
 * tests/category-management.test.ts pins them against prisma/schema.prisma and the 0008
 * migration.
 */
import prisma from "@/lib/prisma";
import type {
  CategoryAdminStore,
  CategoryChangeEntry,
  CategoryRecord,
} from "@/lib/catalog/categoryAdmin";
import type { CategoryTreeRow } from "@/lib/catalog/categoryTree";
import { removeVietnameseText, saveVietnameseChange } from "@/lib/catalog/vietnameseTextStore";

/** The columns of Category this file reads and writes. */
export const CATEGORY_COLUMNS = [
  "id",
  "parentId",
  "slug",
  "name",
  "active",
  "sortOrder",
  "description",
  "version",
  "updatedAt",
] as const;
/** The columns of CategorySlugRedirect (migration 0008). */
export const CATEGORY_REDIRECT_COLUMNS = ["id", "fromSlug", "categoryId", "createdAt"] as const;
/** The columns of CategoryChange (migration 0008). */
export const CATEGORY_CHANGE_COLUMNS = [
  "id",
  "categoryId",
  "categorySlug",
  "action",
  "detail",
  "adminUserId",
  "createdAt",
] as const;

interface CategoryRow {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  active: boolean;
  sortOrder: number;
  description: string | null;
  version: number;
  parent?: { slug: string } | null;
}

const ROW_SELECT = {
  id: true,
  parentId: true,
  slug: true,
  name: true,
  active: true,
  sortOrder: true,
  description: true,
  version: true,
  parent: { select: { slug: true } },
} as const;

/**
 * The columns Category had before migration 0008. The shop reads the tree with these when
 * the new columns are not there yet, so it keeps working if the code goes live first.
 */
export const LEGACY_CATEGORY_COLUMNS = ["id", "parentId", "slug", "name", "active", "sortOrder"] as const;
const LEGACY_ROW_SELECT = {
  id: true,
  parentId: true,
  slug: true,
  name: true,
  active: true,
  sortOrder: true,
  parent: { select: { slug: true } },
} as const;
type LegacyCategoryRow = Omit<CategoryRow, "description" | "version">;

type Where = Record<string, unknown>;

interface CategoryDelegate {
  findUnique(args: { where: Where; select: typeof ROW_SELECT }): Promise<CategoryRow | null>;
  findMany(args: {
    where?: Where;
    select: typeof ROW_SELECT;
    orderBy?: Array<Record<string, "asc" | "desc">>;
  }): Promise<CategoryRow[]>;
  findMany(args: {
    select: typeof LEGACY_ROW_SELECT;
    orderBy?: Array<Record<string, "asc" | "desc">>;
  }): Promise<LegacyCategoryRow[]>;
  create(args: { data: Record<string, unknown>; select: typeof ROW_SELECT }): Promise<CategoryRow>;
  update(args: { where: Where; data: Record<string, unknown> }): Promise<unknown>;
  updateMany(args: { where: Where; data: Record<string, unknown> }): Promise<{ count: number }>;
  deleteMany(args: { where: Where }): Promise<{ count: number }>;
}

interface RedirectDelegate {
  findUnique(args: {
    where: { fromSlug: string };
    select: { categoryId: true; category?: { select: typeof ROW_SELECT } };
  }): Promise<{ categoryId: string; category?: CategoryRow } | null>;
  upsert(args: {
    where: { fromSlug: string };
    update: { categoryId: string };
    create: { fromSlug: string; categoryId: string };
  }): Promise<unknown>;
  deleteMany(args: { where: Where }): Promise<{ count: number }>;
}

interface ChangeDelegate {
  create(args: { data: CategoryChangeEntry }): Promise<unknown>;
  findMany(args: {
    orderBy: { createdAt: "desc" };
    take: number;
    select: { id: true; action: true; detail: true; createdAt: true };
  }): Promise<Array<{ id: string; action: string; detail: string; createdAt: Date }>>;
}

interface DesignDelegate {
  count(args: { where: Where }): Promise<number>;
  findMany(args: { where: Where; select: { id: true } }): Promise<Array<{ id: string }>>;
  updateMany(args: { where: Where; data: Record<string, unknown> }): Promise<{ count: number }>;
  groupBy(args: {
    by: ["categoryId", "status"];
    where: Where;
    _count: { _all: true };
  }): Promise<Array<{ categoryId: string | null; status: string; _count: { _all: number } }>>;
}

interface RequestDelegate {
  count(args: { where: Where }): Promise<number>;
  updateMany(args: { where: Where; data: Record<string, unknown> }): Promise<{ count: number }>;
  groupBy(args: {
    by: ["division", "occasion"];
    _count: { _all: true };
  }): Promise<Array<{ division: string; occasion: string | null; _count: { _all: number } }>>;
}

interface CategoryDb {
  category: CategoryDelegate;
  categorySlugRedirect: RedirectDelegate;
  categoryChange: ChangeDelegate;
  design: DesignDelegate;
  designRequest: RequestDelegate;
  $transaction<T>(
    run: (tx: CategoryDb) => Promise<T>,
    options?: { isolationLevel: "Serializable" }
  ): Promise<T>;
  $transaction(steps: Promise<unknown>[]): Promise<unknown[]>;
}

function db(): CategoryDb {
  return prisma as unknown as CategoryDb;
}

function toRecord(row: CategoryRow): CategoryRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    active: row.active,
    sortOrder: row.sortOrder,
    version: row.version,
    parentId: row.parentId,
    parentSlug: row.parent?.slug ?? null,
  };
}

const IN_ORDER: Record<string, "asc" | "desc">[] = [{ sortOrder: "asc" }, { name: "asc" }];

/** True for the database's "unique value already exists" error. */
function isUniqueClash(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/** True when two transactions touched the same rows and the database refused one of them. */
function isWriteConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2034";
}

export const prismaCategoryAdminStore: CategoryAdminStore = {
  async findById(id) {
    const row = await db().category.findUnique({ where: { id }, select: ROW_SELECT });
    return row ? toRecord(row) : null;
  },
  async findBySlug(slug) {
    const row = await db().category.findUnique({ where: { slug }, select: ROW_SELECT });
    return row ? toRecord(row) : null;
  },
  async listChildren(parentId) {
    const rows = await db().category.findMany({
      where: { parentId },
      select: ROW_SELECT,
      orderBy: IN_ORDER,
    });
    return rows.map(toRecord);
  },
  async findRedirect(fromSlug) {
    return db().categorySlugRedirect.findUnique({ where: { fromSlug }, select: { categoryId: true } });
  },
  async countDesigns(categoryId) {
    return db().design.count({ where: { categoryId } });
  },
  async countRequests(division, segment) {
    return db().designRequest.count({ where: { division, occasion: segment } });
  },
  async create(data) {
    try {
      const row = await db().category.create({ data, select: ROW_SELECT });
      return toRecord(row);
    } catch (error: unknown) {
      if (isUniqueClash(error)) return null;
      throw error;
    }
  },
  async update(id, version, data) {
    const result = await db().category.updateMany({
      where: { id, version },
      data: { ...data, version: { increment: 1 }, updatedAt: new Date() },
    });
    return result.count === 1;
  },
  async setOrder(orderedIds) {
    if (orderedIds.length === 0) return;
    // One statement per row, all or nothing. Positions are not part of the edit counter:
    // moving a neighbour must not make an open form on this row stale.
    await db().$transaction(
      orderedIds.map((id, index) =>
        db().category.updateMany({ where: { id }, data: { sortOrder: index } })
      )
    );
  },
  async changeSlug(change) {
    try {
      return await db().$transaction(async (tx) => {
        const updated = await tx.category.updateMany({
          where: { id: change.id, version: change.version, slug: change.fromSlug },
          data: {
            slug: change.toSlug,
            ...(change.newParentId ? { parentId: change.newParentId } : {}),
            ...(change.newSortOrder !== null ? { sortOrder: change.newSortOrder } : {}),
            version: { increment: 1 },
            updatedAt: new Date(),
          },
        });
        if (updated.count !== 1) return "stale" as const;
        // The address being taken stops redirecting; the address being left starts to.
        await tx.categorySlugRedirect.deleteMany({ where: { fromSlug: change.toSlug } });
        await tx.categorySlugRedirect.upsert({
          where: { fromSlug: change.fromSlug },
          update: { categoryId: change.id },
          create: { fromSlug: change.fromSlug, categoryId: change.id },
        });
        // Custom requests store the division and occasion as text; keep them pointing here.
        await tx.designRequest.updateMany({
          where: { division: change.requestsFrom.division, occasion: change.requestsFrom.segment },
          data: { division: change.requestsTo.division, occasion: change.requestsTo.segment },
        });
        return "changed" as const;
      });
    } catch (error: unknown) {
      // Another category took this address in the same moment: say so, not "another tab".
      if (isUniqueClash(error)) return "taken";
      throw error;
    }
  },
  async moveDesigns(fromId, toId) {
    // The ids are read and moved in one transaction, so the list that is recorded is exactly
    // the set that moved.
    return db().$transaction(async (tx) => {
      const rows = await tx.design.findMany({ where: { categoryId: fromId }, select: { id: true } });
      const ids = rows.map((row) => row.id);
      if (ids.length === 0) return [];
      await tx.design.updateMany({
        where: { id: { in: ids }, categoryId: fromId },
        data: { categoryId: toId },
      });
      return ids;
    });
  },
  // The Vietnamese text lives in its own table (migration 0011); see vietnameseTextStore.ts.
  saveVietnamese(id, change) {
    return saveVietnameseChange("CATEGORY", id, change);
  },
  removeVietnamese(id) {
    return removeVietnameseText("CATEGORY", id);
  },
  async remove(id, version, requests) {
    // The checks and the delete run in one serializable transaction: a design saved into
    // the category, or a custom request that names it, in the same instant makes the
    // database refuse one of the two, so nothing is left without its category.
    try {
      return await db().$transaction(
        async (tx) => {
          const designs = await tx.design.count({ where: { categoryId: id } });
          if (designs > 0) return false;
          const named = await tx.designRequest.count({
            where: { division: requests.division, occasion: requests.segment },
          });
          if (named > 0) return false;
          const result = await tx.category.deleteMany({
            where: { id, version, parentId: { not: null }, designs: { none: {} }, children: { none: {} } },
          });
          return result.count === 1;
        },
        { isolationLevel: "Serializable" }
      );
    } catch (error: unknown) {
      if (isWriteConflict(error)) return false;
      throw error;
    }
  },
  async log(entry) {
    await db().categoryChange.create({ data: entry });
  },
};

/** Every Category row with its description, for the tree. Throws when it cannot be read. */
export async function loadCategoryTreeRows(): Promise<CategoryTreeRow[]> {
  const rows = await db().category.findMany({ select: ROW_SELECT, orderBy: IN_ORDER });
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    active: row.active,
    sortOrder: row.sortOrder,
    parentSlug: row.parent?.slug ?? null,
  }));
}

/**
 * The same rows read with only the columns that existed before migration 0008. Used when
 * the full read fails, so the shop keeps its real categories (names, order, hidden ones)
 * while the migration is still to be applied. Descriptions come from the reference list.
 */
export async function loadCategoryTreeRowsLegacy(): Promise<CategoryTreeRow[]> {
  const rows = await db().category.findMany({ select: LEGACY_ROW_SELECT, orderBy: IN_ORDER });
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: null,
    active: row.active,
    sortOrder: row.sortOrder,
    parentSlug: row.parent?.slug ?? null,
  }));
}

/** Where an old address leads now, or null. Only a visible category under a visible division. */
export async function findCategoryRedirectTarget(
  fromSlug: string
): Promise<{ division: string; storedSlug: string } | null> {
  const found = await db().categorySlugRedirect.findUnique({
    where: { fromSlug },
    select: { categoryId: true, category: { select: ROW_SELECT } },
  });
  const category = found?.category;
  if (!category || !category.active || !category.parent) return null;
  return { division: category.parent.slug, storedSlug: category.slug };
}

export interface AdminCategoryListing {
  divisions: Array<
    CategoryRecord & {
      subcategories: Array<CategoryRecord & { published: number; drafts: number; requests: number }>;
    }
  >;
  recentChanges: Array<{ id: string; action: string; detail: string; createdAt: Date }>;
}

/** Everything the admin Categories page shows, hidden rows included. */
export async function loadAdminCategoryListing(
  isDivision: (slug: string) => boolean,
  segmentOf: (division: string, storedSlug: string) => string
): Promise<AdminCategoryListing> {
  // Three queries for the whole page: the rows, design counts by category and status, and
  // custom request counts by division and occasion.
  const [found, designCounts, requestCounts] = await Promise.all([
    db().category.findMany({ select: ROW_SELECT, orderBy: IN_ORDER }),
    db().design.groupBy({
      by: ["categoryId", "status"],
      where: { categoryId: { not: null } },
      _count: { _all: true },
    }),
    db().designRequest.groupBy({ by: ["division", "occasion"], _count: { _all: true } }),
  ]);
  const rows = found.map(toRecord);
  const totals = new Map<string, { total: number; published: number }>();
  for (const group of designCounts) {
    if (group.categoryId === null) continue;
    const entry = totals.get(group.categoryId) ?? { total: 0, published: 0 };
    entry.total += group._count._all;
    if (group.status === "PUBLISHED") entry.published += group._count._all;
    totals.set(group.categoryId, entry);
  }
  const requestsFor = new Map<string, number>();
  for (const group of requestCounts) {
    if (group.occasion === null) continue;
    requestsFor.set(`${group.division}/${group.occasion}`, group._count._all);
  }
  const roots = rows.filter((row) => row.parentId === null && isDivision(row.slug));
  const divisions = roots.map((root) => ({
    ...root,
    subcategories: rows
      .filter((row) => row.parentId === root.id)
      .map((child) => {
        const counts = totals.get(child.id) ?? { total: 0, published: 0 };
        return {
          ...child,
          published: counts.published,
          drafts: counts.total - counts.published,
          requests: requestsFor.get(`${root.slug}/${segmentOf(root.slug, child.slug)}`) ?? 0,
        };
      }),
  }));
  const recentChanges = await db()
    .categoryChange.findMany({
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { id: true, action: true, detail: true, createdAt: true },
    })
    .catch(() => []);
  return { divisions, recentChanges };
}
