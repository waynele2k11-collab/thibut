import { StudioWorkspace } from "@/components/studio/StudioWorkspace";
import { loadSampleCatalog, sweepOrphanCatalogImages } from "@/lib/catalog/catalogImageStore";
import { loadStudioSharedCatalog } from "@/lib/studio/loadStudioEntryContext";
import { requireAdmin } from "@/utils/admin/auth";

export default async function AdminStudioPage() {
  // Each page checks access itself; the layout is not a security boundary.
  await requireAdmin();

  const [{ products, availableFonts }, sampleCatalog] = await Promise.all([
    loadStudioSharedCatalog(),
    loadSampleCatalog(),
    // Tidies up after a "Save as sample" that never finished. A small batch; never throws.
    sweepOrphanCatalogImages(),
  ]);

  return (
    <div className="w-full h-full bg-background">
      <StudioWorkspace
        isAdmin={true}
        sampleCatalog={sampleCatalog}
        products={products}
        availableFonts={availableFonts}
      />
    </div>
  );
}
