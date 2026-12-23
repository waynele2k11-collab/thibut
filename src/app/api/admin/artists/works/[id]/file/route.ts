import { NextResponse } from "next/server";
import { isWorkSubmissionId, type WorkFileKind } from "@/lib/artists/workSubmission";
import { readAdminWorkFile } from "@/lib/artists/workSubmissionRuntime";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Admin only: reads the private original artwork or hand-made proof picture of an artist's
 * work submission during moderation. Anyone other than a signed-in admin (including signed-in
 * artists) receives 404. Never cached.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }

  const { id } = await context.params;
  if (!isWorkSubmissionId(id)) return NOT_FOUND();

  const rawKind = new URL(request.url).searchParams.get("kind");
  if (rawKind !== "artwork" && rawKind !== "proof") return NOT_FOUND();
  const kind: WorkFileKind = rawKind;

  const file = await readAdminWorkFile(id, kind);
  if (!file) return NOT_FOUND();

  return new NextResponse(Buffer.from(file.bytes), {
    status: 200,
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
