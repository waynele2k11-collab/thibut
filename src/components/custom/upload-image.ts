/**
 * Sending one image ahead of a form (the custom request form, the Personalized form and the
 * photo swap on the private page). Browser only. The server checks the size and the image
 * itself whatever the browser did.
 */
import {
  MAX_UPLOAD_FILE_BYTES,
  MAX_UPLOAD_FILE_LABEL,
  type UploadPurpose,
} from "@/lib/custom-orders/upload-rules";

export interface UploadedImage {
  ticket: string;
  label: string;
}

// One image travels per request and a request may carry about 4 MB, less than most phone
// photos. Above this size the browser makes a smaller JPEG first: 3000 px on the long edge is
// enough for the largest piece at print resolution. If that is still too large it tries again
// smaller. The server checks the size and the image itself whatever the browser did.
const SHRINK_ABOVE_BYTES = 3_500_000;
const SHRINK_STEPS: readonly { longEdge: number; quality: number }[] = [
  { longEdge: 3000, quality: 0.9 },
  { longEdge: 3000, quality: 0.8 },
  { longEdge: 2400, quality: 0.8 },
  { longEdge: 1800, quality: 0.75 },
];

async function shrinkIfLarge(file: File): Promise<Blob> {
  const accepted = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
  if (accepted && file.size <= SHRINK_ABOVE_BYTES) return file;
  try {
    const bitmap = await createImageBitmap(file);
    let best: Blob = file;
    for (const step of SHRINK_STEPS) {
      const scale = Math.min(1, step.longEdge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", step.quality)
      );
      if (!blob) break;
      best = blob;
      if (blob.size <= MAX_UPLOAD_FILE_BYTES) break;
    }
    bitmap.close();
    return best;
  } catch {
    // The browser cannot decode this file: send it as it is and let the server answer.
    return file;
  }
}

export async function uploadOne(
  file: File,
  purpose: UploadPurpose,
  session: string,
  /** The upload route (UPLOAD_ENDPOINT in form-state.ts). */
  endpoint: string
): Promise<UploadedImage | string> {
  const prepared = await shrinkIfLarge(file);
  if (prepared.size > MAX_UPLOAD_FILE_BYTES) {
    return `That image is larger than ${MAX_UPLOAD_FILE_LABEL} and could not be made smaller here. Save a smaller copy and try again.`;
  }
  const body = new FormData();
  body.set("purpose", purpose);
  body.set("session", session);
  body.set("file", prepared, "image");
  try {
    const response = await fetch(endpoint, { method: "POST", body });
    const payload: unknown = await response.json().catch(() => null);
    const record = (payload ?? {}) as { ticket?: unknown; error?: unknown };
    if (response.ok && typeof record.ticket === "string") {
      return { ticket: record.ticket, label: "" };
    }
    return typeof record.error === "string"
      ? record.error
      : "That image could not be uploaded. Please try again.";
  } catch {
    return "That image could not be uploaded. Check your connection and try again.";
  }
}
