"use server";

import { redirect } from "next/navigation";
import { adminPath } from "@/lib/admin-path";
import { signAdminNotice } from "@/lib/custom-orders/runtime";
import { paymentsState, paymentsStore } from "@/lib/payments/gate";
import {
  PAYMENTS_CLOSED_ADMIN_TEXT,
  PAYMENTS_MODES,
  PAYMENTS_MODE_LABELS,
  decidePayments,
  paymentsEnvironment,
  type PaymentsMode,
} from "@/lib/payments/online-payments";
import { requireAdmin } from "@/utils/admin/auth";

const PAGE_PATH = adminPath("/finance/payments");

function finish(kind: "notice" | "error", message: string): never {
  redirect(`${PAGE_PATH}?${kind}=${encodeURIComponent(signAdminNotice(kind, PAGE_PATH, message))}`);
}

/**
 * Finance, Online payments: Off, Test or Live, for the environment this server is (each has
 * its own stored position). Off can always be chosen. Test or Live is
 * saved only when the Stripe key loaded on this server is of that kind and (for a live key)
 * this is the live site; checkout checks the same again on every request.
 */
export async function saveOnlinePaymentsModeAction(formData: FormData) {
  const admin = await requireAdmin();
  const raw = formData.get("mode");
  if (!(PAYMENTS_MODES as readonly unknown[]).includes(raw)) finish("error", "Choose Off, Test or Live.");
  const mode = raw as PaymentsMode;

  if (mode !== "OFF") {
    if (formData.get("confirm") !== "yes") {
      finish("error", `Tick the box to confirm switching online payments to ${PAYMENTS_MODE_LABELS[mode]}.`);
    }
    const state = await paymentsState();
    if (!state.read.stored) {
      finish(
        "error",
        "The switch could not be saved. Database migration 0018 (online payments switch) may not be applied yet. Until it is, online payments are off."
      );
    }
    const would = decidePayments({ mode, keyKind: state.keyKind, liveSite: state.liveSite });
    if (!would.open) {
      finish("error", `Not switched to ${PAYMENTS_MODE_LABELS[mode]}. ${PAYMENTS_CLOSED_ADMIN_TEXT[would.reason]}`);
    }
  }

  // Saved for this server's own environment only (production, preview or development): a save
  // made on the Mac or a preview never changes what the live site does.
  const saved = await paymentsStore().saveMode(paymentsEnvironment(), mode, admin.id);
  if (!saved) {
    finish(
      "error",
      mode === "OFF"
        ? "The switch could not be saved. Database migration 0018 (online payments switch) may not be applied yet. Until it is, online payments are off anyway."
        : "The switch could not be saved. Database migration 0018 (online payments switch) may not be applied yet. Until it is, online payments are off."
    );
  }
  finish("notice", `Online payments in ${paymentsEnvironment()}: ${PAYMENTS_MODE_LABELS[mode]}.`);
}
