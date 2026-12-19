/**
 * Use cases for Personalized templates (docs/CUSTOM_ORDER_PLAN.md, Phase 2, CO-10): the
 * admin creates, edits, switches on and off; the storefront reads the offer. No database or
 * storage code here: see template-ports.ts. Every rule is in template-rules.ts.
 */
import { CART_HAS_PERSONALIZED_DESIGN } from "./customer-text";
import type { StoreImageResult } from "./ports";
import { manyLines } from "./request-form";
import {
  TEMPLATE_MAX_LAYER_FILES,
  TEMPLATE_NOTES_MAX,
  checkStoredTemplateScene,
  checkTemplateProject,
  isSafeLayerFileName,
  templateActivationProblems,
  templatePriceMinor,
  templateSaleWarning,
  templateSizeSaleProblem,
  type TemplateProjectCheck,
} from "./template-rules";
import type { TemplateDesign, TemplateRecord, TemplateSizeRow, TemplateStore } from "./template-ports";
import { checkUploadCandidate } from "./upload-rules";

export interface TemplateDeps {
  store: TemplateStore;
  /** Validates, re-encodes and stores a layer image privately. */
  storeLayer: (bytes: Uint8Array) => Promise<StoreImageResult>;
  /** Deletes a stored file; when that fails, records it for the clean-up. */
  removeFile: (objectKey: string) => Promise<void>;
}

export type TemplateResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const refuse = (message: string): { ok: false; message: string } => ({ ok: false, message });

const NO_DESIGN = "That design was not found.";
const NO_TEMPLATE = "This design has no template yet. Save one first.";
/**
 * A design made from an uploaded image is sold as it is, in the sizes judged for that image.
 * It has no place for a customer's photo, and a template's sizes are not limited by that
 * judgement, so it takes no Personalized template for now.
 */
export const NO_TEMPLATE_ON_UPLOADED_DESIGN =
  "This design was made from an uploaded image and is sold as it is: it has no place for a customer’s photo, so it cannot have a Personalized template. Make the design in the Studio instead.";
const isUploadedDesign = (design: TemplateDesign) => design.imageKind === "ARTWORK";

/** Everything the admin's template page shows for one design. */
export interface TemplateAdminView {
  design: TemplateDesign;
  template: TemplateRecord | null;
  offerableSizes: TemplateSizeRow[];
  project: TemplateProjectCheck;
  /** Why it cannot be switched on. Empty when it can. */
  problems: string[];
  /**
   * The template is ON and something about it cannot be sold: one clear sentence each
   * ("Template is on, but Medium cannot be sold: no dimensions."). Empty when off or sound.
   */
  saleWarnings: string[];
}

/** What is wrong with a template that is switched on. Empty when it is off, or all is well. */
export function templateSaleWarnings(design: TemplateDesign, template: TemplateRecord | null): string[] {
  if (!template || !template.active) return [];
  const warnings: string[] = [];
  for (const size of template.sizes) {
    const problem = templateSizeSaleProblem(size, template.sides);
    if (problem) warnings.push(templateSaleWarning(size.name, problem));
  }
  const sellable = template.sizes.filter((size) => templateSizeSaleProblem(size, template.sides) === null);
  for (const problem of otherProblems(design, template, sellable)) {
    // Already said size by size above.
    if (template.sizes.length > 0 && problem === "Choose at least one size.") continue;
    warnings.push(`Template is on, but cannot be sold: ${problem}`);
  }
  return warnings;
}

/** Problems that are not about one size: the design, the project, its layers, the sides. */
function otherProblems(design: TemplateDesign, template: TemplateRecord, sellable: readonly TemplateSizeRow[]): string[] {
  return templateActivationProblems({
    designPublished: design.published,
    sides: template.sides,
    doubleSidedMultiplierBps: sellable[0]?.doubleSidedMultiplierBps ?? null,
    project: checkStoredTemplateScene(template.sceneJson),
    uploadedLayerFileNames: template.assets.map((asset) => asset.fileName),
    sizes: sellable.map((size) => ({
      name: size.name,
      active: size.active,
      inHouse: size.inHouse,
      onDesign: size.onDesign,
      productActive: size.productActive,
      hasDimensions: size.hasDimensions,
      priceMinor: size.priceMinor,
    })),
  });
}

function problemsOf(design: TemplateDesign, template: TemplateRecord): { project: TemplateProjectCheck; problems: string[] } {
  const project = checkStoredTemplateScene(template.sceneJson);
  const problems = templateActivationProblems({
    designPublished: design.published,
    sides: template.sides,
    doubleSidedMultiplierBps: template.sizes[0]?.doubleSidedMultiplierBps ?? null,
    project,
    uploadedLayerFileNames: template.assets.map((asset) => asset.fileName),
    sizes: template.sizes.map((size) => ({
      name: size.name,
      active: size.active,
      inHouse: size.inHouse,
      onDesign: size.onDesign,
      productActive: size.productActive,
      hasDimensions: size.hasDimensions,
      priceMinor: size.priceMinor,
    })),
  });
  // Every size must take the same multiplier, or the double-sided price would differ by product.
  if (template.sides === "double" && template.sizes.some((size) => templatePriceMinor(size.priceMinor, "double", size.doubleSidedMultiplierBps) === null)) {
    const text = "Double-sided needs the product's double-sided multiplier. Set it under Catalog, or choose single-sided.";
    if (!problems.includes(text)) problems.push(text);
  }
  return { project, problems };
}

export async function templateAdminView(deps: Pick<TemplateDeps, "store">, designId: string): Promise<TemplateAdminView | null> {
  const design = await deps.store.findDesign(designId);
  if (!design) return null;
  const [template, offerableSizes] = await Promise.all([
    deps.store.getTemplateForDesign(designId),
    deps.store.listOfferableSizes(designId),
  ]);
  if (!template) {
    return {
      design,
      template: null,
      offerableSizes,
      project: { ok: false, message: "No project file has been uploaded yet." },
      problems: [],
      saleWarnings: [],
    };
  }
  return {
    design,
    template,
    offerableSizes,
    ...problemsOf(design, template),
    saleWarnings: templateSaleWarnings(design, template),
  };
}

export interface TemplateFormInput {
  sides: unknown;
  notes: unknown;
  /** The text of an uploaded project file, or "" to keep the stored one. */
  projectJson: unknown;
  variantIds: unknown;
}

export type SaveTemplateResult = TemplateResult<{ templateId: string; cannotBeSold: boolean }>;

/**
 * Creates or edits a design's template. A project file is checked with the editor's own
 * parser and must hold exactly one photo slot. Sizes must be ones the design can be made in.
 * An edit that leaves an active template incomplete does NOT switch it off (review PT-M1):
 * the design's page then shows it as made to order (asked for, with a quote), never Buy Now,
 * and the admin is told (`cannotBeSold`) and sees the warning. Only the admin switches a template off.
 */
export async function saveTemplate(deps: Pick<TemplateDeps, "store">, designId: string, input: TemplateFormInput): Promise<SaveTemplateResult> {
  const design = await deps.store.findDesign(designId);
  if (!design) return refuse(NO_DESIGN);
  if (isUploadedDesign(design)) return refuse(NO_TEMPLATE_ON_UPLOADED_DESIGN);
  if (input.sides !== "single" && input.sides !== "double") return refuse("Choose single-sided or double-sided.");
  const notes = manyLines(typeof input.notes === "string" ? input.notes : "").trim();
  if (notes.length > TEMPLATE_NOTES_MAX) return refuse(`Notes can be at most ${TEMPLATE_NOTES_MAX} characters.`);

  const wanted = Array.isArray(input.variantIds)
    ? [...new Set(input.variantIds.filter((id): id is string => typeof id === "string" && id.length > 0))]
    : [];
  const offerable = await deps.store.listOfferableSizes(designId);
  const offerableIds = new Set(offerable.map((size) => size.variantId));
  if (wanted.some((id) => !offerableIds.has(id))) {
    return refuse("One of the chosen sizes is not a size this design is offered in.");
  }

  let sceneJson: unknown = undefined;
  if (typeof input.projectJson === "string" && input.projectJson.length > 0) {
    const checked = checkTemplateProject(input.projectJson);
    if (!checked.ok) return refuse(checked.message);
    sceneJson = checked.scene;
  }

  const saved = await deps.store.saveTemplate(
    designId,
    { sides: input.sides, notes: notes || null, sceneJson, variantIds: wanted },
    { type: "TEMPLATE_SAVED", detail: { designId, sizes: wanted.length, newProject: sceneJson !== undefined } }
  );
  // An edit can break an active template (a size removed, a new project naming a layer that
  // is not uploaded). It stays on, and is not sold until it is complete again.
  const after = await deps.store.getTemplate(saved.id);
  const cannotBeSold = Boolean(after?.active) && problemsOf(design, after as TemplateRecord).problems.length > 0;
  return { ok: true, templateId: saved.id, cannotBeSold };
}

/** Switches a template on. Refused, with every reason, unless it passes the activation rules. */
export async function activateTemplate(deps: Pick<TemplateDeps, "store">, designId: string): Promise<TemplateResult> {
  const design = await deps.store.findDesign(designId);
  if (!design) return refuse(NO_DESIGN);
  if (isUploadedDesign(design)) return refuse(NO_TEMPLATE_ON_UPLOADED_DESIGN);
  const template = await deps.store.getTemplateForDesign(designId);
  if (!template) return refuse(NO_TEMPLATE);
  const { problems } = problemsOf(design, template);
  if (problems.length > 0) return refuse(problems.join(" "));
  const done = await deps.store.setActive(template.id, true, { type: "TEMPLATE_ACTIVATED", detail: { designId } });
  return done ? { ok: true } : refuse(NO_TEMPLATE);
}

/** Switches a template off: the design's page shows Buy Now again. The only way back to Buy Now. */
export async function deactivateTemplate(deps: Pick<TemplateDeps, "store">, designId: string): Promise<TemplateResult> {
  const template = await deps.store.getTemplateForDesign(designId);
  if (!template) return refuse(NO_TEMPLATE);
  const done = await deps.store.setActive(template.id, false, {
    type: "TEMPLATE_DEACTIVATED",
    detail: { designId, reason: "admin" },
  });
  return done ? { ok: true } : refuse(NO_TEMPLATE);
}

/**
 * Uploads one fixed layer image. The name is the browser's file name, kept so the editor can
 * re-attach the file to the block that names it; the bytes go through the same checks as a
 * customer photo and are stored privately.
 */
export async function addTemplateLayer(
  deps: TemplateDeps,
  designId: string,
  fileName: unknown,
  bytes: Uint8Array
): Promise<TemplateResult<{ fileName: string }>> {
  const template = await deps.store.getTemplateForDesign(designId);
  if (!template) return refuse(NO_TEMPLATE);
  if (!isSafeLayerFileName(fileName)) return refuse("That file name cannot be used. Rename the file and try again.");
  const replacing = template.assets.some((asset) => asset.fileName === fileName);
  if (!replacing && template.assets.length >= TEMPLATE_MAX_LAYER_FILES) {
    return refuse(`A template can hold at most ${TEMPLATE_MAX_LAYER_FILES} layer files. Remove one first.`);
  }
  const checked = checkUploadCandidate(bytes);
  if (!checked.ok) return refuse(checked.message);
  const stored = await deps.storeLayer(bytes);
  if (!stored.ok) {
    return refuse(stored.reason === "invalid" ? "That image could not be read." : "Private storage is not available right now.");
  }
  let added: Awaited<ReturnType<TemplateStore["addAsset"]>> = null;
  try {
    added = await deps.store.addAsset(
      template.id,
      { fileName, ...stored.image },
      { type: "TEMPLATE_LAYER_ADDED", detail: { designId, replaced: replacing } }
    );
  } finally {
    if (!added) await deps.removeFile(stored.image.objectKey);
  }
  if (!added) return refuse(NO_TEMPLATE);
  if (added.replacedObjectKey) await deps.removeFile(added.replacedObjectKey);
  return { ok: true, fileName };
}

/**
 * Removes a layer file. If the template is active and its project still names that layer,
 * the template stays on and is not sold until the layer is uploaded again (`cannotBeSold`).
 */
export async function removeTemplateLayer(
  deps: TemplateDeps,
  designId: string,
  assetId: string
): Promise<TemplateResult<{ cannotBeSold: boolean }>> {
  const design = await deps.store.findDesign(designId);
  if (!design) return refuse(NO_DESIGN);
  const template = await deps.store.getTemplateForDesign(designId);
  if (!template) return refuse(NO_TEMPLATE);
  const objectKey = await deps.store.removeAsset(template.id, assetId, {
    type: "TEMPLATE_LAYER_REMOVED",
    detail: { designId },
  });
  if (!objectKey) return refuse("That layer file no longer exists.");
  await deps.removeFile(objectKey);
  const after = await deps.store.getTemplate(template.id);
  const cannotBeSold = Boolean(after?.active) && problemsOf(design, after as TemplateRecord).problems.length > 0;
  return { ok: true, cannotBeSold };
}

/**
 * For the admin's design list: the warnings of every template that is switched on and has
 * something that cannot be sold, by design id. Designs whose template is sound are left out.
 */
export async function activeTemplateWarnings(deps: Pick<TemplateDeps, "store">): Promise<Map<string, string[]>> {
  const warnings = new Map<string, string[]>();
  for (const template of await deps.store.listActiveTemplates()) {
    const design = await deps.store.findDesign(template.designId);
    if (!design) continue;
    const found = templateSaleWarnings(design, template);
    if (found.length > 0) warnings.set(template.designId, found);
  }
  return warnings;
}

// ── The storefront's view ──────────────────────────────────────────────

export interface TemplateOfferSize {
  variantId: string;
  name: string;
  label: string;
  /** The fixed price in this size, whole cents. */
  priceMinor: bigint;
}

export interface TemplateOffer {
  templateId: string;
  design: TemplateDesign;
  sides: "single" | "double";
  sizes: TemplateOfferSize[];
}

/**
 * Where a design stands with its template (review PT-M1). Three answers, never two:
 * - "none": no template, or it is switched off. The design is sold as it is (Buy Now).
 * - "offer": the template is on and can be sold in at least one size. Only the sizes that
 *   are on sale, priced above zero and have dimensions are offered; the others are left out.
 * - "updating": the template is on and nothing about it can be sold right now (no size
 *   qualifies, or its project or layers are incomplete). The page says the design is being
 *   updated and offers Custom Design. It does NOT fall back to Buy Now: only the admin
 *   switching the template off does that.
 */
export type TemplateStanding =
  | { state: "none" }
  | { state: "offer"; offer: TemplateOffer }
  | { state: "updating" };

export async function templateStandingForDesign(
  deps: Pick<TemplateDeps, "store">,
  design: TemplateDesign | null
): Promise<TemplateStanding> {
  if (!design || !design.published) return { state: "none" };
  const template = await deps.store.getTemplateForDesign(design.id);
  if (!template || !template.active) return { state: "none" };
  const sides = template.sides === "double" ? "double" : "single";
  const sellable = template.sizes.filter((size) => templateSizeSaleProblem(size, template.sides) === null);
  if (sellable.length === 0 || otherProblems(design, template, sellable).length > 0) return { state: "updating" };
  const sizes: TemplateOfferSize[] = [];
  for (const size of sellable) {
    const priceMinor = templatePriceMinor(size.priceMinor, sides, size.doubleSidedMultiplierBps);
    if (priceMinor === null) continue;
    sizes.push({ variantId: size.variantId, name: size.name, label: size.label, priceMinor });
  }
  if (sizes.length === 0) return { state: "updating" };
  sizes.sort((a, b) => (a.priceMinor < b.priceMinor ? -1 : a.priceMinor > b.priceMinor ? 1 : 0));
  return { state: "offer", offer: { templateId: template.id, design, sides, sizes } };
}

/**
 * The Personalized offer for a design, or null: the sizes that can be sold right now. Null
 * for an unknown, hidden or unpublished design, a design with no template, a template that
 * is switched off, and one that cannot be sold in any size. The form and its submit use it.
 */
export async function templateOfferForDesign(
  deps: Pick<TemplateDeps, "store">,
  design: TemplateDesign | null
): Promise<TemplateOffer | null> {
  const standing = await templateStandingForDesign(deps, design);
  return standing.state === "offer" ? standing.offer : null;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function templateOfferBySlug(deps: Pick<TemplateDeps, "store">, slug: string): Promise<TemplateOffer | null> {
  if (!SLUG.test(slug) || slug.length > 120) return null;
  return templateOfferForDesign(deps, await deps.store.findDesignBySlug(slug));
}

export async function templateStandingBySlug(deps: Pick<TemplateDeps, "store">, slug: string): Promise<TemplateStanding> {
  if (!SLUG.test(slug) || slug.length > 120) return { state: "none" };
  return templateStandingForDesign(deps, await deps.store.findDesignBySlug(slug));
}

/**
 * True while a design's template is switched on, sellable or not: the cart and the checkout
 * then refuse to sell the design as it is.
 */
export async function designHasActiveTemplate(deps: Pick<TemplateDeps, "store">, designId: string): Promise<boolean> {
  const template = await deps.store.getTemplateForDesign(designId);
  return template?.active === true;
}

/**
 * Checkout's validation (review PT-M2): the sentence to refuse with when any of the designs
 * about to be paid for now has an active template, or null. It changes no price or total.
 */
export async function personalizedDesignRefusal(
  designIds: ReadonlyArray<string | null | undefined>,
  hasActiveTemplate: (designId: string) => Promise<boolean>
): Promise<string | null> {
  const ids = [...new Set(designIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
  for (const id of ids) {
    if (await hasActiveTemplate(id)) return CART_HAS_PERSONALIZED_DESIGN;
  }
  return null;
}
