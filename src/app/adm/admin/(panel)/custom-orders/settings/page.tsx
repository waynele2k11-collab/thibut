import Link from "next/link";
import { ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL, AdminNotice } from "@/components/admin/AdminNotice";
import { Card } from "@/components/ui/card";
import { adminPath } from "@/lib/admin-path";
import {
  DEPOSIT_PERCENT_MAX,
  DEPOSIT_PERCENT_MIN,
  FREE_PHOTO_SWAPS_MAX,
  FREE_PHOTO_SWAPS_MIN,
  MAX_PHOTO_SWAPS_LIMIT,
} from "@/lib/custom-orders/deposit";
import { customOrderEmailConfigured } from "@/lib/custom-orders/emails";
import { customOrderPaymentsOpen, readAdminNotice, workflowDeps } from "@/lib/custom-orders/runtime";
import { FLOOD_SETTING_RANGE, MAX_REFERENCES_LIMIT, depositStateText } from "@/lib/custom-orders/settings";
import { formatLimits } from "@/lib/custom-orders/size";
import { DAILY_RUNS_MAX, DAILY_RUNS_MIN } from "@/lib/design-help/limits";
import {
  GOOGLE_LONG_SIDE_PX,
  GOOGLE_OFFERED_SIZES,
  IMAGE_PROVIDERS,
  PROVIDER_SETTINGS,
  PROVIDER_SETTING_LABELS,
  googleListedCostText,
  googleListedDailyCostText,
} from "@/lib/design-help/providers";
import { IMAGES_PER_RUN } from "@/lib/design-help/background-request";
import { designHelp, loadImageServiceState } from "@/lib/design-help/runtime.server";
import { DAILY_AI_UPSCALES_MAX, DAILY_AI_UPSCALES_MIN, DEFAULT_DAILY_AI_UPSCALES, UPSCALE_MODEL, UPSCALE_RATE_TEXT } from "@/lib/design-help/upscale";
import { requireAdmin } from "@/utils/admin/auth";
import { saveDesignHelpSettingsAction, saveImageServiceAction, saveSettingsAction, saveUpscaleSettingsAction } from "../actions";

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
  const payments = await customOrderPaymentsOpen();
  const email = customOrderEmailConfigured();
  const settingsPath = adminPath("/custom-orders/settings");
  const range = FLOOD_SETTING_RANGE;
  const dailyRuns = await designHelp.loadDailyRuns();
  const images = await loadImageServiceState();
  const dailyAiUpscales = await designHelp.loadDailyAiUpscales();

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
      <AdminNotice
        notice={readAdminNotice("notice", settingsPath, notice) ?? undefined}
        error={readAdminNotice("error", settingsPath, error) ?? undefined}
      />

      <Card className="p-6 space-y-2">
        <p className={MUTED}>
          Payments: {payments ? "set up on this site." : "not set up on this site yet."} Email:{" "}
          {email ? "set up." : "not set up; private links are shown on screen for you to pass on."}
        </p>
        <p className={MUTED}>{depositStateText(settings, payments)}.</p>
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
          {number(
            "maxPhotoSwapsPerOrder",
            `Photo changes per Personalized order, free ones included (1 to ${MAX_PHOTO_SWAPS_LIMIT})`,
            settings.maxPhotoSwapsPerOrder,
            1,
            MAX_PHOTO_SWAPS_LIMIT
          )}
          <p className={`${MUTED} md:col-span-2`}>
            The deposit percent and the photo change numbers are written on each request when it
            is sent. Changing them here affects new requests only.
          </p>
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
          <p className={`${MUTED} md:col-span-2`}>
            Limits that protect the form from being flooded. All are counted over the last 24
            hours (or hour) in the database. When a request limit is passed, requests are first
            saved and held for you to review; past the higher limit the form asks customers to
            email instead.
          </p>
          {number("maxUploadsPerDay", "Images accepted per day, whole site", settings.maxUploadsPerDay, range.maxUploadsPerDay[0], range.maxUploadsPerDay[1])}
          {number("maxUploadMbPerDay", "Megabytes accepted per day, whole site", settings.maxUploadMbPerDay, range.maxUploadMbPerDay[0], range.maxUploadMbPerDay[1])}
          {number("maxUploadSessionsPerHour", "Form visits with uploads per hour, per address", settings.maxUploadSessionsPerHour, range.maxUploadSessionsPerHour[0], range.maxUploadSessionsPerHour[1])}
          {number("maxUploadsPerSession", "Images per form visit (5 photos and 3 references need 8)", settings.maxUploadsPerSession, range.maxUploadsPerSession[0], range.maxUploadsPerSession[1])}
          {number("reviewHoldPerDay", "Hold requests for review after this many a day", settings.reviewHoldPerDay, range.reviewHoldPerDay[0], range.reviewHoldPerDay[1])}
          {number("emergencyStopPerDay", "Stop taking requests after this many a day", settings.emergencyStopPerDay, range.emergencyStopPerDay[0], range.emergencyStopPerDay[1])}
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

      <Card className="p-6 space-y-4">
        <h2 className="font-headline-sm text-headline-sm text-on-background">Background generation</h2>
        <p className={MUTED}>
          The keepsake editor&apos;s &quot;Generate background&quot; button makes three text-free backgrounds a
          run, through an outside image service that charges for each image. Only a text description
          (your mood line, a style, colour names and the piece&apos;s shape) is sent; never a picture.
        </p>
        <ul className={`${MUTED} list-disc pl-5`}>
          {IMAGE_PROVIDERS.map((provider) => (
            <li key={provider.id}>
              {provider.label} ({provider.model}): {images.keys[provider.id] ? "key set on this site" : `no key (${provider.keyName})`}.
            </li>
          ))}
        </ul>
        <p className={MUTED}>
          {images.inUse
            ? `In use now: ${images.inUse.label}, model ${images.inUse.model}${images.inUse.imageSize ? `, size ${images.inUse.imageSize}` : ""}.`
            : (images.problem ?? "No image service is set up; the button is not shown.")}
        </p>
        <form action={saveImageServiceAction} className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="imageProvider" className={ADMIN_LABEL}>
              Image provider
            </label>
            <select id="imageProvider" name="imageProvider" defaultValue={images.setting} className={ADMIN_FIELD}>
              {PROVIDER_SETTINGS.map((value) => (
                <option key={value} value={value}>
                  {PROVIDER_SETTING_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="imageSize" className={ADMIN_LABEL}>
              Image size (Google only)
            </label>
            <select id="imageSize" name="imageSize" defaultValue={images.imageSize} className={ADMIN_FIELD}>
              {GOOGLE_OFFERED_SIZES.map((value) => (
                <option key={value} value={value}>
                  {value} (expected: about {GOOGLE_LONG_SIDE_PX[value]} px on the long side)
                </option>
              ))}
            </select>
          </div>
          <p className={`${MUTED} md:col-span-2`}>
            The provider saved here is the default: it is used unless you press &quot;Try with …&quot; after a
            failed run, which the panel offers when the other service has a key. To switch a service off
            for certain, remove its key. A provider chosen by name is never swapped for the other one by
            the site: if its key is missing, the button says so, and a failed run is never sent to the other
            service by itself. Google makes one image per call, so a run is {IMAGES_PER_RUN} calls:{" "}
            {googleListedCostText(images.imageSize, IMAGES_PER_RUN)}. Every image is kept at the pixel size
            the service made. Google&apos;s images carry its invisible SynthID watermark. fal&apos;s price
            is on fal&apos;s pricing page.
          </p>
          <div className="md:col-span-2">
            <button type="submit" className={ADMIN_BUTTON}>
              Save the image provider
            </button>
          </div>
        </form>
        <form action={saveDesignHelpSettingsAction} className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="dailyRuns" className={ADMIN_LABEL}>
              Runs allowed per day (0 switches it off)
            </label>
            <input
              id="dailyRuns"
              name="dailyRuns"
              type="number"
              required
              min={DAILY_RUNS_MIN}
              max={DAILY_RUNS_MAX}
              step={1}
              defaultValue={dailyRuns}
              className={ADMIN_FIELD}
            />
          </div>
          <p className={`${MUTED} md:col-span-2`}>
            With Google: {googleListedDailyCostText(images.imageSize, IMAGES_PER_RUN, dailyRuns)}.{" "}
            Counted for the whole site, by calendar day in Central time. A run is counted once the image
            service accepted it, even if nothing usable came back; a run it refused is not counted.
          </p>
          <div className="md:col-span-2">
            <button type="submit" className={ADMIN_BUTTON}>
              Save the daily limit
            </button>
          </div>
        </form>
        <form action={saveUpscaleSettingsAction} className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="dailyAiUpscales" className={ADMIN_LABEL}>
              AI upscales allowed per day (0 switches them off)
            </label>
            <input
              id="dailyAiUpscales"
              name="dailyAiUpscales"
              type="number"
              required
              min={DAILY_AI_UPSCALES_MIN}
              max={DAILY_AI_UPSCALES_MAX}
              step={1}
              defaultValue={dailyAiUpscales ?? ""}
              className={ADMIN_FIELD}
            />
          </div>
          <p className={`${MUTED} md:col-span-2`}>
            “Upscale 2x with AI” in the editor sends one AI-made background (never a customer&apos;s photo) to fal,
            model {UPSCALE_MODEL}. {UPSCALE_RATE_TEXT} An upscale is counted unless fal refused it
            outright or was never reached, even if nothing usable came back. Before anything is sent, this site checks
            that the result would fit in what it can store. “Enlarge 2x (free)” is done on this site and is never counted.
            The limit starts at {DEFAULT_DAILY_AI_UPSCALES} a day, kept low until a first bill shows what one upscale
            costs; raise it here once you know.
            {dailyAiUpscales === null
              ? " The saved limit could not be read just now, so AI upscales are off until it can be; saving a number here sets it."
              : ""}
          </p>
          <div className="md:col-span-2">
            <button type="submit" className={ADMIN_BUTTON}>
              Save the AI upscale limit
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
