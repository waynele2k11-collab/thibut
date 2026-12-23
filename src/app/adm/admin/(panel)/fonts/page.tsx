import { requireAdmin } from "@/utils/admin/auth";
import AdminFontsClient from "./AdminFontsClient";

/**
 * Admin, Fonts. The page checks the admin session itself (security audit SEC-L10) before the
 * browser part is sent; every route that part calls checks again on its own.
 */
export default async function AdminFontsPage() {
  await requireAdmin();
  return <AdminFontsClient />;
}
