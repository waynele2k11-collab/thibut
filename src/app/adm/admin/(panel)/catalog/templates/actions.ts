"use server";

import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { signAdminNotice, templateDeps } from "@/lib/custom-orders/runtime";
import { MAX_PROJECT_FILE_CHARS } from "@/lib/keepsake-editor/scene";
import {
  activateTemplate,
  deactivateTemplate,
  removeTemplateLayer,
  saveTemplate,
} from "@/lib/custom-orders/templates";
import { requireAdmin } from "@/utils/admin/auth";

/**
 * Admin actions for Personalized templates (docs/CUSTOM_ORDER_PLAN.md, CO-10). Every action
 * checks the admin session first. Results come back as a sentence this server signed for
 * that page, as on the Custom Orders pages.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DESIGNS_PATH = adminPath("/catalog/designs");

function templatePath(designId: string): string {
  return adminPath(`/catalog/templates/${designId}`);
}

function finish(path: string, kind: "notice" | "error", message: string): never {
  redirect(`${path}?${kind}=${encodeURIComponent(signAdminNotice(kind, path, message))}`);
}

function designIdFrom(formData: FormData): string {
  const id = formData.get("designId");
  if (typeof id !== "string" || !UUID.test(id)) finish(DESIGNS_PATH, "error", "That design was not found.");
  return id;
}

export async function saveTemplateAction(formData: FormData) {
  await requireAdmin();
  const designId = designIdFrom(formData);
  // The project file is small text (the editor saves no images in it): real ones are far
  // under Next's default 1 MB limit for a server action's body, so the limit is left as it
  // is (docs: next.config serverActions.bodySizeLimit). A larger file never reaches this
  // code: Next refuses the body first. The check below is for a file between the two sizes.
  const project = formData.get("project");
  let projectJson = "";
  if (project instanceof Blob && project.size > 0) {
    if (project.size > MAX_PROJECT_FILE_CHARS * 4) {
      finish(templatePath(designId), "error", "That file is too large to be a keepsake project file.");
    }
    projectJson = await project.text();
  }
  const result = await saveTemplate(templateDeps(), designId, {
    sides: formData.get("sides"),
    notes: formData.get("notes"),
    projectJson,
    variantIds: formData.getAll("variantId"),
  });
  if (!result.ok) finish(templatePath(designId), "error", result.message);
  finish(
    templatePath(designId),
    "notice",
    result.cannotBeSold
      ? "Template saved. It is still on, but it is no longer complete, so the design is shown as made to order (a starting price and a request button) and is not sold as it is. See the warning below, or switch the template off to bring Buy Now back."
      : "Template saved."
  );
}

export async function activateTemplateAction(formData: FormData) {
  await requireAdmin();
  const designId = designIdFrom(formData);
  const result = await activateTemplate(templateDeps(), designId);
  if (!result.ok) finish(templatePath(designId), "error", result.message);
  finish(
    templatePath(designId),
    "notice",
    "Template switched on. The design's page now offers Personalize With Your Photo and Custom Design, and no Buy Now."
  );
}

export async function deactivateTemplateAction(formData: FormData) {
  await requireAdmin();
  const designId = designIdFrom(formData);
  const result = await deactivateTemplate(templateDeps(), designId);
  if (!result.ok) finish(templatePath(designId), "error", result.message);
  finish(templatePath(designId), "notice", "Template switched off. The design's page shows Buy Now again.");
}

export async function removeTemplateLayerAction(formData: FormData) {
  await requireAdmin();
  const designId = designIdFrom(formData);
  const assetId = formData.get("assetId");
  if (typeof assetId !== "string" || !UUID.test(assetId)) {
    finish(templatePath(designId), "error", "That layer file no longer exists.");
  }
  const result = await removeTemplateLayer(templateDeps(), designId, assetId);
  if (!result.ok) finish(templatePath(designId), "error", result.message);
  finish(
    templatePath(designId),
    "notice",
    result.cannotBeSold
      ? "Layer file removed. The template is still on, but its project names that layer, so the design is shown as made to order (a starting price and a request button) and is not sold as it is. Upload the layer again, or switch the template off."
      : "Layer file removed."
  );
}
