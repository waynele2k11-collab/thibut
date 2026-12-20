import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isValidArtListSlug } from "@/lib/artists/artLists";
import { ArtistsIndexView, artistsIndexMetadata } from "../../ArtistsIndex";

/**
 * The Artists page for one style: /artists/style/<word>, also under /vi (stage A1 of the
 * artist area, docs/PHASE2_PLAN.md). The word is the address word of a value the
 * administrator manages in Artists, Styles & specialties; an unknown or hidden one is "not
 * found".
 */
export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ word: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { word } = await params;
  if (!isValidArtListSlug(word)) notFound();
  return artistsIndexMetadata({ kind: "style", slug: word });
}

export default async function ArtistsStylePage({ params }: Props) {
  const { word } = await params;
  if (!isValidArtListSlug(word)) notFound();
  return <ArtistsIndexView filter={{ kind: "style", slug: word }} />;
}
