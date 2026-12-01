import { NextResponse } from "next/server";
import { privateFileStore } from "@/lib/custom-orders/private-files";
import { templateStore } from "@/lib/custom-orders/runtime";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
const SAFE_TYPES = ["image/png", "image/webp", "image/jpeg"];

/**
 * Admin only: streams one fixed layer picture of a template. These files have no public
 * address; this route is the only way to read them. Anything that is not a layer of that
 * design's template answers 404, the same as a signed-out visitor gets.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ designId: string; assetId: string }> }
) {
  // The guard first; `params` (a Promise in this Next.js) is awaited only after it.
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  const { designId, assetId } = await params;
  if (!UUID.test(designId) || !UUID.test(assetId)) return NOT_FOUND();
  const template = await templateStore.getTemplateForDesign(designId);
  const asset = template?.assets.find((candidate) => candidate.id === assetId);
  if (!asset) return NOT_FOUND();
  const bytes = await privateFileStore.read(asset.objectKey);
  if (!bytes) return NOT_FOUND();

  const download = new URL(request.url).searchParams.get("download") === "1";
  const body = new Uint8Array(bytes.byteLength);
  body.set(bytes);
  // The stored name came from an admin's file: only safe characters go into the header.
  const safeName = asset.fileName.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120) || "layer";
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": SAFE_TYPES.includes(asset.mimeType) ? asset.mimeType : "application/octet-stream",
      "Content-Length": String(body.byteLength),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
