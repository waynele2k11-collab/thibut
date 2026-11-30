import { StudioWorkspace } from "@/components/studio/StudioWorkspace";
import { loadSampleCatalog, sweepOrphanCatalogImages } from "@/lib/catalog/catalogImageStore";
import { studioStartingPhrase } from "@/lib/custom-orders/tool-context";
import { loadToolRequestContext } from "@/lib/custom-orders/tool-context.server";
import { loadStudioSharedCatalog } from "@/lib/studio/loadStudioEntryContext";
import { requireAdmin } from "@/utils/admin/auth";

export const dynamic = "force-dynamic";

export default async function AdminStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string | string[] }>;
}) {
  // Each page checks access itself; the layout is not a security boundary.
  await requireAdmin();
  const { request } = await searchParams;

  const [{ products, availableFonts }, sampleCatalog, loaded] = await Promise.all([
    loadStudioSharedCatalog(),
    loadSampleCatalog(),
    // The Design button on a custom order: the id is checked and read here, behind the guard.
    loadToolRequestContext(request),
    // Tidies up after a "Save as sample" that never finished. A small batch; never throws.
    sweepOrphanCatalogImages(),
  ]);
  // A one-line verse that fits the phrase box starts there; anything else is copied by hand.
  const startingPhrase = loaded.context ? studioStartingPhrase(loaded.context.verseText) : null;

  const studio = (
    <StudioWorkspace
      // A different request is a different piece of work: start the Studio afresh for it.
      key={loaded.context?.requestId ?? "no-request"}
      isAdmin={true}
      sampleCatalog={sampleCatalog}
      requestContext={loaded.context}
      {...(startingPhrase ? { initialText: startingPhrase } : {})}
      products={products}
      availableFonts={availableFonts}
    />
  );
  if (!loaded.notice) return <div className="w-full h-full bg-background">{studio}</div>;

  return (
    <div className="w-full h-full bg-background flex flex-col">
      <p role="status" className="shrink-0 border-b border-surface-variant bg-surface-container-low px-4 py-3 font-body-md text-body-md text-on-background">
        {loaded.notice}
      </p>
      <div className="flex-1 min-h-0">{studio}</div>
    </div>
  );
}
