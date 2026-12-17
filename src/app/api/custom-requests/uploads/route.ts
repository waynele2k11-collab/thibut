import { NextResponse } from "next/server";
import { uploadCode } from "@/i18n/uploadText";
import { readFormDataCapped } from "@/lib/custom-orders/read-body";
import { clientHashFor, uploadFileDeps } from "@/lib/custom-orders/runtime";
import { uploadRequestFile } from "@/lib/custom-orders/upload-file";
import {
  MAX_UPLOAD_BODY_BYTES,
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_LABEL,
} from "@/lib/custom-orders/upload-rules";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const TOO_LARGE = `Each image must be ${MAX_UPLOAD_FILE_LABEL} or smaller.`;
const NO_STORE = { "Cache-Control": "private, no-store" } as const;

function answer(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}) {
  // A refusal also carries a short code. This route has one address for both languages, so
  // the browser, which knows the page's language, chooses the sentence (src/i18n/uploadText.ts).
  const code = typeof body.error === "string" ? uploadCode(body.error) : null;
  return NextResponse.json(code ? { ...body, code } : body, { status, headers: { ...NO_STORE, ...extra } });
}

/** A browser on another site must not be able to post here on a visitor's behalf. */
function isForeignOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/**
 * One image for a custom request, sent ahead of the form, one image per request (the platform
 * refuses a request body over 4.5 MB, so a form carrying every photo at once would fail). The image is checked, re-encoded
 * and stored privately; the answer is a sealed ticket the form carries. The file's name is
 * never read, stored or logged.
 */
export async function POST(request: Request) {
  try {
    if (isForeignOrigin(request)) {
      return answer(403, { error: "That upload is not allowed." });
    }
    const clientIp = getClientIpFromHeaders(request.headers);
    await enforceDistributedRateLimit({
      bucket: "custom-request-upload-ip",
      key: clientIp,
      limit: 30,
      windowMs: 10 * 60_000,
    });

    const declared = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BODY_BYTES) {
      return answer(413, { error: TOO_LARGE });
    }

    // The declared length is only a claim. The body is counted while it is read, and reading
    // stops at the cap.
    const read = await readFormDataCapped(request, MAX_UPLOAD_BODY_BYTES);
    if (!read.ok) {
      return read.reason === "too-large"
        ? answer(413, { error: TOO_LARGE })
        : answer(400, { error: "Choose an image to upload." });
    }
    const formData = read.form;
    const file = formData.get("file");
    if (!(file instanceof Blob)) {
      return answer(400, { error: "Choose an image to upload." });
    }
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      return answer(413, { error: TOO_LARGE });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await uploadRequestFile(uploadFileDeps(), {
      bytes,
      purpose: formData.get("purpose"),
      session: formData.get("session"),
      clientHash: clientHashFor(clientIp),
    });
    if (!result.ok) {
      return answer(result.status, { error: result.message });
    }
    return answer(200, {
      ticket: result.ticket,
      width: result.width,
      height: result.height,
      sizeBytes: result.sizeBytes,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) {
      return answer(
        429,
        { error: "Too many uploads. Please try again in a few minutes." },
        { "Retry-After": String(error.retryAfterSeconds) }
      );
    }
    console.error(
      "[CustomRequestUpload] Unexpected error:",
      error instanceof Error ? error.name : "UnknownError"
    );
    return answer(500, { error: "That image could not be uploaded. Please try again." });
  }
}
