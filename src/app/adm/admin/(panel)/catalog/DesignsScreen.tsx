/**
 * The two catalog tabs that list designs, drawn by one screen so their rules stay in one place:
 *  - "Buy Now" (view "buy-now"): upload a finished artwork and sell it as it is. The upload
 *    form, then only the uploaded designs, each with its picture, category, sizes and prices,
 *    material and whether it is shown in the shop.
 *  - "Designs" (view "designs"): every other catalog design (samples, photographs), the
 *    advanced form for pictures already on the site, and Personalized templates.
 * Both pages ask for the administrator's session themselves, and so does this screen.
 */
import { designPath } from "@/lib/shop-paths";
import { adminPath } from "@/lib/admin-path";
import Link from "next/link";
import { saveCatalogDesignFormAction } from "@/app/actions/keepsake-admin";
import { TranslateToVietnamese } from "@/components/admin/TranslateToVietnamese";
import { DesignArtistBlock } from "@/components/admin/DesignArtistBlock";
import { ARTIST_TEXT_TRANSLATE_NOTE, type ArtistChoice } from "@/lib/artists/artist";
import { loadArtistsForAdmin, loadProvenanceForAdmin } from "@/lib/artists/artistStore";
import { loadArtListsForAdmin } from "@/lib/artists/artListStore";
import { BUY_NOW_TAB_PATH, DESIGNS_TAB_PATH, RETURN_TO_BUY_NOW, RETURN_TO_FIELD, type BuyNowSizeOption } from "@/lib/catalog/buyNow";
import { catalogThumbSources } from "@/lib/catalog/catalogImages";
import { sizeLabel } from "@/lib/catalog/sizeLabel";
import { formatMinor } from "@/lib/money";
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
import {
  recheckUploadedDesignSizesFormAction,
  saveUploadedDesignSizesFormAction,
  setUploadedDesignPublishedFormAction,
} from "@/app/actions/uploaded-design";
import { sweepOrphanCatalogImages } from "@/lib/catalog/catalogImageStore";
import { UploadDesignForm } from "@/components/admin/UploadDesignForm";
import {
  ARTWORK_IMAGE_KIND,
  NO_PRINT_FILE_MESSAGE,
  UPLOAD_MIGRATION_TEXT,
  FIT_CHOICE_LABEL,
  fillChoiceLabel,
  fitSentence,
  judgeSizes,
  judgementIsStale,
  printInstructionNote,
  type SizeToJudge,
} from "@/lib/catalog/uploadedDesign";
import {
  listOldUploadedDrafts,
  loadUploadsForAdmin,
  uploadsReady as uploadsAreReady,
} from "@/lib/catalog/uploadedDesignRecords";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import {
  MATERIAL_FINISHES,
  MATERIAL_FINISH_ADMIN_HINT,
  MATERIAL_FINISH_ADMIN_LABEL,
  MATERIAL_FINISH_ADMIN_NAMES,
  MATERIAL_FINISH_ADMIN_NOT_SET,
  MATERIAL_FINISH_FIELD,
  MATERIAL_FINISH_LOADED_FIELD,
  MATERIAL_FINISH_UNAVAILABLE_NOTE,
  type MaterialFinish,
} from "@/lib/catalog/materialFinish";
import { loadMaterialFinishForAdmin } from "@/lib/catalog/materialFinishStore";
import { CatalogTabs } from "./CatalogTabs";

export type DesignsView = "designs" | "buy-now";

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

/** A design's material and finish as its form starts: the stored choice, or why it cannot be shown. */
type DesignMaterialState = { ok: true; value: MaterialFinish | null } | { ok: false };

function DesignForm({
  design,
  categories,
  products,
  vietnamese,
  material,
  view,
  artistOwned = false,
}: {
  design: DesignFormValues | null;
  categories: CategoryOption[];
  products: ProductOption[];
  vietnamese: DesignVietnamese;
  material: DesignMaterialState;
  view: DesignsView;
  /** True for a design that belongs to an artist: no AI drafting of its text is offered. */
  artistOwned?: boolean;
}) {
  const key = design?.id ?? "new";
  // An uploaded design's picture and kind are set by the upload ("Replace image" changes the
  // picture); the server keeps both whatever this form sends.
  const uploaded = design?.imageKind === ARTWORK_IMAGE_KIND;
  return (
    <form action={saveCatalogDesignFormAction} className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {design && <input type="hidden" name="designId" value={design.id} />}
      {/* The answer comes back to the tab this form is on. */}
      {view === "buy-now" && <input type="hidden" name={RETURN_TO_FIELD} value={RETURN_TO_BUY_NOW} />}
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
          {/* A draft only: it fills the two fields above, and this form's Save stores them.
              Offered for an artist's design too: Thi Bút provides the translation for its
              artists. Only the title and description are sent, never the artwork or proof. */}
          <TranslateToVietnamese
            className="md:col-span-2"
            owner={design ? { form: "design", designId: design.id } : { form: "new-design", artistId: "" }}
            ids={{
              title: `title-${key}`,
              description: `description-${key}`,
              titleVi: `title-vi-${key}`,
              descriptionVi: `description-vi-${key}`,
            }}
          />
          {artistOwned && (
            <p className="md:col-span-2 font-body-md text-body-md text-on-surface-variant">{ARTIST_TEXT_TRANSLATE_NOTE}</p>
          )}
        </>
      ) : (
        <VietnameseUnavailable read={vietnamese} className="md:col-span-2" />
      )}
      <div className="md:col-span-2">
        <label htmlFor={`material-${key}`} className={ADMIN_LABEL}>
          {MATERIAL_FINISH_ADMIN_LABEL}
        </label>
        {material.ok ? (
          <>
            {/* Marks that the choice was drawn, so a form without it never clears the stored one. */}
            <input type="hidden" name={MATERIAL_FINISH_LOADED_FIELD} value="1" />
            <select
              id={`material-${key}`}
              name={MATERIAL_FINISH_FIELD}
              defaultValue={material.value ?? ""}
              className={ADMIN_FIELD}
            >
              <option value="">{MATERIAL_FINISH_ADMIN_NOT_SET}</option>
              {MATERIAL_FINISHES.map((code) => (
                <option key={code} value={code}>
                  {MATERIAL_FINISH_ADMIN_NAMES[code]}
                </option>
              ))}
            </select>
            <p className="font-body-md text-body-md text-on-surface-variant mt-1">{MATERIAL_FINISH_ADMIN_HINT}</p>
          </>
        ) : (
          <p id={`material-${key}`} className="font-body-md text-body-md text-on-surface-variant">
            {MATERIAL_FINISH_UNAVAILABLE_NOTE}
          </p>
        )}
      </div>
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

export async function DesignsScreen({
  view,
  notice,
  error,
}: {
  view: DesignsView;
  notice?: string;
  error?: string;
}) {
  await requireAdmin();
  const buyNow = view === "buy-now";

  // Tidies up stored pictures no design uses: an upload or a "Replace image" that never
  // finished (after an hour), and pictures a design no longer lists (after a day). A small
  // batch each time; never throws. The Admin Studio page does the same.
  const removedFiles = await sweepOrphanCatalogImages();

  // The artists added in admin, Artists (migration 0021), read strictly: when they cannot be
  // read, the catalog lists the shop's own designs only and offers no artist, as before.
  const artistsRead = await loadArtistsForAdmin();
  const artists: ArtistChoice[] = artistsRead.ok
    ? artistsRead.artists.map((artist) => ({
        id: artist.id,
        name: artist.displayName,
        handMadeAgreed: artist.handMadeAgreedAt !== null,
      }))
    : [];
  const artistIds = artists.map((artist) => artist.id);
  // The two lists a work's styles and specialties are ticked from (migration 0023). Without
  // them an artist's work cannot be given its styles, so no artist is offered.
  const listsRead = await loadArtListsForAdmin();
  const artLists = listsRead.ok ? { styles: listsRead.styles, specialties: listsRead.specialties } : { styles: [], specialties: [] };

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
        variants: { where: { active: true }, orderBy: { baseRetailMinor: "asc" }, select: { id: true, size: true, baseRetailMinor: true } },
      },
    }),
    prisma.design.findMany({
      where: {
        // The shop's own designs and the designs of the artists the admin manages.
        OR: [{ creator: { slug: PLATFORM_CREATOR_SLUG } }, ...(artistIds.length > 0 ? [{ creatorId: { in: artistIds } }] : [])],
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

  // Material and finish (migration 0020), read strictly: when the read fails the choice is not
  // drawn, so a failure can never be saved as "Not set".
  const materials = await loadMaterialFinishForAdmin(designs.map((design) => design.id));
  const materialFor = (designId: string | null): DesignMaterialState =>
    materials.ok ? { ok: true, value: designId ? (materials.values.get(designId) ?? null) : null } : { ok: false };

  // Each design's art style and proof (migration 0021), read strictly like the artists.
  const provenanceRead = artistsRead.ok
    ? await loadProvenanceForAdmin(designs.map((design) => design.id))
    : ({ ok: false, missing: artistsRead.missing } as const);
  const artistOf = (creatorId: string): string | null => (artistIds.includes(creatorId) ? creatorId : null);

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
  // Abandoned drafts: uploaded designs never published, older than 30 days.
  const oldDrafts = await listOldUploadedDrafts();
  const uploadProducts = products
    .filter((product) => product.status === "ACTIVE" && product.slug !== CUSTOM_KEEPSAKE_PRODUCT_SLUG)
    .map((product) => ({
      id: product.id,
      name: product.name,
      sizes: sizesOf([product.id]),
      // The same sizes as the upload form offers them: real dimensions and the price list's price.
      options: product.variants.map((variant): BuyNowSizeOption => ({
        variantId: variant.id,
        label: sizeLabel(variant.size ?? "One size", dimensions.get(variant.id)),
        price: formatMinor(variant.baseRetailMinor),
      })),
    }));
  // Each size's label and price by id, for the list of the Buy Now tab.
  const sizeFacts = new Map(
    products.flatMap((product) =>
      product.variants.map((variant) => [
        variant.id,
        { label: sizeLabel(variant.size ?? "One size", dimensions.get(variant.id)), price: formatMinor(variant.baseRetailMinor) },
      ] as const)
    )
  );
  // Each tab lists its own designs: uploaded artwork on Buy Now, everything else on Designs.
  const listed = designs.filter((design) => (design.imageKind === ARTWORK_IMAGE_KIND) === buyNow);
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
          {buyNow ? "Buy Now" : "Designs"}
        </h1>
        <p className="font-body-md text-body-md text-on-surface-variant">
          {buyNow
            ? "Finished artwork you upload and sell as it is: no personalizing, no template. Choose the sizes it is sold in; the prices are the ones in Products & Prices."
            : "Sample designs and photographs shown in the shop, and their Personalized templates. One design can be offered on several products."}
        </p>
      </div>
      <CatalogTabs current={adminPath(buyNow ? BUY_NOW_TAB_PATH : DESIGNS_TAB_PATH)} />
      <AdminNotice notice={notice} error={error} />

      {buyNow ? (
        <section id="upload" className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-6 space-y-4">
          <h2 className="font-headline-sm text-headline-sm text-on-background">New Buy Now design from an image</h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Upload a finished artwork and it becomes a Buy Now design as it is, with no editing. Tick the sizes to
            sell it in. It is saved hidden unless you tick &ldquo;Publish now&rdquo;; you can publish or hide it from
            the list below at any time.
          </p>
          {uploadsReady ? (
            uploadProducts.length === 0 ? (
              <p role="alert" className="font-body-md text-body-md text-error">
                No made-to-order product is active, so there is nothing to sell the design on.
              </p>
            ) : (
              <UploadDesignForm
                mode="create"
                categories={uploadCategories}
                products={uploadProducts}
                materialAvailable={materials.ok}
                vietnameseAvailable={stored.ok}
                artists={provenanceRead.ok && listsRead.ok ? artists : []}
                artLists={{
                  styles: artLists.styles.filter((value) => !value.hidden),
                  specialties: artLists.specialties.filter((value) => !value.hidden),
                }}
              />
            )
          ) : (
            <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
              {uploadsState === "missing"
                ? UPLOAD_MIGRATION_TEXT
                : "Uploaded designs could not be read, so nothing can be uploaded right now. Reload this page."}
            </p>
          )}
        </section>
      ) : (
        <>
          <p className="font-body-md text-body-md text-on-surface">
            To upload a picture from this computer and sell it as it is, use the{" "}
            <Link href={`${adminPath(BUY_NOW_TAB_PATH)}#upload`} className="text-secondary underline">
              Buy Now tab
            </Link>
            . Uploaded designs are listed there.
          </p>
          <details className="bg-surface-container-lowest border border-surface-variant rounded-lg">
            <summary className="cursor-pointer min-h-11 px-6 py-4 font-headline-sm text-headline-sm text-on-background">
              Add a design from pictures already on the site (advanced)
            </summary>
            <div className="px-6 pb-6 space-y-4">
              <p className="font-body-md text-body-md text-on-surface-variant">
                For pictures that are already in the site&apos;s files. To upload a picture from this computer, use
                the Buy Now tab.
              </p>
              <DesignForm design={null} categories={categories} products={products} vietnamese={vietnameseFor(null)} material={materialFor(null)} view={view} />
            </div>
          </details>
        </>
      )}

      {removedFiles > 0 && (
        <p className="font-body-md text-body-md text-on-surface-variant">
          Clean-up: the files of {removedFiles} unused picture{removedFiles === 1 ? "" : "s"} were removed when this page
          opened.
        </p>
      )}
      {buyNow && oldDrafts.length > 0 && (
        <section className="bg-surface-container-lowest border border-surface-variant rounded-lg px-6 py-4 space-y-2">
          <h2 className="font-headline-sm text-headline-sm text-on-background">
            Uploaded drafts older than 30 days, never published
          </h2>
          <ul className="list-disc pl-5 font-body-md text-body-md text-on-surface">
            {oldDrafts.map((draft) => (
              <li key={draft.id}>
                {draft.title} (created {draft.createdAt.toISOString().slice(0, 10)})
              </li>
            ))}
          </ul>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Deleting a design is not built: nothing in this site removes a design safely (orders, carts and history
            can refer to one). These drafts are hidden and cost only their stored files. Publish one, or reuse it
            with “Replace image”.
          </p>
        </section>
      )}

      {buyNow && (
        <h2 className="font-headline-sm text-headline-sm text-on-background pt-2">
          Buy Now designs ({listed.length})
        </h2>
      )}
      {buyNow && listed.length === 0 && (
        <p className="font-body-md text-body-md text-on-surface-variant">
          No design has been uploaded yet. Use the form above.
        </p>
      )}
      {listed.map((design) => {
        const published = design.status === "PUBLISHED" && design.visibility === "PUBLIC";
        const isUpload = design.imageKind === ARTWORK_IMAGE_KIND;
        const upload = isUpload && uploads.ok ? (uploads.rows.get(design.id) ?? null) : null;
        const uploadSizes = isUpload ? sizesOf(design.products.map((link) => link.catalogProductId)) : [];
        const source = upload?.source ?? null;
        // What is stored, for the sizes the product has now. When those have changed since the
        // last check (`stale`) this is what a new check would give.
        const stale = upload ? judgementIsStale(upload.choices, uploadSizes) : false;
        const judgedSizes = source && upload ? judgeSizes(source, uploadSizes, { previous: upload.choices }) : [];
        const sizesOn = upload ? upload.row.offeredVariantIds.length : 0;
        const instructions = source ? printInstructionNote(design.title, source, judgedSizes) : "";
        // The Buy Now list's summary: the picture, the sizes it is sold in with their prices, and how it is made.
        const cover = design.catalogImageUrls[0] ?? "";
        const thumb = buyNow ? catalogThumbSources(cover) : null;
        const soldIn = upload
          ? upload.row.offeredVariantIds
              .map((variantId) => sizeFacts.get(variantId))
              .filter((fact): fact is { label: string; price: string } => fact !== undefined)
          : [];
        const madeOf = materials.ok ? (materials.values.get(design.id) ?? null) : null;
        return (
          <details
            key={design.id}
            className="bg-surface-container-lowest border border-surface-variant rounded-lg"
          >
            <summary className="cursor-pointer min-h-11 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-4 min-w-0">
                {buyNow && thumb && (
                  // The stored picture's own small file (as the cart shows it): a plain <img>, so
                  // exactly that file is asked for and the image optimizer is not used.
                  <picture className="contents">
                    <img
                      src={thumb.src}
                      srcSet={thumb.srcSet}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-16 w-16 shrink-0 rounded border border-surface-variant object-contain bg-surface-container"
                    />
                  </picture>
                )}
                <span className="min-w-0">
                  <span className="block font-headline-sm text-headline-sm text-on-background">{design.title}</span>
                  {buyNow && (
                    <span className="block font-body-md text-body-md text-on-surface-variant">
                      {soldIn.length > 0
                        ? `Sizes: ${soldIn.map((fact) => `${fact.label} (${fact.price})`).join("; ")}`
                        : "No size switched on: not shown in the shop."}
                      {" · "}
                      {materials.ok
                        ? `${MATERIAL_FINISH_ADMIN_LABEL}: ${madeOf ? MATERIAL_FINISH_ADMIN_NAMES[madeOf] : MATERIAL_FINISH_ADMIN_NOT_SET}`
                        : `${MATERIAL_FINISH_ADMIN_LABEL}: could not be read`}
                    </span>
                  )}
                </span>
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
              {buyNow && (
                // Shows or hides this design and changes nothing else. Nothing is ever deleted here.
                <form action={setUploadedDesignPublishedFormAction} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="designId" value={design.id} />
                  <input type="hidden" name={RETURN_TO_FIELD} value={RETURN_TO_BUY_NOW} />
                  <input type="hidden" name="publish" value={published ? "0" : "1"} />
                  <button type="submit" className={ADMIN_BUTTON}>
                    {published ? "Hide from the shop" : "Publish (show in the shop)"}
                  </button>
                  <span className="font-body-md text-body-md text-on-surface-variant">
                    {published
                      ? "Shown in the shop now, sold as it is in the ticked sizes. Hiding removes nothing."
                      : "Hidden now. Publishing needs at least one size switched on."}
                  </span>
                </form>
              )}
              {published && (
                <Link
                  href={designPath(design.slug)}
                  className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
                >
                  View on storefront
                </Link>
              )}
              {/* An uploaded design is sold as it is and takes no Personalized template (the
                  template actions refuse it too). */}
              {!isUpload && (
                <Link
                  href={adminPath(`/catalog/templates/${design.id}`)}
                  className="inline-flex items-center min-h-11 ml-4 font-label-caps text-label-caps uppercase text-secondary hover:underline"
                >
                  Personalized template
                </Link>
              )}
              {design.catalogImageUrls
                .map((url) => catalogImageIdOf(url))
                .filter((id): id is string => id !== null)
                .map((imageId, index, all) => (
                  <div key={imageId} className="flex flex-wrap items-start gap-2">
                    <DownloadForPrintButton
                      imageId={imageId}
                      label={all.length > 1 ? `Download for print (image ${index + 1})` : "Download for print"}
                    />
                    {/* An uploaded design's print file changes only through "Replace image", which
                        judges the sizes again and asks for the rights tick again. */}
                    {!isUpload && (
                      <ReplacePrintOriginalButton
                        imageId={imageId}
                        label={all.length > 1 ? `Replace print original (image ${index + 1})` : "Replace print original"}
                      />
                    )}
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
                      Until they can be read this design is not shown in the shop and cannot be bought.
                    </p>
                  ) : !upload ? (
                    <p role="alert" className="font-body-md text-body-md text-error">
                      This design has no upload record, so it is not shown in the shop and cannot be bought in any
                      size. Use “Replace image” below to upload its image again.
                    </p>
                  ) : !source ? (
                    <p role="alert" className="font-body-md text-body-md text-error">
                      {NO_PRINT_FILE_MESSAGE}
                    </p>
                  ) : (
                    <>
                      {published && sizesOn === 0 && (
                        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
                          This design is published but has no size switched on, so the shop does not show it. Switch a
                          size on below, or unpublish it.
                        </p>
                      )}
                      {stale && (
                        <form action={recheckUploadedDesignSizesFormAction} className="rounded border border-error px-4 py-3 space-y-2">
                          <input type="hidden" name="designId" value={design.id} />
                          {buyNow && <input type="hidden" name={RETURN_TO_FIELD} value={RETURN_TO_BUY_NOW} />}
                          <p role="alert" className="font-body-md text-body-md text-error">
                            The sizes of this design&rsquo;s product have changed since they were last checked (a size
                            was added or removed, or its dimensions changed). What is shown below is what a new check
                            would give; it is not stored yet.
                          </p>
                          <button type="submit" className={ADMIN_BUTTON}>
                            Check sizes again
                          </button>
                        </form>
                      )}
                      <form action={saveUploadedDesignSizesFormAction} className="space-y-3">
                        <input type="hidden" name="designId" value={design.id} />
                        {buyNow && <input type="hidden" name={RETURN_TO_FIELD} value={RETURN_TO_BUY_NOW} />}
                        <p className="font-body-md text-body-md text-on-surface-variant">
                          Print file: {source.width} × {source.height} pixels. Customers can buy this design only in
                          the sizes ticked here. A size is ticked by itself only when the artwork&rsquo;s shape matches
                          it. For any other size, choose how the artwork sits; the shop says so beside the size.
                        </p>
                        {uploadSizes.length === 0 && (
                          <p className="font-body-md text-body-md text-error">
                            The product of this design has no size switched on.
                          </p>
                        )}
                        {judgedSizes.map((size) => (
                          <fieldset key={size.variantId} className="border-t border-surface-variant pt-2">
                            <label className="flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                              <input
                                type="checkbox"
                                name="variantIds"
                                value={size.variantId}
                                defaultChecked={size.on}
                                disabled={!size.known}
                                className="w-5 h-5 mt-0.5 accent-black"
                              />
                              <span>
                                {sizeFacts.has(size.variantId) && (
                                  <>
                                    <span className="font-semibold">
                                      {sizeFacts.get(size.variantId)!.label} · {sizeFacts.get(size.variantId)!.price}
                                    </span>
                                    <br />
                                  </>
                                )}
                                {fitSentence(size)}
                              </span>
                            </label>
                            {size.known && !size.shapeMatches && (
                              <div className="pl-7 flex flex-col">
                                <label className="inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                                  <input
                                    type="radio"
                                    name={`mode-${size.variantId}`}
                                    value="fit"
                                    defaultChecked={size.mode !== "fill"}
                                    className="w-5 h-5 accent-black"
                                  />
                                  {FIT_CHOICE_LABEL}
                                </label>
                                <label className="inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                                  <input
                                    type="radio"
                                    name={`mode-${size.variantId}`}
                                    value="fill"
                                    defaultChecked={size.mode === "fill"}
                                    className="w-5 h-5 accent-black"
                                  />
                                  {fillChoiceLabel(size)}
                                </label>
                              </div>
                            )}
                            {size.on && size.lowResolution && (
                              <p className="pl-7 font-body-md text-body-md text-error">
                                Warning: this size is switched on with fewer than 150 pixels per inch. It may look soft.
                              </p>
                            )}
                            {size.on && size.trimmed && (
                              <p className="pl-7 font-body-md text-body-md text-on-surface-variant">
                                The shop says beside this size: “Edges are trimmed to fit this size.”
                              </p>
                            )}
                          </fieldset>
                        ))}
                        <button type="submit" className={ADMIN_BUTTON}>
                          Save sizes
                        </button>
                        <p className="font-body-md text-body-md text-on-surface-variant">
                          Rights confirmed on {upload.row.rightsAt.toISOString().slice(0, 10)}: “{upload.row.rightsText}”
                        </p>
                      </form>
                      <div className="border-t border-surface-variant pt-3 space-y-2">
                        <p className="font-label-caps text-label-caps uppercase text-on-surface-variant">
                          For the person who prints it
                        </p>
                        <p className="font-body-md text-body-md text-on-surface-variant">
                          “Download for print” gives the whole artwork; the file is never cropped. How each size is
                          made, as stored:
                        </p>
                        <pre className="whitespace-pre-wrap font-body-md text-body-md text-on-surface">{instructions}</pre>
                        <a
                          href={`data:text/plain;charset=utf-8,${encodeURIComponent(instructions)}`}
                          download={`${design.slug}-print-instructions.txt`}
                          className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline"
                        >
                          Download print instructions (text)
                        </a>
                      </div>
                    </>
                  )}
                  {uploadsReady && (
                    <details>
                      <summary className="cursor-pointer min-h-11 inline-flex items-center font-label-caps text-label-caps uppercase text-secondary">
                        Replace image
                      </summary>
                      <div className="pt-3">
                        <p className="font-body-md text-body-md text-on-surface-variant mb-3">
                          Puts a new image on this design. Its address, title and category stay the same. Customers
                          keep seeing and buying the current image until the new one is fully stored and checked; then
                          the design switches to it in one step and its sizes are judged afresh. The earlier files are
                          removed by the clean-up of unused files, a day or more later, when this page or the Admin
                          Studio is opened. This is the only way to change the print file of an uploaded design.
                        </p>
                        <UploadDesignForm
                          mode="replace"
                          designId={design.id}
                          sizes={uploadSizes}
                          artistOwned={artistOf(design.creatorId) !== null}
                        />
                      </div>
                    </details>
                  )}
                </section>
              )}
              {artistsRead.ok && provenanceRead.ok && !listsRead.ok && artists.length > 0 && (
                <p role="alert" className="font-body-md text-body-md text-error">
                  {listsRead.message}
                </p>
              )}
              {artistsRead.ok && provenanceRead.ok && listsRead.ok ? (
                <DesignArtistBlock
                  designId={design.id}
                  artists={artists}
                  ownerArtistId={artistOf(design.creatorId)}
                  lists={artLists}
                  styleIds={provenanceRead.rows.get(design.id)?.styleIds ?? []}
                  specialtyIds={provenanceRead.rows.get(design.id)?.specialtyIds ?? []}
                  hasProof={provenanceRead.rows.get(design.id)?.hasProof ?? false}
                  proofUploadedAt={provenanceRead.rows.get(design.id)?.proofUploadedAt ?? null}
                  buyNow={buyNow}
                  assignable={isUpload}
                />
              ) : (
                !artistsRead.ok &&
                !artistsRead.missing && (
                  <p role="alert" className="font-body-md text-body-md text-error">
                    The artists could not be read just now, so “Artist and proof” is not shown. Reload this page.
                  </p>
                )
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
                material={materialFor(design.id)}
                view={view}
                artistOwned={artistOf(design.creatorId) !== null}
              />
            </div>
          </details>
        );
      })}
    </div>
  );
}
