import { requireAdmin } from "@/utils/admin/auth";
import AdminCalligraphyClient from "./AdminCalligraphyClient";

/**
 * Admin, AI, Calligraphy diagnostics. The page checks the admin session itself (security audit
 * SEC-L10) before the browser part is sent; the benchmark route it calls checks again.
 */
export default async function AdminCalligraphyDiagnosticsPage() {
  await requireAdmin();
  return <AdminCalligraphyClient />;
}
