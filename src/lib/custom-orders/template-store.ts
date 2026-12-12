import "server-only";
/**
 * Database implementation of the template storage port (template-ports.ts).
 *
 * Like the other custom order stores, the tables and columns this file relies on are typed by
 * hand (the `…Cols` interfaces), so they are visible in one place and are held to
 * prisma/schema.prisma and migration 0010 by tests/personalized-templates-schema.test.ts.
 */
import prisma from "@/lib/prisma";
import { isDivisionSlug } from "@/lib/catalog/divisions";
import { IN_HOUSE_FULFILMENT_MODE } from "@/lib/catalog/fulfilmentMode";
import { sizeLabel } from "@/lib/catalog/sizeLabel";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import type {
  TemplateAssetRow,
  TemplateDesign,
  TemplateEvent,
  TemplateRecord,
  TemplateSizeRow,
  TemplateStore,
} from "./template-ports";

interface DesignTemplateCols {
  id: string;
  designId: string;
  sides: string;
  sceneJson: unknown;
  notes: string | null;
  active: boolean;
}

interface DesignTemplateSizeCols {
  id: string;
  templateId: string;
  catalogVariantId: string;
}

interface DesignTemplateAssetCols {
  id: string;
  templateId: string;
  fileName: string;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
}

interface DesignRow {
  id: string;
  slug: string;
  title: string;
  status: string;
  visibility: string;
  catalogImageUrls: string[];
  imageKind: string;
  category: { parent: { slug: string } | null } | null;
}

interface VariantRow {
  id: string;
  size: string | null;
  active: boolean;
  baseRetailMinor: bigint;
  product: { status: string; fulfillmentMode: string; doubleSidedMultiplierBps: number | null };
}

const DESIGN_SELECT = {
  id: true,
  slug: true,
  title: true,
  status: true,
  visibility: true,
  catalogImageUrls: true,
  imageKind: true,
  category: { select: { parent: { select: { slug: true } } } },
} as const;

const VARIANT_SELECT = {
  id: true,
  size: true,
  active: true,
  baseRetailMinor: true,
  product: { select: { status: true, fulfillmentMode: true, doubleSidedMultiplierBps: true } },
} as const;

const TEMPLATE_SELECT = { id: true, designId: true, sides: true, sceneJson: true, notes: true, active: true } as const;
const ASSET_SELECT = {
  id: true,
  fileName: true,
  objectKey: true,
  mimeType: true,
  width: true,
  height: true,
  sizeBytes: true,
} as const;

type Where = Record<string, unknown>;

interface Tables {
  designTemplate: {
    findFirst(args: { where: Where; select: typeof TEMPLATE_SELECT }): Promise<DesignTemplateCols | null>;
    findMany(args: { where: Where; select: { id: true }; take: number }): Promise<Array<{ id: string }>>;
    upsert(args: {
      where: { designId: string };
      update: Partial<DesignTemplateCols>;
      create: Partial<DesignTemplateCols>;
      select: { id: true };
    }): Promise<{ id: string }>;
    updateMany(args: { where: Where; data: Partial<DesignTemplateCols> }): Promise<{ count: number }>;
  };
  designTemplateSize: {
    findMany(args: { where: Where; select: { catalogVariantId: true } }): Promise<Array<Pick<DesignTemplateSizeCols, "catalogVariantId">>>;
    deleteMany(args: { where: Where }): Promise<{ count: number }>;
    createMany(args: { data: Array<Pick<DesignTemplateSizeCols, "templateId" | "catalogVariantId">> }): Promise<{ count: number }>;
  };
  designTemplateAsset: {
    findMany(args: { where: Where; select: typeof ASSET_SELECT; orderBy: { createdAt: "asc" } }): Promise<TemplateAssetRow[]>;
    findFirst(args: { where: Where; select: { id: true; objectKey: true } }): Promise<{ id: string; objectKey: string } | null>;
    create(args: { data: Omit<DesignTemplateAssetCols, "id">; select: { id: true } }): Promise<{ id: string }>;
    deleteMany(args: { where: Where }): Promise<{ count: number }>;
  };
  designRequestEvent: {
    create(args: {
      data: { requestId: null; actor: string; type: string; detail: Record<string, unknown> };
      select: { id: true };
    }): Promise<{ id: string }>;
  };
}

interface Db extends Tables {
  $transaction<T>(work: (tx: Tables) => Promise<T>): Promise<T>;
  design: {
    findFirst(args: { where: Where; select: typeof DESIGN_SELECT }): Promise<DesignRow | null>;
  };
  catalogVariant: {
    findMany(args: { where: Where; select: typeof VARIANT_SELECT; orderBy?: { baseRetailMinor: "asc" } }): Promise<VariantRow[]>;
  };
}

function db(): Db {
  return prisma as unknown as Db;
}

function toDesign(row: DesignRow): TemplateDesign {
  const division = row.category?.parent?.slug ?? null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    published: row.status === "PUBLISHED" && row.visibility === "PUBLIC" && row.catalogImageUrls.length > 0,
    division: division && isDivisionSlug(division) ? division : null,
    imageUrl: row.catalogImageUrls[0] ?? null,
    imageKind: row.imageKind,
  };
}

/** Prisma's code for a unique-constraint clash. */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

async function toSizes(rows: VariantRow[], onDesign?: ReadonlySet<string>): Promise<TemplateSizeRow[]> {
  // Read tolerantly, as everywhere: a size with no stored dimensions cannot be activated.
  const dimensions = await loadVariantDimensions(rows.map((row) => row.id));
  return rows.map((row) => {
    const name = row.size ?? "One size";
    return {
      variantId: row.id,
      name,
      label: sizeLabel(name, dimensions.get(row.id)),
      active: row.active,
      productActive: row.product.status === "ACTIVE",
      inHouse: row.product.fulfillmentMode === IN_HOUSE_FULFILMENT_MODE,
      hasDimensions: dimensions.has(row.id),
      // Absent set: the rows were read as this design's own sizes already.
      onDesign: onDesign ? onDesign.has(row.id) : true,
      priceMinor: row.baseRetailMinor,
      doubleSidedMultiplierBps: row.product.doubleSidedMultiplierBps,
    };
  });
}

function eventData(event: TemplateEvent) {
  return { requestId: null, actor: "ADMIN", type: event.type, detail: event.detail };
}

async function loadTemplate(where: Where): Promise<TemplateRecord | null> {
  const row = await db().designTemplate.findFirst({ where, select: TEMPLATE_SELECT });
  if (!row) return null;
  const [links, assets] = await Promise.all([
    db().designTemplateSize.findMany({ where: { templateId: row.id }, select: { catalogVariantId: true } }),
    db().designTemplateAsset.findMany({
      where: { templateId: row.id },
      select: ASSET_SELECT,
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const ids = links.map((link) => link.catalogVariantId);
  const variants =
    ids.length > 0
      ? await db().catalogVariant.findMany({
          where: { id: { in: ids } },
          select: VARIANT_SELECT,
          orderBy: { baseRetailMinor: "asc" },
        })
      : [];
  // Checked again on every read (review PT-L1): a size counts only while its product is
  // still one the design is offered on. A design taken off a product stops selling its sizes.
  const stillOffered =
    ids.length > 0
      ? await db().catalogVariant.findMany({
          where: {
            id: { in: ids },
            product: { designProducts: { some: { designId: row.designId, active: true } } },
          },
          select: VARIANT_SELECT,
        })
      : [];
  return {
    id: row.id,
    designId: row.designId,
    sides: row.sides,
    sceneJson: row.sceneJson ?? null,
    notes: row.notes,
    active: row.active,
    sizes: await toSizes(variants, new Set(stillOffered.map((variant) => variant.id))),
    assets,
  };
}

export const prismaTemplateStore: TemplateStore = {
  async findDesign(designId) {
    const row = await db().design.findFirst({ where: { id: designId }, select: DESIGN_SELECT });
    return row ? toDesign(row) : null;
  },

  async findDesignBySlug(slug) {
    const row = await db().design.findFirst({ where: { slug }, select: DESIGN_SELECT });
    return row ? toDesign(row) : null;
  },

  async listOfferableSizes(designId) {
    const rows = await db().catalogVariant.findMany({
      where: {
        active: true,
        product: {
          status: "ACTIVE",
          fulfillmentMode: IN_HOUSE_FULFILMENT_MODE,
          designProducts: { some: { designId, active: true } },
        },
      },
      select: VARIANT_SELECT,
      orderBy: { baseRetailMinor: "asc" },
    });
    return toSizes(rows);
  },

  getTemplateForDesign(designId) {
    return loadTemplate({ designId });
  },

  getTemplate(templateId) {
    return loadTemplate({ id: templateId });
  },

  async listActiveTemplates() {
    const rows = await db().designTemplate.findMany({ where: { active: true }, select: { id: true }, take: 200 });
    const loaded = await Promise.all(rows.map((row) => loadTemplate({ id: row.id })));
    return loaded.filter((template): template is TemplateRecord => template !== null);
  },

  saveTemplate(designId, draft, event) {
    return db().$transaction(async (tx) => {
      const values: Partial<DesignTemplateCols> = { sides: draft.sides, notes: draft.notes };
      if (draft.sceneJson !== undefined) values.sceneJson = draft.sceneJson;
      const saved = await tx.designTemplate.upsert({
        where: { designId },
        update: values,
        create: { designId, ...values },
        select: { id: true },
      });
      await tx.designTemplateSize.deleteMany({ where: { templateId: saved.id } });
      if (draft.variantIds.length > 0) {
        await tx.designTemplateSize.createMany({
          data: draft.variantIds.map((catalogVariantId) => ({ templateId: saved.id, catalogVariantId })),
        });
      }
      await tx.designRequestEvent.create({ data: eventData(event), select: { id: true } });
      return saved;
    });
  },

  setActive(templateId, active, event) {
    return db().$transaction(async (tx) => {
      const changed = await tx.designTemplate.updateMany({ where: { id: templateId }, data: { active } });
      if (changed.count !== 1) return false;
      await tx.designRequestEvent.create({ data: eventData(event), select: { id: true } });
      return true;
    });
  },

  async addAsset(templateId, asset, event) {
    const write = () =>
      db().$transaction(async (tx) => {
      const template = await tx.designTemplate.findFirst({ where: { id: templateId }, select: TEMPLATE_SELECT });
      if (!template) return null;
      const earlier = await tx.designTemplateAsset.findFirst({
        where: { templateId, fileName: asset.fileName },
        select: { id: true, objectKey: true },
      });
      if (earlier) await tx.designTemplateAsset.deleteMany({ where: { id: earlier.id, templateId } });
      const created = await tx.designTemplateAsset.create({
        data: {
          templateId,
          fileName: asset.fileName,
          objectKey: asset.objectKey,
          mimeType: asset.mimeType,
          sha256: asset.sha256,
          width: asset.width,
          height: asset.height,
          sizeBytes: asset.sizeBytes,
        },
        select: { id: true },
      });
      await tx.designRequestEvent.create({ data: eventData(event), select: { id: true } });
      return { id: created.id, replacedObjectKey: earlier?.objectKey ?? null };
    });
    try {
      return await write();
    } catch (error: unknown) {
      // Two uploads of the same new name at once: the second finds the first and replaces it.
      if (!isUniqueViolation(error)) throw error;
      return write();
    }
  },

  removeAsset(templateId, assetId, event) {
    return db().$transaction(async (tx) => {
      const asset = await tx.designTemplateAsset.findFirst({
        where: { id: assetId, templateId },
        select: { id: true, objectKey: true },
      });
      if (!asset) return null;
      await tx.designTemplateAsset.deleteMany({ where: { id: asset.id, templateId } });
      await tx.designRequestEvent.create({ data: eventData(event), select: { id: true } });
      return asset.objectKey;
    });
  },
};
