"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import type { WorkFileKind } from "@/lib/artists/workSubmission";

export interface WorkUploaderLabels {
  choose: string;
  upload: string;
  uploading: string;
  errTooLarge: string;
  errNotImage: string;
  errTooSmall: string;
  errStorage: string;
  errLocked: string;
  errNotSaved: string;
}

export function WorkFileUploader({
  submissionId,
  kind,
  disabled,
  labels,
}: {
  submissionId: string;
  kind: WorkFileKind;
  disabled: boolean;
  labels: WorkUploaderLabels;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function messageFor(code: string | undefined): string {
    if (code === "too-large") return labels.errTooLarge;
    if (code === "not-image") return labels.errNotImage;
    if (code === "too-small") return labels.errTooSmall;
    if (code === "storage") return labels.errStorage;
    if (code === "locked") return labels.errLocked;
    return labels.errNotSaved;
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || busy) return;
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setError(labels.errNotImage);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("submissionId", submissionId);
      body.set("kind", kind);
      body.set("image", file);
      const response = await fetch("/api/studio/works/upload", {
        method: "POST",
        body,
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string } | null;
      if (!response.ok || !data?.ok) {
        setError(messageFor(data?.code));
        return;
      }
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    } catch {
      setError(labels.errNotSaved);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <label className="block space-y-1">
        <span className="block font-label-caps text-label-caps uppercase text-on-surface-variant">{labels.choose}</span>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled || busy}
          className="block w-full min-h-11 rounded border border-outline-variant bg-surface-container px-3 py-2 font-body-md text-body-md text-on-surface"
        />
      </label>
      {error && (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-3 py-2 font-body-md text-body-md">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={disabled || busy}
        className="inline-flex items-center justify-center min-h-11 px-5 rounded bg-primary text-on-primary font-label-caps text-label-caps uppercase hover:bg-secondary disabled:opacity-50 cursor-pointer"
      >
        {busy ? labels.uploading : labels.upload}
      </button>
    </form>
  );
}
