import "server-only";
/**
 * Who, if anyone, is signed in to the artist studio on this request, and the two checks
 * every studio page, action and route starts with (stage A2 of the artist area).
 *
 * This is the studio's OWN mechanism. It reads the studio's own cookie and the studio's own
 * tables, with the studio's own secret. It does not call, and is not called by, the admin
 * checks (src/utils/admin/auth.ts), the admin identity (src/lib/auth/admin-identity.ts) or
 * the customer seam (getSessionUser in src/lib/auth/session.ts, which answers "nobody"). So a
 * signed-in artist is an artist here and nobody anywhere else on the site.
 *
 * What a check hands back is the artist's CreatorProfile id, read from the session row. Every
 * studio action and route uses that id and never an id from a form or an address.
 */
import crypto from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale } from "@/i18n/server";
import { localePath } from "@/i18n/locale";
import { loadArtistForAdmin, type AdminArtist } from "./artistStore";
import {
  STUDIO_SIGN_IN_PATH,
  sentFromThisSite,
  studioSecret,
  studioSessionCookieClearing,
  studioSessionCookieName,
  studioSessionCookieOptions,
  type StudioLocale,
} from "./studio";
import { resolveStudioSession, type StudioAuthDeps, type StudioIdentity } from "./studioAuth";
import { prismaStudioStore } from "./studioStore";

/** The real ports of sign-in: the database, the studio's secret, the clock. */
export function studioAuthDeps(): StudioAuthDeps & { store: typeof prismaStudioStore } {
  return { store: prismaStudioStore, secret: studioSecret(), now: () => new Date(), newId: () => crypto.randomUUID() };
}

/** The studio cookie's value on this request, or null. */
export async function currentStudioToken(): Promise<string | null> {
  return (await cookies()).get(studioSessionCookieName())?.value ?? null;
}

export async function getArtistIdentity(): Promise<StudioIdentity> {
  return resolveStudioSession(studioAuthDeps(), await currentStudioToken());
}

/** Sets the studio cookie after a right code. Only an action or a route may call this. */
export async function setStudioSessionCookie(token: string): Promise<void> {
  (await cookies()).set(studioSessionCookieName(), token, studioSessionCookieOptions());
}

export async function clearStudioSessionCookie(): Promise<void> {
  const clearing = studioSessionCookieClearing();
  (await cookies()).set(clearing.name, clearing.value, clearing.options);
}

export interface SignedInArtist {
  /** The artist's CreatorProfile id, from the session row. */
  creatorId: string;
  sessionId: string;
  email: string;
  locale: StudioLocale;
}

export class ArtistAuthError extends Error {
  public readonly status: 401 | 404;

  constructor(status: 401 | 404, message: string) {
    super(message);
    this.name = "ArtistAuthError";
    this.status = status;
  }
}

function signedIn(identity: StudioIdentity): SignedInArtist | null {
  if (identity.status !== "signed-in") return null;
  return { creatorId: identity.creatorId, sessionId: identity.sessionId, email: identity.email, locale: identity.locale };
}

/**
 * Page and form-action guard: a signed-in artist, or a redirect to the studio's sign-in page
 * (kept under /vi for a Vietnamese address). A closed studio sends everyone there too, where
 * the page says the studio is not open.
 */
export async function requireArtist(): Promise<SignedInArtist> {
  const artist = signedIn(await getArtistIdentity());
  if (!artist) redirect(localePath(await getLocale(), STUDIO_SIGN_IN_PATH));
  return artist;
}

/** Route and non-redirecting action guard: throws ArtistAuthError instead of redirecting. */
export async function assertArtistApi(): Promise<SignedInArtist> {
  const identity = await getArtistIdentity();
  const artist = signedIn(identity);
  if (!artist) throw new ArtistAuthError(identity.status === "closed" ? 404 : 401, "Studio sign-in required");
  return artist;
}

export { sentFromThisSite };

/** True when this server action was sent by a page of this site. */
export async function actionSentFromThisSite(): Promise<boolean> {
  return sentFromThisSite(await headers());
}

/**
 * What the studio may show an artist about their own profile: everything the administrator's
 * form holds EXCEPT the shop's own notes (tax form on file, payout note), which never leave
 * admin. `creatorId` must come from requireArtist / assertArtistApi.
 */
export type StudioArtist = Omit<AdminArtist, "taxFormOnFile" | "payoutNote">;

export async function loadStudioArtist(creatorId: string): Promise<StudioArtist | null> {
  const artist = await loadArtistForAdmin(creatorId);
  if (!artist) return null;
  // Named one by one, so a field added to the admin's view never reaches the studio unnoticed.
  return {
    id: artist.id,
    slug: artist.slug,
    displayName: artist.displayName,
    displayNameVi: artist.displayNameVi,
    bio: artist.bio,
    bioVi: artist.bioVi,
    styleIds: artist.styleIds,
    specialtyIds: artist.specialtyIds,
    country: artist.country,
    city: artist.city,
    websiteUrl: artist.websiteUrl,
    links: artist.links,
    picturePath: artist.picturePath,
    visible: artist.visible,
    handMadeAgreedAt: artist.handMadeAgreedAt,
    handMadeAgreementVersion: artist.handMadeAgreementVersion,
  };
}
