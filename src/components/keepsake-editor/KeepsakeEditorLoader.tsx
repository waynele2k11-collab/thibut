"use client";

// `ssr: false` is only allowed inside a Client Component (see
// node_modules/next/dist/docs/01-app/02-guides/lazy-loading.md), so the server page renders this
// loader and the loader brings in the editor in the browser only.
import dynamic from "next/dynamic";
import type { BackgroundPanelInfo } from "@/components/admin/BackgroundGenerator";
import type { ToolRequestContext } from "@/lib/custom-orders/tool-context";
import type { EditorFont } from "./use-fonts";

const KeepsakeEditor = dynamic(
  () => import("./KeepsakeEditor").then((mod) => mod.KeepsakeEditor),
  {
    ssr: false,
    loading: () => (
      <p role="status" className="font-body-md text-body-md text-on-surface-variant">
        Loading the editor…
      </p>
    ),
  }
);

export function KeepsakeEditorLoader({
  fonts,
  request = null,
  designHelp = null,
}: {
  fonts: EditorFont[];
  /** The customer request the editor was opened from (Prepare Films), if any. */
  request?: ToolRequestContext | null;
  /** The Background panel's starting facts (limit, runs left, kept concepts). */
  designHelp?: BackgroundPanelInfo | null;
}) {
  // A different request is a different piece of work: the editor starts afresh for it.
  return <KeepsakeEditor key={request?.requestId ?? "no-request"} fonts={fonts} request={request} designHelp={designHelp} />;
}
