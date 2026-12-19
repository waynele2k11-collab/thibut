/**
 * Personalized templates: the rules (docs/CUSTOM_ORDER_PLAN.md, Phase 2, CO-10). Pure: no
 * database, no storage, no framework.
 *
 * A template is one catalog design with a fixed layout and exactly one photo slot. Its
 * definition is a keepsake editor project file, read by the editor's own parser, in which
 * exactly one image block is marked as the customer's photo. Every other image block is a
 * fixed layer whose picture the admin uploads once.
 */
import { PROJECT_FILE_ERROR, parseProjectFile, type Scene } from "../keepsake-editor/scene";
import { designPersonalizePath, designPersonalizeReceivedPath } from "../shop-paths";

export const TEMPLATE_SIDES = ["single", "double"] as const;
export type TemplateSides = (typeof TEMPLATE_SIDES)[number];

/** One required photo, up to three, on the Personalized form. */
export const PERSONALIZED_MIN_PHOTOS = 1;
export const PERSONALIZED_MAX_PHOTOS = 3;
export const TEMPLATE_NOTES_MAX = 1000;
export const TEMPLATE_MAX_LAYER_FILES = 6;

export type TemplateProjectCheck =
  | {
      ok: true;
      scene: Scene;
      /** The id of the one image block that takes the customer's photo. */
      photoSlotId: string;
      /** File names of the fixed layers, as the project names them. */
      layerFileNames: string[];
    }
  | { ok: false; message: string };

/** "found 1", "found 2": how many photo slots a project holds. */
export function photoSlotCount(scene: Pick<Scene, "blocks">): number {
  return scene.blocks.filter((block) => block.kind === "image" && block.isCustomerPhoto).length;
}

/**
 * Checks a project file for use as a template. The messages are for the admin, in plain
 * words; none of them repeats the file's content.
 */
export function checkTemplateProject(json: unknown): TemplateProjectCheck {
  let scene: Scene;
  try {
    scene = parseProjectFile(typeof json === "string" ? json : "");
  } catch {
    return { ok: false, message: PROJECT_FILE_ERROR };
  }
  const slots = scene.blocks.filter((block) => block.kind === "image" && block.isCustomerPhoto);
  // The editor's own parser refuses a file with more than one photo slot, so in practice
  // only "found 0" is reached; the count is kept for a parser that changes.
  if (slots.length !== 1) {
    return { ok: false, message: `The project needs exactly one photo slot; found ${slots.length}.` };
  }
  const layerFileNames: string[] = [];
  for (const block of scene.blocks) {
    if (block.kind !== "image" || block.isCustomerPhoto) continue;
    if (layerFileNames.includes(block.fileName)) {
      return {
        ok: false,
        message: `Two fixed layers in the project use the same file name (${block.fileName}). Give each layer its own file.`,
      };
    }
    layerFileNames.push(block.fileName);
  }
  return { ok: true, scene, photoSlotId: slots[0].id, layerFileNames };
}

/** The same check on a project already stored as JSON. */
export function checkStoredTemplateScene(sceneJson: unknown): TemplateProjectCheck {
  if (sceneJson === null || sceneJson === undefined) {
    return { ok: false, message: "No project file has been uploaded yet." };
  }
  let text: string;
  try {
    text = JSON.stringify(sceneJson);
  } catch {
    return { ok: false, message: PROJECT_FILE_ERROR };
  }
  return checkTemplateProject(text);
}

/** Layer files the project names that have not been uploaded. */
export function missingLayerFiles(layerFileNames: readonly string[], uploaded: readonly string[]): string[] {
  const have = new Set(uploaded);
  return layerFileNames.filter((name) => !have.has(name));
}

/** A layer file name as the project file allows it: no path, no control characters, not "." or "..". */
export function isSafeLayerFileName(name: unknown): name is string {
  if (typeof name !== "string" || name.length < 1 || name.length > 200) return false;
  if (name === "." || name === "..") return false;
  return !/[\\/\u0000-\u001f]/.test(name);
}

export interface TemplateSizeFacts {
  /** The size's name, for the message. */
  name: string;
  active: boolean;
  inHouse: boolean;
  productActive: boolean;
  hasDimensions: boolean;
  priceMinor: bigint;
  /** False when the size's product is no longer one the design is offered on. Absent: it is. */
  onDesign?: boolean;
}

export interface TemplateActivationFacts {
  designPublished: boolean;
  sides: string;
  /** Null when the size's product has no usable double-sided multiplier. */
  doubleSidedMultiplierBps: number | null;
  project: TemplateProjectCheck;
  uploadedLayerFileNames: readonly string[];
  sizes: readonly TemplateSizeFacts[];
}

/**
 * Why a template cannot be switched on, one plain sentence each. Empty when it can.
 * A template is never active unless its design is published, its project has exactly one
 * photo slot, every fixed layer is uploaded and every chosen size has dimensions and a price.
 */
export function templateActivationProblems(facts: TemplateActivationFacts): string[] {
  const problems: string[] = [];
  if (!facts.designPublished) {
    problems.push("The design is not published. Publish it under Catalog, Designs first.");
  }
  if (!facts.project.ok) {
    problems.push(facts.project.message);
  } else {
    const missing = missingLayerFiles(facts.project.layerFileNames, facts.uploadedLayerFileNames);
    if (missing.length > 0) {
      problems.push(`Upload the layer ${missing.length === 1 ? "file" : "files"} the project names: ${missing.join(", ")}.`);
    }
  }
  if (facts.sides !== "single" && facts.sides !== "double") {
    problems.push("Choose single-sided or double-sided.");
  }
  if (facts.sizes.length === 0) problems.push("Choose at least one size.");
  for (const size of facts.sizes) {
    if (size.onDesign === false) {
      problems.push(`The size "${size.name}" belongs to a product this design is no longer offered on. Remove it.`);
      continue;
    }
    if (!size.active || !size.productActive || !size.inHouse) {
      problems.push(`The size "${size.name}" is not on sale. Remove it or switch it on under Catalog.`);
      continue;
    }
    if (!size.hasDimensions) {
      problems.push(`The size "${size.name}" has no dimensions. Add its width and height under Catalog.`);
    }
    if (size.priceMinor <= 0n) {
      problems.push(`The size "${size.name}" has no price. Set its price under Catalog.`);
    }
  }
  if (facts.sides === "double" && !isUsableMultiplier(facts.doubleSidedMultiplierBps)) {
    problems.push("Double-sided needs the product's double-sided multiplier. Set it under Catalog, or choose single-sided.");
  }
  return problems;
}

function isUsableMultiplier(bps: number | null | undefined): bps is number {
  return typeof bps === "number" && Number.isInteger(bps) && bps >= 10000 && bps <= 30000;
}

/**
 * The fixed price of a template in one size: the size's own price, times the product's
 * double-sided multiplier when the template is double-sided. Null when it cannot be priced.
 * Integer cents only.
 */
export function templatePriceMinor(
  baseRetailMinor: bigint,
  sides: string,
  doubleSidedMultiplierBps: number | null
): bigint | null {
  if (typeof baseRetailMinor !== "bigint" || baseRetailMinor <= 0n) return null;
  if (sides === "single") return baseRetailMinor;
  if (sides !== "double" || !isUsableMultiplier(doubleSidedMultiplierBps)) return null;
  return (baseRetailMinor * BigInt(doubleSidedMultiplierBps) + 5000n) / 10000n;
}

/**
 * Why one size of a template cannot be sold right now, in a few words, or null when it can
 * (review PT-M1). A size is sellable only when it is on sale, has dimensions and a price
 * above zero, and (double-sided) its product has a usable multiplier.
 */
export function templateSizeSaleProblem(
  size: TemplateSizeFacts & { doubleSidedMultiplierBps: number | null },
  sides: string
): string | null {
  if (size.onDesign === false) return "its product is no longer offered for this design";
  if (!size.active || !size.productActive || !size.inHouse) return "not on sale";
  if (!size.hasDimensions) return "no dimensions";
  if (size.priceMinor <= 0n) return "no price";
  if (templatePriceMinor(size.priceMinor, sides, size.doubleSidedMultiplierBps) === null) {
    return "no double-sided price";
  }
  return null;
}

/** The admin's warning for a template that is on while one of its sizes cannot be sold. */
export function templateSaleWarning(sizeName: string, problem: string): string {
  return `Template is on, but ${sizeName} cannot be sold: ${problem}.`;
}

export interface DesignButtons {
  buyNow: boolean;
  personalize: boolean;
  custom: boolean;
}

/**
 * Which buttons a design's page shows. Decided on the server. A design with an active
 * template never shows Buy Now: it offers "Personalize with your photo" and "Custom design",
 * or, while nothing about the template can be sold (`sellable` false), "Custom design" alone.
 * Buy Now returns only when the admin switches the template off. Any other design that can
 * be bought keeps Buy Now and the custom button.
 */
export function designButtons(facts: {
  buyable: boolean;
  hasActiveTemplate: boolean;
  /** False when the template is on but cannot be sold in any size, or could not be read. */
  sellable?: boolean;
}): DesignButtons {
  if (facts.hasActiveTemplate) return { buyNow: false, personalize: facts.sellable !== false, custom: true };
  return { buyNow: facts.buyable, personalize: false, custom: facts.buyable };
}

/**
 * Which note goes under a design's sample pictures. "withApproval" promises that the customer
 * sees and approves their own design first, so it is used only where the page offers a path
 * that has that step (Personalize, or a request for the design while its own form is not open).
 * A design sold as it is shown, or one that only takes a quote request by e-mail, gets
 * "madeToOrder", which promises no approval.
 */
export function sampleNoteKind(facts: { personalizeOffered: boolean; hasActiveTemplate: boolean }): "withApproval" | "madeToOrder" {
  return facts.personalizeOffered || facts.hasActiveTemplate ? "withApproval" : "madeToOrder";
}

/** True when the server must refuse Buy Now and add-to-cart for a design. */
export function buyNowRefusedForTemplate(hasActiveTemplate: boolean): boolean {
  return hasActiveTemplate === true;
}

/** Where a design's Personalized form lives. */
export function personalizePath(slug: string): string {
  return designPersonalizePath(slug);
}
export function personalizeReceivedPath(slug: string): string {
  return designPersonalizeReceivedPath(slug);
}
