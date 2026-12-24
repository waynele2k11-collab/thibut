import { consentTextVersion } from "@/lib/custom-orders/consent-text";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { Badge } from "@/components/ui/badge";
import { CatalogThumb } from "@/components/catalog/CatalogThumb";
import CustomRequestForm from "@/components/custom/CustomRequestForm";
import { occasionIndex, occasionsStamp } from "@/lib/catalog/categoryTree";
import { inLocale, loadCategoryTree } from "@/lib/catalog/categoryTreeLoader";
import { localizedDesignTitles } from "@/lib/catalog/designTitles";
import { getCatalogDesign } from "@/lib/catalog/keepsakeCatalog";
import { startingChoice } from "@/lib/custom-orders/request-start";
import { localizedSizeLabel } from "@/lib/catalog/sizeNames";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { customerText } from "@/lib/custom-orders/customer-words";
import {
  customOrderPaymentsOpen,
  customRequestStore,
  issueUploadSession,
  uploadFileDeps,
} from "@/lib/custom-orders/runtime";
import { depositsActive } from "@/lib/custom-orders/settings";
import { formatLimits } from "@/lib/custom-orders/size";
import { uploadsAvailable } from "@/lib/custom-orders/upload-file";
import { LIBRARY_VERSES } from "@/lib/custom-orders/verses";
import { submitCustomRequestAction } from "./actions";

const PATH = "/custom/request";

export async function generateMetadata(): Promise<Metadata> {
  const { requestLocale, t } = await getSectionDictionary("request");
  return {
    title: t.requestPage.metaTitle,
    description: t.requestPage.metaDescription,
    alternates: sectionAlternates("request", requestLocale, PATH),
    openGraph: sectionCard("request", requestLocale, PATH, t.requestPage.metaTitle, t.requestPage.metaDescription),
  };
}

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
  const active = depositsActive(settings, await customOrderPaymentsOpen());
  // Everything this page says is in the page's language while the "request" section is
  // released, and English while it is held back (src/i18n/release.ts).
  const { locale, t } = await getSectionDictionary("request");
  const text = customerText(locale);
  // Names only: the form still posts the same slugs and ids whatever the language.
  const shownTree = await inLocale(tree, locale);
  const preselectedDesign = settings.maxReferences > 0 ? (preselected[0] ?? null) : null;
  const referenceDesigns =
    preselectedDesign && !pickerDesigns.some((d) => d.id === preselectedDesign.id)
      ? [preselectedDesign, ...pickerDesigns]
      : pickerDesigns;
  const designTitles = await localizedDesignTitles(locale, referenceDesigns);
  // Opened from a design's page (?design=<slug>): the form starts on that design's own
  // collection and occasion, so a salon sign does not start as "Personal, Wedding". Only a
  // starting point: the customer can change both. A design that cannot be looked up, or
  // whose category is hidden, leaves the form's usual start.
  const chosenCatalogDesign = preselectedDesign
    ? await getCatalogDesign(preselectedDesign.slug, locale).catch(() => null)
    : null;
  const start = startingChoice(
    shownTree.divisions.map((division) => ({
      slug: division.slug,
      occasions: division.subcategories.map((sub) => sub.slug),
    })),
    chosenCatalogDesign?.division?.slug ?? null,
    chosenCatalogDesign?.category?.slug ?? null
  );

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-3xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24">
        <header className="text-center mb-10 md:mb-14">
          <Badge variant="seal" className="mb-6">
            {t.requestPage.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {t.requestPage.title}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">
            {t.requestPage.lead}
          </p>
          <p className="mt-4">
            <Link
              href="/custom"
              className="inline-flex items-center justify-center min-h-11 px-4 font-label-caps text-label-caps uppercase text-secondary hover:text-primary transition-colors motion-reduce:transition-none"
            >
              {t.requestPage.howLink}
            </Link>
          </p>
        </header>

        {preselectedDesign && (
          // Which design this request is about, said before the form (it is also ticked as a
          // reference further down, where a customer who came for it would not look first).
          <section
            data-chosen-design
            aria-label={t.requestPage.chosenDesignLabel}
            className="mb-8 flex items-center gap-4 rounded-lg border border-surface-variant bg-surface-container-low p-4"
          >
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded border border-surface-variant bg-surface-container">
              <CatalogThumb src={preselectedDesign.imageUrl} alt="" sizes="80px" />
            </div>
            <div>
              <p className="font-label-caps text-label-caps uppercase text-secondary">{t.requestPage.chosenDesignLabel}</p>
              <p className="font-headline-sm text-headline-sm text-primary mt-1">
                {designTitles.get(preselectedDesign.id) ?? preselectedDesign.title}
              </p>
              <p className="font-body-md text-body-md text-on-surface-variant mt-1">{t.requestPage.chosenDesignNote}</p>
            </div>
          </section>
        )}

        <CustomRequestForm
          action={submitCustomRequestAction}
          occasionsStamp={occasionsStamp(occasionIndex(tree))}
          divisions={shownTree.divisions.map((division) => ({
            slug: division.slug,
            name: division.name,
            occasions: division.subcategories.map((sub) => ({ slug: sub.slug, name: sub.name })),
          }))}
          sizes={sizes.map((size) => ({ ...size, label: localizedSizeLabel(size.label, locale) }))}
          limitsLabel={formatLimits(settings, t.requestForm.limitsTo)}
          verses={LIBRARY_VERSES.map((verse) => ({
            id: verse.id,
            occasion: t.verse.occasions[verse.id as keyof typeof t.verse.occasions] ?? verse.occasion,
            // The Vietnamese line leads in both languages; it is the line that goes on the piece.
            preview: verse.vi[0],
          }))}
          referenceDesigns={referenceDesigns.map((design) => ({
            slug: design.slug,
            title: designTitles.get(design.id) ?? design.title,
          }))}
          preselectedDesignSlug={preselectedDesign?.slug ?? null}
          startDivisionSlug={start.division}
          startOccasionSlug={start.occasion}
          maxReferences={settings.maxReferences}
          uploadsAvailable={uploadsAvailable(uploadFileDeps())}
          uploadSession={issueUploadSession("request")}
          // What this page shows and the customer ticks: sent back with the form.
          shownWording={{ locale, version: consentTextVersion(locale) }}
          // Chosen from what will really happen: deposits must be switched on AND payments set up.
          depositSentences={text.formPaymentSentences(active, settings.depositPercent)}
          noPaymentNote={text.FORM_NO_DEPOSIT_NOTE}
          termsEnding={text.formTermsEnding(active)}
        />
      </div>
    </main>
  );
}
