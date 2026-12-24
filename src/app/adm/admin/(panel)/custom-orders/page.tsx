import Link from "next/link";
import { ADMIN_BUTTON, ADMIN_TAB, AdminNotice } from "@/components/admin/AdminNotice";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { adminPath } from "@/lib/admin-path";
import { customerLanguageLabel } from "@/lib/custom-orders/request-locale";
import { findRequestSiteLocales } from "@/lib/custom-orders/request-locale-store";
import { customOrderPaymentsOpen, customRequestStore, readAdminNotice, workflowDeps } from "@/lib/custom-orders/runtime";
import { depositStateText } from "@/lib/custom-orders/settings";
import { sweepOrphanUploads } from "@/lib/custom-orders/workflow";
import { formatSizeMm } from "@/lib/custom-orders/size";
import {
  ADMIN_STATUS_LABEL,
  DESIGN_REQUEST_STATUSES,
  isDesignRequestStatus,
  type RequestTier,
} from "@/lib/custom-orders/status";
import { requireAdmin } from "@/utils/admin/auth";
import { closeExpiredAction, deleteExpiredFilesAction } from "./actions";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;
const TIER_LABEL: Record<string, string> = { CUSTOM: "Custom", PERSONALIZED: "Personalized" };

function queueHref(status: string | null, tier: RequestTier | null, page: number): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (tier) params.set("tier", tier);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return `${adminPath("/custom-orders")}${query ? `?${query}` : ""}`;
}

export default async function AdminCustomOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; tier?: string; page?: string; notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { status: rawStatus, tier: rawTier, page: rawPage, notice, error } = await searchParams;
  const status = isDesignRequestStatus(rawStatus) ? rawStatus : null;
  // Only the two known tiers ever reach the query.
  const tier: RequestTier | null = rawTier === "CUSTOM" || rawTier === "PERSONALIZED" ? rawTier : null;
  const page = /^\d{1,4}$/.test(rawPage ?? "") ? Math.max(1, Number.parseInt(rawPage as string, 10)) : 1;

  const deps = workflowDeps(await customOrderPaymentsOpen());
  const queuePath = adminPath("/custom-orders");
  // A small, bounded clean-up of abandoned images each time the queue is opened. Never throws.
  await sweepOrphanUploads(deps);
  const now = new Date();
  const [{ rows, total }, settings, held, uploads, requestsToday] = await Promise.all([
    deps.store.listRequests({ status, tier, page, pageSize: PAGE_SIZE }),
    deps.store.getSettings(),
    deps.store.countHeld(),
    customRequestStore.uploadTotalsSince(new Date(now.getTime() - 24 * 60 * 60 * 1000)),
    customRequestStore.countRequestsSince(new Date(now.getTime() - 24 * 60 * 60 * 1000)),
  ]);
  // The language of the wording each customer ticked, from the stored rows. Read only; a
  // request without a row shows "Not recorded".
  const languages = await findRequestSiteLocales(rows.map((row) => row.id));
  const uploadMb = Math.round(uploads.bytes / (1024 * 1024));
  const uploadsCapped = uploads.count >= settings.maxUploadsPerDay || uploadMb >= settings.maxUploadMbPerDay;
  const formStopped = requestsToday >= settings.emergencyStopPerDay;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "America/Chicago" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-headline-md text-headline-md text-on-background mb-2">Custom Orders</h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Requests from the custom form and from Personalized templates, newest first. Open one
            to quote it (custom) or make its preview (personalized), and follow it to approval.
          </p>
        </div>
        <Link href={adminPath("/custom-orders/settings")} className={ADMIN_TAB}>
          Settings
        </Link>
      </div>
      <AdminNotice
        notice={readAdminNotice("notice", queuePath, notice) ?? undefined}
        error={readAdminNotice("error", queuePath, error) ?? undefined}
      />

      <Card className="p-6 space-y-2">
        <p className="font-body-md text-body-md text-on-surface">
          {depositStateText(settings, deps.paymentsConfigured)}.
        </p>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Last 24 hours: {requestsToday} requests (held for review from {settings.reviewHoldPerDay}, form
          stops at {settings.emergencyStopPerDay}); {uploads.count} of {settings.maxUploadsPerDay} images and{" "}
          {uploadMb} of {settings.maxUploadMbPerDay} MB uploaded.
        </p>
        {held > 0 && (
          <p role="status" className="font-body-md text-body-md text-on-surface">
            {held} {held === 1 ? "request is" : "requests are"} held for review. The customer has no link yet:
            open each one and release it, or decline it.
          </p>
        )}
        {uploadsCapped && (
          <p role="alert" className="font-body-md text-body-md text-error">
            The daily upload limit is reached, so the form is refusing new images until older uploads fall
            out of the 24-hour window. Raise the limit in Settings if these are real customers.
          </p>
        )}
        {formStopped && (
          <p role="alert" className="font-body-md text-body-md text-error">
            The emergency limit is reached: the form is asking customers to email instead. Raise it in
            Settings if these are real customers.
          </p>
        )}
        {deps.emailProblem && (
          <p role="alert" className="font-body-md text-body-md text-error">
            {deps.emailProblem} Customer links are shown to you to pass on by hand.
          </p>
        )}
      </Card>

      <nav aria-label="Filter by tier" className="flex flex-wrap gap-2">
        {([null, "CUSTOM", "PERSONALIZED"] as const).map((value) => (
          <Link
            key={value ?? "all"}
            href={queueHref(status, value, 1)}
            aria-current={tier === value ? "page" : undefined}
            className={ADMIN_TAB}
          >
            {value ? TIER_LABEL[value] : "Both tiers"}
          </Link>
        ))}
      </nav>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        <Link href={queueHref(null, tier, 1)} aria-current={status === null ? "page" : undefined} className={ADMIN_TAB}>
          All
        </Link>
        {DESIGN_REQUEST_STATUSES.map((value) => (
          <Link
            key={value}
            href={queueHref(value, tier, 1)}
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
              {["Reference", "Customer", "Customer language", "Tier", "Size", "Date", "Status"].map((heading) => (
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
                <td colSpan={7} className="px-4 py-8 font-body-md text-body-md text-on-surface-variant">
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
                <td className="px-4 py-3 font-body-md text-body-md">
                  {customerLanguageLabel(languages.get(row.id) ?? null)}
                </td>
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
                  {row.heldAt && (
                    <Badge variant="seal" className="ml-2">
                      Held for review
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-3">
          {page > 1 && (
            <Link href={queueHref(status, tier, page - 1)} className={ADMIN_TAB}>
              Newer
            </Link>
          )}
          <p className="font-body-md text-body-md text-on-surface-variant">
            Page {page} of {pages}
          </p>
          {page < pages && (
            <Link href={queueHref(status, tier, page + 1)} className={ADMIN_TAB}>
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
          date, images from forms that were never sent, and the private sample pictures of
          artist applications decided more than 30 days ago, up to 200 at a time, and tells you
          how many remain. Abandoned images are also cleared a few at a time by themselves,
          whenever an image is uploaded or this page is opened. A design the customer approved
          is kept until the retention date. Quotes, payments and the activity log are kept. The
          same press clears old records of artist studio sign-ins (no files, no addresses).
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
