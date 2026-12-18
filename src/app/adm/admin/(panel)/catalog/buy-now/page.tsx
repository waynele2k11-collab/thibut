import { requireAdmin } from "@/utils/admin/auth";
import { DesignsScreen } from "../DesignsScreen";

/**
 * Catalog, Buy Now (founder's decision, 17 December 2026): upload a finished artwork, tick
 * the sizes it is sold in, choose its category and write its description, and sell it as it
 * is, with no personalizing. Drawn by ../DesignsScreen.tsx; the rules are in
 * src/lib/catalog/uploadedDesign.ts and src/lib/catalog/buyNow.ts.
 */
export default async function AdminCatalogBuyNowPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;
  return <DesignsScreen view="buy-now" notice={notice} error={error} />;
}
