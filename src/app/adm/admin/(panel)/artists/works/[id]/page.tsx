import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminNotice, ADMIN_BUTTON } from "@/components/admin/AdminNotice";
import { adminPath } from "@/lib/admin-path";
import { loadArtistForAdmin } from "@/lib/artists/artistStore";
import { loadArtListsForAdmin } from "@/lib/artists/artListStore";
import {
  WORK_MEDIA_OPTIONS,
  WORK_MIGRATION_TEXT,
  WORK_VERSION_FIELD,
  canAdminReview,
  hasWorkArtwork,
  hasWorkProof,
  isWorkSubmissionId,
  isWorkSubmissionSchemaMissing,
  workSubmissionVersion,
} from "@/lib/artists/workSubmission";
import { prismaWorkSubmissionStore } from "@/lib/artists/workSubmissionStore";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG, isDivisionSlug } from "@/lib/catalog/divisions";
import prisma from "@/lib/prisma";
import { requireAdmin } from "@/utils/admin/auth";
import {
  approveWorkSubmissionFormAction,
  declineWorkSubmissionFormAction,
  requestWorkChangesFormAction,
} from "../actions";

export const metadata: Metadata = { title: "Review submitted work", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const CARD = "bg-surface-container-lowest border border-surface-variant rounded-lg p-6 space-y-4";
const INPUT = "w-full min-h-11 rounded border border-outline-variant bg-surface-container px-3 py-2 font-body-md text-body-md text-on-surface";
const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant mb-1";

export default async function AdminArtistWorkReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const { notice, error } = await searchParams;
  if (!isWorkSubmissionId(id)) notFound();

  let submission = null;
  let schemaMissing = false;
  try {
    submission = await prismaWorkSubmissionStore.loadById(id);
  } catch (err: unknown) {
    if (isWorkSubmissionSchemaMissing(err)) {
      schemaMissing = true;
    } else {
      throw err;
    }
  }
  if (schemaMissing) {
    return (
      <div className="space-y-4">
        <Link href={adminPath("/artists/works")} className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline">
          ← Submitted works
        </Link>
        <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
          {WORK_MIGRATION_TEXT}
        </p>
      </div>
    );
  }
  if (!submission) notFound();

  const [artist, events, listsRead, categories, products] = await Promise.all([
    loadArtistForAdmin(submission.creatorId).catch(() => null),
    prismaWorkSubmissionStore.listEvents(submission.id).catch(() => []),
    loadArtListsForAdmin(),
    prisma.category.findMany({
      where: { parentId: { not: null } },
      include: { parent: true },
      orderBy: [{ parent: { name: "asc" } }, { name: "asc" }],
    }),
    prisma.catalogProduct.findMany({
      where: {
        fulfillmentMode: "IN_HOUSE",
        status: "ACTIVE",
        slug: { not: CUSTOM_KEEPSAKE_PRODUCT_SLUG },
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    }),
  ]);

  const subcategories = categories.filter((c) => c.parent && isDivisionSlug(c.parent.slug));
  const reviewable = canAdminReview(submission.status);
  const reviewedToken = workSubmissionVersion(submission);

  return (
    <div className="space-y-6">
      <div>
        <Link href={adminPath("/artists/works")} className="inline-flex items-center min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline">
          ← Submitted works
        </Link>
        <h1 className="font-headline-md text-headline-md text-on-background mt-2">{submission.title}</h1>
        <p className="font-body-md text-body-md text-on-surface-variant mt-1">
          Status: <strong>{submission.status}</strong> · Revision {submission.revision}
          {artist && (
            <>
              {" · Artist: "}
              <Link href={adminPath(`/artists/${artist.id}`)} className="text-secondary underline">
                {artist.displayName}
              </Link>
              {artist.handMadeAgreedAt ? " (hand-made confirmed" : " (HAND-MADE CONFIRMATION MISSING"}
              {artist.visible ? ", profile public)" : ", PROFILE HIDDEN)"}
            </>
          )}
        </p>
        {artist && !artist.visible && (
          <p role="status" className="mt-3 rounded border border-secondary bg-surface-container px-4 py-3 font-body-md text-body-md text-on-surface">
            This artist’s public profile is currently hidden. If you publish this work immediately while their profile is hidden, the shop will show the work without an artist byline until you make the artist profile public.
          </p>
        )}
      </div>

      <AdminNotice notice={notice} error={error} />

      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">Private files (never sent to AI)</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
          <div className="space-y-2">
            <h3 className="font-label-caps text-label-caps uppercase text-on-surface-variant">
              Original artwork ({submission.artworkWidth ?? "?"} × {submission.artworkHeight ?? "?"} px)
            </h3>
            {hasWorkArtwork(submission) ? (
              <Image
                src={`/api/admin/artists/works/${submission.id}/file?kind=artwork&v=${submission.revision}`}
                alt="Submitted original artwork"
                width={submission.artworkWidth ?? 800}
                height={submission.artworkHeight ?? 800}
                unoptimized
                className="max-h-96 w-auto rounded border border-surface-variant bg-surface-container object-contain"
              />
            ) : (
              <p className="font-body-md text-body-md text-error">No artwork file uploaded.</p>
            )}
          </div>
          <div className="space-y-2">
            <h3 className="font-label-caps text-label-caps uppercase text-on-surface-variant">Hand-made proof picture</h3>
            {hasWorkProof(submission) ? (
              <Image
                src={`/api/admin/artists/works/${submission.id}/file?kind=proof&v=${submission.revision}`}
                alt="Hand-made proof picture"
                width={800}
                height={800}
                unoptimized
                className="max-h-96 w-auto rounded border border-surface-variant bg-surface-container object-contain"
              />
            ) : (
              <p className="font-body-md text-body-md text-error">No proof file uploaded.</p>
            )}
          </div>
        </div>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Declaration: {submission.declarationVersion ?? "not recorded"}
          {submission.declarationAcceptedAt ? ` (${submission.declarationAcceptedAt.toISOString().slice(0, 16).replace("T", " ")} UTC)` : ""}
          {" · Requested formats: "}
          {submission.requestedMediaCodes.length > 0 ? submission.requestedMediaCodes.join(", ") : "none specified"}
        </p>
        {submission.designId && (
          <p className="font-body-md text-body-md text-on-surface">
            Linked Catalog Design ID: <code>{submission.designId}</code>{" "}
            <Link href={adminPath("/catalog/buy-now")} className="text-secondary underline">
              Open Catalog → Buy Now
            </Link>
          </p>
        )}
      </section>

      {reviewable && (
        <>
          <form action={approveWorkSubmissionFormAction} className={CARD}>
            <input type="hidden" name="submissionId" value={submission.id} />
            <input type="hidden" name={WORK_VERSION_FIELD} value={reviewedToken} />
            <h2 className="font-headline-sm text-headline-sm text-on-background">Approve &amp; create Catalog Design</h2>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Approving copies the private artwork into CatalogImage (generating public DISPLAY/THUMBNAIL renditions while keeping the original private)
              and copies the proof into DesignProvenance. No existing Design is overwritten.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="approve-title" className={LABEL}>Title (English)</label>
                <input id="approve-title" name="title" type="text" required minLength={3} maxLength={140} defaultValue={submission.title} className={INPUT} />
              </div>
              <div>
                <label htmlFor="approve-title-vi" className={LABEL}>Title (Vietnamese)</label>
                <input id="approve-title-vi" name="titleVi" type="text" maxLength={140} defaultValue={submission.titleVi ?? ""} className={INPUT} />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="approve-desc" className={LABEL}>Description (English)</label>
                <textarea id="approve-desc" name="description" rows={3} maxLength={1000} defaultValue={submission.description ?? ""} className={INPUT} />
              </div>
              <div>
                <label htmlFor="approve-desc-vi" className={LABEL}>Description (Vietnamese)</label>
                <textarea id="approve-desc-vi" name="descriptionVi" rows={3} maxLength={1000} defaultValue={submission.descriptionVi ?? ""} className={INPUT} />
              </div>
            </div>

            {listsRead.ok && (
              <div className="space-y-3">
                <fieldset className="space-y-2">
                  <legend className={LABEL}>Styles (at least one)</legend>
                  <div className="flex flex-wrap gap-3">
                    {listsRead.styles.map((style) => (
                      <label key={style.id} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                        <input type="checkbox" name={`style_${style.id}`} defaultChecked={submission.styleIds.includes(style.id)} className="h-4 w-4" />
                        <span className="font-body-md text-body-md text-on-surface">{style.nameEn}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {listsRead.specialties.length > 0 && (
                  <fieldset className="space-y-2">
                    <legend className={LABEL}>Specialties</legend>
                    <div className="flex flex-wrap gap-3">
                      {listsRead.specialties.map((spec) => (
                        <label key={spec.id} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                          <input type="checkbox" name={`specialty_${spec.id}`} defaultChecked={submission.specialtyIds.includes(spec.id)} className="h-4 w-4" />
                          <span className="font-body-md text-body-md text-on-surface">{spec.nameEn}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
              </div>
            )}

            <fieldset className="space-y-2">
              <legend className={LABEL}>Requested media</legend>
              <div className="flex flex-wrap gap-3">
                {WORK_MEDIA_OPTIONS.map((option) => (
                  <label key={option.code} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                    <input type="checkbox" name={`media_${option.code}`} defaultChecked={submission.requestedMediaCodes.includes(option.code)} className="h-4 w-4" />
                    <span className="font-body-md text-body-md text-on-surface">{option.labelEn}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="approve-category" className={LABEL}>Storefront subcategory</label>
              <select id="approve-category" name="categoryId" required className={INPUT}>
                <option value="">Select subcategory…</option>
                {subcategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.parent?.name} → {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <fieldset className="space-y-2">
              <legend className={LABEL}>Active in-house products (choose at least one)</legend>
              <div className="flex flex-wrap gap-3">
                {products.map((product) => (
                  <label key={product.id} className="inline-flex items-center gap-2 min-h-11 px-3 rounded border border-outline-variant bg-surface-container cursor-pointer">
                    <input type="checkbox" name="productId" value={product.id} className="h-4 w-4" />
                    <span className="font-body-md text-body-md text-on-surface">{product.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="flex items-center gap-3 min-h-11 cursor-pointer">
              <input type="checkbox" name="publishNow" className="h-4 w-4" />
              <span className="font-body-md text-body-md text-on-surface">
                Publish to shop immediately (requires at least one size matching 150+ PPI; leave unticked to review sizes in Catalog first)
              </span>
            </label>

            <button type="submit" className={ADMIN_BUTTON}>
              Approve work
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
            <form action={requestWorkChangesFormAction} className={CARD}>
              <input type="hidden" name="submissionId" value={submission.id} />
              <input type="hidden" name={WORK_VERSION_FIELD} value={reviewedToken} />
              <h2 className="font-headline-sm text-headline-sm text-on-background">Request changes</h2>
              <div>
                <label htmlFor="changes-note" className={LABEL}>Note to artist (required, emailed)</label>
                <textarea id="changes-note" name="note" required minLength={3} maxLength={1000} rows={3} className={INPUT} />
              </div>
              <button type="submit" className="inline-flex items-center justify-center min-h-11 px-5 rounded border border-outline-variant bg-surface-container text-on-surface font-label-caps text-label-caps uppercase hover:bg-surface-container-high cursor-pointer">
                Request changes
              </button>
            </form>

            <form action={declineWorkSubmissionFormAction} className={CARD}>
              <input type="hidden" name="submissionId" value={submission.id} />
              <input type="hidden" name={WORK_VERSION_FIELD} value={reviewedToken} />
              <h2 className="font-headline-sm text-headline-sm text-on-background">Decline submission</h2>
              <div>
                <label htmlFor="decline-note" className={LABEL}>Note to artist (optional, emailed)</label>
                <textarea id="decline-note" name="note" maxLength={1000} rows={3} className={INPUT} />
              </div>
              <button type="submit" className="inline-flex items-center justify-center min-h-11 px-5 rounded border border-error text-error font-label-caps text-label-caps uppercase hover:bg-error-container cursor-pointer">
                Decline
              </button>
            </form>
          </div>
        </>
      )}

      <section className={CARD}>
        <h2 className="font-headline-sm text-headline-sm text-on-background">Audit timeline ({events.length})</h2>
        {events.length === 0 ? (
          <p className="font-body-md text-body-md text-on-surface-variant">No events recorded.</p>
        ) : (
          <ul className="divide-y divide-surface-variant">
            {events.map((ev) => (
              <li key={ev.id} className="py-2 font-body-md text-body-md text-on-surface">
                <strong>{ev.kind}</strong> ({ev.actorKind} · rev {ev.revision}) — {ev.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC
                {ev.note ? <p className="text-on-surface-variant whitespace-pre-line mt-1">{ev.note}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
