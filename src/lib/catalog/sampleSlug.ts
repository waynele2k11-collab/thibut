/**
 * URL names for designs saved from the Admin Studio, made on the server from the title. Pure.
 *
 * The Studio has no URL-name field, so this never fails: Vietnamese letters lose their marks
 * (đ becomes d), anything outside a-z and 0-9 becomes a dash, and a title with nothing left
 * (Chinese characters only, an emoji) becomes "sample". A clash gets a short suffix.
 */
export const SAMPLE_SLUG_FALLBACK = "sample";
/** The base keeps room for "-" and a suffix inside the 80 characters a slug may have. */
export const SAMPLE_SLUG_BASE_MAX = 60;
export const SAMPLE_SLUG_SUFFIX_PATTERN = /^[a-z0-9]{4,12}$/;
/** How many different names are tried before a save is given up. */
export const SAMPLE_SLUG_ATTEMPTS = 6;

export function sampleSlugBase(title: string): string {
  const plain = (typeof title === "string" ? title : "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SAMPLE_SLUG_BASE_MAX)
    .replace(/-+$/g, "");
  return plain.length > 0 ? plain : SAMPLE_SLUG_FALLBACK;
}

/** `base-suffix`. A suffix that is not plain letters and digits is refused. */
export function sampleSlugWithSuffix(base: string, suffix: string): string {
  if (!SAMPLE_SLUG_SUFFIX_PATTERN.test(suffix)) throw new Error("Invalid slug suffix");
  return `${base}-${suffix}`;
}

/** The name for the nth try: the plain base first, then the base with a fresh suffix. */
export function sampleSlugCandidate(base: string, attempt: number, suffix: string): string {
  return attempt === 0 ? base : sampleSlugWithSuffix(base, suffix);
}
