"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { adminPath } from "@/lib/admin-path";
import { signAdminNotice } from "@/lib/custom-orders/runtime";
import {
  dispatchOrderToMaker,
  recordJobQcOutcome,
  recordJobShipmentUpdate,
  saveProductionMaker,
} from "@/lib/fulfillment/fulfillmentService";
import {
  TRACKING_CARRIER_REGEX,
  TRACKING_NUMBER_REGEX,
} from "@/lib/fulfillment/trackingWebhook";
import { requireAdmin } from "@/utils/admin/auth";

const QUEUE_PATH = adminPath("/orders/fulfillment");

const SaveMakerSchema = z.strictObject({
  code: z.string().trim().min(2).max(48),
  name: z.string().trim().min(2).max(100),
  adapterKind: z.enum(["LOCAL_SUBCONTRACT", "POD"]),
  defaultShippingRoute: z.enum(["VIA_THIBUT", "DIRECT_FROM_MAKER"]),
  active: z.boolean(),
});

const DispatchJobSchema = z.strictObject({
  orderId: z.string().trim().uuid(),
  orderItemId: z.string().trim().uuid().nullable(),
  makerId: z.string().trim().uuid(),
  requestedShippingRoute: z.enum(["VIA_THIBUT", "DIRECT_FROM_MAKER"]),
  reprintOfJobId: z.string().trim().uuid().nullable(),
});

const RecordQcSchema = z.strictObject({
  jobId: z.string().trim().uuid(),
  outcome: z.enum(["QC_PASSED", "QC_FAILED"]),
  notes: z.string().trim().max(500),
});

const UpdateTrackingSchema = z.strictObject({
  jobId: z.string().trim().uuid(),
  nextStatus: z.enum(["MANUFACTURING", "SHIPPED", "DELIVERED", "EXCEPTION", "CANCELLED"]),
  trackingCarrier: z
    .string()
    .trim()
    .refine((v) => v === "" || TRACKING_CARRIER_REGEX.test(v), "Invalid carrier"),
  trackingNumber: z
    .string()
    .trim()
    .refine((v) => v === "" || TRACKING_NUMBER_REGEX.test(v), "Invalid tracking number"),
});

/** Audit W5-M1 (CO-L6): sign every admin notice so query params cannot be forged via links. */
function finish(kind: "notice" | "error", message: string): never {
  revalidatePath(QUEUE_PATH);
  revalidatePath(adminPath("/orders"));
  const signed = signAdminNotice(kind, QUEUE_PATH, message);
  redirect(`${QUEUE_PATH}?${kind}=${encodeURIComponent(signed)}`);
}

export async function saveMakerAction(formData: FormData) {
  await requireAdmin();
  const parsed = SaveMakerSchema.safeParse({
    code: String(formData.get("code") ?? ""),
    name: String(formData.get("name") ?? ""),
    adapterKind: String(formData.get("adapterKind") ?? ""),
    defaultShippingRoute: String(formData.get("defaultShippingRoute") ?? "VIA_THIBUT"),
    active: formData.get("active") === "on",
  });
  if (!parsed.success) finish("error", "Please check the maker fields.");

  const result = await saveProductionMaker(parsed.data);
  if (!result.ok) finish("error", `Could not save maker (${result.code}).`);
  finish("notice", "Maker saved.");
}

export async function dispatchProductionJobAction(formData: FormData) {
  const admin = await requireAdmin();
  const rawOrderItemId = String(formData.get("orderItemId") ?? "").trim();
  const rawReprintOf = String(formData.get("reprintOfJobId") ?? "").trim();
  const parsed = DispatchJobSchema.safeParse({
    orderId: String(formData.get("orderId") ?? ""),
    orderItemId: rawOrderItemId || null,
    makerId: String(formData.get("makerId") ?? ""),
    requestedShippingRoute: String(formData.get("shippingRoute") ?? "VIA_THIBUT"),
    reprintOfJobId: rawReprintOf || null,
  });
  if (!parsed.success) finish("error", "Invalid dispatch request.");

  const result = await dispatchOrderToMaker({
    ...parsed.data,
    adminId: admin.id,
  });

  if (!result.ok) {
    const detail = result.blockers?.length ? `: ${result.blockers.join(", ")}` : "";
    finish("error", `Dispatch blocked (${result.code}${detail}).`);
  }
  const routeNote = result.forcedViaThibut
    ? " First order for this maker was routed via Thi Bút for inspection."
    : "";
  finish("notice", `Dispatched ${result.vendorReference}.${routeNote}`);
}

export async function recordJobQcAction(formData: FormData) {
  const admin = await requireAdmin();
  const parsed = RecordQcSchema.safeParse({
    jobId: String(formData.get("jobId") ?? ""),
    outcome: String(formData.get("outcome") ?? ""),
    notes: String(formData.get("qcNotes") ?? ""),
  });
  if (!parsed.success) finish("error", "Choose QC Passed or QC Failed.");

  const result = await recordJobQcOutcome({
    ...parsed.data,
    adminId: admin.id,
  });
  if (!result.ok) finish("error", `Could not record QC (${result.code}).`);
  finish("notice", parsed.data.outcome === "QC_PASSED" ? "QC passed." : "QC failed — ready for reprint.");
}

export async function updateJobTrackingAction(formData: FormData) {
  const admin = await requireAdmin();
  const parsed = UpdateTrackingSchema.safeParse({
    jobId: String(formData.get("jobId") ?? ""),
    nextStatus: String(formData.get("nextStatus") ?? ""),
    trackingCarrier: String(formData.get("trackingCarrier") ?? ""),
    trackingNumber: String(formData.get("trackingNumber") ?? ""),
  });
  if (!parsed.success) finish("error", "Check status, carrier, and tracking number.");

  const result = await recordJobShipmentUpdate({
    ...parsed.data,
    adminId: admin.id,
  });
  if (!result.ok) finish("error", `Could not update job (${result.code}).`);
  finish("notice", `Job updated to ${parsed.data.nextStatus.replace(/_/g, " ")}.`);
}
