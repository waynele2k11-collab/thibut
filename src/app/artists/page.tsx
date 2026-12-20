import type { Metadata } from "next";
import { ArtistsIndexView, artistsIndexMetadata } from "./ArtistsIndex";

/**
 * The artists Thi Bút shows (docs/PHASE2_PLAN.md): each with a picture or seal, name, styles
 * and specialties, where they are based and how many works a shopper can open, with a
 * filter by style and by specialty. Only artists switched to "shown" in admin are here; a
 * hidden artist is on no public page. With no artist to show yet the page says so and
 * invites artists to apply (the menu always offers this page: founder's decision,
 * 20 December 2026).
 */
export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return artistsIndexMetadata({ kind: "all" });
}

export default function ArtistsPage() {
  return <ArtistsIndexView filter={{ kind: "all" }} />;
}
