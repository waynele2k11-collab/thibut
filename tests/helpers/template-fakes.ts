/**
 * In-memory stand-in for the template storage port (src/lib/custom-orders/template-ports.ts),
 * with the database's rules: one template per design, one layer file per name.
 */
import { randomUUID } from "node:crypto";
import type {
  TemplateAssetRow,
  TemplateDesign,
  TemplateDraft,
  TemplateEvent,
  TemplateRecord,
  TemplateSizeRow,
  TemplateStore,
} from "../../src/lib/custom-orders/template-ports";
import { buildHandoffScene, HANDOFF_BRUSH_FILE, HANDOFF_IMAGES_FILE } from "../../src/lib/studio/sample/handoff";
import { serializeProject, type Scene } from "../../src/lib/keepsake-editor/scene";

export const DESIGN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const SMALL = "11111111-1111-4111-8111-111111111111";
export const MEDIUM = "22222222-2222-4222-8222-222222222222";
export const LAYERS = [HANDOFF_IMAGES_FILE, HANDOFF_BRUSH_FILE];

export function size(overrides: Partial<TemplateSizeRow> = {}): TemplateSizeRow {
  return {
    variantId: SMALL,
    name: "Small",
    label: "Small · 4 × 4 in (10 × 10 cm)",
    active: true,
    productActive: true,
    inHouse: true,
    hasDimensions: true,
    onDesign: true,
    priceMinor: 9900n,
    doubleSidedMultiplierBps: 16000,
    ...overrides,
  };
}

/** A project as the Studio hands it over: two fixed layers and one photo slot. */
export function handoffScene(): Scene {
  return buildHandoffScene({ wMm: 102, hMm: 102, marginMm: 5 }, "Wedding Blessing", true, true);
}
export function handoffJson(change?: (scene: Scene) => void): string {
  const scene = handoffScene();
  change?.(scene);
  return serializeProject(scene);
}

interface StoredTemplate {
  id: string;
  designId: string;
  sides: string;
  sceneJson: unknown;
  notes: string | null;
  active: boolean;
  variantIds: string[];
  assets: TemplateAssetRow[];
}

export class FakeTemplateStore implements TemplateStore {
  designs: TemplateDesign[] = [
    {
      id: DESIGN_ID,
      slug: "wedding-blessing",
      title: "Wedding Blessing",
      published: true,
      division: "personal",
      imageUrl: "/keepsakes/wedding.webp",
    },
  ];
  /** Every catalog size that exists, by id. */
  variants: TemplateSizeRow[] = [size(), size({ variantId: MEDIUM, name: "Medium", label: "Medium", priceMinor: 14900n })];
  /** Which of them each design is offered in. */
  offerable = new Map<string, string[]>([[DESIGN_ID, [SMALL, MEDIUM]]]);
  templates: StoredTemplate[] = [];
  events: TemplateEvent[] = [];
  /** Makes every read fail, as when migration 0010 has not been applied. */
  failReads = false;

  private reading() {
    if (this.failReads) throw new Error("relation does not exist");
  }
  private record(row: StoredTemplate): TemplateRecord {
    return {
      id: row.id,
      designId: row.designId,
      sides: row.sides,
      sceneJson: row.sceneJson,
      notes: row.notes,
      active: row.active,
      sizes: row.variantIds
        .map((id) => this.variants.find((variant) => variant.variantId === id))
        .filter((variant): variant is TemplateSizeRow => Boolean(variant))
        // As the database store does: is the size still one this design is offered in?
        .map((variant) => ({
          ...variant,
          onDesign: (this.offerable.get(row.designId) ?? []).includes(variant.variantId),
        })),
      assets: row.assets.map((asset) => ({ ...asset })),
    };
  }
  async findDesign(designId: string) {
    this.reading();
    return this.designs.find((design) => design.id === designId) ?? null;
  }
  async findDesignBySlug(slug: string) {
    this.reading();
    return this.designs.find((design) => design.slug === slug) ?? null;
  }
  async listOfferableSizes(designId: string) {
    const ids = this.offerable.get(designId) ?? [];
    return this.variants.filter((variant) => ids.includes(variant.variantId) && variant.active);
  }
  async listActiveTemplates() {
    this.reading();
    return this.templates.filter((template) => template.active).map((template) => this.record(template));
  }
  async getTemplateForDesign(designId: string) {
    this.reading();
    const row = this.templates.find((template) => template.designId === designId);
    return row ? this.record(row) : null;
  }
  async getTemplate(templateId: string) {
    this.reading();
    const row = this.templates.find((template) => template.id === templateId);
    return row ? this.record(row) : null;
  }
  async saveTemplate(designId: string, draft: TemplateDraft, event: TemplateEvent) {
    let row = this.templates.find((template) => template.designId === designId);
    if (!row) {
      row = { id: randomUUID(), designId, sides: "single", sceneJson: null, notes: null, active: false, variantIds: [], assets: [] };
      this.templates.push(row);
    }
    row.sides = draft.sides;
    row.notes = draft.notes;
    if (draft.sceneJson !== undefined) row.sceneJson = JSON.parse(JSON.stringify(draft.sceneJson));
    row.variantIds = [...draft.variantIds];
    this.events.push(event);
    return { id: row.id };
  }
  async setActive(templateId: string, active: boolean, event: TemplateEvent) {
    const row = this.templates.find((template) => template.id === templateId);
    if (!row) return false;
    row.active = active;
    this.events.push(event);
    return true;
  }
  async addAsset(
    templateId: string,
    asset: Omit<TemplateAssetRow, "id"> & { sha256: string },
    event: TemplateEvent
  ) {
    const row = this.templates.find((template) => template.id === templateId);
    if (!row) return null;
    const earlier = row.assets.find((candidate) => candidate.fileName === asset.fileName) ?? null;
    row.assets = row.assets.filter((candidate) => candidate !== earlier);
    const id = randomUUID();
    row.assets.push({
      id,
      fileName: asset.fileName,
      objectKey: asset.objectKey,
      mimeType: asset.mimeType,
      width: asset.width,
      height: asset.height,
      sizeBytes: asset.sizeBytes,
    });
    this.events.push(event);
    return { id, replacedObjectKey: earlier?.objectKey ?? null };
  }
  async removeAsset(templateId: string, assetId: string, event: TemplateEvent) {
    const row = this.templates.find((template) => template.id === templateId);
    const asset = row?.assets.find((candidate) => candidate.id === assetId);
    if (!row || !asset) return null;
    row.assets = row.assets.filter((candidate) => candidate !== asset);
    this.events.push(event);
    return asset.objectKey;
  }
}
