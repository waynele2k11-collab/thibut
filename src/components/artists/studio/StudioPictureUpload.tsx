"use client";

// The artist proposes a new picture or seal for their own profile. The picture is drawn
// again here at a size the server accepts, turned the way the camera recorded it, which
// leaves the camera's own data (place, device) behind; the server checks and re-writes it
// again and keeps it private until the administrator approves it. Nothing is sent to any AI
// service, and the request names no artist: the server knows who is signed in.
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { StudioPictureRefusal } from "@/lib/artists/studioForms";

const SOURCE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const SOURCE_MAX_BYTES = 40 * 1024 * 1024;
const ENDPOINT = "/api/studio/profile/picture";

const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant";
const HINT = "font-body-md text-body-md text-on-surface-variant";
const BUTTON =
  "inline-flex items-center justify-center min-h-11 bg-primary text-on-primary px-6 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";

export interface StudioPictureWords {
  choose: string;
  help: string;
  send: string;
  sending: string;
  sent: string;
  tooLarge: string;
  notImage: string;
  storage: string;
  notSaved: string;
}

async function prepared(file: File, maxSide: number, maxBytes: number): Promise<Blob | null> {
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
      if (!context) return null;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, type === "image/jpeg" ? 0.9 : undefined));
      if (!blob) return null;
      if (blob.size <= maxBytes) return blob;
      scale *= 0.8;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

export default function StudioPictureUpload({ t, maxSide, maxBytes }: { t: StudioPictureWords; maxSide: number; maxBytes: number }) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const said = (code: StudioPictureRefusal | undefined): string =>
    code === "too-large" ? t.tooLarge : code === "not-image" ? t.notImage : code === "storage" ? t.storage : t.notSaved;

  const send = async () => {
    const file = input.current?.files?.[0];
    if (busy) return;
    setError(null);
    setDone(false);
    if (!file || !SOURCE_TYPES.includes(file.type)) return setError(t.notImage);
    if (file.size > SOURCE_MAX_BYTES) return setError(t.tooLarge);
    setBusy(true);
    try {
      const blob = await prepared(file, maxSide, maxBytes);
      if (!blob) return setError(t.notImage);
      const form = new FormData();
      form.set("image", blob, "picture");
      const response = await fetch(ENDPOINT, { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; code?: StudioPictureRefusal } | null;
      if (!response.ok || !body || body.ok !== true) return setError(said(body?.code));
      setDone(true);
      if (input.current) input.current.value = "";
      router.refresh();
    } catch {
      setError(t.notSaved);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-file`} className={LABEL}>
        {t.choose}
      </label>
      <input
        ref={input}
        id={`${id}-file`}
        type="file"
        accept={SOURCE_TYPES.join(",")}
        className="block w-full font-body-md text-body-md text-on-surface file:mr-4 file:min-h-11 file:rounded file:border file:border-outline-variant file:bg-surface-container-lowest file:px-4 file:font-label-caps file:text-label-caps file:uppercase"
      />
      <p className={HINT}>{t.help}</p>
      <button type="button" onClick={send} disabled={busy} className={BUTTON}>
        {busy ? t.sending : t.send}
      </button>
      {error && (
        <p role="alert" className="font-body-md text-body-md text-error">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="font-body-md text-body-md text-on-surface">
          {t.sent}
        </p>
      )}
    </div>
  );
}
