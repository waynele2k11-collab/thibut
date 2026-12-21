"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { actionLocale } from "@/i18n/actionLocale";
import { getDictionary } from "@/i18n/dictionaries";
import { localePath } from "@/i18n/locale";
import { sectionLocale } from "@/i18n/release";
import { submitProfileChange, withdrawProfileChange } from "@/lib/artists/profileChange";
import {
  SIGN_IN_REQUEST_FLOOR_MS,
  SIGN_IN_VERIFY_FLOOR_MS,
  STUDIO_ACCOUNT_PATH,
  STUDIO_PATH,
  STUDIO_PROFILE_PATH,
  STUDIO_SIGN_IN_PATH,
  normaliseStudioEmail,
} from "@/lib/artists/studio";
import { agreementSentences, agreementShown, agreementVersion } from "@/lib/artists/studioAgreement";
import { cleanUpSignInRows, requestSignInCode, verifySignInCode } from "@/lib/artists/studioAuth";
import { sendStudioCode, sendStudioLockNotice } from "@/lib/artists/studioEmails";
import {
  AGREEMENT_TICK_FIELD,
  AGREEMENT_VERSION_FIELD,
  textFields,
  type StudioAgreementState,
  type StudioProfileState,
  type StudioSignInState,
} from "@/lib/artists/studioForms";
import { profileChangeDeps } from "@/lib/artists/studioRuntime";
import {
  actionSentFromThisSite,
  clearStudioSessionCookie,
  currentStudioToken,
  getArtistIdentity,
  loadStudioArtist,
  requireArtist,
  setStudioSessionCookie,
  studioAuthDeps,
} from "@/lib/artists/studioSession";
import { recordAgreement } from "@/lib/artists/studioStore";
import { RateLimitError, enforceDistributedRateLimit, getClientIpFromHeaders } from "@/lib/security/rate-limit";

/**
 * The artist studio's actions (stage A2 of the artist area, docs/PHASE2_PLAN.md).
 *
 * Signing in (the first two) is public by nature: anyone may ask for a code and try one.
 * Asking answers the same for every address and takes the same time; trying answers "that
 * did not work" for every failure. Both are limited per network address here and counted in
 * the database by the use case. Neither logs an address or a code.
 *
 * Every other action starts with requireArtist(), which reads the studio's own cookie and
 * session and hands back the artist's id. That id, and never one from the form, says whose
 * data is touched. None of these actions can be called with the admin's session or reach
 * anything of the admin's.
 */

const TEN_MINUTES_MS = 10 * 60_000;

async function studioWords() {
  const siteLocale = await actionLocale();
  const locale = sectionLocale("shopping", siteLocale);
  return { siteLocale, locale, t: getDictionary(locale).studio };
}

/** Waits until `floorMs` have passed since `started`, so how long an answer took says nothing. */
async function waitUntilFloor(started: number, floorMs: number): Promise<void> {
  const wait = floorMs - (Date.now() - started);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}

function typedEmail(formData: FormData): string {
  const value = formData.get("email");
  return typeof value === "string" ? value.slice(0, 320) : "";
}

/** "Send me a code". The answer is the same whether or not the address has studio access. */
export async function requestStudioCodeAction(_previous: StudioSignInState, formData: FormData): Promise<StudioSignInState> {
  const started = Date.now();
  const { t } = await studioWords();
  const email = typedEmail(formData);
  const shown = normaliseStudioEmail(email) ?? "";
  const clientIp = getClientIpFromHeaders(await headers());
  try {
    await enforceDistributedRateLimit({ bucket: "studio-code-request-ip", key: clientIp, limit: 10, windowMs: TEN_MINUTES_MS });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return { step: "email", email: "", notice: null, error: t.tooMany };
    throw error;
  }
  if (!(await actionSentFromThisSite())) return { step: "email", email: "", notice: null, error: t.codeFailed };
  const result = await requestSignInCode(studioAuthDeps(), { email, clientIp });
  if (result.closed) return { step: "email", email: "", notice: null, error: t.closed };
  const delivery = result.deliver;
  if (delivery) {
    // Sent after the answer has gone out, so the time this action takes says nothing.
    after(async () => {
      await sendStudioCode(delivery);
    });
  }
  // Housekeeping after the answer, a bounded batch: old requests, tries, codes and sessions.
  after(async () => {
    await cleanUpSignInRows(studioAuthDeps());
  });
  const wait = SIGN_IN_REQUEST_FLOOR_MS - (Date.now() - started);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  return { step: "code", email: shown, notice: t.codeSent, error: null };
}

/**
 * "Sign in" with the code. One answer for every failure, and every answer (right, wrong,
 * unknown address, cap reached) takes at least the same time.
 */
export async function verifyStudioCodeAction(_previous: StudioSignInState, formData: FormData): Promise<StudioSignInState> {
  const started = Date.now();
  const { siteLocale, t } = await studioWords();
  const email = normaliseStudioEmail(typedEmail(formData)) ?? "";
  const failed: StudioSignInState = { step: "code", email, notice: null, error: t.codeFailed };
  const clientIp = getClientIpFromHeaders(await headers());
  try {
    await enforceDistributedRateLimit({ bucket: "studio-code-verify-ip", key: clientIp, limit: 20, windowMs: TEN_MINUTES_MS });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return { ...failed, error: t.tooMany };
    throw error;
  }
  if (!(await actionSentFromThisSite())) return failed;
  const code = formData.get("code");
  const result = await verifySignInCode(studioAuthDeps(), {
    email,
    code: typeof code === "string" ? code : "",
    clientIp,
    currentToken: await currentStudioToken(),
  });
  if (!result.ok && result.lock) {
    // Three codes were used up by wrong tries: the artist's sign-in is paused, and the
    // administrator is told once, after the answer has gone out. No address and no code.
    const paused = result.lock;
    after(async () => {
      const artist = await loadStudioArtist(paused.creatorId).catch(() => null);
      await sendStudioLockNotice({ artistName: artist?.displayName ?? null, until: paused.until });
    });
  }
  await waitUntilFloor(started, SIGN_IN_VERIFY_FLOOR_MS);
  if (!result.ok) return result.closed ? { step: "email", email: "", notice: null, error: t.closed } : failed;
  await setStudioSessionCookie(result.token);
  redirect(localePath(siteLocale, STUDIO_PATH));
}

/** "Sign out": ends this browser's studio session, if it has one. */
export async function signOutStudioAction(): Promise<void> {
  const { siteLocale } = await studioWords();
  const signIn = localePath(siteLocale, STUDIO_SIGN_IN_PATH);
  // Only a page of this site may sign anyone out (the same check as every other studio action).
  if (!(await actionSentFromThisSite())) redirect(signIn);
  const identity = await getArtistIdentity();
  if (identity.status === "signed-in") {
    const deps = studioAuthDeps();
    await deps.store.revokeSession(identity.sessionId, identity.creatorId, deps.now()).catch(() => undefined);
  }
  await clearStudioSessionCookie();
  redirect(signIn);
}

/** "Sign out everywhere": ends every studio session of the signed-in artist. */
export async function signOutEverywhereStudioAction(): Promise<void> {
  const artist = await requireArtist();
  const { siteLocale } = await studioWords();
  if (!(await actionSentFromThisSite())) redirect(localePath(siteLocale, STUDIO_ACCOUNT_PATH));
  const deps = studioAuthDeps();
  await deps.store.revokeAllSessions(artist.creatorId, deps.now());
  await clearStudioSessionCookie();
  redirect(localePath(siteLocale, STUDIO_SIGN_IN_PATH));
}

/** The profile form: stored as the artist's waiting change set. Nothing becomes public here. */
export async function submitProfileChangeAction(_previous: StudioProfileState, formData: FormData): Promise<StudioProfileState> {
  const artist = await requireArtist();
  const { t } = await studioWords();
  const fields = textFields(formData);
  if (!(await actionSentFromThisSite())) return { sent: false, error: t.errNotSaved, values: fields };
  const result = await submitProfileChange(profileChangeDeps(), artist.creatorId, fields, t);
  return result.ok ? { sent: true, error: null, values: null } : { sent: false, error: result.message, values: fields };
}

/** "Withdraw the waiting change": the artist's own, and only theirs. */
export async function withdrawProfileChangeAction(): Promise<void> {
  const artist = await requireArtist();
  const { siteLocale, t } = await studioWords();
  const here = localePath(siteLocale, STUDIO_PROFILE_PATH);
  if (!(await actionSentFromThisSite())) redirect(here);
  const result = await withdrawProfileChange(profileChangeDeps(), artist.creatorId, t);
  redirect(result.ok ? `${here}?done=withdrawn` : here);
}

/**
 * "I confirm and accept": records the agreement as it is shown right now, in the language
 * it was read in, for the signed-in artist and this session.
 */
export async function acceptAgreementAction(_previous: StudioAgreementState, formData: FormData): Promise<StudioAgreementState> {
  const artist = await requireArtist();
  const { siteLocale, locale, t } = await studioWords();
  if (!(await actionSentFromThisSite())) return { accepted: false, error: t.errNotSaved };
  if (formData.get(AGREEMENT_TICK_FIELD) !== "on") return { accepted: false, error: t.acceptNeedsTick };
  // Only the wording this server would show now, in this page's language, can be accepted.
  if (!agreementShown(formData.get(AGREEMENT_VERSION_FIELD), locale)) return { accepted: false, error: t.acceptOutOfDate };
  try {
    await recordAgreement({
      creatorId: artist.creatorId,
      version: agreementVersion(locale),
      locale,
      sentences: agreementSentences(locale),
      sessionId: artist.sessionId,
      at: new Date(),
    });
  } catch (error: unknown) {
    console.error("[Studio] agreement not recorded:", error instanceof Error ? error.name : "UnknownError");
    return { accepted: false, error: t.errNotSaved };
  }
  redirect(`${localePath(siteLocale, STUDIO_ACCOUNT_PATH)}?done=accepted`);
}
