/**
 * Use cases for Personalized templates (docs/CUSTOM_ORDER_PLAN.md, Phase 2, CO-10): the
 * admin creates, edits, switches on and off; the storefront reads the offer. No database or
 * storage code here: see template-ports.ts. Every rule is in template-rules.ts.
 */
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

/** Everything the admin's template page shows for one design. */
export interface TemplateAdminView {
  design: TemplateDesign;
  template: TemplateRecord | null;
  offerableSizes: TemplateSizeRow[];
  project: TemplateProjectCheck;
  /** Why it cannot be switched on. Empty when it can. */
  problems: string[];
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
    };
  }
  return { design, template, offerableSizes, ...problemsOf(design, template) };
}

export interface TemplateFormInput {
  sides: unknown;
  notes: unknown;
  /** The text of an uploaded project file, or "" to keep the stored one. */
  projectJson: unknown;
  variantIds: unknown;
}

export type SaveTemplateResult = TemplateResult<{ templateId: string; switchedOff: boolean }>;

/**
 * Creates or edits a design's template. A project file is checked with the editor's own
 * parser and must hold exactly one photo slot. Sizes must be ones the design can be made in.
 * If an active template no longer passes the activation rules after the edit, it is
 * switched off, so the design's page goes back to Buy Now.
 */
export async function saveTemplate(deps: Pick<TemplateDeps, "store">, designId: string, input: TemplateFormInput): Promise<SaveTemplateResult> {
  const design = await deps.store.findDesign(designId);
  if (!design) return refuse(NO_DESIGN);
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
  // is not uploaded). It is then switched off rather than left on sale half-defined.
  const after = await deps.store.getTemplate(saved.id);
  let switchedOff = false;
  if (after?.active && problemsOf(design, after).problems.length > 0) {
    switchedOff = await deps.store.setActive(saved.id, false, {
      type: "TEMPLATE_DEACTIVATED",
      detail: { designId, reason: "no-longer-complete" },
    });
  }
  return { ok: true, templateId: saved.id, switchedOff };
}

/** Switches a template on. Refused, with every reason, unless it passes the activation rules. */
export async function activateTemplate(deps: Pick<TemplateDeps, "store">, designId: string): Promise<TemplateResult> {
  const design = await deps.store.findDesign(designId);
  if (!design) return refuse(NO_DESIGN);
  const template = await deps.store.getTemplateForDesign(designId);
  if (!template) return refuse(NO_TEMPLATE);
  const { problems } = problemsOf(design, template);
  if (problems.length > 0) return refuse(problems.join(" "));
  const done = await deps.store.setActive(template.id, true, { type: "TEMPLATE_ACTIVATED", detail: { designId } });
  return done ? { ok: true } : refuse(NO_TEMPLATE);
}

/** Switches a template off: the design's page shows Buy Now again. */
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
 * Removes a layer file. If the template was active and its project still names that layer,
 * the template is switched off.
 */
export async function removeTemplateLayer(
  deps: TemplateDeps,
  designId: string,
  assetId: string
): Promise<TemplateResult<{ switchedOff: boolean }>> {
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
  let switchedOff = false;
  if (after?.active && problemsOf(design, after).problems.length > 0) {
    switchedOff = await deps.store.setActive(template.id, false, {
      type: "TEMPLATE_DEACTIVATED",
      detail: { designId, reason: "no-longer-complete" },
    });
  }
  return { ok: true, switchedOff };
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
 * The Personalized offer for a design, or null. Null for an unknown, hidden or unpublished
 * design, a design with no template, a template that is switched off, and a template that no
 * longer passes the activation rules (a size taken off sale since). Callers treat every null
 * the same way: the design is simply not offered as Personalized.
 */
export async function templateOfferForDesign(
  deps: Pick<TemplateDeps, "store">,
  design: TemplateDesign | null
): Promise<TemplateOffer | null> {
  if (!design || !design.published) return null;
  const template = await deps.store.getTemplateForDesign(design.id);
  if (!template || !template.active) return null;
  if (problemsOf(design, template).problems.length > 0) return null;
  const sides = template.sides === "double" ? "double" : "single";
  const sizes: TemplateOfferSize[] = [];
  for (const size of template.sizes) {
    const priceMinor = templatePriceMinor(size.priceMinor, sides, size.doubleSidedMultiplierBps);
    if (priceMinor === null) return null;
    sizes.push({ variantId: size.variantId, name: size.name, label: size.label, priceMinor });
  }
  sizes.sort((a, b) => (a.priceMinor < b.priceMinor ? -1 : a.priceMinor > b.priceMinor ? 1 : 0));
  return { templateId: template.id, design, sides, sizes };
}

export async function templateOfferBySlug(deps: Pick<TemplateDeps, "store">, slug: string): Promise<TemplateOffer | null> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) return null;
  return templateOfferForDesign(deps, await deps.store.findDesignBySlug(slug));
}
