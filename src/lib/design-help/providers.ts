/**
 * The image services behind "Generate background" (docs/ORDER_AUTOMATION_PLAN.md, AU-3b), and
 * which one a run uses. Pure: keys are passed in as "usable or not", never as values.
 *
 * The rule: the admin always sees which service is used. "Automatic" prefers Google and uses
 * fal only when Google has no key; a service chosen by name is never swapped for the other,
 * and a run that fails on one is never retried on the other by itself.
 */

export const FAL_IMAGE_MODEL = "fal-ai/flux/schnell";
/** Google's "Nano Banana 2.1". The one place the model code is written. */
export const GOOGLE_IMAGE_MODEL = "gemini-nano-banana-2.1";

export const IMAGE_PROVIDERS = [
  { id: "google", label: "Google Nano Banana", model: GOOGLE_IMAGE_MODEL, keyName: "GEMINI_API_KEY" },
  { id: "fal", label: "fal Flux", model: FAL_IMAGE_MODEL, keyName: "FAL_KEY" },
] as const;

export type ImageProviderId = (typeof IMAGE_PROVIDERS)[number]["id"];
export const PROVIDER_SETTINGS = ["auto", "google", "fal"] as const;
export type ProviderSetting = (typeof PROVIDER_SETTINGS)[number];
export const DEFAULT_PROVIDER_SETTING: ProviderSetting = "auto";

export const PROVIDER_SETTING_LABELS: Record<ProviderSetting, string> = {
  auto: "Automatic (Google when its key is set, otherwise fal)",
  google: "Google Nano Banana",
  fal: "fal Flux",
};

/** Google's image sizes. The letter is upper case: the service refuses "2k". */
export const GOOGLE_IMAGE_SIZES = ["1K", "2K", "4K"] as const;
export type GoogleImageSize = (typeof GOOGLE_IMAGE_SIZES)[number];
export const DEFAULT_GOOGLE_IMAGE_SIZE: GoogleImageSize = "2K";
/**
 * 4K is in the code but not offered. Switch this on only after a real 2K run has been timed
 * and its file sizes seen (docs/ORDER_AUTOMATION_PLAN.md, "As built: AU-3b"): a 4K image may
 * not come back inside the run's time, and may be over the size one stored image may be.
 */
export const GOOGLE_4K_ENABLED: boolean = false;
/** The sizes the admin can choose and a run can use. */
export const GOOGLE_OFFERED_SIZES: readonly GoogleImageSize[] = GOOGLE_IMAGE_SIZES.filter((size) => size !== "4K" || GOOGLE_4K_ENABLED);
/** About how many pixels the long side is EXPECTED to have at each size (not read from anything on disk); the real size is read from each image. */
export const GOOGLE_LONG_SIDE_PX: Record<GoogleImageSize, number> = { "1K": 1024, "2K": 2048, "4K": 4096 };

/**
 * Listed on Google's pricing page on 4 Dec 2026, per image, paid tier, in ten-thousandths of
 * a US dollar (504 is $0.0504). To be checked there: prices change, and "thinking" is billed
 * on top. Whole numbers only; this is a note for the settings page, not money this site handles.
 */
export const GOOGLE_LISTED_PRICE_TEN_THOUSANDTHS: Record<GoogleImageSize, number> = { "1K": 336, "2K": 504, "4K": 1130 };

export function isProviderId(value: unknown): value is ImageProviderId {
  return value === "google" || value === "fal";
}

export function providerSettingOrDefault(value: unknown): ProviderSetting {
  return (PROVIDER_SETTINGS as readonly unknown[]).includes(value) ? (value as ProviderSetting) : DEFAULT_PROVIDER_SETTING;
}

/** A stored size, or 2K when none is stored, it is not a size, or it is not offered. */
export function googleImageSizeOrDefault(value: unknown): GoogleImageSize {
  return (GOOGLE_OFFERED_SIZES as readonly unknown[]).includes(value) ? (value as GoogleImageSize) : DEFAULT_GOOGLE_IMAGE_SIZE;
}

export function providerInfo(id: ImageProviderId) {
  return IMAGE_PROVIDERS.find((item) => item.id === id)!;
}

/** Which services have a key that could work. */
export interface ProviderKeys {
  google: boolean;
  fal: boolean;
}

export type ProviderChoice =
  | {
      ok: true;
      provider: ImageProviderId;
      label: string;
      model: string;
      /** How this service came to be used. */
      by: "automatic" | "setting" | "press";
      /** The other service, when it is set up too: offered for the admin's next press only. */
      other: ImageProviderId | null;
    }
  | { ok: false; reason: "none" | "not-set-up"; provider: ImageProviderId | null; message: string };

export const NO_PROVIDER_TEXT =
  "Image generation is not set up on this site: no image-service key is configured (GEMINI_API_KEY for Google, or FAL_KEY for fal). Backgrounds can still be uploaded by hand under Text and images.";

export function providerNotSetUpText(id: ImageProviderId): string {
  const info = providerInfo(id);
  return `Image generation is not set up for ${info.label}: its key (${info.keyName}) is not configured on this site. Add the key, or choose another provider in Custom Orders, Settings.`;
}

/**
 * The service one run uses. `press` is the admin's own choice for this press ("Try with fal");
 * it wins over the setting, and like the setting it is never swapped for the other service.
 */
export function resolveProvider(setting: ProviderSetting, keys: ProviderKeys, press: ImageProviderId | null = null): ProviderChoice {
  if (!keys.google && !keys.fal) return { ok: false, reason: "none", provider: null, message: NO_PROVIDER_TEXT };
  const wanted: ImageProviderId | null = press ?? (setting === "auto" ? null : setting);
  const provider: ImageProviderId = wanted ?? (keys.google ? "google" : "fal");
  if (!keys[provider]) return { ok: false, reason: "not-set-up", provider, message: providerNotSetUpText(provider) };
  const info = providerInfo(provider);
  const otherId: ImageProviderId = provider === "google" ? "fal" : "google";
  return {
    ok: true,
    provider,
    label: info.label,
    model: info.model,
    by: press ? "press" : setting === "auto" ? "automatic" : "setting",
    other: keys[otherId] ? otherId : null,
  };
}

/** The shapes Google's image models accept that suit a keepsake (the very long strips are left out). */
export const GOOGLE_ASPECTS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"] as const;
export type GoogleAspect = (typeof GOOGLE_ASPECTS)[number];

function ratioOf(aspect: GoogleAspect): number {
  const [w, h] = aspect.split(":").map(Number) as [number, number];
  return w / h;
}

/**
 * The accepted shape nearest the piece's (compared as proportions, so 2:3 is as far from 1:1
 * as 3:2 is). "Fill the film" then trims the little that does not fit.
 */
export function nearestGoogleAspect(pieceWmm: number, pieceHmm: number): GoogleAspect {
  const ratio = pieceWmm > 0 && pieceHmm > 0 ? pieceWmm / pieceHmm : 1;
  let best: GoogleAspect = "1:1";
  let bestGap = Number.POSITIVE_INFINITY;
  for (const aspect of GOOGLE_ASPECTS) {
    const gap = Math.abs(Math.log(ratio) - Math.log(ratioOf(aspect)));
    // On a tie the first listed wins; the list starts with the square.
    if (gap < bestGap - 1e-9) {
      best = aspect;
      bestGap = gap;
    }
  }
  return best;
}

/** "minimal" keeps the billed thinking as small as the service allows. */
export const GOOGLE_THINKING_LEVEL = "minimal";

export interface GoogleInteractionParams {
  model: string;
  input: string;
  store: false;
  response_format: { type: "image"; mime_type: "image/jpeg"; aspect_ratio: GoogleAspect; image_size: GoogleImageSize; delivery: "inline" };
  generation_config: { thinking_level: typeof GOOGLE_THINKING_LEVEL };
}

/**
 * Everything one call sends to Google besides the key: the prompt this server wrote, the shape,
 * the size, `store: false`, "answer with the image itself" and the thinking level. No picture,
 * no link, no reference image, no tool, no earlier conversation.
 *
 * `store: false` is what the SDK describes as "Whether to store the response and request for
 * later retrieval": the interaction cannot be fetched again by id. What Google keeps
 * otherwise, and for how long, is governed by its terms, not by this field.
 */
export function googleInteractionParams(prompt: string, aspect: GoogleAspect, size: GoogleImageSize): GoogleInteractionParams {
  return {
    model: GOOGLE_IMAGE_MODEL,
    input: prompt,
    store: false,
    response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: aspect, image_size: size, delivery: "inline" },
    generation_config: { thinking_level: GOOGLE_THINKING_LEVEL },
  };
}

function dollarsFromTenThousandths(value: number): string {
  const cents = Math.round(value / 100);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/** What a run of `images` at `size` comes to at the listed prices, as words for the settings page. */
export function googleListedCostText(size: GoogleImageSize, images: number): string {
  const each = GOOGLE_LISTED_PRICE_TEN_THOUSANDTHS[size];
  const one = `0.${String(each).padStart(4, "0").replace(/0+$/, "")}`;
  return `about $${dollarsFromTenThousandths(each * Math.max(0, Math.floor(images)))} for ${images} images at ${size} ($${one} each, as listed on Google's pricing page on 4 Dec 2026; check it there, and thinking is billed on top)`;
}

/** The most a day can come to at this size and daily limit, at the listed prices. */
export function googleListedDailyCostText(size: GoogleImageSize, imagesPerRun: number, dailyRuns: number): string {
  const total = GOOGLE_LISTED_PRICE_TEN_THOUSANDTHS[size] * Math.max(0, Math.floor(imagesPerRun)) * Math.max(0, Math.floor(dailyRuns));
  return `up to about $${dollarsFromTenThousandths(total)} a day at this size and limit, as listed by Google on 4 Dec 2026; check Google's pricing page (thinking is billed on top)`;
}

/**
 * How much of an image of one shape is left after "Fill the film" trims it to a piece of
 * another shape, from 0 to 1 (1 when the shapes are the same).
 */
export function keptShare(imageRatio: number, pieceRatio: number): number {
  if (!(imageRatio > 0 && pieceRatio > 0)) return 1;
  return Math.min(imageRatio / pieceRatio, pieceRatio / imageRatio);
}

export function googleAspectRatio(aspect: GoogleAspect): number {
  return ratioOf(aspect);
}

/** Said before the press when the trim would take more than a fifth of each image. */
export const TRIM_NOTE_BELOW = 0.8;
export function trimNote(share: number): string | null {
  if (!(share > 0) || share >= TRIM_NOTE_BELOW) return null;
  const lost = Math.round((1 - share) * 100);
  return `This piece's shape is far from any shape the image service makes: about ${lost}% of each image will be trimmed away to fill the film, and decoration near the edges may be lost.`;
}
