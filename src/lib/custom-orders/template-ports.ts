/**
 * What the Personalized template use cases need from the database (see templates.ts and
 * submit-personalized.ts). Tests run them against in-memory fakes
 * (tests/helpers/template-fakes.ts); the database code is in template-store.ts.
 */
import type { StoredImage } from "./ports";

/** A catalog size as a template sees it. Prices are whole cents. */
export interface TemplateSizeRow {
  variantId: string;
  /** The size's name: "Small". */
  name: string;
  /** Name and real size: "Small · 4 × 4 in (10 × 10 cm)", or just the name. */
  label: string;
  active: boolean;
  productActive: boolean;
  inHouse: boolean;
  hasDimensions: boolean;
  /** The size's product is still one this design is offered on (checked on every read). */
  onDesign: boolean;
  priceMinor: bigint;
  doubleSidedMultiplierBps: number | null;
}

export interface TemplateAssetRow {
  id: string;
  fileName: string;
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface TemplateRecord {
  id: string;
  designId: string;
  sides: string;
  /** The stored keepsake project, or null before one is uploaded. */
  sceneJson: unknown;
  notes: string | null;
  active: boolean;
  sizes: TemplateSizeRow[];
  assets: TemplateAssetRow[];
}

export interface TemplateDesign {
  id: string;
  slug: string;
  title: string;
  /** Published and public with at least one image: what the storefront shows. */
  published: boolean;
  /** "personal" | "business" | "living", or null when the design sits outside the divisions. */
  division: string | null;
  imageUrl: string | null;
  /**
   * The design's picture kind. "ARTWORK" is a design made from an uploaded image
   * (src/lib/catalog/uploadedDesign.ts): it has no photo slot, so it takes no template.
   */
  imageKind?: string;
}

export interface TemplateDraft {
  sides: string;
  notes: string | null;
  /** Undefined keeps the stored project. */
  sceneJson?: unknown;
  variantIds: string[];
}

export interface TemplateEvent {
  type: string;
  detail: Record<string, string | number | boolean | null>;
}

export interface TemplateStore {
  findDesign(designId: string): Promise<TemplateDesign | null>;
  findDesignBySlug(slug: string): Promise<TemplateDesign | null>;
  /** Sizes the design can be made in: active sizes of the in-house products it is offered on. */
  listOfferableSizes(designId: string): Promise<TemplateSizeRow[]>;
  getTemplateForDesign(designId: string): Promise<TemplateRecord | null>;
  getTemplate(templateId: string): Promise<TemplateRecord | null>;
  /** Every template that is switched on, for the admin's warnings. */
  listActiveTemplates(): Promise<TemplateRecord[]>;
  /** Creates or updates the design's template and replaces its sizes, in one write. */
  saveTemplate(designId: string, draft: TemplateDraft, event: TemplateEvent): Promise<{ id: string }>;
  /** Switches the template on or off. False when no such template exists. */
  setActive(templateId: string, active: boolean, event: TemplateEvent): Promise<boolean>;
  /** Stores a layer file's record. A file of the same name is replaced; its old address is returned. */
  addAsset(
    templateId: string,
    asset: { fileName: string } & StoredImage,
    event: TemplateEvent
  ): Promise<{ id: string; replacedObjectKey: string | null } | null>;
  /** Removes a layer file's record and returns its storage address, or null. */
  removeAsset(templateId: string, assetId: string, event: TemplateEvent): Promise<string | null>;
}
