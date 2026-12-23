/**
 * Interim LIVE-mode checkout guard for artist-owned designs (Plan TB-MIGRATION-PLAN-2026-12,
 * self-review finding R2). Pure: no database, no framework.
 *
 * Catalog designs currently carry a LicenseOffer with `priceMinor = 0n`. Until Wave 6 adds a
 * real RoyaltyPolicyVersion (after the founder settles the commission split, holding period,
 * payout minimum and CPA withholding rules), paying for an artist-owned design in LIVE mode
 * would permanently freeze a $0 CreatorEarning (orderItemId is @unique and INV-005 forbids
 * recalculating).
 *
 * This guard refuses cart additions and checkout sessions for artist-owned designs whenever
 * online payments are in LIVE mode and no royalty rule exists yet. TEST mode stays open for
 * end-to-end verification, and the shop's own designs (PLATFORM_CREATOR_SLUG) are unaffected.
 */
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import type { PaymentsMode } from "./online-payments";

export const ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE =
  "This artist artwork is not open for online payment yet. Please request it instead.";

/**
 * True when a design belongs to an artist rather than the shop's own platform creator.
 * Fail-closed: an unknown or empty creator slug is treated as artist-owned in LIVE mode.
 */
export function isArtistOwnedCreatorSlug(creatorSlug: string | null | undefined): boolean {
  const slug = typeof creatorSlug === "string" ? creatorSlug.trim() : "";
  return slug !== PLATFORM_CREATOR_SLUG;
}

export interface ArtistLiveCheckoutCheck {
  paymentsMode: PaymentsMode;
  creatorSlug: string | null | undefined;
  licensePriceMinor: bigint;
  /** Wave 6 sets this true once a real RoyaltyPolicyVersion prices the artist's share. */
  hasRoyaltyPolicy?: boolean;
}

/**
 * Returns the refusal message when a line must be refused in LIVE mode, or null when allowed.
 */
export function artistLiveCheckoutRefusal(check: ArtistLiveCheckoutCheck): string | null {
  if (check.paymentsMode !== "LIVE") return null;
  if (!isArtistOwnedCreatorSlug(check.creatorSlug)) return null;
  if (check.hasRoyaltyPolicy === true) return null;
  if (check.licensePriceMinor > 0n) return null;
  return ARTIST_LIVE_CHECKOUT_BLOCKED_MESSAGE;
}
