import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PhotoSwapForm } from "@/components/custom/PhotoSwapForm";
import {
  HELD_LINK_MESSAGE,
  HELD_LINK_TITLE,
  NO_PAYMENT_NOW,
  PAYMENT_PENDING_MESSAGE,
  PERSONALIZED_ACCEPT_BUTTON,
  PERSONALIZED_APPROVE_BUTTON,
  PERSONALIZED_APPROVE_NOTE,
  PERSONALIZED_PREVIEW_HEADING,
  PERSONALIZED_PRICE_HEADING,
  PERSONALIZE_PHOTO_HELP,
  PERSONALIZE_PRICE_NOTE,
  PHOTO_SWAP_BUTTON,
  PHOTO_SWAP_HELP,
  PHOTO_SWAP_NOT_CHARGED_NOW,
  PHOTO_SWAP_PHOTO_LABEL,
  PHOTO_SWAP_SEND_BUTTON,
  changeDepositSentence,
  depositRuleSentences,
  personalizedDepositSentences,
  photoSwapRuleSentence,
  photoSwapsLeftSentence,
} from "@/lib/custom-orders/customer-text";
import { issueSwapUploadSession, paymentsConfigured, workflowDeps } from "@/lib/custom-orders/runtime";
import { PERSONALIZED_MAX_PHOTOS } from "@/lib/custom-orders/template-rules";
import { depositsActive } from "@/lib/custom-orders/settings";
import { formatSizeMm } from "@/lib/custom-orders/size";
import {
  CHANGE_COMMENT_MAX,
  customerPageModel,
  resolveCustomerRequest,
} from "@/lib/custom-orders/workflow";
import { formatMinor } from "@/lib/money";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";
import { acceptQuoteAction, approveDesignAction, requestChangeAction } from "./actions";
import { swapPhotoAction } from "./swap-actions";
import {
  CUSTOMER_DONE_TEXT,
  CUSTOMER_PROBLEM_TEXT,
  PERSONALIZED_DONE_TEXT,
  PERSONALIZED_PROBLEM_TEXT,
} from "./result-codes";

/**
 * The customer's private page (docs/CUSTOM_ORDER_PLAN.md, section 7). The token in the
 * address is the only key. A wrong, expired or malformed token, and a connection that tries
 * too often, all get the same not-found page. Never indexed, never cached, and it sends no
 * referrer, so the address does not leak to other sites.
 */
export const metadata: Metadata = {
  title: "Your request",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

const BODY = "font-body-md text-body-md text-on-surface";
const MUTED = "font-body-md text-body-md text-on-surface-variant";
const HEADING = "font-headline-sm text-headline-sm text-primary";
const PRIMARY_BUTTON =
  "inline-flex items-center justify-center min-h-12 bg-primary text-on-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const QUIET_BUTTON =
  "inline-flex items-center justify-center min-h-12 border border-outline text-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";

export default async function CustomerRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string; problem?: string }>;
}) {
  const { token } = await params;
  const { done, problem } = await searchParams;

  try {
    await enforceDistributedRateLimit({
      bucket: "custom-request-link-view-ip",
      key: getClientIpFromHeaders(await headers()),
      limit: 120,
      windowMs: 60 * 60_000,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) notFound();
    throw error;
  }

  const deps = workflowDeps();
  const detail = await resolveCustomerRequest(deps, token);
  if (!detail) notFound();
  // Held for review: one neutral sentence. Nothing about the request is shown and nothing
  // can be done through the link until it is released (review PT-H1).
  if (detail.heldAt) {
    return (
      <main className="min-h-screen bg-background text-on-background">
        <div className="max-w-2xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24 text-center">
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {HELD_LINK_TITLE}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">{HELD_LINK_MESSAGE}</p>
        </div>
      </main>
    );
  }
  const settings = await deps.store.getSettings();
  const payments = paymentsConfigured();
  const model = customerPageModel(detail, settings, payments);
  const showDepositRule = depositsActive(settings, payments) && model.depositPercent !== null;

  // The address carries only a short code; the sentence is looked up here.
  const doneText =
    done && done in CUSTOMER_DONE_TEXT
      ? CUSTOMER_DONE_TEXT[done as keyof typeof CUSTOMER_DONE_TEXT]
      : done && done in PERSONALIZED_DONE_TEXT
        ? PERSONALIZED_DONE_TEXT[done as keyof typeof PERSONALIZED_DONE_TEXT]
        : null;
  const problemText =
    problem && problem in CUSTOMER_PROBLEM_TEXT
      ? CUSTOMER_PROBLEM_TEXT[problem as keyof typeof CUSTOMER_PROBLEM_TEXT]
      : problem && problem in PERSONALIZED_PROBLEM_TEXT
        ? PERSONALIZED_PROBLEM_TEXT[problem as keyof typeof PERSONALIZED_PROBLEM_TEXT]
        : null;
  // A photo swap uploads ahead of its form. Its session is issued only here, only when a swap
  // can be sent, and is bound to this request and to the link this page was opened with.
  const swapSession = model.photoSwap?.canSend ? issueSwapUploadSession(detail.id, detail.linkTokenHash) : "";
  const sizeText =
    detail.sizeLabel ??
    (detail.customWidthMm && detail.customHeightMm
      ? formatSizeMm({ widthMm: detail.customWidthMm, heightMm: detail.customHeightMm })
      : null);
  const proofUrl = (proofId: string) => `/r/${token}/files/${proofId}`;

  return (
    <main className="min-h-screen bg-background text-on-background">
      <div className="max-w-2xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24 space-y-6">
        <header className="text-center">
          <Badge variant="seal" className="mb-6">
            {model.requestNumber}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            Your Request
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">{model.headline}</p>
        </header>

        {problemText ? (
          <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
            {problemText}
          </p>
        ) : doneText ? (
          <p role="status" className="rounded border border-primary bg-surface-container-lowest px-4 py-3 font-body-md text-body-md">
            {doneText}
          </p>
        ) : null}

        <Card className="p-6 md:p-8 space-y-4">
          <h2 className={HEADING}>Summary</h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">Design status</dt>
              <dd className={BODY}>{model.designStatus ?? "Not started"}</dd>
            </div>
            <div>
              <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">Order status</dt>
              <dd className={BODY}>{model.orderStatus ?? "Not ordered yet"}</dd>
            </div>
            {sizeText && (
              <div>
                <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">Size</dt>
                <dd className={BODY}>{sizeText}</dd>
              </div>
            )}
            <div>
              <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">Sides</dt>
              <dd className={BODY}>{detail.sides === "double" ? "Double-sided" : "Single-sided"}</dd>
            </div>
          </dl>
          {model.closeReason && <p className={`${BODY} whitespace-pre-wrap break-words`}>{model.closeReason}</p>}
        </Card>

        {model.quote && (
          <Card className="p-6 md:p-8 space-y-4">
            <h2 className={HEADING}>
              {model.personalized ? PERSONALIZED_PRICE_HEADING : model.quoteIsRevised ? "Revised quote" : "Your quote"}
            </h2>
            <ul className="space-y-2">
              {model.quote.lines.map((line, index) => (
                <li key={index} className={`${BODY} flex justify-between gap-4`}>
                  <span>{line.label}</span>
                  <span>{formatMinor(line.kind === "DISCOUNT" ? -line.amountMinor : line.amountMinor)}</span>
                </li>
              ))}
            </ul>
            <p className={`${BODY} flex justify-between gap-4 font-semibold border-t border-outline-variant pt-3`}>
              <span>Total</span>
              <span>{formatMinor(model.quote.totalMinor)}</span>
            </p>
            <p className={MUTED}>{model.personalized ? PERSONALIZE_PRICE_NOTE : "Shipping and tax are added when you order."}</p>
            {model.personalized && showDepositRule && model.depositPercent !== null && model.depositMinor !== null && (
              <div className="space-y-1">
                {personalizedDepositSentences(model.depositPercent, formatMinor(model.depositMinor)).map((sentence) => (
                  <p key={sentence} className={MUTED}>
                    {sentence}
                  </p>
                ))}
              </div>
            )}
            {!model.personalized && showDepositRule && model.depositPercent !== null && (
              <div className="space-y-1">
                {model.depositMinor !== null && (
                  <p className={BODY}>Deposit: {formatMinor(model.depositMinor)}</p>
                )}
                {depositRuleSentences(model.depositPercent).map((sentence) => (
                  <p key={sentence} className={MUTED}>
                    {sentence}
                  </p>
                ))}
              </div>
            )}
            {model.noPaymentNow && <p className={BODY}>{NO_PAYMENT_NOW}</p>}
            {model.balanceMinor !== null && (
              <p className={BODY}>Balance before shipping and tax: {formatMinor(model.balanceMinor)}</p>
            )}
            {model.canAcceptQuote && (
              <form action={acceptQuoteAction}>
                <input type="hidden" name="token" value={token} />
                <button type="submit" className={PRIMARY_BUTTON}>
                  {model.personalized
                    ? PERSONALIZED_ACCEPT_BUTTON
                    : model.quoteIsRevised
                      ? "Accept revised quote"
                      : "Accept quote"}
                </button>
              </form>
            )}
            {model.paymentPending && <p className={BODY}>{PAYMENT_PENDING_MESSAGE}</p>}
          </Card>
        )}

        {model.proofs.length > 0 && (
          <Card className="p-6 md:p-8 space-y-4">
            <h2 className={HEADING}>{model.personalized ? PERSONALIZED_PREVIEW_HEADING : "Your design"}</h2>
            <p className={MUTED}>
              Concept preview. It shows the layout and wording; it is not a photo of the
              finished piece, and the engraved result will look different on the material.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {model.proofs.map((proof) => (
                <figure key={proof.id} className="space-y-2">
                  <Image
                    src={proofUrl(proof.id)}
                    alt={`Concept preview, ${proof.side}, version ${proof.version}`}
                    width={480}
                    height={480}
                    unoptimized
                    referrerPolicy="no-referrer"
                    className="h-auto w-full rounded border border-outline-variant"
                  />
                  <figcaption className={MUTED}>
                    Concept preview: {proof.side}, version {proof.version}
                  </figcaption>
                </figure>
              ))}
            </div>
            {model.canApprove && (
              <form action={approveDesignAction} className="space-y-2">
                <input type="hidden" name="token" value={token} />
                <p className={MUTED}>
                  {model.personalized
                    ? PERSONALIZED_APPROVE_NOTE
                    : "Approving means the names, dates and wording are right. We make the piece from the approved design."}
                </p>
                <button type="submit" className={PRIMARY_BUTTON}>
                  {model.personalized ? PERSONALIZED_APPROVE_BUTTON : "Approve design"}
                </button>
              </form>
            )}
            {model.photoSwap && (
              <div className="space-y-3 border-t border-outline-variant pt-4">
                <h3 className="font-label-caps text-label-caps uppercase text-on-surface-variant">{PHOTO_SWAP_BUTTON}</h3>
                <p className={BODY}>
                  {photoSwapRuleSentence({
                    freeSwaps: model.photoSwap.freeAllowed,
                    maxSwaps: model.photoSwap.maxSwaps,
                    charged: model.photoSwap.charged,
                    percent: model.photoSwap.percent,
                    amount: model.photoSwap.amountMinor !== null ? formatMinor(model.photoSwap.amountMinor) : "",
                  })}
                </p>
                <p className={BODY}>{photoSwapsLeftSentence(model.photoSwap.swapsLeft)}</p>
                {model.photoSwap.notChargedNow && <p className={BODY}>{PHOTO_SWAP_NOT_CHARGED_NOW}</p>}
                {model.photoSwap.paymentPending && <p className={BODY}>{PAYMENT_PENDING_MESSAGE}</p>}
                {model.photoSwap.canSend && swapSession && (
                  <PhotoSwapForm
                    action={swapPhotoAction}
                    token={token}
                    uploadSession={swapSession}
                    maxPhotos={PERSONALIZED_MAX_PHOTOS}
                    label={PHOTO_SWAP_PHOTO_LABEL}
                    help={`${PHOTO_SWAP_HELP} ${PERSONALIZE_PHOTO_HELP}`}
                    button={PHOTO_SWAP_SEND_BUTTON}
                  />
                )}
              </div>
            )}
            {model.canRequestChange && (
              <form action={requestChangeAction} className="space-y-3">
                <input type="hidden" name="token" value={token} />
                <label htmlFor="comment" className="block font-label-caps text-label-caps uppercase text-on-surface-variant">
                  Request a change
                </label>
                <textarea
                  id="comment"
                  name="comment"
                  rows={4}
                  required
                  maxLength={CHANGE_COMMENT_MAX}
                  className="w-full rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                />
                <button type="submit" className={QUIET_BUTTON}>
                  Request a change
                </button>
              </form>
            )}
            {model.changeDeposit && model.depositPercent !== null && (
              <div className="space-y-1">
                <p className={BODY}>
                  {changeDepositSentence(
                    model.depositPercent,
                    formatMinor(model.changeDeposit.amountMinor),
                    model.changeDeposit.credited
                  )}
                </p>
                <p className={BODY}>{PAYMENT_PENDING_MESSAGE}</p>
              </div>
            )}
          </Card>
        )}

        {model.earlierProofs.length > 0 && (
          <Card className="p-6 md:p-8">
            <details>
              <summary className={`${BODY} cursor-pointer`}>Earlier concept previews</summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {model.earlierProofs.map((proof) => (
                  <figure key={proof.id} className="space-y-2">
                    <Image
                      src={proofUrl(proof.id)}
                      alt={`Earlier concept preview, ${proof.side}, version ${proof.version}`}
                      width={480}
                      height={480}
                      unoptimized
                      referrerPolicy="no-referrer"
                      className="h-auto w-full rounded border border-outline-variant"
                    />
                    <figcaption className={MUTED}>
                      Version {proof.version}, {proof.side}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </details>
          </Card>
        )}

        <p className={`${MUTED} text-center`}>
          This page is private to you. Please do not share or forward its address.
        </p>
      </div>
    </main>
  );
}
