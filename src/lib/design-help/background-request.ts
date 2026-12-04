/**
 * Background generator for the keepsake editor (docs/ORDER_AUTOMATION_PLAN.md, AU-3). Pure:
 * what the admin may send, and the prompt the server builds from it.
 *
 * The rule this file holds: the prompt is assembled from a fixed style, a short mood line the
 * admin typed, a few colours and the piece's shape. Nothing a customer wrote (wording, names,
 * notes) and no picture is ever part of it; a request carrying any other field is refused.
 */

import { isProviderId, type ImageProviderId } from "./providers";

export const BACKGROUND_STYLES = [
  { id: "soft-wash", label: "Soft colour wash", prompt: "a soft watercolour wash with gentle gradients" },
  { id: "floral", label: "Flowers and branches", prompt: "delicate flowers and branches around the edges" },
  { id: "lotus", label: "Lotus", prompt: "lotus flowers and leaves in a calm arrangement around the edges" },
  { id: "warm-light", label: "Warm light", prompt: "soft out-of-focus warm lights" },
  { id: "paper", label: "Paper texture", prompt: "fine handmade paper texture with subtle fibres" },
  { id: "plain", label: "Plain gradient", prompt: "a smooth plain gradient with no objects" },
] as const;

export type BackgroundStyleId = (typeof BACKGROUND_STYLES)[number]["id"];

export const MOOD_MAX_CHARS = 120;
export const PALETTE_MAX_COLOURS = 6;
export const PIECE_MIN_MM = 20;
export const PIECE_MAX_MM = 1000;
/** The whole JSON body of a generate request is far smaller than this. */
export const BACKGROUND_REQUEST_MAX_BYTES = 4096;
export const IMAGES_PER_RUN = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^#[0-9a-f]{6}$/i;
const ALLOWED_KEYS = ["mood", "style", "palette", "pieceWmm", "pieceHmm", "requestId", "provider"] as const;

export interface BackgroundRequest {
  mood: string;
  style: BackgroundStyleId;
  /** Lower-case hex colours, at most six. */
  palette: string[];
  pieceWmm: number;
  pieceHmm: number;
  requestId: string | null;
  /**
   * The image service the admin chose for this one press ("Try with fal"), or null for the
   * site's setting. One of two fixed names; never an address.
   */
  provider: ImageProviderId | null;
}

export type ParsedBackgroundRequest = { ok: true; value: BackgroundRequest } | { ok: false; message: string };

const refuse = (message: string): ParsedBackgroundRequest => ({ ok: false, message });

/** True for anything that looks like an address or an embedded file. */
export function looksLikeAddressOrFile(text: string): boolean {
  return /:\/\/|\bwww\.|\bdata:|\bblob:|\bbase64\b|\.(?:com|net|org|io|ai|vn)\b/i.test(text);
}

/**
 * The mood line as it may enter a prompt: letters (any language), short numbers, spaces and
 * plain punctuation only, one line, bounded. Email-shaped words and runs of four or more
 * digits are taken out. Null when it holds a web address or an embedded file. The server
 * cannot tell whose words these are; this only removes what is plainly not a mood.
 */
export function cleanMood(raw: string): string | null {
  if (looksLikeAddressOrFile(raw)) return null;
  const cleaned = raw
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g, " ")
    // Anything shaped like an email address or a handle goes whole.
    .replace(/\S*@\S*/g, " ")
    .replace(/[^\p{L}\p{N} ,.'-]/gu, " ")
    // Four or more digits, with or without separators: a year, a phone or an order number.
    .replace(/(?:\p{N}[ .,'-]?){4,}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, MOOD_MAX_CHARS).trim();
}

function pieceSide(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= PIECE_MIN_MM && value <= PIECE_MAX_MM
    ? value
    : null;
}

/**
 * Checks the body of a generate request. Only the seven named fields are accepted; any other
 * key (an image, a file, a link, a prompt of the caller's own, customer wording) refuses the
 * whole request, so nothing unexpected can be forwarded.
 */
export function parseBackgroundRequest(raw: unknown): ParsedBackgroundRequest {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return refuse("That request could not be read.");
  const body = raw as Record<string, unknown>;
  const extra = Object.keys(body).filter((key) => !(ALLOWED_KEYS as readonly string[]).includes(key));
  if (extra.length > 0) {
    return refuse("Only the mood, style, colours and piece size can be sent. Pictures and other fields are not accepted.");
  }
  if (typeof body.mood !== "string" || body.mood.length > MOOD_MAX_CHARS * 4) {
    return refuse(`Write the mood in at most ${MOOD_MAX_CHARS} characters.`);
  }
  const mood = cleanMood(body.mood);
  if (mood === null) return refuse("The mood line cannot hold a web address or a file.");
  const style = BACKGROUND_STYLES.find((item) => item.id === body.style);
  if (!style) return refuse("Choose one of the listed styles.");
  const paletteRaw = body.palette ?? [];
  if (!Array.isArray(paletteRaw) || paletteRaw.length > PALETTE_MAX_COLOURS) {
    return refuse(`Send at most ${PALETTE_MAX_COLOURS} colours.`);
  }
  const palette: string[] = [];
  for (const colour of paletteRaw) {
    if (typeof colour !== "string" || !HEX.test(colour)) return refuse("A colour was not a six-digit hex colour.");
    palette.push(colour.toLowerCase());
  }
  const pieceWmm = pieceSide(body.pieceWmm);
  const pieceHmm = pieceSide(body.pieceHmm);
  if (pieceWmm === null || pieceHmm === null) return refuse("The piece size could not be read.");
  const requestRaw = body.requestId ?? null;
  if (requestRaw !== null && (typeof requestRaw !== "string" || !UUID.test(requestRaw))) {
    return refuse("That request was not found.");
  }
  const providerRaw = body.provider ?? null;
  if (providerRaw !== null && !isProviderId(providerRaw)) return refuse("Choose one of the listed image services.");
  return {
    ok: true,
    value: {
      mood,
      style: style.id,
      palette: [...new Set(palette)],
      pieceWmm,
      pieceHmm,
      requestId: typeof requestRaw === "string" ? requestRaw.toLowerCase() : null,
      provider: providerRaw,
    },
  };
}

/** The body the editor's panel posts: these fields and nothing else. Never a file. */
export function backgroundRequestBody(fields: BackgroundRequest): string {
  return JSON.stringify({
    mood: fields.mood,
    style: fields.style,
    palette: fields.palette,
    pieceWmm: fields.pieceWmm,
    pieceHmm: fields.pieceHmm,
    requestId: fields.requestId,
    provider: fields.provider,
  });
}

function rgbOf(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

/** A plain colour name for a hex colour ("deep red", "pale gold"): image models read words, not hex. */
export function describeColour(hex: string): string {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const spread = max - min;
  const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * light - 1));
  if (saturation < 0.12) {
    if (light < 0.15) return "black";
    if (light > 0.9) return "white";
    return light < 0.4 ? "dark grey" : light > 0.7 ? "light grey" : "grey";
  }
  let hue = 0;
  if (max === r) hue = ((g - b) / spread) % 6;
  else if (max === g) hue = (b - r) / spread + 2;
  else hue = (r - g) / spread + 4;
  hue = (hue * 60 + 360) % 360;
  let name: string;
  if (hue < 15 || hue >= 335) name = light > 0.7 ? "pink" : "red";
  else if (hue < 40) name = light < 0.42 ? "brown" : "orange";
  else if (hue < 65) name = light < 0.35 ? "olive" : saturation > 0.35 && light < 0.72 ? "gold" : "yellow";
  else if (hue < 165) name = "green";
  else if (hue < 200) name = "teal";
  else if (hue < 250) name = "blue";
  else if (hue < 290) name = "purple";
  else name = "pink";
  const tone = light < 0.22 ? "very dark " : light < 0.4 ? "deep " : light > 0.85 ? "very pale " : light > 0.7 ? "pale " : "";
  return `${tone}${name}`;
}

/** The colours as words, without repeats, in the order given. */
export function paletteWords(palette: readonly string[]): string[] {
  return [...new Set(palette.filter((hex) => HEX.test(hex)).map(describeColour))];
}

export const NO_TEXT_RULE =
  "Strictly no text: do NOT render any letters, words, numbers, characters, calligraphy strokes, signatures, seals, logos or watermarks.";
export const NO_PEOPLE_RULE = "No people, no faces, no hands, no human or animal figures.";
/** Added for Google's model, which draws writing well and so needs telling twice. */
export const NO_LETTERING_RULE =
  "No lettering of any script (Latin, Vietnamese, Chinese, Japanese, Korean or any other), no calligraphy, no seals or stamps with characters, no borders, banners, scrolls or plaques with writing.";

/**
 * The prompt sent to the image service. Built only from a checked request: the fixed style
 * sentence, the admin's mood line, colour words and the fixed rules (one more for Google).
 */
export function buildBackgroundPrompt(
  fields: Pick<BackgroundRequest, "mood" | "style" | "palette">,
  provider: ImageProviderId = "fal"
): string {
  const style = BACKGROUND_STYLES.find((item) => item.id === fields.style) ?? BACKGROUND_STYLES[0];
  const colours = paletteWords(fields.palette);
  return [
    `A decorative background image for a keepsake: ${style.prompt}.`,
    fields.mood ? `Mood: ${fields.mood}.` : "",
    colours.length > 0 ? `Colours: ${colours.join(", ")}.` : "",
    "Keep the centre calm and uncluttered, so a portrait and lettering can be placed over it later.",
    NO_TEXT_RULE,
    provider === "google" ? NO_LETTERING_RULE : "",
    NO_PEOPLE_RULE,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface ImageSizeChoice {
  /** The largest custom size asked for first: long side 1536 px, both sides multiples of 32. */
  custom: { width: number; height: number };
  /** The service's own preset of the nearest shape, used if the custom size is refused. */
  preset: "square_hd" | "portrait_4_3" | "portrait_16_9" | "landscape_4_3" | "landscape_16_9";
}

export const CUSTOM_LONG_SIDE_PX = 1536;

/** The image shape to ask for, from the piece's shape. The film fill trims what does not fit. */
export function chooseImageSize(pieceWmm: number, pieceHmm: number): ImageSizeChoice {
  const ratio = Math.min(3, Math.max(1 / 3, pieceWmm / pieceHmm));
  const short = Math.max(512, Math.round((CUSTOM_LONG_SIDE_PX * Math.min(ratio, 1 / ratio)) / 32) * 32);
  const custom = ratio >= 1 ? { width: CUSTOM_LONG_SIDE_PX, height: short } : { width: short, height: CUSTOM_LONG_SIDE_PX };
  const preset =
    ratio >= 1.55 ? "landscape_16_9" : ratio >= 1.15 ? "landscape_4_3" : ratio > 0.87 ? "square_hd" : ratio > 0.65 ? "portrait_4_3" : "portrait_16_9";
  return { custom, preset };
}

/** The file extension for a picture of that type, so a name always matches what the file is. */
export function imageExtension(mimeType: string): "jpg" | "png" | "webp" {
  return mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
}

export const LOW_PPI = 150;

/**
 * Pixels per inch of a generated image once it fills the film (same rule as "Fill the film":
 * the whole width is kept when the image is taller than the film, else the whole height).
 */
export function backgroundPpi(imageW: number, imageH: number, filmWmm: number, filmHmm: number): number {
  if (!(imageW > 0 && imageH > 0 && filmWmm > 0 && filmHmm > 0)) return 0;
  const taller = imageH / imageW > filmHmm / filmWmm;
  // A hair is added so 1024 px over exactly 4 inches reads 256, not 255.
  return Math.floor((taller ? imageW / (filmWmm / 25.4) : imageH / (filmHmm / 25.4)) + 1e-6);
}

export function lowPpiNote(ppi: number): string | null {
  return ppi > 0 && ppi < LOW_PPI
    ? `At this piece size the image has about ${ppi} pixels per inch. Under ${LOW_PPI} it will look soft in print: use it as a concept, or on a smaller piece.`
    : null;
}
