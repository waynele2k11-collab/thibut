import "server-only";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import { findRequestSiteLocale } from "./request-locale-store";
import { templateStore, workflowDeps } from "./runtime";
import { checkStoredTemplateScene } from "./template-rules";
import {
  TOOL_REQUEST_NOT_FOUND,
  buildToolRequestContext,
  parseRequestParam,
  type ToolRequestContext,
  type ToolRequestTemplate,
} from "./tool-context";

/**
 * Reads the request named in a tool's `?request=`. Call only after the page's admin guard.
 * Never throws: no id gives no context; a malformed or unknown id, or a database that cannot
 * answer, gives no context and one plain sentence to show.
 */
export async function loadToolRequestContext(
  raw: unknown
): Promise<{ context: ToolRequestContext | null; notice: string | null }> {
  if (raw === undefined || raw === null || raw === "") return { context: null, notice: null };
  const id = parseRequestParam(raw);
  if (!id) return { context: null, notice: TOOL_REQUEST_NOT_FOUND };
  try {
    const detail = await workflowDeps().store.getRequest(id);
    if (!detail) return { context: null, notice: TOOL_REQUEST_NOT_FOUND };
    const dimensions = detail.catalogVariantId
      ? (await loadVariantDimensions([detail.catalogVariantId])).get(detail.catalogVariantId) ?? null
      : null;
    let template: ToolRequestTemplate | null = null;
    if (detail.tier === "PERSONALIZED" && detail.template) {
      const record = await templateStore.getTemplateForDesign(detail.template.designId);
      if (record) {
        template = {
          designId: detail.template.designId,
          designTitle: detail.template.designTitle,
          hasProject: checkStoredTemplateScene(record.sceneJson).ok,
          layers: record.assets.map((asset) => ({ id: asset.id, fileName: asset.fileName })),
        };
      }
    }
    // Never throws: null when no language is recorded.
    const customerLocale = await findRequestSiteLocale(detail.id);
    return {
      context: buildToolRequestContext(detail, { catalogSizeMm: dimensions, template, customerLocale }),
      notice: null,
    };
  } catch {
    console.error("[custom-orders] a tool could not load its request context");
    return { context: null, notice: TOOL_REQUEST_NOT_FOUND };
  }
}
