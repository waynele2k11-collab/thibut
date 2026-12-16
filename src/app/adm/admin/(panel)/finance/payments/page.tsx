import Link from "next/link";
import { ADMIN_BUTTON, AdminNotice } from "@/components/admin/AdminNotice";
import { Card } from "@/components/ui/card";
import { adminPath } from "@/lib/admin-path";
import { readAdminNotice } from "@/lib/custom-orders/runtime";
import { paymentsState, paymentsStore } from "@/lib/payments/gate";
import {
  PAYMENTS_CLOSED_ADMIN_TEXT,
  PAYMENTS_ENVIRONMENT_LABELS,
  PAYMENTS_MODES,
  PAYMENTS_MODE_LABELS,
  STRIPE_KEY_KIND_LABELS,
  WEBHOOK_SKIP_ADMIN_TEXT,
  type PaymentsMode,
  type WebhookSkipReason,
} from "@/lib/payments/online-payments";
import { sharedRateLimitConfigured, webhookSecretPresent } from "@/lib/payments/server-facts";
import { ALLOWED_SHIPPING_COUNTRIES } from "@/lib/services/CheckoutService";
import { requireAdmin } from "@/utils/admin/auth";
import { saveOnlinePaymentsModeAction } from "./actions";

export const dynamic = "force-dynamic";

const MUTED = "font-body-md text-body-md text-on-surface-variant";
const ROW = "flex items-baseline justify-between gap-4 border-b border-surface-variant py-2 font-body-md text-body-md";
const WARNING = "border border-error bg-error-container text-on-error-container rounded p-4 font-body-md text-body-md";

const MODE_HELP: Record<PaymentsMode, string> = {
  OFF: "No checkout. Design pages offer \"Request this design\" in place of Buy Now.",
  TEST: "Checkout works with Stripe's test cards. No money moves. Needs a test key on this server.",
  LIVE: "Real payments. Needs a live key, and works on the live site only.",
};

export default async function AdminOnlinePaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;
  const pagePath = adminPath("/finance/payments");
  const state = await paymentsState();
  const skipped = await paymentsStore().recentSkippedWebhooks(state.environment, 10);
  const changes = await paymentsStore().recentChanges(state.environment, 20);
  const when = (date: Date) => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  const sharedLimits = sharedRateLimitConfigured();
  const closedReason = state.decision.open ? null : state.decision.reason;

  return (
    <div className="space-y-6">
      <p>
        <Link href={adminPath("/finance")} className="underline underline-offset-4 hover:text-secondary">
          Back to Finance
        </Link>
      </p>
      <h1 className="font-headline-md text-headline-md text-on-background">Online payments</h1>
      <AdminNotice
        notice={readAdminNotice("notice", pagePath, notice) ?? undefined}
        error={readAdminNotice("error", pagePath, error) ?? undefined}
      />

      {closedReason === "live-key-off-site" && (
        <p role="alert" className={WARNING}>
          {PAYMENTS_CLOSED_ADMIN_TEXT["live-key-off-site"]}
        </p>
      )}
      {!state.read.stored && (
        <p role="alert" className={WARNING}>
          {state.read.problem === "read-failed"
            ? "The switch could not be read from the database just now, so online payments are off. Reload this page; if this stays, check the database."
            : "Database migration 0018 (online payments switch) is not applied yet. Until it is, online payments are off and the switch cannot be saved."}
        </p>
      )}

      <Card className="p-6 space-y-4">
        <p className="font-body-md text-body-md text-on-surface">
          You are editing: <strong>{PAYMENTS_ENVIRONMENT_LABELS[state.environment]}</strong>. Each environment has its
          own switch. What is shown and saved here is this one only; the others are not changed from here, even when
          they use the same database.
        </p>
        <p className="font-body-md text-body-md text-on-surface">
          Now: <strong>{state.decision.open ? `Open (${PAYMENTS_MODE_LABELS[state.decision.mode]})` : "Closed"}</strong>.{" "}
          {closedReason && closedReason !== "live-key-off-site" ? PAYMENTS_CLOSED_ADMIN_TEXT[closedReason] : ""}
          {state.decision.open && state.decision.mode === "TEST"
            ? "Anyone who visits this site can go through checkout with Stripe's test cards; such orders are not real."
            : ""}
        </p>
        <form action={saveOnlinePaymentsModeAction} className="space-y-4">
          <fieldset className="space-y-3">
            <legend className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-2">Switch</legend>
            {PAYMENTS_MODES.map((mode) => (
              <label key={mode} className="flex items-start gap-3 font-body-md text-body-md text-on-surface">
                <input type="radio" name="mode" value={mode} defaultChecked={state.mode === mode} required className="mt-1 h-5 w-5" />
                <span>
                  <strong>{PAYMENTS_MODE_LABELS[mode]}</strong>
                  <span className="block text-on-surface-variant">{MODE_HELP[mode]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 font-body-md text-body-md text-on-surface">
            <input type="checkbox" name="confirm" value="yes" className="h-5 w-5" />
            I mean to switch online payments on (needed for Test and Live; not needed for Off)
          </label>
          <button type="submit" className={ADMIN_BUTTON}>
            Save
          </button>
        </form>
      </Card>

      <Card className="p-6">
        <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-3">This server</h2>
        <dl>
          <div className={ROW}>
            <dt>Stripe key</dt>
            <dd>{STRIPE_KEY_KIND_LABELS[state.keyKind]}</dd>
          </div>
          <div className={ROW}>
            <dt>Stripe webhook secret</dt>
            <dd>{webhookSecretPresent() ? "Present" : "Missing"}</dd>
          </div>
          <div className={ROW}>
            <dt>This is the live site</dt>
            <dd>{state.liveSite ? "Yes" : "No (live keys are refused here)"}</dd>
          </div>
          <div className={ROW}>
            <dt>Shared rate limits (Upstash)</dt>
            <dd>{sharedLimits ? "Configured" : "Not configured"}</dd>
          </div>
          <div className={ROW}>
            <dt>Countries shipped to at checkout</dt>
            <dd>{ALLOWED_SHIPPING_COUNTRIES.join(", ")}</dd>
          </div>
        </dl>
        <p className={`${MUTED} mt-3`}>
          Keys are never shown here: only whether one is loaded and of which kind. Keys are changed in the hosting
          settings (Vercel) or the local .env file, never in this panel.
        </p>
        {!sharedLimits && (
          <p role="alert" className={`${WARNING} mt-3`}>
            Rate limits are not shared between server instances (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are
            not set). The limits on checkout, uploads and the request form are then much weaker than they read. Set both
            before the site is linked publicly.
          </p>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-3">
          Payment messages from Stripe that were not processed
        </h2>
        {skipped.length === 0 ? (
          <p className={MUTED}>None recorded.</p>
        ) : (
          <ul className="space-y-2">
            {skipped.map((item) => (
              <li key={item.eventId} className="font-body-md text-body-md text-on-surface">
                {when(item.createdAt)} · {item.eventType} ·{" "}
                {item.livemode ? "live" : "test"} ·{" "}
                {WEBHOOK_SKIP_ADMIN_TEXT[item.reason as WebhookSkipReason] ?? item.reason} · {item.eventId}
              </li>
            ))}
          </ul>
        )}
        <p className={`${MUTED} mt-3`}>
          The switch does not decide this: a payment, refund or dispute that Stripe reports is recorded whether the
          switch is Off, Test or Live. A message is left unprocessed only when it is of the other kind (test or live)
          than the Stripe key loaded on this server. A live message is never dropped: where it cannot be processed,
          Stripe is asked to send it again.
        </p>
      </Card>

      <Card className="p-6">
        <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-3">
          Changes of the switch in this environment
        </h2>
        {changes.length === 0 ? (
          <p className={MUTED}>None recorded.</p>
        ) : (
          <ul className="space-y-2">
            {changes.map((change, index) => (
              <li key={`${change.createdAt.toISOString()}-${index}`} className="font-body-md text-body-md text-on-surface">
                {when(change.createdAt)} · {change.fromMode} → {change.toMode} · admin {change.adminId}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
