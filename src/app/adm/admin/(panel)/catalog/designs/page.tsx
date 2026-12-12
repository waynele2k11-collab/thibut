import { adminPath } from "@/lib/admin-path";
import Link from "next/link";
import { saveCatalogDesignFormAction } from "@/app/actions/keepsake-admin";
import {
  ADMIN_BUTTON,
  ADMIN_FIELD,
  ADMIN_LABEL,
  AdminNotice,
} from "@/components/admin/AdminNotice";
import { DownloadForPrintButton } from "@/components/catalog/DownloadForPrintButton";
import { ReplacePrintOriginalButton } from "@/components/catalog/ReplacePrintOriginalButton";
import { catalogImageIdOf } from "@/lib/catalog/catalogImages";
import { DIVISION_SLUGS, PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { prismaTemplateStore } from "@/lib/custom-orders/template-store";
import { activeTemplateWarnings } from "@/lib/custom-orders/templates";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/utils/admin/auth";
import {
  VietnameseField,
  VietnameseFieldsLoaded,
  VietnameseUnavailable,
} from "@/components/admin/VietnameseFields";
import { DESIGN_REFERENCE } from "@/lib/catalog/vietnameseReference";
import {
  VIETNAMESE_DESCRIPTION_MAX,
  VIETNAMESE_NAME_MAX,
  vietnameseFieldState,
  type VietnameseFieldState,
} from "@/lib/catalog/vietnameseText";
import { loadVietnameseTextForAdmin } from "@/lib/catalog/vietnameseTextStore";
import { saveUploadedDesignSizesFormAction } from "@/app/actions/uploaded-design";
import { UploadDesignForm } from "@/components/admin/UploadDesignForm";
import {
  ARTWORK_IMAGE_KIND,
  NO_PRINT_FILE_MESSAGE,
  UPLOAD_MIGRATION_TEXT,
  fitSentence,
  printFits,
  type SizeToJudge,
} from "@/lib/catalog/uploadedDesign";
import { loadUploadsForAdmin, uploadsReady as uploadsAreReady } from "@/lib/catalog/uploadedDesignRecords";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import { CatalogTabs } from "../CatalogTabs";

interface CategoryOption {
  id: string;
  label: string;
}
interface ProductOption {
  id: string;
  name: string;
  status: string;
}
interface DesignFormValues {
  id: string;
  slug: string;
  title: string;
  description: string;
  categoryId: string | null;
  imageKind: string;
  images: string[];
  published: boolean;
  productIds: string[];
}

/** The two Vietnamese fields of one design, or why they cannot be shown. */
type DesignVietnamese =
  | { ok: true; title: VietnameseFieldState; description: VietnameseFieldState }
  | { ok: false; missing: boolean };

function DesignForm({
  design,
  categories,
  products,
  vietnamese,
}: {
  design: DesignFormValues | null;
  categories: CategoryOption[];
  products: ProductOption[];
  vietnamese: DesignVietnamese;
}) {
  const key = design?.id ?? "new";
  // An uploaded design's picture and kind are set by the upload ("Replace image" changes the
  // picture); the server keeps both whatever this form sends.
  const uploaded = design?.imageKind === ARTWORK_IMAGE_KIND;
  return (
    <form action={saveCatalogDesignFormAction} className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {design && <input type="hidden" name="designId" value={design.id} />}
      <div>
        <label htmlFor={`title-${key}`} className={ADMIN_LABEL}>
          Title
        </label>
        <input
          id={`title-${key}`}
          name="title"
          defaultValue={design?.title ?? ""}
          minLength={3}
          maxLength={140}
          className={ADMIN_FIELD}
          required
        />
      </div>
      <div>
        <label htmlFor={`category-${key}`} className={ADMIN_LABEL}>
          Category
        </label>
        <select
          id={`category-${key}`}
          name="categoryId"
          defaultValue={design?.categoryId ?? ""}
          className={ADMIN_FIELD}
          required
        >
          <option value="" disabled>
            Choose…
          </option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.label}
            </option>
          ))}
        </select>
      </div>
      <div className="md:col-span-2">
        <label htmlFor={`description-${key}`} className={ADMIN_LABEL}>
          Description
        </label>
        <textarea
          id={`description-${key}`}
          name="description"
          defaultValue={design?.description ?? ""}
          maxLength={1000}
          rows={3}
          className={`${ADMIN_FIELD} h-auto py-2`}
        />
      </div>
      {vietnamese.ok ? (
        <>
          <VietnameseFieldsLoaded />
          <VietnameseField
            id={`title-vi-${key}`}
            field="name"
            label="Vietnamese title (optional)"
            state={vietnamese.title}
            maxLength={VIETNAMESE_NAME_MAX}
            className="md:col-span-2"
          />
          <VietnameseField
            id={`description-vi-${key}`}
            field="description"
            label="Vietnamese description (optional)"
            state={vietnamese.description}
            maxLength={VIETNAMESE_DESCRIPTION_MAX}
            multiline
            className="md:col-span-2"
          />
        </>
      ) : (
        <VietnameseUnavailable read={vietnamese} className="md:col-span-2" />
      )}
      <div>
        <label htmlFor={`images-${key}`} className={ADMIN_LABEL}>
          Image paths, one per line (first is the cover)
        </label>
        <textarea
          id={`images-${key}`}
          name="images"
          defaultValue={design?.images.join("\n") ?? ""}
          rows={3}
          placeholder="/keepsakes/example.webp"
          className={`${ADMIN_FIELD} h-auto py-2`}
          readOnly={uploaded}
          required
        />
        <p className="font-body-md text-body-md text-on-surface-variant mt-1">
          {uploaded ? (
            "Set by the upload. Use “Replace image” above to change the picture."
          ) : (
            <>
              Files must already be in the site&rsquo;s <code>public</code> folder.
            </>
          )}
        </p>
      </div>
      <div className="space-y-4">
        <div>
          <label htmlFor={`kind-${key}`} className={ADMIN_LABEL}>
            Image type
          </label>
          {uploaded ? (
            <>
              <input type="hidden" name="imageKind" value={ARTWORK_IMAGE_KIND} />
              <p id={`kind-${key}`} className="min-h-11 flex items-center font-body-md text-body-md text-on-surface">
                Artwork, uploaded image (shown on the site as “Artwork”)
              </p>
            </>
          ) : (
            <select
              id={`kind-${key}`}
              name="imageKind"
              defaultValue={design?.imageKind ?? "CONCEPT_RENDER"}
              className={ADMIN_FIELD}
            >
              <option value="CONCEPT_RENDER">Sample design (shown on the site as “Sample design”)</option>
              <option value="PRODUCT_PHOTO">Photograph of a finished product</option>
            </select>
          )}
        </div>
        <fieldset>
          <legend className={ADMIN_LABEL}>Available as</legend>
          <div className="flex flex-col gap-1">
            {products.map((product) => (
              <label
                key={product.id}
                className="inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface"
              >
                <input
                  type="checkbox"
                  name="productIds"
                  value={product.id}
                  defaultChecked={design?.productIds.includes(product.id) ?? false}
                  className="w-5 h-5 accent-black"
                />
                {product.name}
                <span className="text-on-surface-variant">
                  ({product.status.replace(/_/g, " ").toLowerCase()})
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-surface-variant">
        <label className="inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface">
          <input
            type="checkbox"
            name="published"
            defaultChecked={design?.published ?? false}
            className="w-5 h-5 accent-black"
          />
          Published on the storefront
        </label>
        <button type="submit" className={ADMIN_BUTTON}>
          {design ? "Save design" : "Create design"}
        </button>
      </div>
    </form>
  );
}

export default async function AdminCatalogDesignsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { notice, error } = await searchParams;

  const [divisions, products, designs] = await Promise.all([
    prisma.category.findMany({
      where: { parentId: null, slug: { in: [...DIVISION_SLUGS] } },
      orderBy: { sortOrder: "asc" },
      include: { children: { orderBy: { sortOrder: "asc" } } },
    }),
    prisma.catalogProduct.findMany({
      where: { fulfillmentMode: "IN_HOUSE", status: { not: "INACTIVE" } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        variants: { where: { active: true }, orderBy: { baseRetailMinor: "asc" }, select: { id: true, size: true } },
      },
    }),
    prisma.design.findMany({
      where: {
        creator: { slug: PLATFORM_CREATOR_SLUG },
        category: { parent: { slug: { in: [...DIVISION_SLUGS] } } },
      },
      orderBy: { createdAt: "desc" },
      include: {
        category: { include: { parent: true } },
        products: { where: { active: true }, select: { catalogProductId: true } },
      },
    }),
  ]);

  // Vietnamese titles and descriptions (migration 0011), read strictly: when the read fails
  // the fields are not drawn, so a failure can never be saved as "no Vietnamese text".
  const stored = await loadVietnameseTextForAdmin("DESIGN", designs.map((design) => design.id));
  const NONE: VietnameseFieldState = { value: "", stale: false, builtIn: null };
  const vietnameseFor = (
    design: { id: string; slug: string; title: string; description: string | null } | null
  ): DesignVietnamese => {
    if (!stored.ok) return { ok: false, missing: stored.missing };
    if (!design) return { ok: true, title: NONE, description: NONE };
    const text = stored.rows.get(design.id);
    const reference = DESIGN_REFERENCE.get(design.slug);
    // Only what is stored is a field's value; the built-in wording is a hint beside it.
    return {
      ok: true,
      title: vietnameseFieldState("name", design.title, text, reference),
      description: vietnameseFieldState("description", design.description, text, reference),
    };
  };

  // Templates that are switched on while something about them cannot be sold. A failed read
  // (the template tables are not there yet) shows no warnings and never breaks this page.
  const templateWarnings = await activeTemplateWarnings({ store: prismaTemplateStore }).catch(
    () => new Map<string, string[]>()
  );

  // Uploaded designs (migration 0017), read strictly: when the tables are not there the upload
  // form is replaced by a message and everything else on this page works as before.
  const uploads = await loadUploadsForAdmin(
    designs.filter((design) => design.imageKind === ARTWORK_IMAGE_KIND).map((design) => design.id)
  );
  // Asked on its own, because with no uploaded design yet the read above reads nothing.
  const uploadsState: "ready" | "missing" | "failed" = await uploadsAreReady()
    .then((ready) => (ready ? ("ready" as const) : ("missing" as const)))
    .catch(() => "failed" as const);
  const uploadsReady = uploadsState === "ready";
  // Each product's switched-on sizes with their real dimensions, for the print check.
  const dimensions = await loadVariantDimensions(products.flatMap((product) => product.variants.map((variant) => variant.id)));
  const sizesOf = (productIds: readonly string[]): SizeToJudge[] =>
    products
      .filter((product) => productIds.includes(product.id) && product.status === "ACTIVE")
      .flatMap((product) =>
        product.variants.map((variant) => ({
          variantId: variant.id,
          name: variant.size ?? "One size",
          widthMm: dimensions.get(variant.id)?.widthMm ?? null,
          heightMm: dimensions.get(variant.id)?.heightMm ?? null,
        }))
      );
  const uploadProducts = products
    .filter((product) => product.status === "ACTIVE" && product.slug !== CUSTOM_KEEPSAKE_PRODUCT_SLUG)
    .map((product) => ({ id: product.id, name: product.name, sizes: sizesOf([product.id]) }));
  const uploadCategories = divisions.flatMap((division) =>
    division.children
      // Stored as "<division>-<sub>"; the upload names the division and the sub part, as "Save as sample" does.
      .filter((child) => child.active && child.slug.startsWith(`${division.slug}-`))
      .map((child) => ({
        division: division.slug,
        slug: child.slug.slice(division.slug.length + 1),
        key: child.slug,
        label: `${division.name} › ${child.name}`,
      }))
  );

  const categories: CategoryOption[] = divisions.flatMap((division) =>
    division.children.map((child) => ({
      id: child.id,
      label: `${division.name} › ${child.name}${child.active ? "" : " (inactive)"}`,
    }))
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline-md text-headline-md text-on-background mb-2">
          Designs
        </h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Catalog artwork sold unchanged through Buy Now. One design can be offered on
          several products.
        </p>
      </div>
      <CatalogTabs current={adminPath("/catalog/designs")} />
      <AdminNotice notice={notice} error={error} />

      <details className="bg-surface-container-lowest border border-surface-variant rounded-lg">
        <summary className="cursor-pointer min-h-11 px-6 py-4 font-headline-sm text-headline-sm text-on-background">
          Add a design
        </summary>
        <div className="px-6 pb-6">
          <DesignForm design={null} categories={categories} products={products} vietnamese={vietnameseFor(null)} />
        </div>
      </details>

      <details id="upload" className="bg-surface-container-lowest border border-surface-variant rounded-lg">
        <summary className="cursor-pointer min-h-11 px-6 py-4 font-headline-sm text-headline-sm text-on-background">
          New Buy Now design from an image
        </summary>
        <div className="px-6 pb-6 space-y-4">
          <p className="font-body-md text-body-md text-on-surface-variant">
            Upload a finished artwork and it becomes a Buy Now design as it is, with no editing. It is saved as
            a hidden draft; you publish it from the list below.
          </p>
          {uploadsReady ? (
            uploadProducts.length === 0 ? (
              <p role="alert" className="font-body-md text-body-md text-error">
                No made-to-order product is active, so there is nothing to sell the design on.
              </p>
            ) : (
              <UploadDesignForm mode="create" categories={uploadCategories} products={uploadProducts} />
            )
          ) : (
            <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
              {uploadsState === "missing"
                ? UPLOAD_MIGRATION_TEXT
                : "Uploaded designs could not be read, so nothing can be uploaded right now. Reload this page."}
            </p>
          )}
        </div>
      </details>

      {designs.map((design) => {
        const published = design.status === "PUBLISHED" && design.visibility === "PUBLIC";
        const isUpload = design.imageKind === ARTWORK_IMAGE_KIND;
        const upload = isUpload && uploads.ok ? (uploads.rows.get(design.id) ?? null) : null;
        const uploadSizes = isUpload ? sizesOf(design.products.map((link) => link.catalogProductId)) : [];
        const source =
          upload && upload.sourceWidth && upload.sourceHeight
            ? { width: upload.sourceWidth, height: upload.sourceHeight }
            : null;
        const uploadFits = source ? printFits(source, uploadSizes) : [];
        return (
          <details
            key={design.id}
            className="bg-surface-container-lowest border border-surface-variant rounded-lg"
          >
            <summary className="cursor-pointer min-h-11 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <span className="font-headline-sm text-headline-sm text-on-background">
                {design.title}
              </span>
              <span className="flex items-center gap-3 font-label-caps text-label-caps uppercase text-on-surface-variant">
                {templateWarnings.has(design.id) && (
                  <span className="px-2 py-1 rounded bg-error-container text-on-error-container">Template needs attention</span>
                )}
                {design.category?.parent?.name} › {design.category?.name}
                <span
                  className={`px-2 py-1 rounded ${
                    published
                      ? "bg-primary text-on-primary"
                      : "bg-surface-container-high text-on-surface"
                  }`}
                >
                  {published ? "Published" : "Hidden"}
                </span>
              </span>
            </summary>
            <div className="px-6 pb-6 space-y-4">
              {(templateWarnings.get(design.id) ?? []).map((warning) => (
                <p
                  key={warning}
                  role="alert"
                  className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md"
                >
                  {warning}
                </p>
              ))}
              {published && (
                <Link
                  href={`/design/${design.slug}`}
                  className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
                >
                  View on storefront
                </Link>
              )}
              <Link
                href={adminPath(`/catalog/templates/${design.id}`)}
                className="inline-flex items-center min-h-11 ml-4 font-label-caps text-label-caps uppercase text-secondary hover:underline"
              >
                Personalized template
              </Link>
              {design.catalogImageUrls
                .map((url) => catalogImageIdOf(url))
                .filter((id): id is string => id !== null)
                .map((imageId, index, all) => (
                  <div key={imageId} className="flex flex-wrap items-start gap-2">
                    <DownloadForPrintButton
                      imageId={imageId}
                      label={all.length > 1 ? `Download for print (image ${index + 1})` : "Download for print"}
                    />
                    <ReplacePrintOriginalButton
                      imageId={imageId}
                      label={all.length > 1 ? `Replace print original (image ${index + 1})` : "Replace print original"}
                    />
                  </div>
                ))}
              {isUpload && (
                <section className="rounded border border-outline-variant px-4 py-4 space-y-3">
                  <h2 className="font-label-caps text-label-caps uppercase text-on-surface-variant">
                    Uploaded artwork: sizes
                  </h2>
                  {!uploads.ok ? (
                    <p role="alert" className="font-body-md text-body-md text-error">
                      {uploads.missing ? UPLOAD_MIGRATION_TEXT : "The sizes of this design could not be read. Reload this page."}{" "}
                      Until they can be read this design cannot be bought in any size.
                    </p>
                  ) : !upload ? (
                    <p role="alert" className="font-body-md text-body-md text-error">
                      This design has no upload record, so it cannot be bought in any size. Use “Replace image”
                      below to upload its image again.
                    </p>
                  ) : !source ? (
                    <p role="alert" className="font-body-md text-body-md text-error">
                      {NO_PRINT_FILE_MESSAGE}
                    </p>
                  ) : (
                    <form action={saveUploadedDesignSizesFormAction} className="space-y-2">
                      <input type="hidden" name="designId" value={design.id} />
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        Print file: {source.width} × {source.height} pixels. Customers can buy this design only
                        in the sizes ticked here.
                      </p>
                      {uploadFits.length === 0 && (
                        <p className="font-body-md text-body-md text-error">
                          The product of this design has no size switched on.
                        </p>
                      )}
                      {uploadFits.map((fit) => {
                        const on = upload.offeredVariantIds.includes(fit.variantId);
                        return (
                          <label
                            key={fit.variantId}
                            className="flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface"
                          >
                            <input
                              type="checkbox"
                              name="variantIds"
                              value={fit.variantId}
                              defaultChecked={on}
                              className="w-5 h-5 mt-0.5 accent-black"
                            />
                            <span>
                              {fitSentence(fit)}
                              {!fit.ok && (
                                <span className="block text-error">
                                  {on
                                    ? "Warning: this size is switched on although the print file is too small or the wrong shape for it. It may print soft or lose part of the picture."
                                    : "Switched off. Ticking it sells this size although it may print soft or lose part of the picture."}
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                      <button type="submit" className={ADMIN_BUTTON}>
                        Save sizes
                      </button>
                      <p className="font-body-md text-body-md text-on-surface-variant">
                        Rights confirmed on {upload.rightsAt.toISOString().slice(0, 10)}: “{upload.rightsText}”
                      </p>
                    </form>
                  )}
                  {uploadsReady && (
                    <details>
                      <summary className="cursor-pointer min-h-11 inline-flex items-center font-label-caps text-label-caps uppercase text-secondary">
                        Replace image
                      </summary>
                      <div className="pt-3">
                        <p className="font-body-md text-body-md text-on-surface-variant mb-3">
                          Puts a new image on this design. Its address, title and category stay the same. The
                          earlier files are removed by the usual clean-up of unlisted images.
                        </p>
                        <UploadDesignForm mode="replace" designId={design.id} sizes={uploadSizes} />
                      </div>
                    </details>
                  )}
                </section>
              )}
              <DesignForm
                design={{
                  id: design.id,
                  slug: design.slug,
                  title: design.title,
                  description: design.description ?? "",
                  categoryId: design.categoryId,
                  imageKind: design.imageKind,
                  images: design.catalogImageUrls,
                  published,
                  productIds: design.products.map((link) => link.catalogProductId),
                }}
                categories={categories}
                products={products}
                vietnamese={vietnameseFor(design)}
              />
            </div>
          </details>
        );
      })}
    </div>
  );
}
