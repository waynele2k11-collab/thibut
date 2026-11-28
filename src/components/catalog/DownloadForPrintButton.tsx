"use client";

// Admin only: "Download for print". Fetches the print original of a saved catalog picture
// piece by piece (each answer stays under the host's size limit) and hands it to the browser
// as one file. The shop never gets this file: visitors see small display copies.
import { useState } from "react";
import { fetchPrintOriginal } from "@/lib/catalog/printOriginalClient";

export function DownloadForPrintButton({
  imageId,
  label = "Download for print",
  className = "inline-flex items-center min-h-11 px-4 rounded border border-outline font-label-caps text-label-caps uppercase text-primary hover:bg-surface-container disabled:opacity-60",
}: {
  imageId: string;
  label?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      const { info, blob } = await fetchPrintOriginal(imageId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = info.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      const megabytes = (info.sizeBytes / (1024 * 1024)).toFixed(1);
      setNote({
        tone: "info",
        text: info.printQuality
          ? `Downloaded the print file: ${info.width} × ${info.height} pixels${info.dpi ? ` at ${info.dpi} dpi` : ""}, ${megabytes} MB, lossless PNG.`
          : `Downloaded ${info.width} × ${info.height} pixels, ${megabytes} MB. ${info.note ?? ""}`.trim(),
      });
    } catch (error: unknown) {
      setNote({ tone: "error", text: error instanceof Error ? error.message : "The print file could not be downloaded." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" onClick={download} disabled={busy} className={className}>
        {busy ? "Preparing the print file…" : label}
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
