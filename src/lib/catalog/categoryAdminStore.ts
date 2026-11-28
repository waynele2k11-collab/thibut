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

type Where = Record<string, unknown>;

interface CategoryDelegate {
  findUnique(args: { where: Where; select: typeof ROW_SELECT }): Promise<CategoryRow | null>;
  findMany(args: {
    where?: Where;
    select: typeof ROW_SELECT;
    orderBy?: Array<Record<string, "asc" | "desc">>;
  }): Promise<CategoryRow[]>;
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

interface CountDelegate {
  count(args: { where: Where }): Promise<number>;
  updateMany(args: { where: Where; data: Record<string, unknown> }): Promise<{ count: number }>;
}

interface CategoryDb {
  category: CategoryDelegate;
  categorySlugRedirect: RedirectDelegate;
  categoryChange: ChangeDelegate;
  design: CountDelegate;
  designRequest: CountDelegate;
  $transaction<T>(run: (tx: CategoryDb) => Promise<T>): Promise<T>;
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
        if (updated.count !== 1) return false;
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
        return true;
      });
    } catch (error: unknown) {
      if (isUniqueClash(error)) return false;
      throw error;
    }
  },
  async moveDesigns(fromId, toId) {
    const result = await db().design.updateMany({
      where: { categoryId: fromId },
      data: { categoryId: toId },
    });
    return result.count;
  },
  async remove(id, version) {
    // One conditional statement: nothing is deleted if a design was attached meanwhile.
    const result = await db().category.deleteMany({
      where: { id, version, parentId: { not: null }, designs: { none: {} }, children: { none: {} } },
    });
    return result.count === 1;
  },
  async log(entry) {
    await db().categoryChange.create({ data: entry });
  },
};

/** Every Category row, for the tree. Throws when the table cannot be read. */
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
  const rows = (await db().category.findMany({ select: ROW_SELECT, orderBy: IN_ORDER })).map(toRecord);
  const roots = rows.filter((row) => row.parentId === null && isDivision(row.slug));
  const divisions = await Promise.all(
    roots.map(async (root) => {
      const children = rows.filter((row) => row.parentId === root.id);
      const subcategories = await Promise.all(
        children.map(async (child) => {
          const [total, published, requests] = await Promise.all([
            db().design.count({ where: { categoryId: child.id } }),
            db().design.count({ where: { categoryId: child.id, status: "PUBLISHED" } }),
            db().designRequest.count({
              where: { division: root.slug, occasion: segmentOf(root.slug, child.slug) },
            }),
          ]);
          return { ...child, published, drafts: total - published, requests };
        })
      );
      return { ...root, subcategories };
    })
  );
  const recentChanges = await db()
    .categoryChange.findMany({
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { id: true, action: true, detail: true, createdAt: true },
    })
    .catch(() => []);
  return { divisions, recentChanges };
}
