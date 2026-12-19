import { designPath } from "@/lib/shop-paths";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL, ADMIN_TAB, AdminNotice } from "@/components/admin/AdminNotice";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { adminPath } from "@/lib/admin-path";
import { readAdminNotice, templateDeps } from "@/lib/custom-orders/runtime";
import { missingLayerFiles, TEMPLATE_MAX_LAYER_FILES, TEMPLATE_NOTES_MAX } from "@/lib/custom-orders/template-rules";
import { templateAdminView } from "@/lib/custom-orders/templates";
import { MAX_UPLOAD_FILE_LABEL } from "@/lib/custom-orders/upload-rules";
import { formatMinor } from "@/lib/money";
import { requireAdmin } from "@/utils/admin/auth";
import { CatalogTabs } from "../../CatalogTabs";
import {
  activateTemplateAction,
  deactivateTemplateAction,
  removeTemplateLayerAction,
  saveTemplateAction,
} from "../actions";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADING = "font-headline-sm text-headline-sm text-on-background";
const BODY = "font-body-md text-body-md text-on-surface";
const MUTED = "font-body-md text-body-md text-on-surface-variant";

/**
 * Admin: the Personalized template of one catalog design (docs/CUSTOM_ORDER_PLAN.md, CO-10).
 * A template keeps the design exactly as it is and swaps one photo per customer, at the
 * fixed price of the chosen size.
 */
export default async function AdminDesignTemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ designId: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { designId } = await params;
  const { notice, error } = await searchParams;
  if (!UUID.test(designId)) notFound();

  const view = await templateAdminView(templateDeps(), designId);
  if (!view) notFound();
  const { design, template, offerableSizes, project, problems, saleWarnings } = view;
  const pagePath = adminPath(`/catalog/templates/${design.id}`);
  const chosen = new Set(template?.sizes.map((size) => size.variantId) ?? []);
  const uploaded = template?.assets.map((asset) => asset.fileName) ?? [];
  const missing = project.ok ? missingLayerFiles(project.layerFileNames, uploaded) : [];
  const filesBase = `/api/admin/design-templates/${design.id}`;
  // Sizes chosen earlier that are no longer offered still show, so they can be unticked.
  const sizeRows = [
    ...offerableSizes,
    ...(template?.sizes.filter((size) => !offerableSizes.some((o) => o.variantId === size.variantId)) ?? []),
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-headline-md text-headline-md text-on-background mb-2">Personalized template</h1>
        <p className={MUTED}>
          A template keeps a design exactly as it is (text, background, layout) and swaps one
          photo per customer, at the fixed price of the size they choose.
        </p>
      </div>
      <CatalogTabs current={adminPath("/catalog/designs")} />
      <p>
        <Link href={adminPath("/catalog/designs")} className="underline underline-offset-4 hover:text-secondary">
          Back to Designs
        </Link>
      </p>
      <AdminNotice
        notice={readAdminNotice("notice", pagePath, notice) ?? undefined}
        error={readAdminNotice("error", pagePath, error) ?? undefined}
      />

      <Card className="p-6 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className={HEADING}>{design.title}</h2>
          <Badge variant={template?.active ? "seal" : "outline"}>{template?.active ? "Template on" : "Template off"}</Badge>
          <Badge variant="outline">{design.published ? "Design published" : "Design hidden"}</Badge>
        </div>
        <p className={MUTED}>
          {template?.active
            ? "The design's page offers Personalize With Your Photo and Custom Design. Buy Now is not offered, and the server refuses it. Buy Now comes back only when you switch the template off."
            : "The design's page shows Buy Now and the custom button, as for any design."}
        </p>
        {saleWarnings.length > 0 && (
          <div role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 space-y-1">
            {saleWarnings.map((warning) => (
              <p key={warning} className="font-body-md text-body-md">
                {warning}
              </p>
            ))}
            <p className="font-body-md text-body-md">
              Sizes that cannot be sold are left off the design&rsquo;s page. If none can be sold, the page
              shows the design as made to order: a starting price, the product&rsquo;s sizes and one
              &ldquo;Request This Design&rdquo; button. It is not sold as it is.
            </p>
          </div>
        )}
        {design.published && (
          <Link href={designPath(design.slug)} className={ADMIN_TAB}>
            View on storefront
          </Link>
        )}
      </Card>

      <Card className="p-6 space-y-3">
        <h2 className={HEADING}>How to make a template</h2>
        <ol className={`${BODY} list-decimal pl-6 space-y-1`}>
          <li>In the Studio, open the sample and use &ldquo;Layers for the editor&rdquo;: it downloads the layer pictures and a keepsake project file.</li>
          <li>Open the project in Prepare Films, check that exactly one image is marked as the customer photo, and save the project file.</li>
          <li>Here: choose the sizes, upload the project file and save.</li>
          <li>Upload each layer picture the project names.</li>
          <li>Switch the template on.</li>
        </ol>
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Template</h2>
        <form action={saveTemplateAction} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="designId" value={design.id} />
          <fieldset className="md:col-span-2">
            <legend className={ADMIN_LABEL}>Sizes offered (the price is each size&rsquo;s own price)</legend>
            {sizeRows.length === 0 && (
              <p className={MUTED}>
                This design is not offered on any in-house product with active sizes. Set that under
                Catalog, Designs first.
              </p>
            )}
            <div className="flex flex-col gap-1">
              {sizeRows.map((size) => (
                <label key={size.variantId} className={`inline-flex items-center gap-2 min-h-11 ${BODY}`}>
                  <input type="checkbox" name="variantId" value={size.variantId} defaultChecked={chosen.has(size.variantId)} />
                  <span>
                    {size.label}: {formatMinor(size.priceMinor)}
                    {!size.hasDimensions ? " (no dimensions yet)" : ""}
                    {!size.active || !size.productActive ? " (not on sale)" : ""}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="sides" className={ADMIN_LABEL}>
              Sides
            </label>
            <select id="sides" name="sides" defaultValue={template?.sides ?? "single"} className={ADMIN_FIELD}>
              <option value="single">Single-sided</option>
              <option value="double">Double-sided (price uses the product&rsquo;s multiplier)</option>
            </select>
          </div>
          <div>
            <label htmlFor="project" className={ADMIN_LABEL}>
              Keepsake project file {template?.sceneJson ? "(leave empty to keep the stored one)" : ""}
            </label>
            <input id="project" name="project" type="file" accept=".json,application/json" className={`${ADMIN_FIELD} py-2`} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="notes" className={ADMIN_LABEL}>
              Notes (for you only)
            </label>
            <textarea
              id="notes"
              name="notes"
              rows={3}
              maxLength={TEMPLATE_NOTES_MAX}
              defaultValue={template?.notes ?? ""}
              className={`${ADMIN_FIELD} h-auto py-2`}
            />
          </div>
          <div className="md:col-span-2">
            <button type="submit" className={ADMIN_BUTTON}>
              Save template
            </button>
          </div>
        </form>
      </Card>

      {template && (
        <Card className="p-6 space-y-4">
          <h2 className={HEADING}>Project</h2>
          {project.ok ? (
            <>
              <p className={BODY}>
                {project.scene.name || "Unnamed project"}: {project.scene.pieceWmm} x {project.scene.pieceHmm} mm.
                One photo slot (on the {project.scene.blocks.find((block) => block.id === project.photoSlotId)?.layer} layer),{" "}
                {project.layerFileNames.length} fixed {project.layerFileNames.length === 1 ? "layer" : "layers"},{" "}
                {project.scene.blocks.filter((block) => block.kind === "text").length} text blocks.
              </p>
              <ul className={`${BODY} list-disc pl-6`}>
                {project.layerFileNames.map((name) => (
                  <li key={name}>
                    {name}: {missing.includes(name) ? "not uploaded yet" : "uploaded"}
                  </li>
                ))}
              </ul>
              <a href={`${filesBase}/project`} className={ADMIN_TAB}>
                Download the project file
              </a>
            </>
          ) : (
            <p role="alert" className="font-body-md text-body-md text-error">
              {project.message}
            </p>
          )}
        </Card>
      )}

      {template && (
        <Card className="p-6 space-y-4">
          <h2 className={HEADING}>Fixed layers</h2>
          <p className={MUTED}>
            The background and text pictures, stored privately. Up to {TEMPLATE_MAX_LAYER_FILES} files,{" "}
            {MAX_UPLOAD_FILE_LABEL} each. A file uploaded under a name that is already here replaces it.
          </p>
          {template.assets.length === 0 && <p className={MUTED}>No layer files yet.</p>}
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {template.assets.map((asset) => (
              <figure key={asset.id} className="space-y-2">
                <Image
                  src={`${filesBase}/files/${asset.id}`}
                  alt={`Fixed layer ${asset.fileName}`}
                  width={320}
                  height={320}
                  unoptimized
                  className="h-auto w-full rounded border border-outline-variant bg-surface-container"
                />
                <figcaption className={MUTED}>
                  {asset.fileName}, {asset.width} x {asset.height} px.{" "}
                  <a href={`${filesBase}/files/${asset.id}?download=1`} className="underline underline-offset-4">
                    Download
                  </a>
                </figcaption>
                <form action={removeTemplateLayerAction}>
                  <input type="hidden" name="designId" value={design.id} />
                  <input type="hidden" name="assetId" value={asset.id} />
                  <button type="submit" className={ADMIN_TAB}>
                    Remove
                  </button>
                </form>
              </figure>
            ))}
          </div>
          <form action={`${filesBase}/layers`} method="post" encType="multipart/form-data" className="grid gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="layerFile" className={ADMIN_LABEL}>
                Layer picture
              </label>
              <input id="layerFile" name="file" type="file" accept="image/png,image/webp,image/jpeg" required className={`${ADMIN_FIELD} py-2`} />
            </div>
            <div>
              <label htmlFor="layerName" className={ADMIN_LABEL}>
                Which layer it is
              </label>
              <select id="layerName" name="fileName" defaultValue={missing[0] ?? ""} className={ADMIN_FIELD}>
                <option value="">Use the file&rsquo;s own name</option>
                {(project.ok ? project.layerFileNames : []).map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <button type="submit" className={ADMIN_BUTTON}>
                Upload layer
              </button>
            </div>
          </form>
        </Card>
      )}

      {template && (
        <Card className="p-6 space-y-4">
          <h2 className={HEADING}>Switch on or off</h2>
          {problems.length > 0 && (
            <div role="alert" className="space-y-1">
              <p className={BODY}>This template cannot be switched on yet:</p>
              <ul className="font-body-md text-body-md text-error list-disc pl-6">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            {!template.active && (
              <form action={activateTemplateAction}>
                <input type="hidden" name="designId" value={design.id} />
                <button type="submit" className={ADMIN_BUTTON}>
                  Switch the template on
                </button>
              </form>
            )}
            {template.active && (
              <form action={deactivateTemplateAction}>
                <input type="hidden" name="designId" value={design.id} />
                <button type="submit" className={ADMIN_BUTTON}>
                  Switch the template off
                </button>
              </form>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
