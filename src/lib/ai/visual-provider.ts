import "server-only";
import { z } from "zod";
import { deterministicUid, escapeXml } from "@/lib/security/xml";
import { PolicyGuard } from "@/lib/services/PolicyGuard";
import { imageKeyUsable } from "@/lib/design-help/config";
import { decodeImageDataUri, type DecodedImage } from "@/lib/design-help/image-data";
import { notReached, statusClass, type BackgroundSetOutcome } from "@/lib/design-help/outcome";
import { FAL_IMAGE_MODEL } from "@/lib/design-help/providers";

export const VISUAL_AI_TIMEOUT_MS = 15_000;
export const BACKGROUND_SET_MODEL = FAL_IMAGE_MODEL;
/** One returned image is never larger than this; a larger one is dropped. */
export const BACKGROUND_IMAGE_MAX_BYTES = 2_500_000;
/** The whole answer of the image service is never read past this. */
const BACKGROUND_SET_MAX_RESPONSE_BYTES = 12 * 1024 * 1024;

export interface BackgroundSetInput {
  /** Written by this server (design-help/background-request.ts). Never a customer's words. */
  prompt: string;
  size: { custom: { width: number; height: number }; preset: string };
  count: number;
  /** Milliseconds since 1970 by which the service must have answered. */
  deadlineAt: number;
  /** A second try is made only with at least this many milliseconds left. */
  retryNeedsMs: number;
}

export type BackgroundSetImage = DecodedImage;

const FalBackgroundSetSchema = z.object({
  images: z.array(z.object({ url: z.string().min(1), content_type: z.string().optional() })).min(1),
  has_nsfw_concepts: z.array(z.boolean()).optional(),
});

async function readJsonCapped(response: Response, maxBytes: number): Promise<unknown> {
  const declared = Number.parseInt(response.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("ResponseTooLarge");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("NoBody");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("ResponseTooLarge");
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export interface AtmosphericBackgroundInput {
  styleTheme: string;
  mood?: string;
  palette?: string;
  seed?: number;
}

export interface CreatorArtworkDerivativeInput {
  designId: string;
  creatorArtworkUrl: string;
  styleTheme: string;
  seed?: number;
}

export interface VisualSceneResult {
  imageUrl: string;
  seed: number;
  styleTheme: string;
  provider: "fal-ai" | "placeholder";
  nonTextualVerified: true;
}

const FalImagesResponseSchema = z.object({
  images: z
    .array(
      z.object({
        url: z.string().url(),
      })
    )
    .min(1),
});

const SCENE_THEMES: Readonly<
  Record<string, { bg: string; wash: string; accent: string; label: string }>
> = {
  Shodō: { bg: "#fbf9f4", wash: "#e4e2dd", accent: "#c8a96e", label: "Washi Paper" },
  Zen: { bg: "#f5f3ee", wash: "#dbdad5", accent: "#8ca0a0", label: "Zen Mist" },
  Seal: { bg: "#fbf9f4", wash: "#f0eee9", accent: "#b71032", label: "Imperial Silk" },
  Luxury: { bg: "#1b1c19", wash: "#30312e", accent: "#d4af37", label: "Gold Leaf Wash" },
  Classic: { bg: "#fbf9f4", wash: "#eae8e3", accent: "#76777b", label: "Rice Paper" },
  Ink: { bg: "#ffffff", wash: "#e5e2e3", accent: "#46474a", label: "Sumi Wash" },
  Minimal: { bg: "#fbf9f4", wash: "#f0eee9", accent: "#c7c6ca", label: "Pure Washi" },
};

function sanitizeDescriptor(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>"{}`\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return cleaned || fallback;
}

function buildNonTextualScenePrompt(params: {
  styleTheme: string;
  mood?: string;
  palette?: string;
}): string {
  const theme = sanitizeDescriptor(params.styleTheme, "Classic");
  const mood = sanitizeDescriptor(params.mood, "Calm");
  const palette = sanitizeDescriptor(params.palette, "Warm Ivory and Sumi Wash");

  return [
    `Pure non-textual editorial East Asian paper and atmospheric wash background.`,
    `Theme: ${theme}. Mood: ${mood}. Palette: ${palette}.`,
    `Subtle organic rice-paper fibers and soft ambient negative space at the center.`,
    `STRICT CONSTRAINT: Generate ONLY abstract paper grain, mist, or botanical silhouettes.`,
    `Do NOT render any letters, words, kanji, hanzi, hangul, calligraphy strokes, signatures, seals, or watermarks.`,
  ].join(" ");
}

/**
 * Generates an `escapeXml`-safe, purely decorative non-textual paper wash SVG fallback (T-400, T-411).
 */
export function buildNonTextualFallbackSvg(params: {
  styleTheme: string;
  seed: number;
}): VisualSceneResult {
  const themeKey = params.styleTheme in SCENE_THEMES ? params.styleTheme : "Classic";
  const palette = SCENE_THEMES[themeKey];
  const uid = deterministicUid(`${params.styleTheme}|${params.seed}`, "wash");
  const safeLabel = escapeXml(`${palette.label} (${params.styleTheme})`);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" width="800" height="1000" role="img" aria-label="${safeLabel}">
  <desc>${safeLabel}</desc>
  <defs>
    <radialGradient id="${uid}-grad" cx="50%" cy="45%" r="65%">
      <stop offset="0%" stop-color="${escapeXml(palette.bg)}" stop-opacity="1" />
      <stop offset="100%" stop-color="${escapeXml(palette.wash)}" stop-opacity="1" />
    </radialGradient>
  </defs>
  <rect width="800" height="1000" fill="url(#${uid}-grad)" />
  <circle cx="400" cy="480" r="260" fill="none" stroke="${escapeXml(palette.accent)}" stroke-width="1.5" opacity="0.22" />
</svg>`;

  return {
    imageUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    seed: params.seed,
    styleTheme: params.styleTheme,
    provider: "placeholder",
    nonTextualVerified: true,
  };
}

/**
 * VISUAL AI PROVIDER (T-400, T-409, T-410, T-411, TB-CALLI-002, TB-CALLI-007).
 *
 * Strictly restricted to:
 *   1. Non-textual background textures / atmospheric scenes.
 *   2. Creator-policy-checked (`allowAIRestyle` + `allowDerivative`) non-textual artwork derivatives.
 *
 * Linguistic character rendering via raster image models (`gpt-image-2`, Gemini image, Flux text)
 * is permanently prohibited per SYSTEM_ARCHITECTURE §5.2 and TB-CALLI-002.
 */
export class VisualAIProvider {
  public async generateAtmosphericBackground(
    input: AtmosphericBackgroundInput
  ): Promise<VisualSceneResult> {
    const seed = input.seed ?? 1000;

    if (process.env.FAL_KEY) {
      try {
        const prompt = buildNonTextualScenePrompt({
          styleTheme: input.styleTheme,
          mood: input.mood,
          palette: input.palette,
        });

        const response = await fetch("https://fal.run/fal-ai/flux/schnell", {
          method: "POST",
          headers: {
            Authorization: `Key ${process.env.FAL_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            prompt,
            image_size: "portrait_4_3",
            num_images: 1,
            seed,
            enable_safety_checker: true,
          }),
          signal: AbortSignal.timeout(VISUAL_AI_TIMEOUT_MS),
        });

        if (!response.ok) {
          throw new Error(`FAL HTTP ${response.status}`);
        }

        const parsed = FalImagesResponseSchema.parse(await response.json());
        return {
          imageUrl: parsed.images[0].url,
          seed,
          styleTheme: input.styleTheme,
          provider: "fal-ai",
          nonTextualVerified: true,
        };
      } catch (err: unknown) {
        console.warn(
          "[VisualAI] Atmospheric background fallback:",
          err instanceof Error ? err.name : "UnknownError"
        );
      }
    }

    return buildNonTextualFallbackSvg({
      styleTheme: input.styleTheme,
      seed,
    });
  }

  /**
   * A set of text-free backgrounds for the admin's keepsake editor (docs/ORDER_AUTOMATION_PLAN.md,
   * AU-3). Sends the prompt and the image size, and nothing else: no picture, no link.
   *
   * `sync_mode` asks the service to answer with the images themselves (data URIs) and not to
   * keep the output in its request history. An address in the answer is never fetched, stored
   * or handed to a browser: an image that comes as a link is counted as a link and left out.
   *
   * The answer says whether the service accepted the call (`reached`), because an accepted
   * call has probably been charged for whatever we can use of it. Everything is done by
   * `deadlineAt`; a second try with the service's own preset size is made only for a
   * refused size and only when `retryNeedsMs` of the time is left. Never throws.
   */
  public async generateTextFreeBackgroundSet(input: BackgroundSetInput): Promise<BackgroundSetOutcome> {
    const key = process.env.FAL_KEY?.trim();
    if (!imageKeyUsable(key)) return notReached("no-key");
    const count = Math.max(1, Math.min(4, Math.floor(input.count)));
    const remaining = () => input.deadlineAt - Date.now();
    const timedOut = (err: unknown) => err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    const counted = (problem: "deadline" | "unexpected" | "answer-too-large"): BackgroundSetOutcome => ({
      reached: true,
      model: BACKGROUND_SET_MODEL,
      images: [],
      flagged: 0,
      tooLarge: 0,
      links: 0,
      unreadable: 0,
      problem,
    });
    const call = (imageSize: unknown) =>
      fetch(`https://fal.run/${BACKGROUND_SET_MODEL}`, {
        method: "POST",
        headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: input.prompt,
          image_size: imageSize,
          num_images: count,
          output_format: "jpeg",
          enable_safety_checker: true,
          sync_mode: true,
        }),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(Math.max(1, remaining())),
      });
    const release = (response: Response) => response.body?.cancel().catch(() => undefined);

    if (remaining() <= 0) return notReached("network");
    let response: Response;
    try {
      // The largest size for the piece's shape first.
      response = await call(input.size.custom);
      if ((response.status === 400 || response.status === 422) && remaining() >= input.retryNeedsMs) {
        // Refused, most likely for the size: once more with the service's own preset.
        console.warn("[VisualAI] Background set: first size refused,", statusClass(response.status));
        await release(response);
        response = await call(input.size.preset);
      }
    } catch (err: unknown) {
      // Cut off by the time limit, the service may already be working (and charging): counted.
      // Any other failure means the call never got there.
      console.warn("[VisualAI] Background set: no answer,", timedOut(err) ? "time limit" : "network");
      return timedOut(err) ? counted("deadline") : notReached("network");
    }
    if (!response.ok) {
      console.warn("[VisualAI] Background set: refused,", statusClass(response.status));
      await release(response);
      return notReached("refused", statusClass(response.status));
    }

    let parsed: z.infer<typeof FalBackgroundSetSchema>;
    try {
      parsed = FalBackgroundSetSchema.parse(await readJsonCapped(response, BACKGROUND_SET_MAX_RESPONSE_BYTES));
    } catch (err: unknown) {
      await release(response);
      const problem = timedOut(err)
        ? "deadline"
        : err instanceof Error && err.message === "ResponseTooLarge"
          ? "answer-too-large"
          : "unexpected";
      console.warn("[VisualAI] Background set: answer not usable,", problem);
      return counted(problem);
    }
    const outcome = { ...counted("unexpected"), problem: null } as Extract<BackgroundSetOutcome, { reached: true }>;
    parsed.images.forEach((image, index) => {
      // A flagged image comes back blacked out: it is not shown.
      if (parsed.has_nsfw_concepts?.[index]) outcome.flagged += 1;
      else if (/^https?:/i.test(image.url)) outcome.links += 1;
      else {
        const decoded = decodeImageDataUri(image.url, BACKGROUND_IMAGE_MAX_BYTES);
        if (decoded) outcome.images.push(decoded);
        else if (image.url.length > Math.ceil(BACKGROUND_IMAGE_MAX_BYTES / 3) * 4) outcome.tooLarge += 1;
        else outcome.unreadable += 1;
      }
    });
    return outcome;
  }

  /**
   * Restyles creator artwork via Flux Kontext ONLY after `PolicyGuard` verifies
   * `allowAIRestyle` and `allowDerivative` on `designId` (INV-012, T-409).
   * Never draws or modifies linguistic characters (TB-CALLI-002).
   */
  public async generateCreatorArtworkDerivative(
    input: CreatorArtworkDerivativeInput
  ): Promise<VisualSceneResult> {
    // Mandatory creator permission enforcement (INV-012, INV-010, T-409)
    await PolicyGuard.assertPermissions(input.designId, [
      "allowAIRestyle",
      "allowDerivative",
    ]);

    const seed = input.seed ?? 2000;

    if (process.env.FAL_KEY) {
      const prompt = [
        `Subtly harmonize the visual color wash and paper texture of the reference illustration in a ${sanitizeDescriptor(input.styleTheme, "Classic")} aesthetic.`,
        `Preserve original illustration integrity. Strictly DO NOT add any text, letters, characters, kanji, signatures, or watermarks.`,
      ].join(" ");

      const response = await fetch("https://fal.run/fal-ai/flux-kontext-pro", {
        method: "POST",
        headers: {
          Authorization: `Key ${process.env.FAL_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt,
          image_url: input.creatorArtworkUrl,
          image_size: "portrait_4_3",
          num_images: 1,
          seed,
          safety_tolerance: "2",
          output_format: "png",
        }),
        signal: AbortSignal.timeout(VISUAL_AI_TIMEOUT_MS),
      });

      if (!response.ok) {
        throw new Error(`FAL Kontext HTTP ${response.status}`);
      }

      const parsed = FalImagesResponseSchema.parse(await response.json());
      return {
        imageUrl: parsed.images[0].url,
        seed,
        styleTheme: input.styleTheme,
        provider: "fal-ai",
        nonTextualVerified: true,
      };
    }

    return buildNonTextualFallbackSvg({
      styleTheme: input.styleTheme,
      seed,
    });
  }
}

export const visualAI = new VisualAIProvider();
