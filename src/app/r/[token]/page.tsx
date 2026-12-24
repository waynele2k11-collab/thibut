import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { PhotoSwapForm } from "@/components/custom/PhotoSwapForm";
import { fill, getDictionary } from "@/i18n/dictionaries";
import { LOCALE_NAMES, otherLocale } from "@/i18n/locale";
import { isReleased } from "@/i18n/release";
import { getSectionDictionary } from "@/i18n/server";
import { localizedSizeLabel, sidesLabel } from "@/lib/catalog/sizeNames";
import { customerText } from "@/lib/custom-orders/customer-words";
import { privatePageLanguage } from "@/lib/custom-orders/request-locale";
import { loadRequestSiteLocale } from "@/lib/custom-orders/request-locale-store";
import { customOrderPaymentsOpen, issueSwapUploadSession, viewPassKey, workflowDeps } from "@/lib/custom-orders/runtime";
import { countPrivatePageView, issueViewPass } from "@/lib/custom-orders/view-pass";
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
import {
  acceptQuoteAction,
  approveDesignAction,
  cancelPendingChangeAction,
  payBalanceAction,
  payChangeDepositAction,
  payDepositAction,
  requestChangeAction,
} from "./actions";
import { swapPhotoAction } from "./swap-actions";
import { privatePageAddress, resultText } from "./result-codes";

/**
 * The customer's private page (docs/CUSTOM_ORDER_PLAN.md, section 7). The token in the
 * address is the only key. A wrong, expired or malformed token, and a connection that tries
 * too often, all get the same not-found page. Never indexed, never cached, and it sends no
 * referrer, so the address does not leak to other sites.
 *
 * Language (docs/LANGUAGE_VERSIONS_PLAN.md, Batch B). The page has ONE address; there is no
 * /vi form of it. It is shown in the language the request was sent in (stored with the
 * request), and `?lang=en` or `?lang=vi` shows it in the other language for that visit
 * without changing what is stored. The proxy cannot read the database, so the document's
 * language (the header, <html lang>) follows the `lang` value in the address: when a
 * Vietnamese request is opened with no `lang`, this page sends the browser once to the same
 * address with `?lang=vi`. While the "request" section is held back (src/i18n/release.ts)
 * none of this happens and the page is English, as before.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getSectionDictionary("request");
  return {
    title: t.privatePage.metaTitle,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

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
  searchParams: Promise<{
    done?: string | string[];
    problem?: string | string[];
    lang?: string | string[];
    v?: string | string[];
  }>;
}) {
  const { token } = await params;
  const { done, problem, lang, v: pass } = await searchParams;

  // Counted before the database is asked, so a wrong guess always costs. The one request
  // that is not counted against the connection is the second half of this page's own
  // language redirect, once (src/lib/custom-orders/view-pass.ts, review B-L4).
  const connection = getClientIpFromHeaders(await headers());
  const passKey = viewPassKey();
  const viewAt = new Date().getTime();
  const allowed = await countPrivatePageView(
    {
      token,
      connection,
      pass,
      key: passKey,
      now: viewAt,
      viewLimit: { bucket: "custom-request-link-view-ip", key: connection, limit: 120, windowMs: 60 * 60_000 },
    },
    async (limit) => {
      try {
        await enforceDistributedRateLimit(limit);
        return true;
      } catch (error: unknown) {
        if (error instanceof RateLimitError) return false;
        throw error;
      }
    }
  );
  if (!allowed) notFound();

  const payments = await customOrderPaymentsOpen();
  const deps = workflowDeps(payments);
  const detail = await resolveCustomerRequest(deps, token);
  if (!detail) notFound();

  // `drawn` is the language this document is drawn in (the proxy's mark, from `?lang=`);
  // `locale` is the same once the section is released, and English while it is held back.
  const { requestLocale: drawn, t: dictionary } = await getSectionDictionary("request");
  const released = isReleased("request");
  const { locale, move, keptLang } = await privatePageLanguage({
    released,
    drawn,
    lang,
    loadStored: () => loadRequestSiteLocale(detail.id),
  });
  // Only ever to this same address with `lang` added, and only when it had none: no loop.
  // The pass lets the request that follows count as the same view, once.
  if (move) {
    redirect(
      privatePageAddress(token, {
        lang: move,
        done,
        problem,
        pass: passKey ? issueViewPass(token, connection, passKey, viewAt) : null,
      })
    );
  }
  const t = dictionary.privatePage;
  const text = customerText(locale);
  const other = otherLocale(locale);

  // Held for review: one neutral sentence. Nothing about the request is shown and nothing
  // can be done through the link until it is released (review PT-H1).
  if (detail.heldAt) {
    return (
      <main lang={locale} className="min-h-screen bg-background text-on-background">
        <div className="max-w-2xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24 text-center">
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {text.HELD_LINK_TITLE}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">{text.HELD_LINK_MESSAGE}</p>
        </div>
      </main>
    );
  }
  const settings = await deps.store.getSettings();
  const model = customerPageModel(detail, settings, payments, text);
  const showDepositRule = depositsActive(settings, payments) && model.depositPercent !== null;

  // The address carries only a short code; the sentence is looked up here.
  const { doneText, problemText } = resultText(text, done, problem);
  // Audit W4A-M3: if browser returned from Stripe before the webhook committed, show a neutral
  // confirming notice instead of claiming payment was already received above an active Pay button.
  const doneCode = Array.isArray(done) ? done[0] : done;
  const awaitingWebhook =
    (doneCode === "deposit-paid" && detail.status === "AWAITING_DEPOSIT") ||
    (doneCode === "change-paid" && detail.status === "CHANGE_AWAITING_DEPOSIT") ||
    (doneCode === "balance-paid" && detail.status === "APPROVED");
  const bannerDoneText = awaitingWebhook ? text.DEPOSIT_CONFIRMING_TEXT : doneText;
  // A photo swap uploads ahead of its form. Its session is issued only here, only when a swap
  // can be sent, and is bound to this request and to the link this page was opened with.
  const swapSession = model.photoSwap?.canSend ? issueSwapUploadSession(detail.id, detail.linkTokenHash) : "";
  const sizeText =
    (detail.sizeLabel ? localizedSizeLabel(detail.sizeLabel, locale) : null) ??
    (detail.customWidthMm && detail.customHeightMm
      ? formatSizeMm({ widthMm: detail.customWidthMm, heightMm: detail.customHeightMm })
      : null);
  const proofUrl = (proofId: string) => `/r/${token}/files/${proofId}`;
  const sideWord = (side: string) => (side === "back" ? t.sideBack : side === "front" ? t.sideFront : side);
  const langField = keptLang ? <input type="hidden" name="lang" value={keptLang} /> : null;

  return (
    <main lang={locale} className="min-h-screen bg-background text-on-background">
      <div className="max-w-2xl mx-auto px-margin-mobile md:px-margin-desktop py-16 md:py-24 space-y-6">
        <header className="text-center">
          <Badge variant="seal" className="mb-6">
            {model.requestNumber}
          </Badge>
          <h1 className="font-display-lg-mobile text-display-lg-mobile md:font-display-lg md:text-display-lg text-primary mb-5">
            {t.title}
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant">{model.headline}</p>
        </header>

        {problemText ? (
          <p role="alert" className="rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md">
            {problemText}
          </p>
        ) : bannerDoneText ? (
          <p role="status" className="rounded border border-primary bg-surface-container-lowest px-4 py-3 font-body-md text-body-md">
            {bannerDoneText}
          </p>
        ) : null}

        <Card className="p-6 md:p-8 space-y-4">
          <h2 className={HEADING}>{t.summary}</h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">{t.designStatus}</dt>
              <dd className={BODY}>{model.designStatus ?? t.notStarted}</dd>
            </div>
            <div>
              <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">{t.orderStatus}</dt>
              <dd className={BODY}>{model.orderStatus ?? t.notOrdered}</dd>
            </div>
            {sizeText && (
              <div>
                <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">{t.size}</dt>
                <dd className={BODY}>{sizeText}</dd>
              </div>
            )}
            <div>
              <dt className="font-label-caps text-label-caps uppercase text-on-surface-variant mb-1">{t.sides}</dt>
              <dd className={BODY}>{sidesLabel(detail.sides, locale)}</dd>
            </div>
          </dl>
          {model.closeReason && <p className={`${BODY} whitespace-pre-wrap break-words`}>{model.closeReason}</p>}
        </Card>

        {model.quote && (
          <Card className="p-6 md:p-8 space-y-4">
            <h2 className={HEADING}>
              {model.personalized ? text.PERSONALIZED_PRICE_HEADING : model.quoteIsRevised ? t.revisedQuote : t.yourQuote}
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
              <span>{t.total}</span>
              <span>{formatMinor(model.quote.totalMinor)}</span>
            </p>
            <p className={MUTED}>{model.personalized ? text.PERSONALIZE_PRICE_NOTE : t.shippingTax}</p>
            {model.personalized && showDepositRule && model.depositPercent !== null && model.depositMinor !== null && (
              <div className="space-y-1">
                {text.personalizedDepositSentences(model.depositPercent, formatMinor(model.depositMinor)).map((sentence) => (
                  <p key={sentence} className={MUTED}>
                    {sentence}
                  </p>
                ))}
              </div>
            )}
            {!model.personalized && showDepositRule && model.depositPercent !== null && (
              <div className="space-y-1">
                {model.depositMinor !== null && (
                  <p className={BODY}>{fill(t.deposit, { amount: formatMinor(model.depositMinor) })}</p>
                )}
                {text.depositRuleSentences(model.depositPercent).map((sentence) => (
                  <p key={sentence} className={MUTED}>
                    {sentence}
                  </p>
                ))}
              </div>
            )}
            {model.noPaymentNow && <p className={BODY}>{text.NO_PAYMENT_NOW}</p>}
            {model.paidDepositsMinor > 0n && (
              <p className={BODY}>{text.depositsCreditedSentence(formatMinor(model.paidDepositsMinor))}</p>
            )}
            {model.balanceMinor !== null && (
              <p className={BODY}>{fill(t.balance, { amount: formatMinor(model.balanceMinor) })}</p>
            )}
            {model.orderNumber && (
              <p className={BODY}>{text.orderNumberSentence(model.orderNumber)}</p>
            )}
            {model.canPayBalance && model.balanceMinor !== null && (
              <form action={payBalanceAction}>
                <input type="hidden" name="token" value={token} />
                {langField}
                <button type="submit" className={PRIMARY_BUTTON}>
                  {text.payBalanceButtonLabel(formatMinor(model.balanceMinor))}
                </button>
              </form>
            )}
            {model.canAcceptQuote && (
              <form action={acceptQuoteAction}>
                <input type="hidden" name="token" value={token} />
                {langField}
                <button type="submit" className={PRIMARY_BUTTON}>
                  {model.personalized
                    ? text.PERSONALIZED_ACCEPT_BUTTON
                    : model.quoteIsRevised
                      ? t.acceptRevised
                      : t.accept}
                </button>
              </form>
            )}
            {model.canPayDeposit && model.depositMinor !== null && (
              <form action={payDepositAction}>
                <input type="hidden" name="token" value={token} />
                {langField}
                <button type="submit" className={PRIMARY_BUTTON}>
                  {model.personalized
                    ? text.personalizedPayDepositButtonLabel(formatMinor(model.depositMinor))
                    : text.payDepositButtonLabel(formatMinor(model.depositMinor))}
                </button>
              </form>
            )}
            {model.paymentPending && <p className={BODY}>{text.PAYMENT_PENDING_MESSAGE}</p>}
          </Card>
        )}

        {model.proofs.length > 0 && (
          <Card className="p-6 md:p-8 space-y-4">
            <h2 className={HEADING}>{model.personalized ? text.PERSONALIZED_PREVIEW_HEADING : t.yourDesign}</h2>
            <p className={MUTED}>{t.conceptNote}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {model.proofs.map((proof) => (
                <figure key={proof.id} className="space-y-2">
                  <Image
                    src={proofUrl(proof.id)}
                    alt={fill(t.proofAlt, { side: sideWord(proof.side), version: proof.version })}
                    width={480}
                    height={480}
                    unoptimized
                    referrerPolicy="no-referrer"
                    className="h-auto w-full rounded border border-outline-variant"
                  />
                  <figcaption className={MUTED}>
                    {fill(t.proofCaption, { side: sideWord(proof.side), version: proof.version })}
                    {" "}
                    <a
                      href={proofUrl(proof.id)}
                      target="_blank"
                      rel="noreferrer"
                      referrerPolicy="no-referrer"
                      className="underline"
                    >
                      {t.openFullSize}
                    </a>
                  </figcaption>
                </figure>
              ))}
            </div>
            {model.canApprove && (
              <form action={approveDesignAction} className="space-y-2">
                <input type="hidden" name="token" value={token} />
                <input type="hidden" name="proofFingerprint" value={model.proofFingerprint ?? ""} />
                {langField}
                <p className={MUTED}>
                  {model.personalized ? text.PERSONALIZED_APPROVE_NOTE : t.approveNote}
                </p>
                <button type="submit" className={PRIMARY_BUTTON}>
                  {model.personalized ? text.PERSONALIZED_APPROVE_BUTTON : t.approve}
                </button>
              </form>
            )}
            {model.photoSwap && (
              <div className="space-y-3 border-t border-outline-variant pt-4">
                <h3 className="font-label-caps text-label-caps uppercase text-on-surface-variant">{text.PHOTO_SWAP_BUTTON}</h3>
                <p className={BODY}>
                  {text.photoSwapRuleSentence({
                    freeSwaps: model.photoSwap.freeAllowed,
                    maxSwaps: model.photoSwap.maxSwaps,
                    charged: model.photoSwap.charged,
                    percent: model.photoSwap.percent,
                    amount: model.photoSwap.amountMinor !== null ? formatMinor(model.photoSwap.amountMinor) : "",
                  })}
                </p>
                <p className={BODY}>{text.photoSwapsLeftSentence(model.photoSwap.swapsLeft)}</p>
                {model.photoSwap.notChargedNow && <p className={BODY}>{text.PHOTO_SWAP_NOT_CHARGED_NOW}</p>}
                {model.photoSwap.paymentPending && <p className={BODY}>{text.PAYMENT_PENDING_MESSAGE}</p>}
                {model.photoSwap.canSend && swapSession && (
                  <PhotoSwapForm
                    action={swapPhotoAction}
                    token={token}
                    uploadSession={swapSession}
                    maxPhotos={PERSONALIZED_MAX_PHOTOS}
                    label={text.PHOTO_SWAP_PHOTO_LABEL}
                    help={`${text.PHOTO_SWAP_HELP} ${text.PERSONALIZE_PHOTO_HELP}`}
                    button={text.PHOTO_SWAP_SEND_BUTTON}
                    lang={keptLang}
                  />
                )}
              </div>
            )}
            {model.canRequestChange && (
              <form action={requestChangeAction} className="space-y-3">
                <input type="hidden" name="token" value={token} />
                {langField}
                <label htmlFor="comment" className="block font-label-caps text-label-caps uppercase text-on-surface-variant">
                  {t.requestChange}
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
                  {t.requestChange}
                </button>
              </form>
            )}
            {model.changeDeposit && model.depositPercent !== null && (
              <div className="space-y-3 border-t border-outline-variant pt-4">
                <p className={BODY}>
                  {text.changeDepositSentence(
                    model.depositPercent,
                    formatMinor(model.changeDeposit.amountMinor),
                    model.changeDeposit.credited
                  )}
                </p>
                {model.canPayChangeDeposit && (
                  <form action={payChangeDepositAction} className="space-y-3">
                    <input type="hidden" name="token" value={token} />
                    {langField}
                    <label
                      htmlFor="paid-change-comment"
                      className="block font-label-caps text-label-caps uppercase text-on-surface-variant"
                    >
                      {t.requestChange}
                    </label>
                    <textarea
                      id="paid-change-comment"
                      name="comment"
                      rows={4}
                      required
                      maxLength={CHANGE_COMMENT_MAX}
                      className="w-full rounded border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                    />
                    <button type="submit" className={QUIET_BUTTON}>
                      {text.payChangeDepositButtonLabel(formatMinor(model.changeDeposit.amountMinor))}
                    </button>
                  </form>
                )}
                {model.canResumeChangePayment && (
                  <form action={payChangeDepositAction}>
                    <input type="hidden" name="token" value={token} />
                    {langField}
                    <button type="submit" className={PRIMARY_BUTTON}>
                      {text.resumeChangePaymentButtonLabel(formatMinor(model.changeDeposit.amountMinor))}
                    </button>
                  </form>
                )}
                {model.paymentPending && <p className={BODY}>{text.PAYMENT_PENDING_MESSAGE}</p>}
              </div>
            )}
            {model.canCancelPendingChange && (
              <form action={cancelPendingChangeAction} className="pt-2">
                <input type="hidden" name="token" value={token} />
                {langField}
                <button type="submit" className={QUIET_BUTTON}>
                  {text.CANCEL_CHANGE_BUTTON}
                </button>
              </form>
            )}
          </Card>
        )}

        {model.earlierProofs.length > 0 && (
          <Card className="p-6 md:p-8">
            <details>
              <summary className={`${BODY} cursor-pointer`}>{t.earlier}</summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {model.earlierProofs.map((proof) => (
                  <figure key={proof.id} className="space-y-2">
                    <Image
                      src={proofUrl(proof.id)}
                      alt={fill(t.earlierAlt, { side: sideWord(proof.side), version: proof.version })}
                      width={480}
                      height={480}
                      unoptimized
                      referrerPolicy="no-referrer"
                      className="h-auto w-full rounded border border-outline-variant"
                    />
                    <figcaption className={MUTED}>
                      {fill(t.earlierCaption, { side: sideWord(proof.side), version: proof.version })}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </details>
          </Card>
        )}

        <p className={`${MUTED} text-center`}>{t.privateNote}</p>
        {released && (
          // The same private address in the other language. A plain link (a full page load):
          // the header and <html lang> are drawn once per load. It changes nothing stored.
          <p className="text-center">
            <a
              href={privatePageAddress(token, { lang: other })}
              lang={other}
              hrefLang={other}
              referrerPolicy="no-referrer"
              className="inline-flex items-center justify-center min-h-11 px-4 font-body-md text-body-md text-on-surface-variant underline underline-offset-4 hover:text-primary"
            >
              {getDictionary(other).language.switchLabel}
              <span className="sr-only"> ({LOCALE_NAMES[other]})</span>
            </a>
          </p>
        )}
      </div>
    </main>
  );
}
