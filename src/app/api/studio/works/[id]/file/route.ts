import { NextResponse } from "next/server";
import { isWorkSubmissionId, type WorkFileKind } from "@/lib/artists/workSubmission";
import { readArtistWorkFile } from "@/lib/artists/workSubmissionRuntime";
import { ArtistAuthError, assertArtistApi } from "@/lib/artists/studioSession";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Signed-in artist only: reads the private artwork or hand-made proof picture of ONE of
 * their OWN submissions. Any other artist (or anyone not signed in) receives 404.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  let artist: Awaited<ReturnType<typeof assertArtistApi>>;
  try {
    artist = await assertArtistApi();
  } catch (error: unknown) {
    if (error instanceof ArtistAuthError) return NOT_FOUND();
    throw error;
  }

  const { id } = await context.params;
  if (!isWorkSubmissionId(id)) return NOT_FOUND();

  const rawKind = new URL(request.url).searchParams.get("kind");
  if (rawKind !== "artwork" && rawKind !== "proof") return NOT_FOUND();
  const kind: WorkFileKind = rawKind;

  const file = await readArtistWorkFile(artist.creatorId, id, kind);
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
