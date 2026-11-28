"use client";

// Admin only: "Replace print original". The explicit way to store a different print file for
// a saved catalog picture after the save that made it. The administrator chooses a PNG and
// confirms; the server then checks it like any print file (a PNG within the pixel limits, of
// the saved picture's shape, and not smaller than the picture the shop shows) and replaces
// the earlier one in one step. The shop never gets this file.
import { useRef, useState } from "react";
import { ORIGINAL_MAX_BYTES } from "@/lib/catalog/printOriginal";
import { uploadPrintOriginal } from "@/lib/catalog/printOriginalClient";

const DEFAULT_DPI = 300;

export function ReplacePrintOriginalButton({
  imageId,
  label = "Replace print original",
  className = "inline-flex items-center min-h-11 px-4 rounded border border-outline font-label-caps text-label-caps uppercase text-on-surface-variant hover:bg-surface-container disabled:opacity-60",
}: {
  imageId: string;
  label?: string;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const chosen = async (file: File | undefined) => {
    if (!file || busy) return;
    if (file.type !== "image/png") {
      setNote({ tone: "error", text: "Choose a PNG file. The print file is kept lossless." });
      return;
    }
    if (file.size > ORIGINAL_MAX_BYTES) {
      setNote({ tone: "error", text: "That file is too large to store as a print file." });
      return;
    }
    const megabytes = (file.size / (1024 * 1024)).toFixed(1);
    const agreed = window.confirm(
      `Replace the print file of this picture with "${file.name}" (${megabytes} MB)? The earlier print file is removed and cannot be brought back.`
    );
    if (!agreed) return;
    setBusy(true);
    setNote(null);
    try {
      const stored = await uploadPrintOriginal(imageId, new Uint8Array(await file.arrayBuffer()), DEFAULT_DPI, {
        replace: true,
      });
      setNote({
        tone: "info",
        text: `The print file was replaced: ${stored.width} × ${stored.height} pixels, lossless PNG.`,
      });
    } catch (error: unknown) {
      setNote({ tone: "error", text: error instanceof Error ? error.message : "The print file could not be replaced." });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <span className="inline-flex flex-col gap-1">
      <input
        ref={input}
        type="file"
        accept="image/png"
        className="sr-only"
        aria-label={label}
        tabIndex={-1}
        onChange={(event) => void chosen(event.target.files?.[0])}
      />
      <button type="button" onClick={() => input.current?.click()} disabled={busy} className={className}>
        {busy ? "Storing the print file…" : label}
      </button>
      {note && (
        <span
          role={note.tone === "error" ? "alert" : "status"}
          className={`font-body-md text-body-md ${note.tone === "error" ? "text-error" : "text-on-surface-variant"}`}
        >
          {note.text}
        </span>
      )}
    </span>
  );
}
