"use client";

// Admin only: sends one picture to an admin route (an artist's profile picture or seal, or a
// design's private proof picture). The picture is drawn again here at a size the server
// accepts, turned the way the camera recorded it, which also leaves the camera's own data
// (place, device) behind. The server checks and re-writes it again. Nothing is sent to any
// AI service.
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ADMIN_BUTTON, ADMIN_LABEL } from "@/components/admin/AdminNotice";

const SOURCE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const SOURCE_MAX_BYTES = 40 * 1024 * 1024;

async function prepared(file: File, maxSide: number, maxBytes: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    // A JPEG has no see-through parts; a PNG or WebP may (a seal on nothing), so it stays a PNG.
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    let scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not prepare the picture.");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, type, type === "image/jpeg" ? 0.9 : undefined)
      );
      if (!blob) throw new Error("This browser could not prepare the picture.");
      if (blob.size <= maxBytes) return blob;
      scale *= 0.8;
    }
    throw new Error("The picture could not be made small enough to store.");
  } finally {
    bitmap.close();
  }
}

export function AdminPictureUpload({
  endpoint,
  label,
  hint,
  button,
  doneText,
  maxSide,
  maxBytes,
}: {
  /** The admin route the picture is sent to, as form field "image". */
  endpoint: string;
  label: string;
  hint: string;
  button: string;
  doneText: string;
  /** Longest side sent, in pixels. */
  maxSide: number;
  /** The server's limit for this picture, in bytes. */
  maxBytes: number;
}) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const send = async () => {
    const file = input.current?.files?.[0];
    if (busy) return;
    setError(null);
    setDone(false);
    if (!file) return setError("Choose a picture first.");
    if (!SOURCE_TYPES.includes(file.type)) return setError("Choose a JPEG, PNG or WebP file.");
    if (file.size > SOURCE_MAX_BYTES) return setError("That file is larger than 40 MB.");
    setBusy(true);
    try {
      const blob = await prepared(file, maxSide, maxBytes);
      const form = new FormData();
      form.set("image", blob, "picture");
      const response = await fetch(endpoint, { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(body?.message ?? "The picture could not be saved. Sign in again and retry.");
      }
      setDone(true);
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (problem: unknown) {
      setError(problem instanceof Error ? problem.message : "The picture could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-file`} className={ADMIN_LABEL}>
        {label}
      </label>
      <input
        ref={input}
        id={`${id}-file`}
        type="file"
        accept={SOURCE_TYPES.join(",")}
        className="block w-full font-body-md text-body-md text-on-surface file:mr-4 file:min-h-11 file:rounded file:border file:border-outline-variant file:bg-surface-container-lowest file:px-4 file:font-label-caps file:text-label-caps file:uppercase"
      />
      <p className="font-body-md text-body-md text-on-surface-variant">{hint}</p>
      <button type="button" onClick={send} disabled={busy} className={`${ADMIN_BUTTON} disabled:opacity-60`}>
        {busy ? "Storing…" : button}
      </button>
      {error && (
        <p role="alert" className="font-body-md text-body-md text-error">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="font-body-md text-body-md text-on-surface">
          {doneText}
        </p>
      )}
    </div>
  );
}
