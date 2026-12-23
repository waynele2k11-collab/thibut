"use server";

import { adminPath } from "@/lib/admin-path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  ADMIN_FULFILLMENT_STATUSES,
  PRODUCT_STATUSES,
  parseMultiplierToBps,
} from "@/lib/catalog/adminInput";
import { RETURN_TO_FIELD, catalogReturnPath } from "@/lib/catalog/buyNow";
import { MATERIAL_FINISH_NOT_SAVED_NOTE, readMaterialFinishForm } from "@/lib/catalog/materialFinish";
import { saveMaterialFinish } from "@/lib/catalog/materialFinishStore";
import { saveCatalogDesign } from "@/lib/catalog/saveCatalogDesign";
import { VARIANT_DIMENSIONS_PROBLEM_TEXT, parseVariantDimensions } from "@/lib/catalog/sizeLabel";
import { saveVariantDimensions } from "@/lib/catalog/variantDimensions";
import { rejudgeUploadedDesignsOfProduct } from "@/lib/catalog/uploadedDesignRecords";
import {
  planVietnameseChange,
  readVietnameseForm,
  vietnameseFailure,
  vietnameseNotSavedNote,
} from "@/lib/catalog/vietnameseText";
import { saveVietnameseChange } from "@/lib/catalog/vietnameseTextStore";
import {
  FAILED_ORDER_CONFIRM_ERROR,
  FAILED_ORDER_CONFIRM_FIELD,
  mayMoveOrder,
} from "@/lib/catalog/orderAttention";
import { sendOrderShippedEmail } from "@/lib/email";
import { parseDecimalDollarsToMinor } from "@/lib/money";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/utils/admin/auth";
import { errorSummary } from "@/lib/security/log-safe";

/**
 * Catalog administration for the made-to-order storefront (BRD v1.0 §12).
 * Every action re-checks administrator access; results are reported through
 * a `notice` or `error` query parameter on the page the form was submitted from.
 */

function finish(path: string, kind: "notice" | "error", message: string): never {
  revalidatePath("/", "layout");
  redirect(`${path}?${kind}=${encodeURIComponent(message)}`);
}

const Uuid = z.string().uuid();

// ── Products and variants ────────────────────────────────────────────────────

export async function updateProductSettingsFormAction(formData: FormData) {
  await requireAdmin();
  const path = adminPath("/catalog");
  const productId = Uuid.safeParse(formData.get("productId"));
  const status = z.enum(PRODUCT_STATUSES).safeParse(formData.get("status"));
  const bps = parseMultiplierToBps(String(formData.get("multiplier") ?? ""));
  if (!productId.success || !status.success) {
    finish(path, "error", "Invalid product or status.");
  }
  if (bps === null) {
    finish(path, "error", "Multiplier must be between 1.0 and 3.0, for example 1.6.");
  }

  const product = await prisma.catalogProduct.findUnique({
    where: { id: productId.data },
    include: { variants: { where: { active: true } } },
  });
  if (!product || product.fulfillmentMode !== "IN_HOUSE") {
    finish(path, "error", "Product not found.");
  }
  if (status.data === "ACTIVE" && product.variants.length === 0) {
    finish(path, "error", "Add at least one active size before publishing a product.");
  }
  // Optional Vietnamese name and description, checked before anything is written. Only a
  // field the admin changed is stored; a form drawn without the fields changes nothing.
  const vietnamese = planVietnameseChange(readVietnameseForm((name) => formData.get(name)), {
    name: product.name,
    description: product.description,
  });
  if (!vietnamese.ok) finish(path, "error", vietnamese.message);

  await prisma.catalogProduct.update({
    where: { id: product.id },
    data: { status: status.data, doubleSidedMultiplierBps: bps },
  });
  // Stored on its own (table CatalogTextVi, migration 0011), so the product's settings are
  // saved even on a database that does not have that table yet.
  try {
    await saveVietnameseChange("PRODUCT", product.id, vietnamese.change);
  } catch (error: unknown) {
    const failure = vietnameseFailure(error);
    console.error(`[catalog] Vietnamese product text could not be saved (error code ${failure.code}).`);
    finish(path, "error", `${product.name} was saved, but its Vietnamese text was not. ${vietnameseNotSavedNote(failure)}`);
  }
  finish(path, "notice", `${product.name} updated.`);
}

export async function updateVariantFormAction(formData: FormData) {
  const admin = await requireAdmin();
  const path = adminPath("/catalog");
  const variantId = Uuid.safeParse(formData.get("variantId"));
  if (!variantId.success) finish(path, "error", "Invalid size.");

  let priceMinor: bigint;
  try {
    priceMinor = parseDecimalDollarsToMinor(String(formData.get("price") ?? ""));
  } catch {
    finish(path, "error", "Enter a price such as 49.00.");
  }
  if (priceMinor <= 0n || priceMinor > 10_000_000n) {
    finish(path, "error", "Price must be between $0.01 and $100,000.");
  }

  // Real size: both sides or neither, in inches or millimetres, stored as whole millimetres.
  // Validated before anything is written.
  const size = parseVariantDimensions(
    formData.get("width"),
    formData.get("height"),
    formData.get("unit")
  );
  if (!size.ok) finish(path, "error", VARIANT_DIMENSIONS_PROBLEM_TEXT[size.problem]);

  const variant = await prisma.catalogVariant.findUnique({
    where: { id: variantId.data },
    include: { product: true },
  });
  if (!variant || variant.product.fulfillmentMode !== "IN_HOUSE") {
    finish(path, "error", "Size not found.");
  }

  await prisma.catalogVariant.update({
    where: { id: variant.id },
    data: {
      baseRetailMinor: priceMinor,
      active: formData.get("active") === "on",
    },
  });

  // The real size is stored on its own so that the price is saved even on a database that
  // does not have the dimension columns yet (migration 0009).
  try {
    await saveVariantDimensions(variant.id, size.dimensions);
  } catch {
    console.error("[catalog] Variant dimensions could not be saved (is migration 0009 applied?).");
    finish(
      path,
      "error",
      `${variant.size ?? variant.sku}: the price was saved, but the real size could not be stored. Apply the latest database update, then save again.`
    );
  }
  // A design made from an uploaded image is sold in the sizes its print file suits: a size
  // whose dimensions changed, or that was switched on or off, is judged again for each such
  // design on this product. A changed size starts again from the default (off unless the
  // artwork's shape matches it).
  const rechecked = await rejudgeUploadedDesignsOfProduct(variant.productId, admin.id);
  const uploadedNote =
    rechecked.failed > 0
      ? " The sizes of some uploaded designs on this product could not be checked again: open Catalog, Buy Now and use “Check sizes again” on them."
      : rechecked.changed > 0
        ? ` The sizes of ${rechecked.changed} uploaded design${rechecked.changed === 1 ? "" : "s"} on this product were checked again: see Catalog, Buy Now.`
        : "";
  finish(path, "notice", `${variant.size ?? variant.sku} updated.${uploadedNote}`);
}

// Categories are managed in src/app/actions/category-admin.ts.

// ── Catalog designs ──────────────────────────────────────────────────────────

export async function saveCatalogDesignFormAction(formData: FormData) {
  const admin = await requireAdmin();
  // Back to the tab the form was on: Designs, or Buy Now (only those two; never a posted address).
  const path = adminPath(catalogReturnPath(formData.get(RETURN_TO_FIELD)));
  // Optional Vietnamese title and description, checked before anything is written, against
  // the English title and description this save stores (trimmed as saveCatalogDesign does).
  // Only a field the admin changed is stored; a form drawn without the fields changes nothing.
  const vietnamese = planVietnameseChange(
    readVietnameseForm((name) => formData.get(name)),
    {
      name: String(formData.get("title") ?? "").trim(),
      description: String(formData.get("description") ?? "").trim() || null,
    },
    { nameLabel: "title" }
  );
  if (!vietnamese.ok) finish(path, "error", vietnamese.message);
  // How the design is made: one of the three ways, or "Not set". Checked before anything is
  // written; a form drawn without the choice (it could not be loaded) changes nothing.
  const material = readMaterialFinishForm((name) => formData.get(name));
  if (!material.ok) finish(path, "error", material.message);
  // The rules live in one place, shared with "Save as sample" in the Admin Studio.
  const result = await saveCatalogDesign({
    designId: String(formData.get("designId") ?? ""),
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    categoryId: formData.get("categoryId"),
    imageKind: formData.get("imageKind"),
    images: String(formData.get("images") ?? ""),
    productIds: formData.getAll("productIds").map(String),
    published: formData.get("published") === "on",
    slug: String(formData.get("slug") ?? ""),
    adminId: admin.id,
  });
  if (!result.ok) finish(path, "error", result.message);
  // Stored on its own (table DesignMaterial, migration 0020), after the design itself, so the
  // design is saved even on a database that does not have that table yet.
  let materialNote = "";
  if (material.change) {
    try {
      await saveMaterialFinish(result.designId, material.value);
    } catch {
      console.error("[catalog] Material and finish could not be saved (is migration 0020 applied?).");
      materialNote = ` ${MATERIAL_FINISH_NOT_SAVED_NOTE}`;
    }
  }
  // Stored on its own (table CatalogTextVi, migration 0011), after the design itself.
  try {
    await saveVietnameseChange("DESIGN", result.designId, vietnamese.change);
  } catch (error: unknown) {
    const failure = vietnameseFailure(error);
    console.error(`[catalog] Vietnamese design text could not be saved (error code ${failure.code}).`);
    finish(path, "error", `${result.title} was saved, but its Vietnamese text was not. ${vietnameseNotSavedNote(failure)}${materialNote}`);
  }
  if (materialNote) finish(path, "error", `${result.title} was saved.${materialNote}`);
  finish(path, "notice", `${result.title} saved.`);
}

// ── Order fulfilment ─────────────────────────────────────────────────────────

export async function updateOrderFulfillmentFormAction(formData: FormData) {
  await requireAdmin();
  const path = adminPath("/orders");
  const orderId = Uuid.safeParse(formData.get("orderId"));
  const status = z
    .enum(ADMIN_FULFILLMENT_STATUSES)
    .safeParse(formData.get("fulfillmentStatus"));
  const trackingNumber = String(formData.get("trackingNumber") ?? "").trim();
  const trackingCarrier = String(formData.get("trackingCarrier") ?? "").trim();
  if (!orderId.success || !status.success) {
    finish(path, "error", "Invalid order or status.");
  }
  if (trackingNumber.length > 64 || trackingCarrier.length > 40) {
    finish(path, "error", "Tracking number or carrier is too long.");
  }
  if (status.data === "SHIPPED" && !trackingNumber) {
    finish(path, "error", "Enter a tracking number to mark an order as shipped.");
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId.data },
    include: { buyer: true },
  });
  if (!order) finish(path, "error", "Order not found.");
  if (order.paymentStatus !== "SUCCEEDED") {
    finish(path, "error", "Only paid orders can move through fulfilment.");
  }
  // An order that carries an outside provider's order id predates in-house production. It is
  // kept for the record and is not moved by hand here.
  if (order.externalFulfillmentId) {
    finish(
      path,
      "error",
      "This order was handled by an outside provider (legacy) and cannot be updated here."
    );
  }

  // A FAILED order holds an item that is not made in-house. It moves only on purpose.
  if (!mayMoveOrder(order.fulfillmentStatus, formData.get(FAILED_ORDER_CONFIRM_FIELD))) {
    finish(path, "error", FAILED_ORDER_CONFIRM_ERROR);
  }

  const wasShipped =
    order.fulfillmentStatus === "SHIPPED" || order.fulfillmentStatus === "DELIVERED";
  await prisma.order.update({
    where: { id: order.id },
    data: {
      fulfillmentStatus: status.data,
      trackingNumber: trackingNumber || order.trackingNumber,
      trackingCarrier: trackingCarrier || order.trackingCarrier,
      ...(status.data === "DELIVERED" ? { completedAt: new Date() } : {}),
    },
  });

  let emailNote = "";
  if (status.data === "SHIPPED" && !wasShipped) {
    const email = order.buyer?.email ?? order.buyerEmail ?? null;
    if (email) {
      try {
        const result = await sendOrderShippedEmail({
          email,
          orderNumber: order.orderNumber,
          trackingNumber,
          trackingCarrier: trackingCarrier || null,
        });
        emailNote = result.sent
          ? " Customer notified."
          : " Email is not configured, so the customer was not notified.";
      } catch (error) {
        console.error("[keepsake-admin] shipped email failed:", errorSummary(error));
        emailNote = " The status was saved but the customer email failed.";
      }
    } else {
      emailNote = " No customer email on file.";
    }
  }
  finish(path, "notice", `Order ${order.orderNumber} set to ${status.data.replace(/_/g, " ").toLowerCase()}.${emailNote}`);
}
