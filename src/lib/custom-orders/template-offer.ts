import "server-only";
/**
 * The storefront's two questions about Personalized templates, answered without ever
 * breaking a page. Kept apart from runtime.ts so the design page and the cart do not load
 * the upload and email code.
 *
 * Deploy order is "apply migration 0010, then deploy". If the code does go live first (or the
 * read fails for any other reason) the answer is "no template": the design keeps Buy Now.
 */
import { prismaTemplateStore } from "./template-store";
import { templateOfferBySlug, templateOfferForDesign, type TemplateOffer } from "./templates";

export const TEMPLATE_READ_SKIPPED_LOG =
  "[catalog] Personalized templates could not be read (is migration 0010 applied?); designs keep Buy Now.";
const HOLD_MS = 60_000;
let quietUntil = 0;

function noteFailure(): void {
  const now = Date.now();
  if (now < quietUntil) return;
  quietUntil = now + HOLD_MS;
  console.error(TEMPLATE_READ_SKIPPED_LOG);
}

/** The Personalized offer for a design's page, or null. Never throws. */
export async function storefrontTemplateOffer(slug: string): Promise<TemplateOffer | null> {
  try {
    return await templateOfferBySlug({ store: prismaTemplateStore }, slug);
  } catch {
    noteFailure();
    return null;
  }
}

/**
 * True when a design is offered as Personalized right now, by the same rule as its page:
 * the server then refuses Buy Now and add-to-cart for it. Never throws.
 */
export async function designIsOfferedPersonalized(designId: string): Promise<boolean> {
  try {
    const design = await prismaTemplateStore.findDesign(designId);
    return (await templateOfferForDesign({ store: prismaTemplateStore }, design)) !== null;
  } catch {
    noteFailure();
    return false;
  }
}
