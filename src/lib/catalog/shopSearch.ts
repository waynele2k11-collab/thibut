/**
 * Bilingual diacritic-insensitive search normalization for Thi Bút (Wave 2 / Step 2a-3).
 * Pure: no database, no framework, ZERO dynamic regular expressions (ReDoS-proof).
 *
 * Vietnamese queries work identically with or without tone/diacritic marks:
 *   "Phuc Loc Tho" <-> "Phúc Lộc Thọ"
 *   "thu phap"     <-> "Thư pháp"
 *   "dong ho"      <-> "Đông Hồ"
 */

export const MAX_SEARCH_QUERY_LENGTH = 80;
export const MAX_SEARCH_TOKENS = 8;

/**
 * Folds Vietnamese and Latin text into lowercase ASCII tokens separated by single spaces.
 * Handles Vietnamese đ/Đ explicitly before NFD mark stripping.
 */
export function foldVietnameseSearchText(input: string | null | undefined): string {
  if (typeof input !== "string" || input.length === 0) return "";
  return input
    .normalize("NFC")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Builds a normalized search string from multiple localized metadata fields. */
export function buildNormalizedSearchText(parts: ReadonlyArray<string | null | undefined>): string {
  const folded = parts
    .map((part) => foldVietnameseSearchText(part))
    .filter((part) => part.length > 0);
  return [...new Set(folded)].join(" ");
}

/** Cleans a user's search input safely (bounded length, no control chars). */
export function sanitiseSearchQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SEARCH_QUERY_LENGTH);
}

/** Splits a search query into at most MAX_SEARCH_TOKENS folded tokens. */
export function tokenizeSearchQuery(raw: unknown): string[] {
  const clean = sanitiseSearchQuery(raw);
  if (!clean) return [];
  const folded = foldVietnameseSearchText(clean);
  if (!folded) return [];
  return [...new Set(folded.split(" ").filter(Boolean))].slice(0, MAX_SEARCH_TOKENS);
}

/**
 * Linear substring token match (zero RegExp, impossible to ReDoS).
 * Every folded token in the query must appear in the folded haystack.
 */
export function matchesSearchQuery(normalizedHaystack: string, rawQuery: unknown): boolean {
  const tokens = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) return true;
  if (!normalizedHaystack) return false;
  return tokens.every((token) => normalizedHaystack.includes(token));
}
