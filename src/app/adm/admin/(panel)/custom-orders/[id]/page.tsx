import { designPath } from "@/lib/shop-paths";
import { cookies, headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ADMIN_BUTTON,
  ADMIN_FIELD,
  ADMIN_LABEL,
  ADMIN_TAB,
  AdminNotice,
} from "@/components/admin/AdminNotice";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { adminPath } from "@/lib/admin-path";
import { ShownOnceLink } from "@/components/admin/ShownOnceLink";
import { ADMIN_LINK_COOKIE } from "@/lib/custom-orders/admin-notice";
import {
  adminLinkKey,
  customOrderPaymentsOpen,
  customRequestStore,
  readAdminNotice,
  templateStore,
  workflowDeps,
} from "@/lib/custom-orders/runtime";
import { checkStoredTemplateScene } from "@/lib/custom-orders/template-rules";
import { VIETNAMESE_CUSTOMER_NOTE, customerLanguageLabel } from "@/lib/custom-orders/request-locale";
import { findRequestSiteLocale } from "@/lib/custom-orders/request-locale-store";
import { depositStateText } from "@/lib/custom-orders/settings";
import { formatSizeMm } from "@/lib/custom-orders/size";
import { ADMIN_STATUS_LABEL, isClosedStatus } from "@/lib/custom-orders/status";
import { customerLinkPath } from "@/lib/custom-orders/token";
import { MAX_UPLOAD_FILE_LABEL } from "@/lib/custom-orders/upload-rules";
import { openReceipt } from "@/lib/custom-orders/upload-ticket";
import {
  INTERNAL_NOTES_MAX,
  REASON_MAX,
  photoSwapStanding,
  proofView,
  quoteView,
} from "@/lib/custom-orders/workflow";
import type { ProofRow, QuoteRow } from "@/lib/custom-orders/workflow-ports";
import { conceptUrl } from "@/lib/design-help/routes";
import { designHelp } from "@/lib/design-help/runtime.server";
import { formatMinor, minorToDecimalInput } from "@/lib/money";
import { requireAdmin } from "@/utils/admin/auth";
import {
  deleteRequestFilesAction,
  discardConceptAction,
  discardProofAction,
  grantPhotoSwapAction,
  moveRequestAction,
  newLinkAction,
  releaseHeldAction,
  saveNotesAction,
  saveQuoteAction,
  sendDesignAction,
  sendQuoteAction,
  updateBriefAction,
  withdrawQuoteAction,
} from "../actions";
import { QUOTE_EXTRA_ROWS } from "../quote-input";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADING = "font-headline-sm text-headline-sm text-on-background";
const BODY = "font-body-md text-body-md text-on-surface";
const MUTED = "font-body-md text-body-md text-on-surface-variant";
const TEXTAREA =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const QUOTE_STATUS_LABEL: Record<QuoteRow["status"], string> = {
  DRAFT: "Draft: not sent",
  SENT: "Sent: waiting for the customer",
  ACCEPTED: "Accepted",
  SUPERSEDED: "Replaced",
};
const EVENT_ACTOR_LABEL: Record<string, string> = { ADMIN: "Admin", CUSTOMER: "Customer", SYSTEM: "System" };

async function siteOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "";
  if (!/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(host)) return "";
  const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  return `${isLocal ? "http" : "https"}://${host}`;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">{label}</dt>
      <dd className={`${BODY} whitespace-pre-wrap break-words`}>{children}</dd>
    </div>
  );
}

export default async function AdminCustomOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const { notice, error } = await searchParams;
  if (!UUID.test(id)) notFound();

  const deps = workflowDeps(await customOrderPaymentsOpen());
  const detail = await deps.store.getRequest(id);
  if (!detail) notFound();
  const sizeOptions = await customRequestStore.listCustomSizeOptions();
  // The language of the wording this customer ticked on the form, from the stored record.
  // Never throws; null when none is recorded.
  const customerLocale = await findRequestSiteLocale(detail.id);

  // A fresh customer link, shown once when no email could carry it.
  const cookieStore = await cookies();
  const key = adminLinkKey();
  const flash = key ? openReceipt(cookieStore.get(ADMIN_LINK_COOKIE)?.value, key, new Date()) : null;
  const freshLink =
    flash && flash.token && flash.requestNumber === detail.requestNumber
      ? `${await siteOrigin()}${customerLinkPath(flash.token)}`
      : null;
  const settings = await deps.store.getSettings();
  const pagePath = adminPath(`/custom-orders/${detail.id}`);

  const quotes = quoteView(detail);
  const proofs = proofView(detail);
  const closed = isClosedStatus(detail.status);
  const fileUrl = (fileId: string) => `/api/admin/custom-orders/${detail.id}/files/${fileId}`;
  // A Personalized request follows its template: no brief to edit, no quote to write.
  const personalized = detail.tier === "PERSONALIZED";
  // Generated background concepts are kept for Custom requests only, and only the admin sees them.
  const concepts = personalized ? [] : await designHelp.listConcepts(detail.id);
  // From the terms written on the request when it was sent, not from today's settings.
  const swaps = photoSwapStanding(detail, settings);
  const canGrantSwap =
    personalized && ["AWAITING_DEPOSIT", "IN_DESIGN", "DESIGN_READY", "CHANGE_AWAITING_DEPOSIT"].includes(detail.status);
  const template = personalized && detail.template ? await templateStore.getTemplateForDesign(detail.template.designId) : null;
  const templateProject = template ? checkStoredTemplateScene(template.sceneJson) : null;
  const templateFiles = detail.template ? `/api/admin/design-templates/${detail.template.designId}` : "";
  const briefEditable = !personalized && ["SUBMITTED", "AWAITING_DEPOSIT", "IN_DESIGN"].includes(detail.status);
  const quoteEditable =
    !personalized &&
    ["SUBMITTED", "AWAITING_DEPOSIT", "IN_DESIGN", "DESIGN_READY", "CHANGE_AWAITING_DEPOSIT"].includes(detail.status);
  const canUploadDesign = detail.status === "IN_DESIGN";
  const beforePaid = [
    "SUBMITTED",
    "AWAITING_DEPOSIT",
    "IN_DESIGN",
    "DESIGN_READY",
    "CHANGE_AWAITING_DEPOSIT",
    "APPROVED",
  ].includes(detail.status);
  const dateTime = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Chicago",
  });
  const sizeText =
    detail.sizeLabel ??
    (detail.customWidthMm && detail.customHeightMm
      ? `Other: ${formatSizeMm({ widthMm: detail.customWidthMm, heightMm: detail.customHeightMm })}`
      : "Not set");
  const working = quotes.draft ?? quotes.pending ?? quotes.accepted;
  const lineOf = (kind: string) => working?.lines.find((line) => line.kind === kind) ?? null;
  const extras = working?.lines.filter((line) => line.kind === "EXTRA") ?? [];
  const baseDefault = lineOf("BASE")?.amountMinor ?? detail.catalogBaseMinor;
  const discount = lineOf("DISCOUNT");
  // The photos to use come first; photos the customer replaced follow, marked.
  const photos = detail.files
    .filter((file) => file.purpose === "PHOTO")
    .sort((a, b) => Number(Boolean(a.replacedAt)) - Number(Boolean(b.replacedAt)));
  const photoSwapped = photos.some((file) => file.replacedAt);
  const fixedPrice = quotes.accepted ?? quotes.pending;

  const proofFigure = (proof: ProofRow) => (
    <figure key={proof.id} className="space-y-2">
      <Image
        src={fileUrl(proof.id)}
        alt={`Design version ${proof.version}, ${proof.side}`}
        width={320}
        height={320}
        unoptimized
        className="h-auto w-full max-w-xs rounded border border-outline-variant"
      />
      <figcaption className={MUTED}>
        Version {proof.version}, {proof.side}.{" "}
        {proof.sentAt ? `Sent ${dateTime.format(proof.sentAt)}.` : "Not sent yet."}{" "}
        <a href={`${fileUrl(proof.id)}?download=1`} className="underline underline-offset-4">
          Download
        </a>
      </figcaption>
    </figure>
  );

  return (
    <div className="space-y-6">
      <p>
        <Link href={adminPath("/custom-orders")} className="underline underline-offset-4 hover:text-secondary">
          Back to Custom Orders
        </Link>
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-headline-md text-headline-md text-on-background">{detail.requestNumber}</h1>
        <Badge variant="outline">{ADMIN_STATUS_LABEL[detail.status]}</Badge>
        {detail.heldAt && <Badge variant="seal">Held for review</Badge>}
        {detail.orderNumber && (
          <Link
            href={adminPath("/orders")}
            className="inline-flex min-h-11 items-center rounded border border-outline-variant bg-surface-container-low px-3 py-1 font-label-caps text-label-caps uppercase text-primary hover:underline"
          >
            Order {detail.orderNumber}
          </Link>
        )}
      </div>
      <AdminNotice
        notice={readAdminNotice("notice", pagePath, notice) ?? undefined}
        error={readAdminNotice("error", pagePath, error) ?? undefined}
      />
      <p className={MUTED}>{depositStateText(settings, deps.paymentsConfigured)}.</p>

      {detail.heldAt && (
        <Card className="p-6 space-y-3">
          <h2 className={HEADING}>Held for review</h2>
          <p className={BODY}>
            This request arrived while the site was receiving more requests than usual, so it was
            saved without sending the customer a link. If it is a real request, release it: the
            customer is then emailed their private link. If it is not, decline it below.
          </p>
          <form action={releaseHeldAction}>
            <input type="hidden" name="requestId" value={detail.id} />
            <button type="submit" className={ADMIN_BUTTON}>
              Release and email the customer
            </button>
          </form>
        </Card>
      )}

      {detail.quoteNeedsReview && (
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          The brief was edited after a quote was sent. The quote the customer has may no longer fit
          the size or sides. Check the price, save it and send a revised quote. This warning clears
          when a quote is sent.
        </p>
      )}

      {freshLink && (
        <Card className="p-6 space-y-2">
          <h2 className={HEADING}>The customer&apos;s new private link</h2>
          <ShownOnceLink link={freshLink} forgetUrl={`/api/admin/custom-orders/${detail.id}/shown-link`} />
          <p className={MUTED}>
            Shown once: copy it now, because it is gone when you reload or leave this page. No
            email went out, so send this link to the customer yourself. Earlier links no longer
            work.
          </p>
        </Card>
      )}

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Design tools</h2>
        <div className="flex flex-wrap gap-3">
          <Link href={`${adminPath("/studio")}?request=${detail.id}`} className={ADMIN_TAB}>
            Design
          </Link>
          <Link href={`${adminPath("/keepsake-editor")}?request=${detail.id}`} className={ADMIN_TAB}>
            Prepare Films
          </Link>
        </div>
        <p className={MUTED}>
          Both open with this request: its size, wording and photos are there to use, and Design can
          attach the finished image back here. Nothing is sent to the customer from either tool.
        </p>
        {concepts.length > 0 && (
          <div className="space-y-3 border-t border-surface-variant pt-4">
            <h3 className="font-label-caps text-label-caps uppercase text-on-surface-variant">
              Background concepts ({concepts.length})
            </h3>
            <p className={MUTED}>
              Made in Prepare Films with &quot;Generate background&quot;. Only you can see them: the customer
              sees a design only when you attach it and press Send design. They are deleted with this
              request&apos;s other files.
            </p>
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {concepts.map((concept) => (
                <li key={concept.id} className="space-y-2">
                  <Image
                    src={conceptUrl(detail.id, concept.id)}
                    alt="Background concept, no text"
                    width={concept.width}
                    height={concept.height}
                    unoptimized
                    className="w-full rounded border border-surface-variant"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Link href={`${adminPath("/keepsake-editor")}?request=${detail.id}`} className={ADMIN_TAB}>
                      Open in Prepare Films
                    </Link>
                    <form action={discardConceptAction}>
                      <input type="hidden" name="requestId" value={detail.id} />
                      <input type="hidden" name="conceptId" value={concept.id} />
                      <button type="submit" className={ADMIN_TAB}>
                        Discard
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {personalized && (
        <Card className="p-6 space-y-4">
          <h2 className={HEADING}>Personalized template</h2>
          <dl className="grid gap-4 md:grid-cols-2">
            <Field label="Design">
              {detail.template ? (
                <Link href={designPath(detail.template.designSlug)} className="underline underline-offset-4 hover:text-secondary">
                  {detail.template.designTitle}
                </Link>
              ) : (
                "The template is no longer available"
              )}
            </Field>
            <Field label="Size">{sizeText}</Field>
            <Field label="Fixed price">
              {fixedPrice ? formatMinor(fixedPrice.totalMinor) : "Not recorded"}
              {quotes.accepted ? " (accepted by the customer)" : " (waiting for the customer to accept)"}
            </Field>
            <Field label="Photo swaps">
              {swaps.used} of {swaps.maxSwaps} used ({detail.freeSwapsUsed} of {swaps.freeAllowed} free
              {detail.extraPhotoSwaps > 0 ? `, ${detail.extraPhotoSwaps} added by you` : ""}).{" "}
              {swaps.swapsLeft === 0 ? "The customer is asked to contact you for more." : `${swaps.swapsLeft} left.`}
            </Field>
          </dl>
          {canGrantSwap && (
            <form action={grantPhotoSwapAction}>
              <input type="hidden" name="requestId" value={detail.id} />
              <button type="submit" className={ADMIN_TAB}>
                Allow one more photo change
              </button>
            </form>
          )}
          <p className={BODY}>
            Prepare preview: download the project file and the layer pictures below, open the project in
            Prepare Films, attach the layers and the customer&apos;s photo in the photo slot, export the
            preview, then upload it under Design and press Send design.
          </p>
          {detail.template && (
            <div className="flex flex-wrap gap-3">
              {templateProject?.ok && (
                <a href={`${templateFiles}/project`} className={ADMIN_TAB}>
                  Download the project file
                </a>
              )}
              {template?.assets.map((asset) => (
                <a key={asset.id} href={`${templateFiles}/files/${asset.id}?download=1`} className={ADMIN_TAB}>
                  Layer: {asset.fileName}
                </a>
              ))}
              <Link href={adminPath(`/catalog/templates/${detail.template.designId}`)} className={ADMIN_TAB}>
                Open the template
              </Link>
            </div>
          )}
        </Card>
      )}

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Brief</h2>
        <dl className="grid gap-4 md:grid-cols-2">
          <Field label="Customer">{detail.customerName || "No name given"}</Field>
          <Field label="Email">{detail.email}</Field>
          <Field label="Customer language">{customerLanguageLabel(customerLocale)}</Field>
          <Field label="Phone">{detail.phone || "None"}</Field>
          <Field label="Received">{dateTime.format(detail.createdAt)}</Field>
          <Field label="Tier">{detail.tier === "CUSTOM" ? "Custom" : "Personalized"}</Field>
          <Field label="Division and occasion">
            {detail.division}
            {detail.occasion ? `, ${detail.occasion}` : ""}
          </Field>
          <Field label="Size">{sizeText}</Field>
          <Field label="Sides">{detail.sides === "double" ? "Double-sided" : "Single-sided"}</Field>
          <Field label="Names">{detail.names || "None"}</Field>
          <Field label="Date on the piece">{detail.eventDate || "None"}</Field>
          <Field label="Language">{detail.language}</Field>
          <Field label="Verse or wording">{detail.verseText || "None"}</Field>
          <Field label="Customer's notes">{detail.notes || "None"}</Field>
          {detail.closeReason && <Field label="Reason for closing">{detail.closeReason}</Field>}
        </dl>
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Photos and references</h2>
        {photos.length === 0 && detail.references.length === 0 && <p className={MUTED}>None.</p>}
        {photos.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {photos.map((file) => (
              <figure key={file.id} className="space-y-2">
                {file.deletedAt ? (
                  <p className={MUTED}>Photo deleted (retention).</p>
                ) : (
                  <Image
                    src={fileUrl(file.id)}
                    alt="Customer's photo"
                    width={320}
                    height={320}
                    unoptimized
                    className="h-auto w-full rounded border border-outline-variant"
                  />
                )}
                {file.replacedAt ? (
                  <Badge variant="outline">Replaced by the customer</Badge>
                ) : photoSwapped ? (
                  <Badge variant="seal">New photo</Badge>
                ) : null}
                <figcaption className={MUTED}>
                  Customer&apos;s photo, {file.width} x {file.height} px.{" "}
                  {!file.deletedAt && (
                    <a href={`${fileUrl(file.id)}?download=1`} className="underline underline-offset-4">
                      Download
                    </a>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
        {detail.references.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            {detail.references.map((reference) => {
              const file = reference.fileId
                ? detail.files.find((candidate) => candidate.id === reference.fileId)
                : null;
              return (
                <li key={reference.position} className="space-y-2">
                  {reference.kind === "CATALOG_DESIGN" ? (
                    reference.design ? (
                      <p className={BODY}>
                        Our design:{" "}
                        <Link
                          href={designPath(reference.design.slug)}
                          className="underline underline-offset-4 hover:text-secondary"
                        >
                          {reference.design.title}
                        </Link>
                      </p>
                    ) : (
                      <p className={MUTED}>One of our designs (no longer listed).</p>
                    )
                  ) : (
                    <>
                      {file && !file.deletedAt ? (
                        <Image
                          src={fileUrl(file.id)}
                          alt="Reference image uploaded by the customer"
                          width={320}
                          height={320}
                          unoptimized
                          className="h-auto w-full rounded border border-outline-variant"
                        />
                      ) : (
                        <p className={MUTED}>Reference image deleted (retention).</p>
                      )}
                      <Badge variant="secondary">Inspiration only</Badge>
                      <p className={MUTED}>
                        Uploaded by the customer. Use it for direction; do not copy it.
                      </p>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Edit</h2>
        {briefEditable ? (
          <form action={updateBriefAction} className="grid gap-4 md:grid-cols-2">
            <input type="hidden" name="requestId" value={detail.id} />
            <div>
              <label htmlFor="sizeChoice" className={ADMIN_LABEL}>
                Size
              </label>
              <select
                id="sizeChoice"
                name="sizeChoice"
                defaultValue={detail.catalogVariantId ?? "other"}
                className={ADMIN_FIELD}
              >
                {sizeOptions.map((option) => (
                  <option key={option.variantId} value={option.variantId}>
                    {option.label}
                  </option>
                ))}
                <option value="other">Other (enter below)</option>
              </select>
            </div>
            <div>
              <label htmlFor="sides" className={ADMIN_LABEL}>
                Sides
              </label>
              <select id="sides" name="sides" defaultValue={detail.sides} className={ADMIN_FIELD}>
                <option value="single">Single-sided</option>
                <option value="double">Double-sided</option>
              </select>
            </div>
            <div>
              <label htmlFor="otherWidth" className={ADMIN_LABEL}>
                Other size: width
              </label>
              <input
                id="otherWidth"
                name="otherWidth"
                inputMode="decimal"
                defaultValue={detail.customWidthMm ?? ""}
                className={ADMIN_FIELD}
              />
            </div>
            <div>
              <label htmlFor="otherHeight" className={ADMIN_LABEL}>
                Other size: height
              </label>
              <input
                id="otherHeight"
                name="otherHeight"
                inputMode="decimal"
                defaultValue={detail.customHeightMm ?? ""}
                className={ADMIN_FIELD}
              />
            </div>
            <div>
              <label htmlFor="otherUnit" className={ADMIN_LABEL}>
                Other size: unit
              </label>
              <select id="otherUnit" name="otherUnit" defaultValue="mm" className={ADMIN_FIELD}>
                <option value="mm">Millimetres</option>
                <option value="in">Inches</option>
              </select>
            </div>
            <div>
              <label htmlFor="names" className={ADMIN_LABEL}>
                Names
              </label>
              <input id="names" name="names" defaultValue={detail.names ?? ""} className={ADMIN_FIELD} />
            </div>
            <div>
              <label htmlFor="eventDate" className={ADMIN_LABEL}>
                Date on the piece
              </label>
              <input id="eventDate" name="eventDate" defaultValue={detail.eventDate ?? ""} className={ADMIN_FIELD} />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="verseText" className={ADMIN_LABEL}>
                Verse or wording
              </label>
              <textarea
                id="verseText"
                name="verseText"
                rows={4}
                defaultValue={detail.verseText ?? ""}
                className={TEXTAREA}
              />
            </div>
            <div className="md:col-span-2">
              <button type="submit" className={ADMIN_BUTTON}>
                Save brief
              </button>
            </div>
          </form>
        ) : personalized ? (
          <p className={MUTED}>
            A Personalized request follows its template: the size, sides and wording are fixed.
          </p>
        ) : (
          <p className={MUTED}>
            The brief can be edited until the design is sent. Reopen an approved request to
            change it.
          </p>
        )}
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>{personalized ? "Price" : "Quote"}</h2>
        {personalized && (
          <p className={MUTED}>
            The fixed price of the template in the chosen size, recorded when the request arrived.
            There is no quote step.
          </p>
        )}
        {detail.quotes.length === 0 && <p className={MUTED}>No quote yet.</p>}
        {[...detail.quotes]
          .sort((a, b) => b.version - a.version)
          .map((quote) => (
            <div key={quote.id} className="rounded border border-outline-variant p-4 space-y-2">
              <p className={BODY}>
                Version {quote.version}: {QUOTE_STATUS_LABEL[quote.status]}
                {quote.sentAt ? `, sent ${dateTime.format(quote.sentAt)}` : ""}
                {quote.acceptedAt ? `, accepted ${dateTime.format(quote.acceptedAt)}` : ""}
              </p>
              <ul className="space-y-1">
                {quote.lines.map((line, index) => (
                  <li key={index} className={`${MUTED} flex justify-between gap-4`}>
                    <span>{line.label}</span>
                    <span>{formatMinor(line.kind === "DISCOUNT" ? -line.amountMinor : line.amountMinor)}</span>
                  </li>
                ))}
              </ul>
              <p className={`${BODY} flex justify-between gap-4 font-semibold`}>
                <span>Total (before shipping and tax)</span>
                <span>{formatMinor(quote.totalMinor)}</span>
              </p>
            </div>
          ))}

        {quoteEditable && (
          <form action={saveQuoteAction} className="grid gap-4 md:grid-cols-2">
            <input type="hidden" name="requestId" value={detail.id} />
            {customerLocale === "vi" && (
              <p role="note" className="md:col-span-2 font-body-md text-body-md font-medium">
                {VIETNAMESE_CUSTOMER_NOTE}
              </p>
            )}
            <p className={`${MUTED} md:col-span-2`}>
              Amounts in dollars. A sent quote is never changed: saving after sending makes a
              new version.{" "}
              {detail.sides === "double"
                ? "The double-sided uplift is added from the catalog rule."
                : ""}
            </p>
            <div>
              <label htmlFor="base" className={ADMIN_LABEL}>
                Base price
              </label>
              <input
                id="base"
                name="base"
                inputMode="decimal"
                required
                defaultValue={baseDefault != null ? minorToDecimalInput(baseDefault) : ""}
                className={ADMIN_FIELD}
              />
            </div>
            <div>
              <label htmlFor="discount" className={ADMIN_LABEL}>
                Discount
              </label>
              <input
                id="discount"
                name="discount"
                inputMode="decimal"
                defaultValue={discount ? minorToDecimalInput(discount.amountMinor) : ""}
                className={ADMIN_FIELD}
              />
            </div>
            {Array.from({ length: QUOTE_EXTRA_ROWS }, (_, index) => {
              const row = index + 1;
              const extra = extras[index];
              return (
                <div key={row} className="grid gap-4 grid-cols-2 md:col-span-2">
                  <div>
                    <label htmlFor={`extraLabel${row}`} className={ADMIN_LABEL}>
                      Extra {row}: what it is
                    </label>
                    <input
                      id={`extraLabel${row}`}
                      name={`extraLabel${row}`}
                      defaultValue={extra?.label ?? ""}
                      className={ADMIN_FIELD}
                    />
                  </div>
                  <div>
                    <label htmlFor={`extraAmount${row}`} className={ADMIN_LABEL}>
                      Extra {row}: amount
                    </label>
                    <input
                      id={`extraAmount${row}`}
                      name={`extraAmount${row}`}
                      inputMode="decimal"
                      defaultValue={extra ? minorToDecimalInput(extra.amountMinor) : ""}
                      className={ADMIN_FIELD}
                    />
                  </div>
                </div>
              );
            })}
            <div className="md:col-span-2">
              <button type="submit" className={ADMIN_BUTTON}>
                Save quote
              </button>
            </div>
          </form>
        )}
        <div className="flex flex-wrap gap-3">
          {quotes.draft && quoteEditable && (
            <form action={sendQuoteAction}>
              <input type="hidden" name="requestId" value={detail.id} />
              <button type="submit" className={ADMIN_BUTTON}>
                Send quote version {quotes.draft.version}
              </button>
            </form>
          )}
          {quotes.pending && !personalized && (
            <form action={withdrawQuoteAction}>
              <input type="hidden" name="requestId" value={detail.id} />
              <button type="submit" className={ADMIN_TAB}>
                Withdraw the sent quote
              </button>
            </form>
          )}
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Design</h2>
        <p className={MUTED}>
          The customer sees each image as “Your design”, with a note that the piece is made with the same photo, wording and layout, and that it is a picture of the design, not a photograph of the finished piece.
          {detail.approvedAt ? ` Approved ${dateTime.format(detail.approvedAt)}.` : ""}
        </p>
        {proofs.unsent.length > 0 && (
          <div className="space-y-3">
            <h3 className={BODY}>Ready to send</h3>
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
              {proofs.unsent.map((proof) => (
                <div key={proof.id} className="space-y-2">
                  {proofFigure(proof)}
                  <form action={discardProofAction}>
                    <input type="hidden" name="requestId" value={detail.id} />
                    <input type="hidden" name="proofId" value={proof.id} />
                    <button type="submit" className={ADMIN_TAB}>
                      Remove
                    </button>
                  </form>
                </div>
              ))}
            </div>
            <form action={sendDesignAction}>
              <input type="hidden" name="requestId" value={detail.id} />
              <button type="submit" className={ADMIN_BUTTON}>
                Send design
              </button>
            </form>
          </div>
        )}
        {proofs.latestSent.length > 0 && (
          <div className="space-y-3">
            <h3 className={BODY}>Latest sent</h3>
            <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">{proofs.latestSent.map(proofFigure)}</div>
          </div>
        )}
        {proofs.earlier.length > 0 && (
          <details>
            <summary className={`${BODY} cursor-pointer`}>Earlier versions</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 md:grid-cols-3">{proofs.earlier.map(proofFigure)}</div>
          </details>
        )}
        {canUploadDesign ? (
          <form
            action={`/api/admin/custom-orders/${detail.id}/proofs`}
            method="post"
            encType="multipart/form-data"
            className="grid gap-4 md:grid-cols-3 items-end"
          >
            <div>
              <label htmlFor="proofFile" className={ADMIN_LABEL}>
                Design image (PNG, JPEG or WebP, up to {MAX_UPLOAD_FILE_LABEL})
              </label>
              <input
                id="proofFile"
                name="file"
                type="file"
                required
                accept="image/png,image/jpeg,image/webp"
                className={BODY}
              />
            </div>
            <div>
              <label htmlFor="proofSide" className={ADMIN_LABEL}>
                Side
              </label>
              <select id="proofSide" name="side" defaultValue="front" className={ADMIN_FIELD}>
                <option value="front">Front</option>
                {detail.sides === "double" && <option value="back">Back</option>}
              </select>
            </div>
            <button type="submit" className={ADMIN_BUTTON}>
              Upload design image
            </button>
          </form>
        ) : (
          <p className={MUTED}>Design images can be added while the request is in design.</p>
        )}
        {detail.changes.length > 0 && (
          <div className="space-y-2">
            <h3 className={BODY}>Changes the customer asked for</h3>
            <ul className="space-y-2">
              {[...detail.changes]
                .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
                .map((change) => (
                  <li key={change.id} className="rounded border border-outline-variant p-3">
                    <p className={MUTED}>
                      {dateTime.format(change.createdAt)}
                      {change.newPhotoId ? (change.free ? ": photo swap, free" : ": photo swap, beyond the free ones") : ""}
                    </p>
                    <p className={`${BODY} whitespace-pre-wrap break-words`}>{change.comment}</p>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Private notes</h2>
        <form action={saveNotesAction} className="space-y-3">
          <input type="hidden" name="requestId" value={detail.id} />
          <label htmlFor="internalNotes" className={ADMIN_LABEL}>
            Only admins see these
          </label>
          <textarea
            id="internalNotes"
            name="internalNotes"
            rows={4}
            maxLength={INTERNAL_NOTES_MAX}
            defaultValue={detail.internalNotes ?? ""}
            className={TEXTAREA}
          />
          <button type="submit" className={ADMIN_BUTTON}>
            Save notes
          </button>
        </form>
      </Card>

      <Card className="p-6 space-y-6">
        <h2 className={HEADING}>Status and link</h2>
        {!closed && (
          <form action={newLinkAction} className="space-y-2">
            <input type="hidden" name="requestId" value={detail.id} />
            <p className={MUTED}>
              If the customer lost the link, make a new one. The earlier link stops working.
            </p>
            <button type="submit" className={ADMIN_TAB}>
              Make a new private link
            </button>
          </form>
        )}
        {detail.status === "APPROVED" && (
          <form action={moveRequestAction} className="space-y-2">
            <input type="hidden" name="requestId" value={detail.id} />
            <input type="hidden" name="move" value="reopen" />
            <p className={MUTED}>Reopening clears the approval and puts the request back in design.</p>
            <button type="submit" className={ADMIN_TAB}>
              Reopen for more design work
            </button>
          </form>
        )}
        {beforePaid && (
          <form action={moveRequestAction} className="grid gap-4 md:grid-cols-2">
            <input type="hidden" name="requestId" value={detail.id} />
            <div>
              <label htmlFor="move" className={ADMIN_LABEL}>
                Close the request
              </label>
              <select id="move" name="move" defaultValue="cancel" className={ADMIN_FIELD}>
                {detail.status === "SUBMITTED" && <option value="decline">Decline (we cannot make it)</option>}
                <option value="cancel">Cancel</option>
              </select>
            </div>
            <div>
              <label htmlFor="reason" className={ADMIN_LABEL}>
                Reason (a declined customer sees it)
              </label>
              <input id="reason" name="reason" required maxLength={REASON_MAX} className={ADMIN_FIELD} />
            </div>
            <label className={`${BODY} flex items-center gap-2 md:col-span-2`}>
              <input type="checkbox" name="confirm" className="h-5 w-5" />
              Yes, close this request
            </label>
            <div className="md:col-span-2">
              <button type="submit" className={ADMIN_BUTTON}>
                Close request
              </button>
            </div>
          </form>
        )}
        {closed && (
          <form action={deleteRequestFilesAction} className="space-y-3">
            <input type="hidden" name="requestId" value={detail.id} />
            <p className={MUTED}>
              Deletes this request&apos;s stored photos, references and design images now. The
              quote, payments and activity log are kept. This cannot be undone.
            </p>
            <label className={`${BODY} flex items-center gap-2`}>
              <input type="checkbox" name="confirm" className="h-5 w-5" />
              Yes, delete this request&apos;s files
            </label>
            <button type="submit" className={ADMIN_BUTTON}>
              Delete this request&apos;s files now
            </button>
          </form>
        )}
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className={HEADING}>Activity</h2>
        {detail.events.length === 0 && <p className={MUTED}>Nothing yet.</p>}
        <ol className="space-y-2">
          {[...detail.events]
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .map((event, index) => (
              <li key={index} className={MUTED}>
                {dateTime.format(event.createdAt)}: {EVENT_ACTOR_LABEL[event.actor] ?? event.actor},{" "}
                {event.type.toLowerCase().replaceAll("_", " ")}
              </li>
            ))}
        </ol>
      </Card>
    </div>
  );
}
