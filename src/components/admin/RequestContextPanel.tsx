"use client";

// The customer request a design tool was opened from (CO-16). Admin only: rendered by the
// Admin Studio's sample builder and by the keepsake editor, both behind the admin guard.
// Pictures come from the admin-only file route; nothing here has a public address.
import { useState } from "react";
import Image from "next/image";
import { adminPath } from "@/lib/admin-path";
import {
  REPLACED_PHOTO_NOTE,
  requestFileUrl,
  toolFileName,
  toolFileProblem,
  toolFileUsable,
  type ToolRequestContext,
  type ToolRequestFile,
} from "@/lib/custom-orders/tool-context";

const LABEL = "font-label-caps text-[10px] uppercase tracking-wide text-on-surface-variant";
const VALUE = "font-body-md text-sm text-on-background whitespace-pre-wrap break-words";
export const REQUEST_PANEL_BUTTON =
  "inline-flex items-center justify-center min-h-11 px-3 rounded-lg border border-outline-variant bg-surface-container-low text-on-background font-label-caps text-[10px] uppercase tracking-wide cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Reads one stored file of the request through the admin-only route, as a File the tools'
 * own "add image" code accepts. Signed out, deleted or not an image: throws one sentence.
 */
export async function fetchRequestFile(context: ToolRequestContext, file: ToolRequestFile): Promise<File> {
  if (!toolFileUsable(file)) throw new Error(REPLACED_PHOTO_NOTE);
  return fetchPrivateImage(requestFileUrl(context.requestId, file.id), (type) => toolFileName(context, file, type));
}

export async function fetchPrivateImage(url: string, nameFor: (mimeType: string) => string): Promise<File> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
  } catch {
    throw new Error("The file could not be loaded. Check the connection and try again.");
  }
  if (!response.ok) {
    throw new Error("The file could not be loaded. It may have been deleted, or you may be signed out.");
  }
  const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  const blob = await response.blob();
  const problem = toolFileProblem(type, blob.size);
  if (problem) throw new Error(problem);
  return new File([blob], nameFor(type), { type });
}

/**
 * Reads a Personalized template's stored project through its admin-only route. A read only:
 * nothing is sent. The keepsake editor itself still makes no request of its own.
 */
export async function fetchTemplateProjectText(url: string, maxChars: number): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
  } catch {
    throw new Error("The template's project could not be loaded. Check the connection and try again.");
  }
  if (!response.ok) throw new Error("The template's project could not be loaded. You may be signed out.");
  const text = await response.text();
  if (text.length > maxChars) throw new Error("The template's project is too large to open.");
  return text;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className={LABEL}>{label}</dt>
      <dd className={VALUE}>{children}</dd>
    </div>
  );
}

export function RequestContextPanel({
  context,
  fileActions,
  wordingAction,
  children,
}: {
  context: ToolRequestContext;
  /** The tool's own buttons for one stored picture ("Add to stage", "Use as the photo"). */
  fileActions: (file: ToolRequestFile) => React.ReactNode;
  /** The tool's own control beside the wording (the Studio's "Use this wording"), with its note. */
  wordingAction?: React.ReactNode;
  /** Tool-specific actions shown under the brief (attach proof, load the template). */
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copyVerse = async () => {
    try {
      await navigator.clipboard.writeText(context.verseText ?? "");
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };
  const photos = context.files.filter((file) => file.kind === "photo");
  const references = context.files.filter((file) => file.kind === "reference");

  const figure = (file: ToolRequestFile, caption: string) => (
    <li key={file.id} className="flex flex-col gap-1.5 w-36">
      {/* A private picture from the admin-only route: `unoptimized`, so the image optimizer never fetches or caches it. */}
      <Image
        src={requestFileUrl(context.requestId, file.id)}
        alt={caption}
        width={144}
        height={112}
        unoptimized
        className={`w-36 h-28 object-contain rounded border border-outline-variant bg-surface-container ${
          toolFileUsable(file) ? "" : "opacity-40 grayscale"
        }`}
      />
      <p className="font-body-md text-xs text-on-surface-variant">
        {caption}, {file.width} × {file.height} px
      </p>
      {toolFileUsable(file) ? (
        fileActions(file)
      ) : (
        <p className="font-body-md text-xs text-on-surface-variant">{REPLACED_PHOTO_NOTE}</p>
      )}
    </li>
  );

  return (
    <section
      aria-label={`Request ${context.requestNumber}`}
      data-admin-only="request-context"
      className="rounded-lg border border-primary bg-surface-container-lowest p-3 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-headline-sm text-base text-on-background">
          Request {context.requestNumber}
          {context.customerName ? ` · ${context.customerName}` : ""}
        </h2>
        <a
          href={adminPath(`/custom-orders/${context.requestId}`)}
          className="font-body-md text-sm underline underline-offset-4 text-on-background"
        >
          Back to the request
        </a>
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Row label="Order">
          {context.tier} · {context.statusLabel}
        </Row>
        <Row label="Customer language">{context.customerLanguage}</Row>
        <Row label="Piece">
          {context.sizeText} · {context.sides === "double" ? "Double-sided" : "Single-sided"}
        </Row>
        <Row label="Names">{context.names || "None"}</Row>
        <Row label="Date on the piece">{context.eventDate || "None"}</Row>
      </dl>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={LABEL}>Verse or wording ({context.language})</span>
          {context.verseText && (
            <button type="button" className={REQUEST_PANEL_BUTTON} onClick={() => void copyVerse()}>
              Copy the wording
            </button>
          )}
          <span aria-live="polite" className="font-body-md text-xs text-on-surface-variant">
            {copied === "yes" ? "Copied." : copied === "no" ? "Could not copy: select the text and copy it." : ""}
          </span>
        </div>
        <p lang={context.language === "vi" ? "vi" : undefined} className={`${VALUE} select-text`}>
          {context.verseText || "None"}
        </p>
        {wordingAction}
      </div>
      {context.notes && (
        <div>
          <span className={LABEL}>Customer&apos;s notes</span>
          <p className={VALUE}>{context.notes}</p>
        </div>
      )}
      {context.files.length === 0 ? (
        <p className="font-body-md text-xs text-on-surface-variant">
          No stored photos or reference images (none were sent, or they were deleted under the retention rule).
        </p>
      ) : (
        <>
          {photos.length > 0 && (
            <ul className="flex flex-wrap gap-3" aria-label="Customer's photos">
              {photos.map((file) => figure(file, file.replaced ? "Replaced photo" : "Customer's photo"))}
            </ul>
          )}
          {references.length > 0 && (
            <>
              <p className="font-body-md text-xs text-on-surface-variant">
                References are for direction only. Do not copy them into the design.
              </p>
              <ul className="flex flex-wrap gap-3" aria-label="Reference images">
                {references.map((file) => figure(file, "Reference, inspiration only"))}
              </ul>
            </>
          )}
        </>
      )}
      {children}
    </section>
  );
}
