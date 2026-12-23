/**
 * No picture of an artist's reaches an AI service (review of the artist area, stage A1, N1).
 *
 * `artistWorkAiRefusal` (src/lib/artists/artist.ts) is the guard for an AI action that would
 * take a design's picture. Today nothing calls it, because no AI entry point CAN be handed a
 * design, a proof, an artist's picture or an application's sample: each takes only typed
 * fields, or the id of an image the generator itself made. This file pins that, entry point
 * by entry point. WHEN IT FAILS, an AI entry point was added or one now reads something
 * new: make it refuse an artist's work (wire the guard in, on the server) before changing
 * the lists here.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ARTIST_WORK_AI_REFUSAL, artistWorkAiRefusal } from "@/lib/artists/artist";
import { parseBackgroundRequest } from "@/lib/design-help/background-request";
import { keyInGeneratedFolder, parseUpscaleRequest } from "@/lib/design-help/upscale";

const REPO_ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
  });
}
const ALL = sourceFiles("src");

/** Anything that names where an artist's (or a catalog design's) pictures are kept or read. */
const ARTIST_PICTURE_WORDS =
  /designProvenance|proofObjectKey|artist-proofs|artistPicture|artist-pictures|pictureObjectKey|ARTIST_PICTURE_FOLDER|artistApplication|applicationAdmin|applicationStore|APPLICATION_SAMPLE_FOLDER|artistWorkSubmission|artworkObjectKey|artist-work-originals|artist-work-proofs|WORK_ARTWORK_FOLDER|WORK_PROOF_FOLDER|custom-request-photos|catalogImage|catalog-image|catalogImageUrls|uploadedDesign|printFile|@\/lib\/artists\//;

test("the guard is kept: an artist's work is refused, the shop's own is not", () => {
  assert.equal(artistWorkAiRefusal({ artistOwned: true }), ARTIST_WORK_AI_REFUSAL);
  assert.equal(artistWorkAiRefusal({ artistOwned: false }), null);
  assert.match(ARTIST_WORK_AI_REFUSAL, /artwork and proof pictures are never sent to an AI service/);
});

test("which code can reach an AI service at all: the same few files as when this was written", () => {
  // The files that hold a client of an AI service.
  const clients = ALL.filter((file) => /@google\/genai|@fal-ai|fal\.run|api\.openai\.com|generativelanguage\.googleapis/.test(withoutComments(read(file)))).sort();
  assert.deepEqual(clients, [
    "src/lib/ai/cultural-provider.ts",
    // The paused Studio's image calls, and the one place that sends a picture: see the next test.
    "src/lib/ai/visual-provider.ts",
    "src/lib/design-help/google-client.ts",
    "src/lib/design-help/runtime.server.ts",
    "src/lib/design-help/upscale.ts",
    "src/lib/services/BackgroundGenerationService.ts",
    "src/lib/services/personalization/detectLanguageService.ts",
  ]);
  // Exactly two places put a picture into an AI request: the upscale of a generated
  // background, and the paused Studio's "creator artwork derivative".
  const senders = ALL.filter((file) => /\bimage_url\b|inlineData/.test(withoutComments(read(file)))).sort();
  assert.deepEqual(senders, ["src/lib/ai/visual-provider.ts", "src/lib/design-help/upscale.ts"]);
  // The pages, actions and routes that can start a design-help call (generate, upscale, translate).
  const starters = ALL.filter(
    (file) => file.startsWith("src/app/") && /design-help\/(generate|upscale|translate|runtime\.server)"/.test(read(file))
  ).sort();
  assert.deepEqual(starters, [
    "src/app/adm/admin/(panel)/artists/translate-bio-actions.ts",
    "src/app/adm/admin/(panel)/catalog/translate-actions.ts",
    "src/app/adm/admin/(panel)/custom-orders/[id]/page.tsx",
    "src/app/adm/admin/(panel)/custom-orders/actions.ts",
    "src/app/adm/admin/(panel)/custom-orders/settings/page.tsx",
    "src/app/adm/admin/(panel)/keepsake-editor/page.tsx",
    "src/app/api/admin/custom-orders/[id]/concepts/[conceptId]/route.ts",
    "src/app/api/admin/design-help/backgrounds/route.ts",
    "src/app/api/admin/design-help/images/[imageId]/route.ts",
    "src/app/api/admin/design-help/upscale/route.ts",
  ]);
});

test("the paused Studio's artwork derivative: the one older path that takes a design; refused for every catalog and artist design by its policy", () => {
  // It sends a picture named by the caller for a design, so it is the path the guard exists
  // for. Today it is closed for an artist's work twice over, and this pins both:
  // 1. It asks the design's policy for AI restyle AND derivative before anything is sent.
  const provider = withoutComments(read("src/lib/ai/visual-provider.ts"));
  const derivative = provider.slice(provider.indexOf("async generateCreatorArtworkDerivative("));
  assert.ok(derivative.indexOf('await PolicyGuard.assertPermissions(input.designId, [') > 0);
  assert.ok(derivative.indexOf("PolicyGuard.assertPermissions(") < derivative.indexOf("fetch("), "the policy is asked before the picture is sent");
  assert.match(derivative, /"allowAIRestyle",\s+"allowDerivative",/);
  assert.equal((provider.match(/image_url/g) ?? []).length, 1, "one place in it sends a picture");
  // 2. A design saved through the catalog (every Buy Now upload, so every artist's work) gets
  //    a policy that allows neither, and a design with no policy at all is refused too.
  const schema = read("prisma/schema.prisma");
  const policy = /model DesignPolicyVersion \{([\s\S]*?)\n\}/.exec(schema)![1]!;
  assert.match(policy, /allowAIRestyle\s+Boolean @default\(false\)/);
  assert.match(policy, /allowDerivative\s+Boolean @default\(false\)/);
  const save = withoutComments(read("src/lib/catalog/saveCatalogDesign.ts"));
  const written = save.slice(save.indexOf("await tx.designPolicyVersion.upsert({"), save.indexOf("const licence ="));
  assert.equal(/allowAIRestyle|allowDerivative|allowRecolor|allowCrop/.test(written), false, "the catalog never grants them");
  assert.match(written, /update: \{\},/, "and never changes a policy that exists");
  const guard = withoutComments(read("src/lib/services/PolicyGuard.ts"));
  const conservative = guard.slice(guard.indexOf("function buildConservativeCreatorPolicy("), guard.indexOf("export class PolicyGuard"));
  assert.match(conservative, /allowAIRestyle: false,\s+allowDerivative: false,/);
  // 3. Only these files write a design's policy; none of the artist or Buy Now code does.
  const writers = ALL.filter((file) => /designPolicyVersion\.(create|upsert|update|createMany|updateMany)\(/.test(withoutComments(read(file)))).sort();
  //    (cart.ts and CheckoutService.ts write the policy of a design they create themselves,
  //    for the shop's own Studio pieces; creator-studio.ts is the paused creator Studio.)
  assert.deepEqual(writers, [
    "src/app/actions/cart.ts",
    "src/app/actions/creator-studio.ts",
    "src/lib/catalog/saveCatalogDesign.ts",
    "src/lib/services/CheckoutService.ts",
  ]);
  for (const file of sourceFiles("src/lib/artists")) {
    assert.equal(/designPolicyVersion/.test(withoutComments(read(file))), false, `${file} writes no policy`);
  }
  // 4. An artist can be given uploaded artwork only, never a Studio sample (whose policy is the Studio's own).
  assert.match(withoutComments(read("src/lib/artists/artistAdmin.ts")), /imageKind/);
});

test("no design-help code names an artist's picture, a proof, a sample or a catalog design's image", () => {
  for (const file of sourceFiles("src/lib/design-help")) {
    assert.equal(ARTIST_PICTURE_WORDS.test(withoutComments(read(file))), false, `${file} reads nothing of an artist's or the catalog's pictures`);
  }
  for (const file of ["src/app/api/admin/design-help/backgrounds/route.ts", "src/app/api/admin/design-help/upscale/route.ts", "src/app/api/admin/design-help/images/[imageId]/route.ts"]) {
    const source = withoutComments(read(file));
    assert.equal(ARTIST_PICTURE_WORDS.test(source), false, file);
    assert.equal(/formData\(|arrayBuffer\(|multipart|\.blob\(/.test(source), false, `${file}: no file can be sent to it`);
  }
  // The two older text helpers (the paused Studio) take typed words only.
  for (const file of ["src/lib/ai/cultural-provider.ts", "src/lib/services/personalization/detectLanguageService.ts"]) {
    assert.equal(ARTIST_PICTURE_WORDS.test(withoutComments(read(file))), false, file);
  }
});

test("generate: seven typed fields and nothing else; a picture, a design or an artist cannot be named", () => {
  const source = read("src/lib/design-help/background-request.ts");
  assert.match(source, /const ALLOWED_KEYS = \["mood", "style", "palette", "pieceWmm", "pieceHmm", "requestId", "provider"\] as const;/);
  const route = withoutComments(read("src/app/api/admin/design-help/backgrounds/route.ts"));
  assert.match(route, /if \(!isJsonBody\(request\.headers\)\) \{/);
  assert.match(route, /const result = await generateBackgrounds\(generateDeps\(\), \{ id: admin\.id \}, body\);/);
  const base = { mood: "calm", style: "watercolor", palette: [], pieceWmm: 100, pieceHmm: 100, requestId: null, provider: null };
  for (const extra of ["designId", "artistId", "image", "imageUrl", "objectKey", "proof", "file", "applicationId"]) {
    assert.equal(parseBackgroundRequest({ ...base, [extra]: "x" }).ok, false, `${extra} is refused`);
  }
});

test("upscale: only the id of an image the generator made, read from the generator's own two folders", () => {
  const source = read("src/lib/design-help/upscale.ts");
  assert.match(source, /const REQUEST_KEYS = \[[^\]]*\] as const;/);
  const keys = /const REQUEST_KEYS = \[([^\]]*)\] as const;/.exec(source)![1]!.split(",").map((key) => key.trim().replace(/"/g, "")).filter(Boolean).sort();
  assert.deepEqual(keys, ["filmHmm", "filmWmm", "id", "mode", "requestId", "source"]);
  const id = "11111111-1111-4111-8111-111111111111";
  const good = { source: "temp", id, mode: "free", filmWmm: 100, filmHmm: 100 };
  assert.ok(parseUpscaleRequest(good));
  for (const extra of ["designId", "artistId", "objectKey", "url", "image", "proof", "applicationId"]) {
    assert.equal(parseUpscaleRequest({ ...good, [extra]: "x" }), null, `${extra} is refused`);
  }
  for (const source of ["design", "catalog", "proof", "artist", "sample", "upload"]) {
    assert.equal(parseUpscaleRequest({ ...good, source }), null, `${source} is not a source`);
  }
  // Even a stored key is read only from the two generated folders: never a proof, an artist's
  // picture, an application's sample, a customer's photo or a catalog image.
  for (const kind of ["concept", "temp"] as const) {
    for (const key of [
      "https://store.blob.vercel-storage.com/artist-proofs/a.webp",
      "https://store.blob.vercel-storage.com/artist-pictures/a.webp",
      "https://store.blob.vercel-storage.com/artist-work-originals/a.png",
      "https://store.blob.vercel-storage.com/artist-work-proofs/a.webp",
      "https://store.blob.vercel-storage.com/custom-request-photos/a.webp",
      "https://store.blob.vercel-storage.com/catalog-images/a.webp",
      "local-private://custom-request-photos/a.webp",
      "local-private://artist-work-originals/a.png",
      "local-private://artist-work-proofs/a.webp",
    ]) {
      assert.equal(keyInGeneratedFolder(key, kind), false, `${kind}: ${key}`);
    }
  }
  assert.equal(keyInGeneratedFolder("https://store.blob.vercel-storage.com/custom-request-concepts/a.png", "concept"), true);
  assert.equal(keyInGeneratedFolder("https://store.blob.vercel-storage.com/design-help-temp/a.png", "temp"), true);
  const access = withoutComments(read("src/lib/design-help/access.ts"));
  const find = access.slice(access.indexOf("async findUpscaleSource("), access.indexOf("async usedOn("));
  assert.deepEqual([...find.matchAll(/getDb\(\)\.(\w+)\?\.findFirst/g)].map((match) => match[1]), ["designRequestConcept", "designHelpTempImage"]);
  assert.match(withoutComments(source), /if \(!keyInGeneratedFolder\(source\.objectKey, source\.kind\)\) \{/);
});

test("translate: typed words only (a title and description, or a bio); never a name, a picture or an id passed on", () => {
  const catalog = withoutComments(read("src/app/adm/admin/(panel)/catalog/translate-actions.ts"));
  assert.match(catalog, /input: \{ title: string; description: string \},\s+owner: unknown\s+\): Promise<TranslateResult>/);
  assert.equal(/owner|stated|kind/.test(catalog.slice(catalog.indexOf("const fields ="))), false, "who owns the design is never passed on");
  const bio = withoutComments(read("src/app/adm/admin/(panel)/artists/translate-bio-actions.ts"));
  for (const action of [catalog, bio]) {
    assert.ok(action.indexOf("await requireAdmin()") > 0 && action.indexOf("await requireAdmin()") < action.indexOf("parseTranslateOwner(owner)"));
    assert.equal(/picture|proof|objectKey|image|displayName|formData/i.test(action), false, "no picture and no name");
  }
  const translate = withoutComments(read("src/lib/design-help/translate.ts"));
  assert.equal(/inlineData|image\/|mimeType|bytes|Buffer\.from\(/.test(translate), false, "the translation request carries text only");
});
