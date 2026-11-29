import "server-only";
/**
 * The storefront's questions about Personalized templates, answered without ever breaking a
 * page. Kept apart from runtime.ts so the design page, the cart and the checkout do not load
 * the upload and email code.
 *
 * Two kinds of failed read are told apart (review PT-M1):
 * - The template tables do not exist yet (the code went live before migration 0010). No
 *   template can be on, so the answer is "no template" and every design keeps Buy Now.
 * - Any other failure. A template may well be on, so the design is NOT sold as it is: its
 *   page says it is being updated and offers Custom Design, and the cart and the checkout
 *   refuse it. Selling a photo design without its photo is the mistake to avoid.
 */
import { prismaTemplateStore } from "./template-store";
import {
  designHasActiveTemplate,
  templateOfferBySlug,
  templateStandingBySlug,
  type TemplateOffer,
  type TemplateStanding,
} from "./templates";

export const TEMPLATE_TABLES_MISSING_LOG =
  "[catalog] Personalized template tables are missing (apply migration 0010); designs keep Buy Now.";
export const TEMPLATE_READ_FAILED_LOG =
  "[catalog] Personalized templates could not be read; designs are shown as being updated and are not sold as they are.";
const HOLD_MS = 60_000;
let quietUntil = 0;

/** Prisma's codes for "the table does not exist" and "the column does not exist". */
export function isMissingSchemaError(error: unknown): boolean {
  // A database client generated before the template models existed has no such table object.
  if (error instanceof TypeError) return true;
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return code === "P2021" || code === "P2022";
}

function noteFailure(missing: boolean): void {
  const now = Date.now();
  if (now < quietUntil) return;
  quietUntil = now + HOLD_MS;
  console.error(missing ? TEMPLATE_TABLES_MISSING_LOG : TEMPLATE_READ_FAILED_LOG);
}

/** Where a design stands with its template, for its page. Never throws. */
export async function storefrontTemplateStanding(slug: string): Promise<TemplateStanding> {
  try {
    return await templateStandingBySlug({ store: prismaTemplateStore }, slug);
  } catch (error: unknown) {
    const missing = isMissingSchemaError(error);
    noteFailure(missing);
    return missing ? { state: "none" } : { state: "updating" };
  }
}

/** The Personalized offer for the form's page, or null. Never throws. */
export async function storefrontTemplateOffer(slug: string): Promise<TemplateOffer | null> {
  try {
    return await templateOfferBySlug({ store: prismaTemplateStore }, slug);
  } catch (error: unknown) {
    noteFailure(isMissingSchemaError(error));
    return null;
  }
}

/**
 * True while a design's template is switched on, whether or not it can be sold just now: the
 * server then refuses Buy Now, add-to-cart and checkout for the design as it is. A read that
 * fails for any reason other than missing tables also answers true. Never throws.
 */
export async function designIsOfferedPersonalized(designId: string): Promise<boolean> {
  try {
    return await designHasActiveTemplate({ store: prismaTemplateStore }, designId);
  } catch (error: unknown) {
    const missing = isMissingSchemaError(error);
    noteFailure(missing);
    return !missing;
  }
}
