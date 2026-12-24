import { designPath } from "@/lib/shop-paths";
import { consentTextVersion } from "@/lib/custom-orders/consent-text";
import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CatalogPicture } from "@/components/catalog/CatalogPicture";
import { Badge } from "@/components/ui/badge";
import PersonalizeForm from "@/components/custom/PersonalizeForm";
import { fill } from "@/i18n/dictionaries";
import { sectionAlternates, sectionCard } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { localizedDesignTitles } from "@/lib/catalog/designTitles";
import { localizedSizeLabel } from "@/lib/catalog/sizeNames";
import { customerText } from "@/lib/custom-orders/customer-words";
import { depositAmountMinor } from "@/lib/custom-orders/deposit";
import {
  customOrderPaymentsOpen,
  customRequestStore,
  issueUploadSession,
  uploadFileDeps,
} from "@/lib/custom-orders/runtime";
import { depositsActive } from "@/lib/custom-orders/settings";
import { storefrontTemplateOffer } from "@/lib/custom-orders/template-offer";
import { PERSONALIZED_MAX_PHOTOS, personalizePath } from "@/lib/custom-orders/template-rules";
import { uploadsAvailable } from "@/lib/custom-orders/upload-file";
import { formatMinor } from "@/lib/money";
import { submitPersonalizedAction } from "./actions";

interface Props {
  params: Promise<{ slug: string }>;
}

// The template, its sizes and their prices come from the database on every visit.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const offer = await storefrontTemplateOffer(slug);
  const { requestLocale, locale, t } = await getSectionDictionary("request");
  if (!offer) return { title: t.pageMeta.notFound, robots: { index: false } };
  const titles = await localizedDesignTitles(locale, [offer.design]);
  const title = fill(t.personalizePage.metaTitle, { title: titles.get(offer.design.id) ?? offer.design.title });
  const path = personalizePath(offer.design.slug);
  return {
    title,
    alternates: sectionAlternates("request", requestLocale, path),
    openGraph: sectionCard("request", requestLocale, path, title),
  };
}

/**
 * The Personalized form of one design (docs/CUSTOM_ORDER_PLAN.md, CO-11). Shown only while
 * the design is published and its template is switched on; anything else is the not-found
 * page, the same answer for an unknown design, a hidden one and a template that is off.
 */
export default async function PersonalizePage({ params }: Props) {
  const { slug } = await params;
  const offer = await storefrontTemplateOffer(slug);
  if (!offer) notFound();

  const settings = await customRequestStore.getSettings();
  const active = depositsActive(settings, await customOrderPaymentsOpen());
  const design = offer.design;
  // In the page's language while the "request" section is released (src/i18n/release.ts).
  // What is stored and posted (the slug, the size's id, the price) does not change.
  const { locale, t } = await getSectionDictionary("request");
  const text = customerText(locale);
  const designTitle = (await localizedDesignTitles(locale, [design])).get(design.id) ?? design.title;

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-3xl mx-auto px-margin-mobile md:px-margin-desktop py-10 md:py-16">
        <Link
          href={designPath(design.slug)}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {designTitle}
        </Link>
        <header className="text-center mt-4 mb-10">
          <Badge variant="seal" className="mb-6">
            {t.personalizePage.badge}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {fill(t.personalizePage.title, { title: designTitle })}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">{text.PERSONALIZE_INTRO}</p>
        </header>

        {design.imageUrl && (
          <div className="relative aspect-[3/2] rounded-lg overflow-hidden border border-surface-variant bg-surface-container mb-10">
            <CatalogPicture
              src={design.imageUrl}
              alt={designTitle}
              sizes="(max-width: 768px) 100vw, 768px"
              className="object-contain"
            />
          </div>
        )}

        <PersonalizeForm
          action={submitPersonalizedAction.bind(null, design.slug)}
          sizes={offer.sizes.map((size) => ({
            variantId: size.variantId,
            label: localizedSizeLabel(size.label, locale),
            priceLabel: formatMinor(size.priceMinor),
            // Chosen from what will really happen: deposits must be switched on AND payments set up.
            paymentSentences: text.personalizedFormPaymentSentences(
              active,
              settings.depositPercent,
              formatMinor(depositAmountMinor(size.priceMinor, settings.depositPercent))
            ),
          }))}
          maxPhotos={PERSONALIZED_MAX_PHOTOS}
          uploadsAvailable={uploadsAvailable(uploadFileDeps())}
          uploadSession={issueUploadSession("personalize")}
          // What this page shows and the customer ticks: sent back with the form.
          shownWording={{ locale, version: consentTextVersion(locale) }}
          customHref={`/custom/request?design=${encodeURIComponent(design.slug)}`}
          text={{
            noTextNote: text.PERSONALIZE_NO_TEXT_NOTE,
            photoHelp: text.PERSONALIZE_PHOTO_HELP,
            priceNote: text.PERSONALIZE_PRICE_NOTE,
            consentRights: text.PERSONALIZE_CONSENT_RIGHTS,
            consentPhoto: text.PERSONALIZE_CONSENT_PHOTO,
            terms: text.personalizedTermsText(active),
            uploadsUnavailable: t.personalizeForm.uploadsUnavailable,
          }}
        />
      </div>
    </main>
  );
}
