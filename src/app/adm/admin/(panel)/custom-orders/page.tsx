import Link from "next/link";
import { ADMIN_BUTTON, ADMIN_TAB, AdminNotice } from "@/components/admin/AdminNotice";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { adminPath } from "@/lib/admin-path";
import { workflowDeps } from "@/lib/custom-orders/runtime";
import { formatSizeMm } from "@/lib/custom-orders/size";
import {
  ADMIN_STATUS_LABEL,
  DESIGN_REQUEST_STATUSES,
  isDesignRequestStatus,
} from "@/lib/custom-orders/status";
import { requireAdmin } from "@/utils/admin/auth";
import { closeExpiredAction, deleteExpiredFilesAction } from "./actions";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;
const TIER_LABEL: Record<string, string> = { CUSTOM: "Custom", PERSONALIZED: "Personalized" };

function queueHref(status: string | null, page: number): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return `${adminPath("/custom-orders")}${query ? `?${query}` : ""}`;
}

export default async function AdminCustomOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string; notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { status: rawStatus, page: rawPage, notice, error } = await searchParams;
  const status = isDesignRequestStatus(rawStatus) ? rawStatus : null;
  const page = /^\d{1,4}$/.test(rawPage ?? "") ? Math.max(1, Number.parseInt(rawPage as string, 10)) : 1;

  const { rows, total } = await workflowDeps().store.listRequests({ status, page, pageSize: PAGE_SIZE });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Chicago" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-headline-md text-headline-md text-on-background mb-2">Custom Orders</h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Requests from the custom form, newest first. Open one to quote it, attach the design
            and follow it to approval.
          </p>
        </div>
        <Link href={adminPath("/custom-orders/settings")} className={ADMIN_TAB}>
          Settings
        </Link>
      </div>
      <AdminNotice notice={notice} error={error} />

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        <Link href={queueHref(null, 1)} aria-current={status === null ? "page" : undefined} className={ADMIN_TAB}>
          All
        </Link>
        {DESIGN_REQUEST_STATUSES.map((value) => (
          <Link
            key={value}
            href={queueHref(value, 1)}
            aria-current={status === value ? "page" : undefined}
            className={ADMIN_TAB}
          >
            {ADMIN_STATUS_LABEL[value]}
          </Link>
        ))}
      </nav>

      <Card className="overflow-x-auto">
        <table className="w-full text-left">
          <caption className="sr-only">Custom order requests</caption>
          <thead>
            <tr className="border-b border-surface-variant">
              {["Reference", "Customer", "Tier", "Size", "Date", "Status"].map((heading) => (
                <th
                  key={heading}
                  scope="col"
                  className="px-4 py-3 font-label-caps text-label-caps uppercase text-on-surface-variant"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 font-body-md text-body-md text-on-surface-variant">
                  No requests here yet.
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-surface-variant last:border-b-0">
                <td className="px-4 py-3 font-body-md text-body-md">
                  <Link
                    href={adminPath(`/custom-orders/${row.id}`)}
                    className="underline underline-offset-4 hover:text-secondary"
                  >
                    {row.requestNumber}
                  </Link>
                </td>
                <td className="px-4 py-3 font-body-md text-body-md">{row.customerName || row.email}</td>
                <td className="px-4 py-3 font-body-md text-body-md">{TIER_LABEL[row.tier] ?? row.tier}</td>
                <td className="px-4 py-3 font-body-md text-body-md">
                  {row.sizeLabel ??
                    (row.customWidthMm && row.customHeightMm
                      ? `Other: ${formatSizeMm({ widthMm: row.customWidthMm, heightMm: row.customHeightMm })}`
                      : "Not set")}
                </td>
                <td className="px-4 py-3 font-body-md text-body-md">{dateFormat.format(row.createdAt)}</td>
                <td className="px-4 py-3">
                  <Badge variant="outline">{ADMIN_STATUS_LABEL[row.status]}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-3">
          {page > 1 && (
            <Link href={queueHref(status, page - 1)} className={ADMIN_TAB}>
              Newer
            </Link>
          )}
          <p className="font-body-md text-body-md text-on-surface-variant">
            Page {page} of {pages}
          </p>
          {page < pages && (
            <Link href={queueHref(status, page + 1)} className={ADMIN_TAB}>
              Older
            </Link>
          )}
        </nav>
      )}

      <Card className="p-6 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-on-background">Housekeeping</h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          These run only when you press them. The first sends one reminder to customers whose
          quote has waited past the reminder day, and closes requests past the closing day. The
          second deletes stored photos and designs of closed requests past their retention
          date, and images from forms that were never sent, a small batch at a time. Quotes,
          payments and the activity log are kept.
        </p>
        <div className="flex flex-wrap gap-3">
          <form action={closeExpiredAction}>
            <button type="submit" className={ADMIN_BUTTON}>
              Send reminders and close expired
            </button>
          </form>
          <form action={deleteExpiredFilesAction}>
            <button type="submit" className={ADMIN_BUTTON}>
              Delete expired files
            </button>
          </form>
        </div>
      </Card>
    </div>
  );
}
