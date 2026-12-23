import { NextResponse } from "next/server";
import {
  WORK_ARTWORK_MAX_BYTES,
  WORK_PROOF_MAX_BYTES,
  WORK_UPLOAD_BODY_OVERHEAD,
  isWorkSubmissionId,
  uploadWorkFile,
  type WorkFileKind,
  type WorkFormWords,
} from "@/lib/artists/workSubmission";
import { workSubmissionDeps } from "@/lib/artists/workSubmissionRuntime";
import { ArtistAuthError, assertArtistApi, sentFromThisSite } from "@/lib/artists/studioSession";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { errorSummary } from "@/lib/security/log-safe";
import { RateLimitError, enforceDistributedRateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type UploadErrorCode = "too-large" | "not-image" | "too-small" | "storage" | "locked" | "not-found" | "not-saved";

const CODES: WorkFormWords = {
  errTitle: "not-saved",
  errTitleVi: "not-saved",
  errDescription: "not-saved",
  errStyle: "not-saved",
  errNotFound: "not-found",
  errLocked: "locked",
  errMissingArtwork: "not-saved",
  errMissingProof: "not-saved",
  errNeedsDeclaration: "not-saved",
  errConfirmationWithdrawn: "locked",
  errFileTooLarge: "too-large",
  errFileNotImage: "not-image",
  errFileTooSmall: "too-small",
  errFileStorage: "storage",
  errNotSaved: "not-saved",
  errAlreadyClosed: "locked",
};

const VALID_CODES = new Set<string>(["too-large", "not-image", "too-small", "storage", "locked", "not-found", "not-saved"]);

function refuse(status: number, code: UploadErrorCode): NextResponse {
  return NextResponse.json({ ok: false, code }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Signed-in artist only: uploads a private original artwork or hand-made proof picture to
 * their OWN DRAFT / CHANGES_REQUESTED work submission. Ownership comes solely from the
 * studio session (`assertArtistApi().creatorId`). Never sent to AI.
 */
export async function POST(request: Request) {
  let artist: Awaited<ReturnType<typeof assertArtistApi>>;
  try {
    artist = await assertArtistApi();
  } catch (error: unknown) {
    if (error instanceof ArtistAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  if (!sentFromThisSite(request.headers)) return new NextResponse("Not found", { status: 404 });

  try {
    await enforceDistributedRateLimit({
      bucket: "studio-work-upload-artist",
      key: artist.creatorId,
      limit: 24,
      windowMs: 60 * 60_000,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return refuse(429, "not-saved");
    throw error;
  }

  const read = await readFormDataCapped(request, WORK_ARTWORK_MAX_BYTES + WORK_UPLOAD_BODY_OVERHEAD);
  if (!read.ok) return read.reason === "too-large" ? refuse(413, "too-large") : refuse(400, "not-saved");

  const submissionId = String(read.form.get("submissionId") ?? "").trim();
  const rawKind = String(read.form.get("kind") ?? "").trim();
  if (!isWorkSubmissionId(submissionId)) return refuse(404, "not-found");
  if (rawKind !== "artwork" && rawKind !== "proof") return refuse(400, "not-saved");
  const kind: WorkFileKind = rawKind;

  const file = read.form.get("image");
  if (!(file instanceof Blob) || file.size === 0) return refuse(400, "not-image");
  const maxBytes = kind === "artwork" ? WORK_ARTWORK_MAX_BYTES : WORK_PROOF_MAX_BYTES;
  if (file.size > maxBytes) return refuse(413, "too-large");

  const bytes = new Uint8Array(await file.arrayBuffer());
  let result: Awaited<ReturnType<typeof uploadWorkFile>>;
  try {
    result = await uploadWorkFile(workSubmissionDeps(), artist.creatorId, submissionId, kind, bytes, CODES);
  } catch (error: unknown) {
    console.error("[StudioWorks] upload failed:", errorSummary(error));
    return refuse(503, "not-saved");
  }

  if (!result.ok) {
    const code = VALID_CODES.has(result.message) ? (result.message as UploadErrorCode) : "not-saved";
    return refuse(result.status, code);
  }

  return NextResponse.json(
    {
      ok: true,
      revision: result.data.revision,
      width: kind === "artwork" ? result.data.artworkWidth : null,
      height: kind === "artwork" ? result.data.artworkHeight : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
