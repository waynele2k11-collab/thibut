import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { Badge } from "@/components/ui/badge";
import CustomRequestForm from "@/components/custom/CustomRequestForm";
import { occasionIndex, occasionsStamp } from "@/lib/catalog/categoryTree";
import { loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { FORM_NO_DEPOSIT_NOTE, formPaymentSentences, formTermsEnding } from "@/lib/custom-orders/customer-text";
import {
  customRequestStore,
  issueUploadSession,
  paymentsConfigured,
  uploadFileDeps,
} from "@/lib/custom-orders/runtime";
import { depositsActive } from "@/lib/custom-orders/settings";
import { formatLimits } from "@/lib/custom-orders/size";
import { uploadsAvailable } from "@/lib/custom-orders/upload-file";
import { LIBRARY_VERSES } from "@/lib/custom-orders/verses";
import { submitCustomRequestAction } from "./actions";

export const metadata: Metadata = {
  title: "Start a Custom Order",
  description:
    "Tell us the size, the occasion, your wording and your photos. We reply with a quote, and nothing is made until you approve the design.",
  alternates: { canonical: "/custom/request" },
};

// Sizes, limits and reference designs come from the database on every visit.
export const dynamic = "force-dynamic";

const REFERENCE_PICKER_LIMIT = 24;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export default async function CustomRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ design?: string; ref?: string }>;
}) {
  const params = await searchParams;
  const wanted = params.ref ?? params.design ?? "";
  const wantedSlug = SLUG.test(wanted) && wanted.length <= 120 ? wanted : null;

  const [tree, settings, sizes, pickerDesigns, preselected] = await Promise.all([
    // Collections and occasions are the visible categories, as managed in admin.
    loadCategoryTree(),
    customRequestStore.getSettings(),
    customRequestStore.listCustomSizeOptions(),
    customRequestStore.listReferenceDesigns(REFERENCE_PICKER_LIMIT),
    // The reference in the address is only a slug: it is looked up here among public designs.
    wantedSlug ? customRequestStore.findPublicDesignsBySlugs([wantedSlug]) : Promise.resolve([]),
  ]);
  const active = depositsActive(settings, paymentsConfigured());
  const preselectedDesign = settings.maxReferences > 0 ? (preselected[0] ?? null) : null;
  const referenceDesigns =
    preselectedDesign && !pickerDesigns.some((d) => d.id === preselectedDesign.id)
      ? [preselectedDesign, ...pickerDesigns]
      : pickerDesigns;

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-3xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24">
        <header className="text-center mb-10 md:mb-14">
          <Badge variant="seal" className="mb-6">
            Made to Order
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            Start a Custom Order
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            Tell us what you have in mind. We reply with a quote, and nothing is made until
            you approve the design.
          </p>
          <p className="mt-4">
            <Link
              href="/custom"
              className="inline-flex items-center justify-center min-h-11 px-4 font-label-caps text-label-caps uppercase text-secondary hover:text-primary transition-colors motion-reduce:transition-none"
            >
              How a custom order works
            </Link>
          </p>
        </header>

        <CustomRequestForm
          action={submitCustomRequestAction}
          occasionsStamp={occasionsStamp(occasionIndex(tree))}
          divisions={tree.divisions.map((division) => ({
            slug: division.slug,
            name: division.name,
            occasions: division.subcategories.map((sub) => ({ slug: sub.slug, name: sub.name })),
          }))}
          sizes={sizes}
          limitsLabel={formatLimits(settings)}
          verses={LIBRARY_VERSES.map((verse) => ({
            id: verse.id,
            occasion: verse.occasion,
            preview: verse.vi[0],
          }))}
          referenceDesigns={referenceDesigns.map((design) => ({
            slug: design.slug,
            title: design.title,
          }))}
          preselectedDesignSlug={preselectedDesign?.slug ?? null}
          maxReferences={settings.maxReferences}
          uploadsAvailable={uploadsAvailable(uploadFileDeps())}
          uploadSession={issueUploadSession()}
          // Chosen from what will really happen: deposits must be switched on AND payments set up.
          depositSentences={formPaymentSentences(active, settings.depositPercent)}
          noPaymentNote={FORM_NO_DEPOSIT_NOTE}
          termsEnding={formTermsEnding(active)}
        />
      </div>
    </main>
  );
}
