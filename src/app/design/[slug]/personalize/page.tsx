import type { Metadata } from "next";
import Link from "@/i18n/Link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CatalogPicture } from "@/components/catalog/CatalogPicture";
import { Badge } from "@/components/ui/badge";
import PersonalizeForm from "@/components/custom/PersonalizeForm";
import {
  PERSONALIZE_CONSENT_PHOTO,
  PERSONALIZE_CONSENT_RIGHTS,
  PERSONALIZE_INTRO,
  PERSONALIZE_NO_TEXT_NOTE,
  PERSONALIZE_PHOTO_HELP,
  PERSONALIZE_PRICE_NOTE,
  personalizedFormPaymentSentences,
  personalizedTermsText,
} from "@/lib/custom-orders/customer-text";
import { depositAmountMinor } from "@/lib/custom-orders/deposit";
import {
  customRequestStore,
  issueUploadSession,
  paymentsConfigured,
  uploadFileDeps,
} from "@/lib/custom-orders/runtime";
import { depositsActive } from "@/lib/custom-orders/settings";
import { storefrontTemplateOffer } from "@/lib/custom-orders/template-offer";
import { PERSONALIZED_MAX_PHOTOS, personalizePath } from "@/lib/custom-orders/template-rules";
import { uploadsAvailable } from "@/lib/custom-orders/upload-file";
import { UPLOAD_UNAVAILABLE_MESSAGE } from "@/lib/custom-orders/upload-rules";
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
  if (!offer) return { title: "Not Found", robots: { index: false } };
  return {
    title: `Personalize ${offer.design.title}`,
    alternates: { canonical: personalizePath(offer.design.slug) },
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
  const active = depositsActive(settings, paymentsConfigured());
  const design = offer.design;

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-3xl mx-auto px-margin-mobile md:px-margin-desktop py-10 md:py-16">
        <Link
          href={`/design/${design.slug}`}
          className="inline-flex items-center gap-2 min-h-11 font-label-caps text-label-caps uppercase text-on-surface-variant hover:text-primary transition-colors motion-reduce:transition-none"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {design.title}
        </Link>
        <header className="text-center mt-4 mb-10">
          <Badge variant="seal" className="mb-6">
            With Your Photo
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            Personalize {design.title}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">{PERSONALIZE_INTRO}</p>
        </header>

        {design.imageUrl && (
          <div className="relative aspect-[3/2] rounded-lg overflow-hidden border border-surface-variant bg-surface-container mb-10">
            <CatalogPicture
              src={design.imageUrl}
              alt={design.title}
              sizes="(max-width: 768px) 100vw, 768px"
              className="object-contain"
            />
          </div>
        )}

        <PersonalizeForm
          action={submitPersonalizedAction.bind(null, design.slug)}
          sizes={offer.sizes.map((size) => ({
            variantId: size.variantId,
            label: size.label,
            priceLabel: formatMinor(size.priceMinor),
            // Chosen from what will really happen: deposits must be switched on AND payments set up.
            paymentSentences: personalizedFormPaymentSentences(
              active,
              settings.depositPercent,
              formatMinor(depositAmountMinor(size.priceMinor, settings.depositPercent))
            ),
          }))}
          maxPhotos={PERSONALIZED_MAX_PHOTOS}
          uploadsAvailable={uploadsAvailable(uploadFileDeps())}
          uploadSession={issueUploadSession()}
          customHref={`/custom/request?design=${encodeURIComponent(design.slug)}`}
          text={{
            noTextNote: PERSONALIZE_NO_TEXT_NOTE,
            photoHelp: PERSONALIZE_PHOTO_HELP,
            priceNote: PERSONALIZE_PRICE_NOTE,
            consentRights: PERSONALIZE_CONSENT_RIGHTS,
            consentPhoto: PERSONALIZE_CONSENT_PHOTO,
            terms: personalizedTermsText(active),
            uploadsUnavailable: `${UPLOAD_UNAVAILABLE_MESSAGE}.`,
          }}
        />
      </div>
    </main>
  );
}
