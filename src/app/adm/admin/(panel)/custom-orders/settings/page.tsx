import Link from "next/link";
import { ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL, AdminNotice } from "@/components/admin/AdminNotice";
import { Card } from "@/components/ui/card";
import { adminPath } from "@/lib/admin-path";
import {
  DEPOSIT_PERCENT_MAX,
  DEPOSIT_PERCENT_MIN,
  FREE_PHOTO_SWAPS_MAX,
  FREE_PHOTO_SWAPS_MIN,
} from "@/lib/custom-orders/deposit";
import { customOrderEmailConfigured } from "@/lib/custom-orders/emails";
import { paymentsConfigured, workflowDeps } from "@/lib/custom-orders/runtime";
import { MAX_REFERENCES_LIMIT } from "@/lib/custom-orders/settings";
import { formatLimits } from "@/lib/custom-orders/size";
import { requireAdmin } from "@/utils/admin/auth";
import { saveSettingsAction } from "../actions";

export const dynamic = "force-dynamic";

const MUTED = "font-body-md text-body-md text-on-surface-variant";
const CHECK = "font-body-md text-body-md text-on-surface flex items-center gap-2";

export default async function AdminCustomOrderSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;
  const settings = await workflowDeps().store.getSettings();
  const payments = paymentsConfigured();
  const email = customOrderEmailConfigured();

  const number = (name: string, label: string, value: number, min: number, max: number) => (
    <div>
      <label htmlFor={name} className={ADMIN_LABEL}>
        {label}
      </label>
      <input
        id={name}
        name={name}
        type="number"
        required
        min={min}
        max={max}
        step={1}
        defaultValue={value}
        className={ADMIN_FIELD}
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <p>
        <Link href={adminPath("/custom-orders")} className="underline underline-offset-4 hover:text-secondary">
          Back to Custom Orders
        </Link>
      </p>
      <h1 className="font-headline-md text-headline-md text-on-background">Custom Order Settings</h1>
      <AdminNotice notice={notice} error={error} />

      <Card className="p-6 space-y-2">
        <p className={MUTED}>
          Payments: {payments ? "set up on this site." : "not set up on this site yet."} Email:{" "}
          {email ? "set up." : "not set up; private links are shown on screen for you to pass on."}
        </p>
        <p className={MUTED}>
          {payments
            ? "While deposits are on, customers cannot accept a quote or ask for a change until deposit payment is built (the next phase). Switch deposits off to let them continue without paying."
            : "Deposits apply only once payments are set up. Until then customers accept a quote without paying."}
        </p>
      </Card>

      <Card className="p-6">
        <form action={saveSettingsAction} className="grid gap-4 md:grid-cols-2">
          <label className={`${CHECK} md:col-span-2`}>
            <input type="checkbox" name="depositsEnabled" defaultChecked={settings.depositsEnabled} className="h-5 w-5" />
            Take a design deposit before design starts, and for each change
          </label>
          {number(
            "depositPercent",
            `Deposit percent (${DEPOSIT_PERCENT_MIN} to ${DEPOSIT_PERCENT_MAX})`,
            settings.depositPercent,
            DEPOSIT_PERCENT_MIN,
            DEPOSIT_PERCENT_MAX
          )}
          {number(
            "freePhotoSwaps",
            `Free photo swaps (${FREE_PHOTO_SWAPS_MIN} to ${FREE_PHOTO_SWAPS_MAX})`,
            settings.freePhotoSwaps,
            FREE_PHOTO_SWAPS_MIN,
            FREE_PHOTO_SWAPS_MAX
          )}
          <p className={`${MUTED} md:col-span-2`}>
            Custom size limits, in millimetres. Now: {formatLimits(settings)}.
          </p>
          <input type="hidden" name="sizeUnit" value="mm" />
          {number("minWidth", "Smallest width (mm)", settings.minWidthMm, 1, 2000)}
          {number("minHeight", "Smallest height (mm)", settings.minHeightMm, 1, 2000)}
          {number("maxWidth", "Largest width (mm)", settings.maxWidthMm, 1, 2000)}
          {number("maxHeight", "Largest height (mm)", settings.maxHeightMm, 1, 2000)}
          {number("maxReferences", `Reference images per request (up to ${MAX_REFERENCES_LIMIT})`, settings.maxReferences, 0, MAX_REFERENCES_LIMIT)}
          {number("unpaidReminderDays", "Remind an unanswered quote after (days)", settings.unpaidReminderDays, 1, 365)}
          {number("unpaidCloseDays", "Close an unanswered quote after (days)", settings.unpaidCloseDays, 1, 365)}
          <label className={`${CHECK} md:col-span-2`}>
            <input type="checkbox" name="notifyFounder" defaultChecked={settings.notifyFounder} className="h-5 w-5" />
            Email me about new requests, change requests and approvals
          </label>
          <div className="md:col-span-2">
            <button type="submit" className={ADMIN_BUTTON}>
              Save settings
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
