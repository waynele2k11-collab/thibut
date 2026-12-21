import type { Metadata } from "next";

/**
 * The artist studio (stage A2 of the artist area, docs/PHASE2_PLAN.md). Never listed by a
 * search engine, and not in the sitemap. This layout is NOT a security boundary: every
 * studio page calls requireArtist() itself before it reads anything.
 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return children;
}
