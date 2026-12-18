import { requireAdmin } from "@/utils/admin/auth";
import { DesignsScreen } from "../DesignsScreen";

/**
 * Catalog, Designs: sample designs and photographs, and their Personalized templates.
 * Uploaded artwork sold as it is has a tab of its own (Catalog, Buy Now). Both tabs are drawn
 * by ../DesignsScreen.tsx.
 */
export default async function AdminCatalogDesignsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;
  return <DesignsScreen view="designs" notice={notice} error={error} />;
}
