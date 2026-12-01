"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { UPLOAD_ENDPOINT } from "@/lib/custom-orders/form-state";
import { uploadOne, type UploadedImage } from "./upload-image";

const FIELD =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary aria-invalid:border-error";

/**
 * A photo picker that uploads each photo on its own, ahead of the form, and carries the
 * sealed tickets in hidden `photoTicket` fields. Used by the Personalized form and by the
 * photo swap on the private page. Every sentence it shows is passed in.
 */
export function PhotoTicketField({
  inputId,
  label,
  help,
  maxPhotos,
  uploadSession,
  disabled,
  errorMessage,
  onBusyChange,
  onCountChange,
}: {
  inputId: string;
  label: string;
  help: string;
  maxPhotos: number;
  /** Sealed by the server for this showing of the page; sent with each upload and the form. */
  uploadSession: string;
  disabled?: boolean;
  errorMessage?: string;
  onBusyChange?: (busy: boolean) => void;
  onCountChange?: (count: number) => void;
}) {
  const [photos, setPhotos] = useState<UploadedImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const counter = useRef(0);
  const left = Math.max(0, maxPhotos - photos.length);
  const change = (next: UploadedImage[]) => {
    setPhotos(next);
    onCountChange?.(next.length);
  };

  async function addImages(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploading(true);
    onBusyChange?.(true);
    let room = left;
    let current = photos;
    for (const file of Array.from(files)) {
      if (room <= 0) {
        setUploadError(`You can send at most ${maxPhotos} photos.`);
        break;
      }
      const result = await uploadOne(file, "PHOTO", uploadSession, UPLOAD_ENDPOINT);
      if (typeof result === "string") {
        setUploadError(result);
        continue;
      }
      room -= 1;
      counter.current += 1;
      const photoLabel = `Photo ${counter.current}`;
      current = [...current, { ...result, label: photoLabel }];
      change(current);
    }
    setUploading(false);
    onBusyChange?.(false);
  }

  const shownError = uploadError ?? errorMessage ?? null;
  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block font-label-caps text-label-caps uppercase text-on-surface-variant">
        {label}
      </label>
      <input
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={maxPhotos > 1}
        disabled={disabled || uploading || left === 0}
        aria-invalid={shownError ? true : undefined}
        aria-describedby={`${inputId}-help`}
        onChange={(event) => {
          void addImages(event.target.files);
          event.target.value = "";
        }}
        className={FIELD}
      />
      <p id={`${inputId}-help`} className="font-body-md text-body-md text-on-surface-variant">
        {help}
      </p>
      <p aria-live="polite" className="font-body-md text-body-md text-on-surface-variant">
        {uploading ? "Sending your photo…" : ""}
      </p>
      <ul className="space-y-2">
        {photos.map((photo) => (
          <li key={photo.ticket} className="flex items-center justify-between gap-3 font-body-md text-body-md text-on-surface">
            <span>{photo.label}: added</span>
            <input type="hidden" name="photoTicket" value={photo.ticket} />
            <button
              type="button"
              onClick={() => change(photos.filter((p) => p.ticket !== photo.ticket))}
              className="inline-flex items-center gap-1 min-h-11 px-2 text-on-surface-variant hover:text-primary"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              Remove<span className="sr-only"> {photo.label}</span>
            </button>
          </li>
        ))}
      </ul>
      {shownError && (
        <p role="alert" className="font-body-md text-body-md text-error mt-1">
          {shownError}
        </p>
      )}
    </div>
  );
}
