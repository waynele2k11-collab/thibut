import Link from "next/link";
import { adminPath } from "@/lib/admin-path";
import {
  updateProductSettingsFormAction,
  updateVariantFormAction,
} from "@/app/actions/keepsake-admin";
import {
  ADMIN_BUTTON,
  ADMIN_FIELD,
  ADMIN_LABEL,
  AdminNotice,
} from "@/components/admin/AdminNotice";
import { PRODUCT_STATUSES, bpsToMultiplierInput } from "@/lib/catalog/adminInput";
import {
  SIZE_ORIENTATION_NOTE,
  dimensionsText,
  variantDimensionsFormValues,
  withinSizeLimits,
} from "@/lib/catalog/sizeLabel";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import { PRODUCT_REFERENCE } from "@/lib/catalog/vietnameseReference";
import {
  VietnameseField,
  VietnameseFieldsLoaded,
  VietnameseUnavailable,
} from "@/components/admin/VietnameseFields";
import {
  VIETNAMESE_DESCRIPTION_MAX,
  VIETNAMESE_NAME_MAX,
  vietnameseFieldState,
} from "@/lib/catalog/vietnameseText";
import { loadVietnameseTextForAdmin } from "@/lib/catalog/vietnameseTextStore";
import { customRequestStore } from "@/lib/custom-orders/runtime";
import { formatLimits } from "@/lib/custom-orders/size";
import { formatMinor, minorToDecimalInput } from "@/lib/money";
import { resolveSideSurchargeMinor } from "@/lib/pricing/quote";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/utils/admin/auth";
import { CatalogTabs } from "./CatalogTabs";

const STATUS_HELP: Record<string, string> = {
  DRAFT: "Hidden from the storefront",
  ACTIVE: "On sale (Buy Now)",
  QUOTE_ONLY: "Shown, priced by quotation",
  INACTIVE: "Hidden and retired",
};

export default async function AdminCatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;

  const products = await prisma.catalogProduct.findMany({
    where: { fulfillmentMode: "IN_HOUSE" },
    orderBy: { createdAt: "asc" },
    include: { variants: { orderBy: { baseRetailMinor: "asc" } } },
  });
  // Real sizes are read on their own (migration 0009); without it the fields are empty.
  const dimensions = await loadVariantDimensions(
    products.flatMap((product) => product.variants.map((variant) => variant.id))
  );
  // Vietnamese names and descriptions (migration 0011), read strictly: when the read fails
  // the fields are not drawn, so a failure can never be saved as "no Vietnamese text".
  const vietnamese = await loadVietnameseTextForAdmin("PRODUCT", products.map((product) => product.id));
  // The custom "Other size" limits, for a note beside a size that falls outside them.
  const sizeLimits = await customRequestStore.getSettings().catch(() => null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline-md text-headline-md text-on-background mb-2">
          Catalog
        </h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Made-to-order products, size prices and the double-sided multiplier.
        </p>
        <p className="font-body-md text-body-md text-on-surface-variant mt-2">
          To sell a finished artwork as it is, with no editing:{" "}
          <Link href={`${adminPath("/catalog/designs")}#upload`} className="text-secondary underline">
            New Buy Now design from an image
          </Link>
          .
        </p>
        <p className="font-body-md text-body-md text-on-surface-variant mt-2">
          Each size can carry its real width and height. Customers see them beside the size
          name, for example “Small · 4 × 4 in (10 × 10 cm)”. {SIZE_ORIENTATION_NOTE} Type
          inches or millimetres; leave both boxes empty to show the name only.
        </p>
      </div>
      <CatalogTabs current={adminPath("/catalog")} />
      <AdminNotice notice={notice} error={error} />

      {products.length === 0 && (
        <p className="font-body-md text-body-md text-on-surface-variant">
          No made-to-order products yet. Run <code>npm run db:seed:keepsakes</code>.
        </p>
      )}

      {products.map((product) => {
        const bps = product.doubleSidedMultiplierBps ?? 16000;
        // Shown on /vi pages. A field holds only what is stored; the built-in wording is a
        // hint beside it.
        const storedVi = vietnamese.ok ? vietnamese.rows.get(product.id) : null;
        const referenceVi = PRODUCT_REFERENCE.get(product.slug);
        return (
          <section
            key={product.id}
            aria-labelledby={`product-${product.id}`}
            className="bg-surface-container-lowest border border-surface-variant rounded-lg p-6 space-y-6"
          >
            <div>
              <h2
                id={`product-${product.id}`}
                className="font-headline-sm text-headline-sm text-on-background"
              >
                {product.name}
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                {product.slug} · {STATUS_HELP[product.status] ?? product.status}
              </p>
            </div>

            <form
              action={updateProductSettingsFormAction}
              className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-4 items-end"
            >
              <input type="hidden" name="productId" value={product.id} />
              <div>
                <label htmlFor={`status-${product.id}`} className={ADMIN_LABEL}>
                  Status
                </label>
                <select
                  id={`status-${product.id}`}
                  name="status"
                  defaultValue={product.status}
                  className={ADMIN_FIELD}
                >
                  {PRODUCT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status.replace(/_/g, " ")} — {STATUS_HELP[status]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`multiplier-${product.id}`} className={ADMIN_LABEL}>
                  Double-sided multiplier (×)
                </label>
                <input
                  id={`multiplier-${product.id}`}
                  name="multiplier"
                  inputMode="decimal"
                  defaultValue={bpsToMultiplierInput(bps)}
                  className={ADMIN_FIELD}
                  required
                />
              </div>
              {vietnamese.ok ? (
                <>
                  <VietnameseFieldsLoaded />
                  <VietnameseField
                    id={`name-vi-${product.id}`}
                    field="name"
                    label="Vietnamese name (optional)"
                    state={vietnameseFieldState("name", product.name, storedVi, referenceVi)}
                    maxLength={VIETNAMESE_NAME_MAX}
                    className="sm:col-start-1 sm:row-start-2"
                  />
                  <VietnameseField
                    id={`description-vi-${product.id}`}
                    field="description"
                    label="Vietnamese description (optional)"
                    state={vietnameseFieldState("description", product.description, storedVi, referenceVi)}
                    maxLength={VIETNAMESE_DESCRIPTION_MAX}
                    className="sm:col-start-2 sm:row-start-2"
                  />
                </>
              ) : (
                <VietnameseUnavailable read={vietnamese} className="sm:col-start-1 sm:col-span-2 sm:row-start-2" />
              )}
              <button type="submit" className={ADMIN_BUTTON}>
                Save product
              </button>
            </form>

            {product.variants.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-surface-variant">
                    <tr>
                      {[
                        "Size",
                        "Real size (width × height)",
                        "Single-sided price (USD)",
                        "Double-sided",
                        "On sale",
                        "",
                      ].map(
                        (heading) => (
                          <th
                            key={heading}
                            scope="col"
                            className="py-3 pr-4 font-label-caps text-label-caps uppercase text-on-surface-variant"
                          >
                            {heading}
                          </th>
                        )
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-variant">
                    {product.variants.map((variant) => {
                      const formId = `variant-form-${variant.id}`;
                      const doubleMinor =
                        variant.baseRetailMinor +
                        resolveSideSurchargeMinor(
                          {
                            id: variant.id,
                            active: true,
                            baseRetailMinor: variant.baseRetailMinor,
                            product: {
                              sidePricing: "MULTIPLIER",
                              doubleSidedMultiplierBps: bps,
                            },
                          },
                          "both",
                          variant.baseRetailMinor
                        );
                      const stored = dimensions.get(variant.id) ?? null;
                      const sizeFields = variantDimensionsFormValues(stored);
                      const sizeName = variant.size ?? variant.sku;
                      const outsideLimits =
                        stored && sizeLimits ? !withinSizeLimits(stored, sizeLimits) : false;
                      return (
                        <tr key={variant.id}>
                          <th
                            scope="row"
                            className="py-3 pr-4 font-body-md text-body-md text-on-background font-normal"
                          >
                            {variant.size ?? variant.sku}
                            <form id={formId} action={updateVariantFormAction}>
                              <input type="hidden" name="variantId" value={variant.id} />
                            </form>
                          </th>
                          <td className="py-3 pr-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <label htmlFor={`width-${variant.id}`} className="sr-only">
                                Width of {sizeName}
                              </label>
                              <input
                                id={`width-${variant.id}`}
                                form={formId}
                                name="width"
                                inputMode="decimal"
                                defaultValue={sizeFields.width}
                                placeholder="W"
                                className={`${ADMIN_FIELD} max-w-20`}
                              />
                              <span aria-hidden="true">×</span>
                              <label htmlFor={`height-${variant.id}`} className="sr-only">
                                Height of {sizeName}
                              </label>
                              <input
                                id={`height-${variant.id}`}
                                form={formId}
                                name="height"
                                inputMode="decimal"
                                defaultValue={sizeFields.height}
                                placeholder="H"
                                className={`${ADMIN_FIELD} max-w-20`}
                              />
                              <label htmlFor={`unit-${variant.id}`} className="sr-only">
                                Unit for the size of {sizeName}
                              </label>
                              <select
                                id={`unit-${variant.id}`}
                                form={formId}
                                name="unit"
                                defaultValue={sizeFields.unit}
                                className={`${ADMIN_FIELD} max-w-24`}
                              >
                                <option value="in">in</option>
                                <option value="mm">mm</option>
                              </select>
                            </div>
                            <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                              {stored ? `Shown as ${dimensionsText(stored)}` : "No real size stored: the name is shown alone."}
                            </p>
                            {outsideLimits && sizeLimits && (
                              <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                                Note: outside the custom “Other size” range ({formatLimits(sizeLimits)}).
                              </p>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            <label htmlFor={`price-${variant.id}`} className="sr-only">
                              Single-sided price for {variant.size ?? variant.sku}
                            </label>
                            <input
                              id={`price-${variant.id}`}
                              form={formId}
                              name="price"
                              inputMode="decimal"
                              defaultValue={minorToDecimalInput(variant.baseRetailMinor)}
                              className={`${ADMIN_FIELD} max-w-36`}
                              required
                            />
                          </td>
                          <td className="py-3 pr-4 font-body-md text-body-md text-on-surface-variant">
                            {formatMinor(doubleMinor)}
                          </td>
                          <td className="py-3 pr-4">
                            <label className="inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                              <input
                                type="checkbox"
                                form={formId}
                                name="active"
                                defaultChecked={variant.active}
                                className="w-5 h-5 accent-black"
                              />
                              Active
                            </label>
                          </td>
                          <td className="py-3 text-right">
                            <button type="submit" form={formId} className={ADMIN_BUTTON}>
                              Save
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
