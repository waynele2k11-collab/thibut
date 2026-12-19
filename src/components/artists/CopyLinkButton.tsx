"use client";

// The "copy link to this page" button on an artist's profile: the address the artist shares.
// It copies the address it is given (the page's own, built on the server) and says so; when
// the browser will not copy, it shows the address to copy by hand.
import { useState } from "react";

export function CopyLinkButton({
  url,
  label,
  copied,
  failed,
}: {
  url: string;
  label: string;
  copied: string;
  /** Already filled with the address. */
  failed: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={copy}
        className="inline-flex items-center justify-center min-h-11 border border-outline text-primary px-5 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
      >
        {label}
      </button>
      <span role="status" aria-live="polite" className="font-body-md text-body-md text-on-surface-variant break-all">
        {state === "copied" ? copied : state === "failed" ? failed : ""}
      </span>
    </span>
  );
}
