import { NextResponse } from "next/server";
import { templateStore } from "@/lib/custom-orders/runtime";
import { checkStoredTemplateScene } from "@/lib/custom-orders/template-rules";
import { serializeProject } from "@/lib/keepsake-editor/scene";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Admin only: downloads a template's keepsake project file, to open in Prepare Films when a
 * customer's preview is made. The file is written by the editor's own serializer from the
 * stored, re-checked project; it holds no customer data.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ designId: string }> }) {
  // The guard first; `params` (a Promise in this Next.js) is awaited only after it.
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  const { designId } = await params;
  if (!UUID.test(designId)) return NOT_FOUND();
  const template = await templateStore.getTemplateForDesign(designId);
  if (!template) return NOT_FOUND();
  const project = checkStoredTemplateScene(template.sceneJson);
  if (!project.ok) return NOT_FOUND();
  return new NextResponse(serializeProject(project.scene), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="template-${designId.slice(0, 8)}.keepsake.json"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
