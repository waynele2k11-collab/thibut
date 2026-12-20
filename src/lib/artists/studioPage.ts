import "server-only";
/**
 * What every signed-in studio page starts with: the signed-in artist (or a redirect to the
 * sign-in page), the page's words, and the artist's own profile. A page that calls this has
 * called requireArtist(): nothing is read before that check.
 */
import { redirect } from "next/navigation";
import { getSectionDictionary } from "@/i18n/server";
import { localePath } from "@/i18n/locale";
import { STUDIO_SIGN_IN_PATH } from "./studio";
import { loadStudioArtist, requireArtist, type SignedInArtist, type StudioArtist } from "./studioSession";

export async function studioPage(): Promise<{
  artist: SignedInArtist;
  profile: StudioArtist;
  locale: "en" | "vi";
  requestLocale: "en" | "vi";
  t: Awaited<ReturnType<typeof getSectionDictionary>>["t"];
}> {
  const artist = await requireArtist();
  const { requestLocale, locale, t } = await getSectionDictionary("shopping");
  const profile = await loadStudioArtist(artist.creatorId).catch(() => null);
  // A session whose artist can no longer be read is treated as signed out.
  if (!profile) redirect(localePath(requestLocale, STUDIO_SIGN_IN_PATH));
  return { artist, profile, locale, requestLocale, t };
}

/** A date as the studio writes it, in UTC so the server and the reader agree on the day. */
export function studioDate(at: Date, locale: "en" | "vi"): string {
  return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", { dateStyle: "long", timeZone: "UTC" }).format(at);
}
