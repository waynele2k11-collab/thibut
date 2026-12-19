/**
 * Catalog picture sizes (CO-16): small files for the shop, the print original for the
 * administrator only. The fixed widths, the never-enlarge rule, which file the public route
 * sends, that the print original cannot be reached publicly, single-flight making of a
 * missing file, the bounded fallback, the picture component's srcset, the image optimizer's
 * allowed paths, the print original's upload and download rules with fakes, the proof's
 * stored display copy, and schema.prisma against migration 0007.
 * (No database, no storage, no image library, no browser here.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CATALOG_DEFAULT_WIDTH,
  CATALOG_DISPLAY_WIDTHS,
  CATALOG_ORIGINAL_FOLDER,
  CATALOG_PUBLIC_WIDTHS,
  CATALOG_THUMBNAIL_WIDTH,
  PUBLIC_IMAGE_CACHE,
  catalogImageEtag,
  catalogImageIdOf,
  catalogImageLoader,
  catalogImagePath,
  catalogImageSrcSet,
  catalogThumbSources,
  catalogImageVariantUrl,
  catalogVariantKind,
  catalogVariantSize,
  catalogWidthFor,
  isCatalogImageObjectKey,
  isCatalogOriginalObjectKey,
  isCatalogOriginalPartObjectKey,
  largestDisplaySize,
  objectKeyInFolder,
  parseCatalogWidth,
  storedCatalogImage,
  type CatalogPublicWidth,
} from "@/lib/catalog/catalogImages";
import {
  CATALOG_MAX_PUBLIC_WIDTH,
  fallbackWidths,
  serveCatalogImage,
  type CatalogVariantRecord,
  type ServeCatalogImageDeps,
} from "@/lib/catalog/serveCatalogImage";
import { createSingleFlight } from "@/lib/catalog/singleFlight";
import {
  DOWNLOAD_PART_BYTES,
  ORIGINAL_MAX_BYTES,
  ORIGINAL_FIRST_UPLOAD_WINDOW_MS,
  ORIGINAL_MAX_PARTS,
  ORIGINAL_NOT_ALLOWED_MESSAGE,
  ORIGINAL_PART_MAX_BYTES,
  acceptOriginalPart,
  completeOriginal,
  expectedPartBytes,
  isPng,
  mayStoreOriginal,
  originalDownload,
  originalDownloadPart,
  partCount,
  printFileName,
  sameShape,
  type OriginalPartRecord,
  type PrintOriginalDeps,
  type StoredOriginalRecord,
} from "@/lib/catalog/printOriginal";
import { uploadSlices } from "@/lib/catalog/printOriginalClient";
import {
  PROOF_DISPLAY_RETRY_MS,
  createProofDisplay,
  proofDisplayKey,
} from "@/lib/catalog/proofDisplayCopy";
import { printOriginalPixels, proofPixels } from "@/lib/studio/sample/geometry";
import nextConfig from "../next.config";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const IMAGE_ID = "3f2b6c1e-8a4d-4c1b-9e2f-0a1b2c3d4e5f";
const UPLOAD = "11111111-2222-4333-8444-555555555555";
const SHA = "a".repeat(64);
const VARIANT_SHA = "5".repeat(64);
const FACTS = { id: IMAGE_ID, mimeType: "image/webp", sha256: SHA, width: 2000, height: 1300 };
const IMAGE_PATH = catalogImagePath(FACTS) as string;
const IMAGE_FILE = IMAGE_PATH.slice("/catalog-image/".length);
const STORED_KEY = "local-private://catalog-images/stored.webp";
const ORIGINAL_KEY = `local-private://${CATALOG_ORIGINAL_FOLDER}/print.png`;

// ---------------------------------------------------------------- the fixed widths

test("the route offers a thumbnail and three display widths, and nothing else", () => {
  assert.equal(CATALOG_THUMBNAIL_WIDTH, 240);
  assert.deepEqual([...CATALOG_DISPLAY_WIDTHS], [480, 960, 1600]);
  assert.deepEqual([...CATALOG_PUBLIC_WIDTHS], [240, 480, 960, 1600]);
  assert.equal(CATALOG_DEFAULT_WIDTH, 1600);
  for (const width of CATALOG_PUBLIC_WIDTHS) assert.equal(parseCatalogWidth(String(width)), width);
  // No `w` at all: the largest display file, never the stored picture.
  assert.equal(parseCatalogWidth(null), 1600);
  assert.equal(parseCatalogWidth(undefined), 1600);
  const refused = [
    "", "0", "1", "239", "241", "500", "2000", "4000", "99999", "-480", "+480", "480.0", "480px", " 480",
    "480 ", "0480", "4e2", "0x1e0", "480,960", "original", "full", "print", "max", "NaN", "null",
  ];
  for (const raw of refused) assert.equal(parseCatalogWidth(raw), null, JSON.stringify(raw));
  assert.equal(catalogVariantKind(240), "THUMBNAIL");
  for (const width of CATALOG_DISPLAY_WIDTHS) assert.equal(catalogVariantKind(width), "DISPLAY");
});

test("a picture is never enlarged, and keeps its shape", () => {
  assert.deepEqual(catalogVariantSize({ width: 2000, height: 1300 }, 480), { width: 480, height: 312 });
  assert.deepEqual(catalogVariantSize({ width: 2000, height: 1300 }, 1600), { width: 1600, height: 1040 });
  assert.deepEqual(catalogVariantSize({ width: 2000, height: 1300 }, 240), { width: 240, height: 156 });
  // Narrower than the width asked for: the stored size is kept.
  assert.deepEqual(catalogVariantSize({ width: 700, height: 1000 }, 960), { width: 700, height: 1000 });
  assert.deepEqual(catalogVariantSize({ width: 700, height: 1000 }, 1600), { width: 700, height: 1000 });
  assert.deepEqual(catalogVariantSize({ width: 700, height: 1000 }, 480), { width: 480, height: 686 });
  assert.deepEqual(catalogVariantSize({ width: 100, height: 100 }, 240), { width: 100, height: 100 });
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    for (const stored of [{ width: 2000, height: 1300 }, { width: 300, height: 4000 }, { width: 4000, height: 3 }]) {
      const size = catalogVariantSize(stored, width);
      assert.ok(size && size.width <= stored.width && size.width <= width && size.height >= 1 && size.height <= stored.height);
    }
  }
  assert.equal(catalogVariantSize({ width: 0, height: 100 }, 480), null);
  assert.equal(catalogVariantSize({ width: 100, height: Number.NaN }, 480), null);
  // The image library is told the same thing.
  const renditions = withoutComments(read("src/lib/catalog/imageRenditions.ts"));
  assert.match(renditions, /withoutEnlargement: true/);
});

test("the width a layout asks for is answered with the smallest fixed width that covers it", () => {
  const cases: [number, number][] = [
    [1, 240], [240, 240], [241, 480], [384, 480], [480, 480], [640, 960], [828, 960], [960, 960],
    [1080, 1600], [1600, 1600], [1920, 1600], [3840, 1600], [Number.NaN, 1600], [Infinity, 1600],
  ];
  for (const [wanted, width] of cases) assert.equal(catalogWidthFor(wanted), width, String(wanted));
});

// ---------------------------------------------------------------- the picture component

test("stored pictures are asked for by fixed width; the shop's own pictures are untouched", () => {
  assert.equal(catalogImageLoader({ src: IMAGE_PATH, width: 384 }), `${IMAGE_PATH}?w=480`);
  assert.equal(catalogImageLoader({ src: IMAGE_PATH, width: 750, quality: 100 }), `${IMAGE_PATH}?w=960`);
  assert.equal(catalogImageVariantUrl(IMAGE_PATH, 96), `${IMAGE_PATH}?w=240`);
  // An address that already carries a width gets exactly one.
  assert.equal(catalogImageVariantUrl(`${IMAGE_PATH}?w=240`, 1200), `${IMAGE_PATH}?w=1600`);
  // Every width next/image can put in a srcset lands on one of the four.
  const nextWidths = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
  const asked = new Set(nextWidths.map((width) => catalogImageLoader({ src: IMAGE_PATH, width })));
  assert.deepEqual([...asked].sort(), CATALOG_PUBLIC_WIDTHS.map((w) => `${IMAGE_PATH}?w=${w}`).sort());
  // Legacy static pictures and anything else: the address is returned as it is.
  for (const src of ["/keepsakes/lotus-01.webp", "/keepsakes/a/b.webp?x=1", "https://example.com/a.png", "/catalog-image/nope.webp", ""]) {
    assert.equal(catalogImageVariantUrl(src, 480), src);
    assert.equal(storedCatalogImage(src), null);
    assert.equal(catalogImageIdOf(src), null);
  }
  assert.notEqual(storedCatalogImage(`${IMAGE_PATH}?w=480`), null);
  assert.equal(catalogImageIdOf(IMAGE_PATH), IMAGE_ID);
  assert.equal(catalogImageIdOf(`${IMAGE_PATH}?w=480`), IMAGE_ID);

  // What the browser is told about each file is the width the route really sends.
  assert.equal(
    catalogImageSrcSet(IMAGE_PATH),
    `${IMAGE_PATH}?w=480 480w, ${IMAGE_PATH}?w=960 960w, ${IMAGE_PATH}?w=1600 1600w`
  );
  const narrow = catalogImagePath({ ...FACTS, width: 1000, height: 650 }) as string;
  // 1000 px wide: never enlarged, so the 1600 entry is the 1000 px file and says so.
  assert.equal(catalogImageSrcSet(narrow), `${narrow}?w=480 480w, ${narrow}?w=960 960w, ${narrow}?w=1600 1000w`);
  const small = catalogImagePath({ ...FACTS, width: 400, height: 260 }) as string;
  assert.equal(catalogImageSrcSet(small), `${small}?w=480 400w`);
  const exact = catalogImagePath({ ...FACTS, width: 960, height: 624 }) as string;
  assert.equal(catalogImageSrcSet(exact), `${exact}?w=480 480w, ${exact}?w=960 960w`);
  assert.equal(catalogImageSrcSet(`${IMAGE_PATH}?w=240`), catalogImageSrcSet(IMAGE_PATH));
  for (const stored of [{ width: 2000, height: 1300 }, { width: 1000, height: 650 }, { width: 400, height: 260 }, { width: 1601, height: 900 }]) {
    const src = catalogImagePath({ ...FACTS, ...stored }) as string;
    for (const entry of (catalogImageSrcSet(src) as string).split(", ")) {
      const match = /\?w=(\d+) (\d+)w$/.exec(entry);
      assert.ok(match, entry);
      const size = catalogVariantSize(stored, Number(match[1]) as CatalogPublicWidth);
      assert.equal(size?.width, Number(match[2]), `${entry}: the descriptor is the file's width`);
    }
  }
  // A cart row: the thumbnail, and the 480 px file for a sharp screen. Never the full picture.
  assert.deepEqual(catalogThumbSources(IMAGE_PATH), {
    src: `${IMAGE_PATH}?w=240`,
    srcSet: `${IMAGE_PATH}?w=240 1x, ${IMAGE_PATH}?w=480 2x`,
  });
  const tiny = catalogImagePath({ ...FACTS, width: 200, height: 130 }) as string;
  assert.deepEqual(catalogThumbSources(tiny), { src: `${tiny}?w=240`, srcSet: `${tiny}?w=240 1x` });
  for (const src of ["/keepsakes/lotus-01.webp", "https://example.com/a.png", ""]) {
    assert.equal(catalogImageSrcSet(src), null);
    assert.equal(catalogThumbSources(src), null);
  }

  const picture = withoutComments(read("src/components/catalog/CatalogPicture.tsx"));
  assert.match(picture, /srcSet=\{srcSet\}/);
  assert.match(picture, /src=\{catalogImageVariantUrl\(src, CATALOG_DEFAULT_WIDTH\)\}/);
  assert.match(picture, /sizes=\{sizes\}/);
  assert.match(picture, /loading=\{preload \? "eager" : "lazy"\}/);
  assert.match(picture, /fetchPriority=\{preload \? "high" : "auto"\}/);
  // The shop's own pictures still go through next/image, filling their box.
  assert.match(picture, /<Image src=\{src\} alt=\{alt\} fill sizes=\{sizes\} preload=\{preload\}/);
  assert.equal(/unoptimized|loader=/.test(picture), false);
  // The deprecated `priority` property of next/image is not used anywhere.
  const sources = [
    "src/components/catalog/CatalogPicture.tsx", "src/components/catalog/DesignCard.tsx",
    "src/components/catalog/CatalogThumb.tsx", "src/components/home/HeroArtwork.tsx", "src/app/page.tsx",
    "src/app/shop/design/[slug]/page.tsx", "src/app/shop/[division]/page.tsx", "src/app/shop/[division]/[category]/page.tsx",
    "src/app/gallery/[slug]/page.tsx",
  ];
  for (const file of sources) assert.equal(/\bpriority\b/.test(withoutComments(read(file))), false, file);
  // Each place says how wide the picture is drawn; only the first picture on a page is eager.
  const card = withoutComments(read("src/components/catalog/DesignCard.tsx"));
  assert.match(card, /sizes="\(max-width: 640px\) 100vw, \(max-width: 1280px\) 50vw, 33vw"/);
  assert.match(card, /preload = false,/);
  assert.match(card, /preload=\{preload\}/);
  assert.match(withoutComments(read("src/app/shop/design/[slug]/page.tsx")), /preload=\{index === 0\}/);
  assert.match(withoutComments(read("src/app/page.tsx")), /sizes="\(max-width: 768px\) 100vw, 50vw"/);
  assert.match(withoutComments(read("src/app/shop/design/[slug]/page.tsx")), /sizes="\(max-width: 1024px\) 100vw, 50vw"/);
  const thumb = withoutComments(read("src/components/catalog/CatalogThumb.tsx"));
  assert.match(thumb, /catalogThumbSources\(src\)/);
  assert.match(thumb, /srcSet=\{stored\.srcSet\}/);
  assert.match(thumb, /onError=\{\(\) => setFailed\(true\)\}/);
});

test("the image optimizer may fetch the shop's static folders and nothing else on this site", () => {
  const patterns = nextConfig.images?.localPatterns;
  assert.ok(Array.isArray(patterns) && patterns.length > 0);
  // The matching rule next uses: the path against the glob, and the query must be the one named.
  const allowed = (address: string) => {
    const url = new URL(address, "http://n");
    return patterns.some((pattern) => {
      if (pattern.search !== undefined && pattern.search !== url.search) return false;
      const glob = pattern.pathname ?? "**";
      if (glob.endsWith("/**")) return url.pathname.startsWith(glob.slice(0, -2));
      return url.pathname === glob;
    });
  };
  for (const pattern of patterns) {
    assert.equal(pattern.search, "", "no query string is accepted");
    assert.match(String(pattern.pathname), /^\/(keepsakes|gallery|mockups|hero|uploads)\/\*\*$|^\/thibut-logo\.png$/);
  }
  for (const address of ["/keepsakes/lotus-01.webp", "/mockups/framed_print.jpg", "/gallery/a/b.jpg", "/thibut-logo.png"]) {
    assert.equal(allowed(address), true, address);
  }
  for (const address of [
    IMAGE_PATH, `${IMAGE_PATH}?w=480`, "/catalog-image/anything.webp", "/r/token/files/id", "/api/admin/catalog-images/x/original",
    "/adm/admin/catalog", "/keepsakes/lotus-01.webp?x=1", "/_next/image?url=%2Fcatalog-image%2Fa.webp&w=640&q=75", "/",
  ]) {
    assert.equal(allowed(address), false, address);
  }
  // Every static folder a page names is on the list.
  const config = read("next.config.ts");
  for (const folder of ["keepsakes", "gallery", "mockups", "hero", "uploads"]) {
    assert.match(config, new RegExp(`\\{ pathname: "/${folder}/\\*\\*", search: "" \\}`), folder);
    assert.ok(fs.existsSync(path.join(ROOT, "public", folder)), folder);
  }
  assert.equal(/catalog-image\/\*\*|pathname: "\/\*\*"/.test(withoutComments(config)), false);
});

// ---------------------------------------------------------------- what the public route sends

function variantFor(width: CatalogPublicWidth, over: Partial<CatalogVariantRecord> = {}): CatalogVariantRecord {
  return {
    kind: catalogVariantKind(width),
    bucket: width,
    objectKey: `local-private://catalog-images/w${width}.webp`,
    mimeType: "image/webp",
    sha256: VARIANT_SHA,
    width,
    height: Math.round((width * 1300) / 2000),
    ...over,
  };
}

function serveDeps(options: {
  published?: boolean;
  admin?: boolean;
  found?: (width: CatalogPublicWidth) => CatalogVariantRecord | null;
  made?: (width: CatalogPublicWidth) => CatalogVariantRecord | null;
  /** The stored picture's size, when not the usual 2000 x 1300. */
  stored?: { width: number; height: number };
}) {
  const calls: string[] = [];
  const deps: ServeCatalogImageDeps = {
    async findImage(id) {
      calls.push(`find:${id}`);
      return { ...FACTS, ...(options.stored ?? {}), objectKey: STORED_KEY, deletedAt: null };
    },
    async isListedByPublishedDesign() {
      return options.published ?? true;
    },
    async isAdmin() {
      calls.push("admin?");
      return options.admin ?? false;
    },
    async readObject(key) {
      calls.push(`read:${key}`);
      return new Uint8Array([1, 2, 3]);
    },
    async findVariant(_imageId, width) {
      calls.push(`variant:${width}`);
      return options.found ? options.found(width) : variantFor(width);
    },
    async makeVariant(_image, width) {
      calls.push(`make:${width}`);
      return options.made ? options.made(width) : null;
    },
  };
  return { deps, calls };
}

const reads = (calls: string[]) => calls.filter((call) => call.startsWith("read:"));

test("each fixed width gets its own file, and a width off the list gets nothing", async () => {
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    const { deps, calls } = serveDeps({});
    const sent = await serveCatalogImage(deps, IMAGE_FILE, null, width);
    assert.ok(sent.ok && !sent.notModified);
    assert.equal(sent.contentType, "image/webp");
    assert.equal(sent.cacheControl, PUBLIC_IMAGE_CACHE);
    assert.equal(sent.etag, catalogImageEtag(VARIANT_SHA));
    assert.deepEqual(reads(calls), [`read:local-private://catalog-images/w${width}.webp`]);
    assert.equal(calls.includes(`read:${STORED_KEY}`), false, "the stored picture itself is not sent");
  }
  for (const width of [null, 0, 241, 2000, 4000, -1, 1.5, Number.NaN] as unknown as CatalogPublicWidth[]) {
    const { deps, calls } = serveDeps({});
    assert.deepEqual(await serveCatalogImage(deps, IMAGE_FILE, null, width), { ok: false });
    assert.deepEqual(calls, [], "refused before anything is looked up");
  }
  // "Not modified" is answered from the display file's own version.
  const again = serveDeps({});
  const cached = await serveCatalogImage(again.deps, IMAGE_FILE, catalogImageEtag(VARIANT_SHA), 480);
  assert.ok(cached.ok && cached.notModified);
  assert.deepEqual(reads(again.calls), []);
});

test("a draft or unpublished picture is refused at every width, also with a cached copy", async () => {
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    for (const ifNoneMatch of [null, catalogImageEtag(VARIANT_SHA), catalogImageEtag(SHA), "*"]) {
      const { deps, calls } = serveDeps({ published: false });
      assert.deepEqual(await serveCatalogImage(deps, IMAGE_FILE, ifNoneMatch, width), { ok: false });
      assert.deepEqual(reads(calls), []);
      assert.equal(calls.some((call) => call.startsWith("variant:") || call.startsWith("make:")), false);
    }
  }
});

test("the print original cannot be reached through the public route", async () => {
  // Wherever a record of the original turns up, it is not sent: wrong kind, wrong folder.
  const disguises: Partial<CatalogVariantRecord>[] = [
    { kind: "ORIGINAL", bucket: 0, objectKey: ORIGINAL_KEY, mimeType: "image/png" },
    { kind: "ORIGINAL", objectKey: ORIGINAL_KEY, mimeType: "image/png" },
    { objectKey: ORIGINAL_KEY, mimeType: "image/png" },
    { objectKey: ORIGINAL_KEY },
    { kind: "ORIGINAL" },
    { kind: "ORIGINAL_PART", objectKey: "local-private://catalog-original-parts/p.bin" },
    { objectKey: "local-private://catalog-images/../catalog-originals/print.png" },
  ];
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    for (const disguise of disguises) {
      for (const from of ["found", "made"] as const) {
        const record = variantFor(width, disguise);
        const { deps, calls } = serveDeps(
          from === "found" ? { found: () => record } : { found: () => null, made: () => record }
        );
        const sent = await serveCatalogImage(deps, IMAGE_FILE, null, width);
        // Nothing is read at all: the record is not usable, and the stored picture (2000 px)
        // is wider than anything the public route sends.
        assert.deepEqual(sent, { ok: false, retrySoon: true }, JSON.stringify(disguise));
        assert.deepEqual(reads(calls), [], JSON.stringify(disguise));
        // A stored picture within the largest display width is what the shop gets instead.
        const smallFile = (catalogImagePath({ ...FACTS, width: 1200, height: 780 }) as string).slice("/catalog-image/".length);
        const small = serveDeps({
          stored: { width: 1200, height: 780 },
          ...(from === "found" ? { found: () => record } : { found: () => null, made: () => record }),
        });
        const shown = await serveCatalogImage(small.deps, smallFile, null, width);
        assert.ok(shown.ok && !shown.notModified);
        assert.equal(shown.etag, catalogImageEtag(SHA));
        assert.deepEqual(reads(small.calls), [`read:${STORED_KEY}`], JSON.stringify(disguise));
      }
    }
  }
  // A display file recorded under another width's name is not taken for this width.
  const crossed = serveDeps({ found: (width) => (width === 480 ? variantFor(1600) : null) });
  assert.deepEqual(await serveCatalogImage(crossed.deps, IMAGE_FILE, null, 480), { ok: false, retrySoon: true });
  assert.deepEqual(reads(crossed.calls), []);

  // The folders are separate, and there is no width, word or address that names the original.
  assert.equal(isCatalogImageObjectKey(ORIGINAL_KEY), false);
  assert.equal(isCatalogOriginalObjectKey(ORIGINAL_KEY), true);
  assert.equal(isCatalogOriginalObjectKey(STORED_KEY), false);
  assert.equal(isCatalogOriginalPartObjectKey(ORIGINAL_KEY), false);
  assert.equal(isCatalogOriginalPartObjectKey("local-private://catalog-original-parts/p.bin"), true);
  const serve = withoutComments(read("src/lib/catalog/serveCatalogImage.ts"));
  assert.equal(/ORIGINAL|findOriginal|catalog-originals|isCatalogOriginalObjectKey/.test(serve), false);
  const route = withoutComments(read("src/app/catalog-image/[file]/route.ts"));
  assert.equal(/original|printOriginal/i.test(route), false);
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  // The store looks up the public file by kind and width, so an ORIGINAL row is never returned.
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  const find = store.slice(store.indexOf("async function findVariantRow"), store.indexOf("async function makeVariantRow"));
  assert.match(find, /kind: catalogVariantKind\(width\)/);
  assert.match(find, /bucket: width/);
});

test("a missing display file is made once, however many visitors ask at the same moment", async () => {
  let running = 0;
  let most = 0;
  let made = 0;
  const flight = createSingleFlight<CatalogVariantRecord | null>();
  const make = (width: CatalogPublicWidth) =>
    flight(`${IMAGE_ID}:${width}`, async () => {
      running += 1;
      most = Math.max(most, running);
      made += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return variantFor(width);
    });
  const { deps } = serveDeps({ found: () => null });
  deps.makeVariant = (_image, width) => make(width);

  const answers = await Promise.all(
    Array.from({ length: 8 }, () => serveCatalogImage(deps, IMAGE_FILE, null, 480))
  );
  for (const sent of answers) assert.ok(sent.ok && !sent.notModified && sent.contentType === "image/webp");
  assert.equal(made, 1, "eight requests, one file made");
  assert.equal(most, 1);
  // Another width is its own piece of work; the same width later starts fresh.
  await Promise.all([make(960), make(960), make(480)]);
  assert.equal(made, 3);

  // A failure is shared by those waiting, then forgotten.
  const failing = createSingleFlight<number>();
  let tries = 0;
  const boom = () => failing("k", async () => { tries += 1; throw new Error("no"); });
  const results = await Promise.allSettled([boom(), boom()]);
  assert.deepEqual(results.map((r) => r.status), ["rejected", "rejected"]);
  assert.equal(tries, 1);
  assert.equal(await failing("k", async () => 7), 7);

  // When the file cannot be made, what is sent instead is bounded (see the next test).
  const broken = serveDeps({ found: () => null });
  broken.deps.makeVariant = async () => { throw new Error("image library missing"); };
  assert.deepEqual(await serveCatalogImage(broken.deps, IMAGE_FILE, null, 480), { ok: false, retrySoon: true });
  assert.deepEqual(reads(broken.calls), []);

  // The store makes files through the single flight, keyed by picture and width, and saving
  // a sample makes them straight away.
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  assert.match(store, /const key = `\$\{image\.id\}:\$\{width\}`;/);
  assert.match(store, /return variantFlight\(key, async \(\) => \{/);
  const save = withoutComments(read("src/app/api/admin/studio/samples/route.ts"));
  assert.match(save, /ensureCatalogImageVariants\(/);
});

test("when a sized file cannot be made, the public never gets more than the largest display width", async () => {
  assert.equal(CATALOG_MAX_PUBLIC_WIDTH, 1600);
  // Nearest display width first, the thumbnail last.
  assert.deepEqual(fallbackWidths(480), [960, 1600, 240]);
  assert.deepEqual(fallbackWidths(960), [480, 1600, 240]);
  assert.deepEqual(fallbackWidths(1600), [960, 480, 240]);
  assert.deepEqual(fallbackWidths(240), [480, 960, 1600]);
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    assert.equal(fallbackWidths(width).includes(width), false);
    assert.equal(fallbackWidths(width).length, CATALOG_PUBLIC_WIDTHS.length - 1);
  }

  const failing = (found: (width: CatalogPublicWidth) => CatalogVariantRecord | null, stored?: { width: number; height: number }) => {
    const made = serveDeps({ found, stored });
    made.deps.makeVariant = async (_image, width) => { made.calls.push(`make:${width}`); return null; };
    return made;
  };
  // Another recorded file of the picture is sent: the nearest one.
  const other = failing((width) => (width === 960 || width === 240 ? variantFor(width) : null));
  const sent = await serveCatalogImage(other.deps, IMAGE_FILE, null, 1600);
  assert.ok(sent.ok && !sent.notModified && sent.contentType === "image/webp");
  assert.deepEqual(reads(other.calls), ["read:local-private://catalog-images/w960.webp"]);
  assert.deepEqual(other.calls.filter((call) => call.startsWith("make:")), ["make:1600"], "the fallback makes nothing more");
  // Only the thumbnail exists: the thumbnail is sent.
  const thumbOnly = failing((width) => (width === 240 ? variantFor(240) : null));
  await serveCatalogImage(thumbOnly.deps, IMAGE_FILE, null, 960);
  assert.deepEqual(reads(thumbOnly.calls), ["read:local-private://catalog-images/w240.webp"]);
  // Nothing recorded and the stored picture is 2000 px wide: not found, kept for a short
  // while, and the 2000 px picture is never read.
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    const none = failing(() => null);
    assert.deepEqual(await serveCatalogImage(none.deps, IMAGE_FILE, null, width), { ok: false, retrySoon: true });
    assert.deepEqual(reads(none.calls), []);
  }
  // An administrator's draft preview is refused the same way, without the short public cache.
  const draft = failing(() => null);
  draft.deps.isListedByPublishedDesign = async () => false;
  draft.deps.isAdmin = async () => true;
  assert.deepEqual(await serveCatalogImage(draft.deps, IMAGE_FILE, null, 480), { ok: false, retrySoon: false });
  // A stored picture no wider than 1600 px is itself within the limit and may be sent.
  for (const stored of [{ width: 1600, height: 1040 }, { width: 700, height: 1000 }]) {
    const file = (catalogImagePath({ ...FACTS, ...stored }) as string).slice("/catalog-image/".length);
    const within = failing(() => null, stored);
    const shown = await serveCatalogImage(within.deps, file, null, 480);
    assert.ok(shown.ok && !shown.notModified);
    assert.deepEqual(reads(within.calls), [`read:${STORED_KEY}`]);
  }
  const wider = (catalogImagePath({ ...FACTS, width: 1601, height: 1040 }) as string).slice("/catalog-image/".length);
  assert.deepEqual(
    await serveCatalogImage(failing(() => null, { width: 1601, height: 1040 }).deps, wider, null, 480),
    { ok: false, retrySoon: true }
  );
  // A sized file that is recorded but cannot be read falls back the same way.
  const unreadable = serveDeps({});
  unreadable.deps.readObject = async (key) => { unreadable.calls.push(`read:${key}`); return key.includes("w480") ? null : new Uint8Array([9]); };
  const next = await serveCatalogImage(unreadable.deps, IMAGE_FILE, null, 480);
  assert.ok(next.ok && !next.notModified);
  assert.deepEqual(reads(unreadable.calls), ["read:local-private://catalog-images/w480.webp", "read:local-private://catalog-images/w960.webp"]);

  // The route keeps that "not found" for a minute; the store remembers a failed file for five
  // and makes at most two files at a time.
  const route = withoutComments(read("src/app/catalog-image/[file]/route.ts"));
  assert.match(route, /result\.retrySoon/);
  assert.match(route, /"Cache-Control": "public, max-age=60"/);
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  assert.match(store, /VARIANT_RETRY_MS = 5 \* 60_000/);
  assert.match(store, /VARIANT_MAX_CONCURRENT = 2/);
  // The public route is rate limited per address before any work.
  assert.ok(route.indexOf("enforceDistributedRateLimit(") > -1);
  assert.ok(route.indexOf("enforceDistributedRateLimit(") < route.indexOf("serveCatalogImage("));
});

test("a published picture is still shown when the record of sized files cannot be read", async () => {
  // The table is missing (migration not applied) or the database refused: the lookup throws.
  for (const width of CATALOG_PUBLIC_WIDTHS) {
    const down = serveDeps({});
    let reported = 0;
    down.deps.findVariant = async () => { throw new Error('relation "CatalogImageVariant" does not exist'); };
    down.deps.reportVariantStoreDown = () => { reported += 1; };
    const sent = await serveCatalogImage(down.deps, IMAGE_FILE, null, width);
    assert.ok(sent.ok && !sent.notModified, `width ${width}: not a 404`);
    assert.equal(sent.contentType, "image/webp");
    assert.equal(sent.cacheControl, PUBLIC_IMAGE_CACHE);
    assert.equal(sent.etag, catalogImageEtag(SHA));
    assert.deepEqual(reads(down.calls), [`read:${STORED_KEY}`]);
    assert.equal(down.calls.some((call) => call.startsWith("make:")), false, "nothing is made while the record is down");
    assert.equal(reported, 1);
  }
  // "Not modified" still works from the stored picture's own version.
  const cached = serveDeps({});
  cached.deps.findVariant = async () => { throw new Error("down"); };
  const again = await serveCatalogImage(cached.deps, IMAGE_FILE, catalogImageEtag(SHA), 480);
  assert.ok(again.ok && again.notModified);
  // A draft is still refused to the public, whatever state the record is in.
  const draft = serveDeps({ published: false });
  draft.deps.findVariant = async () => { throw new Error("down"); };
  assert.deepEqual(await serveCatalogImage(draft.deps, IMAGE_FILE, null, 480), { ok: false });
  assert.deepEqual(reads(draft.calls), []);
  // The log line is one fixed sentence: no address, no id, no error text.
  const store = read("src/lib/catalog/catalogImageStore.ts");
  const report = store.slice(store.indexOf("reportVariantStoreDown"));
  const logged = /console\.(error|warn)\(\s*("[^"]*")\s*\)/.exec(report);
  assert.ok(logged, "one console call with one fixed string");
});

// ---------------------------------------------------------------- the print original

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function pngBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size).fill(7);
  bytes.set(PNG_HEAD);
  return bytes;
}

const SAVE = "99999999-8888-4777-8666-555555555555";
const NOW = new Date("2026-11-27T10:00:00Z");
const GRANT = { saveKey: SAVE };

function originalDeps(options: {
  image?: {
    width: number; height: number; deletedAt?: Date | null; designId?: string | null;
    saveKey?: string | null; createdAt?: Date;
  } | null;
  encoded?: { width: number; height: number } | null;
  original?: StoredOriginalRecord | null;
  slug?: string | null;
} = {}) {
  const objects = new Map<string, Uint8Array>();
  const parts: (OriginalPartRecord & { uploadKey: string })[] = [];
  const removed: string[] = [];
  const recorded: { objectKey: string; width: number; height: number; dpi: number }[] = [];
  const replaced: string[] = [];
  let original: StoredOriginalRecord | null = options.original ?? null;
  let counter = 0;
  const deps: PrintOriginalDeps = {
    async findImage(imageId) {
      if (options.image === null) return null;
      const image = options.image ?? { width: 2000, height: 1300 };
      return {
        id: imageId, objectKey: STORED_KEY, mimeType: "image/webp", sizeBytes: 300_000,
        width: image.width, height: image.height,
        designId: image.designId === undefined ? "design-1" : image.designId,
        deletedAt: image.deletedAt ?? null,
        saveKey: image.saveKey === undefined ? SAVE : image.saveKey,
        createdAt: image.createdAt ?? new Date(NOW.getTime() - 60_000),
      };
    },
    async storePart(bytes) {
      const objectKey = `local-private://catalog-original-parts/p${(counter += 1)}.bin`;
      objects.set(objectKey, bytes);
      return { objectKey, sha256: SHA };
    },
    async recordPart(input) {
      const old = parts.filter((row) => row.uploadKey === input.uploadKey && row.part === input.part);
      for (const row of old) parts.splice(parts.indexOf(row), 1);
      parts.push({
        uploadKey: input.uploadKey, part: input.part, objectKey: input.objectKey, sizeBytes: input.sizeBytes,
        partsTotal: input.partsTotal, totalBytes: input.totalBytes,
      });
      return old.map((row) => row.objectKey);
    },
    async listParts(_imageId, uploadKey) {
      return parts.filter((row) => row.uploadKey === uploadKey).sort((a, b) => a.part - b.part);
    },
    async readPart(objectKey) {
      return objects.get(objectKey) ?? null;
    },
    async clearParts() {
      return parts.splice(0, parts.length).map((row) => row.objectKey);
    },
    async encodeOriginal(bytes) {
      if (options.encoded === null) return null;
      const size = options.encoded ?? { width: 4000, height: 2600 };
      return { bytes: bytes.slice(0, 64), sha256: SHA, ...size };
    },
    async storeOriginal(bytes) {
      objects.set(ORIGINAL_KEY, bytes);
      return { objectKey: ORIGINAL_KEY };
    },
    async recordOriginal(input) {
      recorded.push({ objectKey: input.objectKey, width: input.width, height: input.height, dpi: input.dpi });
      const before = original;
      original = {
        objectKey: input.objectKey, mimeType: "image/png", width: input.width, height: input.height,
        sizeBytes: input.sizeBytes, dpi: input.dpi, lossless: true, uploadKey: input.uploadKey,
      };
      return before && before.objectKey !== input.objectKey ? [before.objectKey] : [];
    },
    async findOriginal() {
      return original;
    },
    noteReplaced(imageId) {
      replaced.push(imageId);
    },
    now: () => NOW,
    async removeObjects(keys) {
      for (const key of keys) { removed.push(key); objects.delete(key); }
    },
    async readRange(objectKey, start, length) {
      return new Uint8Array(length).fill(objectKey === ORIGINAL_KEY ? 1 : 2).map((v) => v + (start > 0 ? 1 : 0));
    },
    async designSlug() {
      return options.slug === undefined ? "nghia-me-cong-cha" : options.slug;
    },
  };
  return { deps, objects, parts, removed, recorded, replaced };
}

test("a print original is sent in pieces that each fit one request", () => {
  // The host takes 4.5 MB a request; a piece is 3.5 MB and a download piece 4 MB.
  assert.ok(ORIGINAL_PART_MAX_BYTES <= 3_500_000);
  assert.ok(DOWNLOAD_PART_BYTES <= 4_000_000);
  assert.ok(ORIGINAL_PART_MAX_BYTES * ORIGINAL_MAX_PARTS >= ORIGINAL_MAX_BYTES, "the pieces can carry the largest file");
  assert.deepEqual(uploadSlices(0), []);
  assert.deepEqual(uploadSlices(10, 4), [{ start: 0, end: 4 }, { start: 4, end: 8 }, { start: 8, end: 10 }]);
  assert.deepEqual(uploadSlices(8, 4), [{ start: 0, end: 4 }, { start: 4, end: 8 }]);
  const big = uploadSlices(9_000_000);
  assert.equal(big.length, 3);
  assert.equal(big.length, partCount(9_000_000, ORIGINAL_PART_MAX_BYTES));
  assert.ok(big.every((slice) => slice.end - slice.start <= ORIGINAL_PART_MAX_BYTES));
  assert.equal(big[big.length - 1].end, 9_000_000);
  assert.equal(partCount(0, 4), 0);
  assert.equal(partCount(4_000_001, DOWNLOAD_PART_BYTES), 2);
  assert.equal(isPng(pngBytes(16)), true);
  assert.equal(isPng(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])), false);
  assert.equal(isPng(new Uint8Array(3)), false);
});

test("the server decides what a print original is: a PNG, whole, sane, the saved picture's shape", async () => {
  const good = originalDeps();
  const first = pngBytes(ORIGINAL_PART_MAX_BYTES);
  const last = new Uint8Array(1000).fill(3);
  const totalBytes = first.byteLength + last.byteLength;
  const upload = { imageId: IMAGE_ID, uploadKey: UPLOAD, of: 2, totalBytes, grant: GRANT };
  assert.deepEqual(await acceptOriginalPart(good.deps, { ...upload, part: 0, bytes: first }), { ok: true, received: 0 });
  // Complete before every piece arrived: refused, nothing stored.
  const early = await completeOriginal(good.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 2, dpi: 300, grant: GRANT });
  assert.ok(!early.ok && early.status === 409);
  assert.equal(good.recorded.length, 0);
  assert.deepEqual(await acceptOriginalPart(good.deps, { ...upload, part: 1, bytes: last }), { ok: true, received: 1 });
  const done = await completeOriginal(good.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 2, dpi: 300, grant: GRANT });
  assert.deepEqual(done, { ok: true, width: 4000, height: 2600, sizeBytes: 64, dpi: 300 });
  assert.deepEqual(good.recorded, [{ objectKey: ORIGINAL_KEY, width: 4000, height: 2600, dpi: 300 }]);
  assert.ok(good.recorded.every((row: { objectKey: string }) => isCatalogOriginalObjectKey(row.objectKey)));
  assert.equal(good.parts.length, 0, "the pieces are forgotten");
  assert.equal(good.removed.length, 2, "and their files removed");
  // The same "complete" again (its first answer was lost on the way): the same success,
  // and nothing is stored a second time. Also without the grant, and after the window.
  for (const grant of [GRANT, {}, undefined]) {
    const replay = await completeOriginal(good.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 2, dpi: 300, grant });
    assert.deepEqual(replay, done);
  }
  assert.equal(good.recorded.length, 1);
  // Another upload's "complete" for the same picture is not answered that way.
  const stranger = await completeOriginal(good.deps, {
    imageId: IMAGE_ID, uploadKey: "22222222-2222-4333-8444-555555555555", parts: 2, dpi: 300, grant: GRANT,
  });
  assert.ok(!stranger.ok && stranger.status === 409);

  // Refused pieces. Nothing is stored for any of them.
  const part = (over: Record<string, unknown>) => {
    const fresh = originalDeps(over.image === null ? { image: null } : {});
    const bytes = (over.bytes as Uint8Array | undefined) ?? pngBytes(100);
    return acceptOriginalPart(fresh.deps, {
      imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 1, bytes, totalBytes: bytes.byteLength || 100, grant: GRANT, ...over,
    } as Parameters<typeof acceptOriginalPart>[1]).then((result) => ({ result, stored: fresh.objects.size }));
  };
  const refusedParts: [Record<string, unknown>, number][] = [
    [{ imageId: "../../etc/passwd" }, 404],
    [{ imageId: 7 }, 404],
    [{ image: null }, 404],
    [{ uploadKey: "x" }, 400],
    [{ part: 1, of: 1 }, 400],
    [{ part: -1 }, 400],
    [{ part: 0.5 }, 400],
    [{ of: ORIGINAL_MAX_PARTS + 1 }, 400],
    [{ of: 0 }, 400],
    [{ bytes: new Uint8Array(0) }, 400],
    [{ bytes: pngBytes(ORIGINAL_PART_MAX_BYTES + 1), totalBytes: 100 }, 413],
    // The number of pieces follows from the declared size; any other number is refused.
    [{ of: 2, bytes: pngBytes(100) }, 400],
    [{ of: 2, totalBytes: ORIGINAL_PART_MAX_BYTES + 5, bytes: pngBytes(100) }, 400],
    // A piece has exactly the size its place gives it: not shorter, not longer.
    [{ totalBytes: 101 }, 400],
    [{ totalBytes: 99 }, 400],
    // The declared size is missing or not a whole number.
    [{ totalBytes: undefined }, 400],
    [{ totalBytes: "100" }, 400],
    [{ totalBytes: 0 }, 400],
    [{ totalBytes: 100.5 }, 400],
    // Not a PNG: a JPEG, or an SVG, called a print file.
    [{ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0]) }, 422],
    [{ bytes: new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>") }, 422],
  ];
  for (const [over, status] of refusedParts) {
    const { result, stored } = await part(over);
    assert.ok(!result.ok && result.status === status, `${JSON.stringify(Object.keys(over))} → ${status}`);
    assert.equal(stored, 0);
  }
  const deleted = originalDeps({ image: { width: 2000, height: 1300, deletedAt: new Date() } });
  const gone = await acceptOriginalPart(deleted.deps, {
    imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 1, totalBytes: 100, grant: GRANT, bytes: pngBytes(100),
  });
  assert.ok(!gone.ok && gone.status === 404);

  // Refused at completion: unreadable, too many pixels, too long a side, another shape, bad dpi.
  const finish = async (options: Parameters<typeof originalDeps>[0], dpi: unknown = 300) => {
    const fresh = originalDeps(options);
    await acceptOriginalPart(fresh.deps, {
      imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 1, totalBytes: 500, grant: GRANT, bytes: pngBytes(500),
    });
    const result = await completeOriginal(fresh.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 1, dpi, grant: GRANT });
    return { result, fresh };
  };
  for (const options of [
    { encoded: null },
    { encoded: { width: 4400, height: 2860 } },   // 12.6 megapixels
    { encoded: { width: 5200, height: 1 } },
    { encoded: { width: 2600, height: 4000 } },   // turned round: not the saved picture
    { encoded: { width: 3000, height: 3000 } },
    // The right shape, but smaller than the widest picture the shop shows (1600 x 1040).
    { encoded: { width: 1500, height: 975 } },
    { encoded: { width: 1599, height: 1039 } },
    { encoded: { width: 200, height: 130 } },
  ]) {
    const { result, fresh } = await finish(options);
    assert.ok(!result.ok && result.status === 422, JSON.stringify(options));
    assert.deepEqual(fresh.recorded, []);
    assert.equal(fresh.objects.has(ORIGINAL_KEY), false);
    assert.equal(fresh.parts.length, 0, "the pieces are thrown away");
  }
  for (const dpi of [0, 29, 1201, 300.5, "300", null]) {
    const { result, fresh } = await finish({}, dpi);
    assert.ok(!result.ok && result.status === 400, String(dpi));
    assert.deepEqual(fresh.recorded, []);
  }
  // Exactly the largest display size is the least that is accepted.
  assert.deepEqual(largestDisplaySize({ width: 2000, height: 1300 }), { width: 1600, height: 1040 });
  assert.deepEqual(largestDisplaySize({ width: 700, height: 1000 }), { width: 700, height: 1000 });
  assert.equal((await finish({ encoded: { width: 1600, height: 1040 } })).result.ok, true);
  // A reduced export (under 300 dpi) of the same shape is accepted, one pixel of rounding too.
  assert.equal((await finish({ encoded: { width: 3001, height: 1950 } }, 150)).result.ok, true);
  assert.equal(sameShape({ width: 4000, height: 2600 }, { width: 2000, height: 1300 }), true);
  assert.equal(sameShape({ width: 2600, height: 4000 }, { width: 2000, height: 1300 }), false);
  assert.equal(sameShape({ width: 0, height: 10 }, { width: 2000, height: 1300 }), false);

  // The real encoder writes a PNG again from the pixels, within limits, with the dpi inside.
  const renditions = withoutComments(read("src/lib/catalog/imageRenditions.ts"));
  assert.match(renditions, /limitInputPixels/);
  assert.match(renditions, /\.png\(/);
  assert.match(renditions, /withPngDpi\(/);
  assert.equal(/\.jpeg\(|\.webp\([^)]*\)[\s\S]*pngOriginal/.test(renditions.slice(renditions.indexOf("export async function pngOriginal"))), false);
});

test("the size of a print original is settled before any piece is stored", async () => {
  // 48 MB at 3.5 MB a piece: fifteen pieces, and that is the most.
  assert.equal(ORIGINAL_MAX_PARTS, Math.ceil(ORIGINAL_MAX_BYTES / ORIGINAL_PART_MAX_BYTES));
  assert.equal(ORIGINAL_MAX_PARTS, 15);
  assert.equal(expectedPartBytes(0, 3, 8_000_000), ORIGINAL_PART_MAX_BYTES);
  assert.equal(expectedPartBytes(2, 3, 8_000_000), 1_000_000);
  assert.equal(expectedPartBytes(0, 1, 77), 77);

  // A file declared larger than the cap: the very first piece is refused, nothing is stored.
  const over = originalDeps();
  const tooBig = await acceptOriginalPart(over.deps, {
    imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 15, totalBytes: ORIGINAL_MAX_BYTES + 1, grant: GRANT,
    bytes: pngBytes(ORIGINAL_PART_MAX_BYTES),
  });
  assert.ok(!tooBig.ok && tooBig.status === 413);
  assert.equal(over.objects.size, 0);
  assert.equal(over.parts.length, 0);
  // The largest allowed file is accepted piece by piece.
  const most = originalDeps();
  const atCap = await acceptOriginalPart(most.deps, {
    imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 15, totalBytes: ORIGINAL_MAX_BYTES, grant: GRANT,
    bytes: pngBytes(ORIGINAL_PART_MAX_BYTES),
  });
  assert.deepEqual(atCap, { ok: true, received: 0 });

  // The first piece fixes the number of pieces and the total; a later piece cannot change them.
  const fixed = originalDeps();
  const total = 2 * ORIGINAL_PART_MAX_BYTES + 10;
  const base = { imageId: IMAGE_ID, uploadKey: UPLOAD, grant: GRANT };
  assert.deepEqual(
    await acceptOriginalPart(fixed.deps, { ...base, part: 0, of: 3, totalBytes: total, bytes: pngBytes(ORIGINAL_PART_MAX_BYTES) }),
    { ok: true, received: 0 }
  );
  const before = fixed.objects.size;
  // Another total (and so another count) for the same upload.
  const changed = await acceptOriginalPart(fixed.deps, {
    ...base, part: 1, of: 4, totalBytes: 3 * ORIGINAL_PART_MAX_BYTES + 10, bytes: pngBytes(ORIGINAL_PART_MAX_BYTES),
  });
  assert.ok(!changed.ok && changed.status === 400);
  const shorter = await acceptOriginalPart(fixed.deps, {
    ...base, part: 1, of: 2, totalBytes: ORIGINAL_PART_MAX_BYTES + 10, bytes: pngBytes(10),
  });
  assert.ok(!shorter.ok && shorter.status === 400);
  assert.equal(fixed.objects.size, before, "a refused piece is not stored");
  // The same piece sent again replaces itself; the total never passes the declared size.
  assert.deepEqual(
    await acceptOriginalPart(fixed.deps, { ...base, part: 0, of: 3, totalBytes: total, bytes: pngBytes(ORIGINAL_PART_MAX_BYTES) }),
    { ok: true, received: 0 }
  );
  assert.equal(fixed.parts.length, 1);
  assert.ok(fixed.parts.reduce((sum, row) => sum + row.sizeBytes, 0) <= total);
  // "Complete" with another count than the pieces declared is refused.
  const wrongCount = await completeOriginal(fixed.deps, { ...base, parts: 1, dpi: 300 });
  assert.ok(!wrongCount.ok && wrongCount.status === 409);

  // The route refuses on the declared size before it reads the body, and the browser sends it.
  const route = withoutComments(read("src/app/api/admin/catalog-images/[id]/original/route.ts"));
  const post = route.slice(route.indexOf("export async function POST("));
  assert.ok(post.indexOf("ORIGINAL_MAX_BYTES") > -1 && post.indexOf("ORIGINAL_MAX_BYTES") < post.indexOf("readBodyCapped("));
  assert.match(withoutComments(read("src/lib/catalog/printOriginalClient.ts")), /&size=\$\{/);
  // Storing a piece and forgetting the one it replaces, and storing the original and
  // forgetting the earlier one, each happen in one database step.
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  for (const name of ["async recordPart(", "async recordOriginal("]) {
    const body = store.slice(store.indexOf(name), store.indexOf(name) + 1600);
    assert.match(body, /\$transaction\(\[/, name);
  }
});

test("only the save that made a sample may store its print original; later it takes the Replace action", async () => {
  const image = (over: Partial<{ saveKey: string | null; createdAt: Date }> = {}) => ({
    id: IMAGE_ID, objectKey: STORED_KEY, mimeType: "image/webp", width: 2000, height: 1300, sizeBytes: 1,
    designId: "design-1", deletedAt: null, saveKey: SAVE, createdAt: new Date(NOW.getTime() - 60_000), ...over,
  });
  const cases: [string, ReturnType<typeof image>, { saveKey?: unknown; replace?: unknown }, boolean, "first" | "replace" | null][] = [
    ["the save itself, a minute later", image(), { saveKey: SAVE }, false, "first"],
    ["upper case key", image(), { saveKey: SAVE.toUpperCase() }, false, "first"],
    ["at the end of the hour", image({ createdAt: new Date(NOW.getTime() - ORIGINAL_FIRST_UPLOAD_WINDOW_MS) }), { saveKey: SAVE }, false, "first"],
    ["after the hour", image({ createdAt: new Date(NOW.getTime() - ORIGINAL_FIRST_UPLOAD_WINDOW_MS - 1) }), { saveKey: SAVE }, false, null],
    ["a picture from the future", image({ createdAt: new Date(NOW.getTime() + 1000) }), { saveKey: SAVE }, false, null],
    ["no key", image(), {}, false, null],
    ["another save's key", image(), { saveKey: UPLOAD }, false, null],
    ["not a key", image(), { saveKey: "save" }, false, null],
    ["a key that is not text", image(), { saveKey: 7 }, false, null],
    ["an older picture with no save key", image({ saveKey: null }), { saveKey: SAVE }, false, null],
    ["an original is already stored", image(), { saveKey: SAVE }, true, null],
    ["Replace, with an original", image(), { replace: true }, true, "replace"],
    ["Replace, long after, on an older picture", image({ saveKey: null, createdAt: new Date(0) }), { replace: true }, false, "replace"],
    ["replace must be exactly true", image(), { replace: "1" }, true, null],
    ["replace must be exactly true (number)", image(), { replace: 1 }, true, null],
  ];
  for (const [name, facts, grant, hasOriginal, expected] of cases) {
    assert.equal(mayStoreOriginal(facts, grant, hasOriginal, NOW), expected, name);
  }

  // A piece without the right is refused before it is stored; so is "complete".
  const stored: StoredOriginalRecord = {
    objectKey: "local-private://catalog-originals/old.png", mimeType: "image/png", width: 4000, height: 2600,
    sizeBytes: 9_000_000, dpi: 300, lossless: true, uploadKey: "33333333-2222-4333-8444-555555555555",
  };
  const piece = { imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 1, totalBytes: 500, bytes: pngBytes(500) };
  const attempts: [Parameters<typeof originalDeps>[0], { saveKey?: unknown; replace?: unknown } | undefined][] = [
    [{}, undefined],
    [{}, {}],
    [{}, { saveKey: UPLOAD }],
    [{ image: { width: 2000, height: 1300, createdAt: new Date(NOW.getTime() - 2 * ORIGINAL_FIRST_UPLOAD_WINDOW_MS) } }, GRANT],
    [{ original: stored }, GRANT],
  ];
  for (const [options, grant] of attempts) {
    const fresh = originalDeps(options);
    const refused = await acceptOriginalPart(fresh.deps, { ...piece, grant });
    assert.ok(!refused.ok && refused.status === 409 && refused.message === ORIGINAL_NOT_ALLOWED_MESSAGE, JSON.stringify(grant));
    assert.equal(fresh.objects.size, 0);
    const finished = await completeOriginal(fresh.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 1, dpi: 300, grant });
    assert.ok(!finished.ok && finished.status === 409);
    assert.deepEqual(fresh.recorded, []);
  }

  // Replace: stored, the earlier file's address handed back for removal, and it is noted.
  const swap = originalDeps({ original: stored });
  assert.deepEqual(await acceptOriginalPart(swap.deps, { ...piece, grant: { replace: true } }), { ok: true, received: 0 });
  const swapped = await completeOriginal(swap.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 1, dpi: 300, grant: { replace: true } });
  assert.ok(swapped.ok);
  assert.deepEqual(swap.replaced, [IMAGE_ID]);
  assert.ok(swap.removed.includes(stored.objectKey));
  // A first upload is not noted as a replacement.
  const firstTime = originalDeps();
  await acceptOriginalPart(firstTime.deps, { ...piece, grant: GRANT });
  assert.ok((await completeOriginal(firstTime.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 1, dpi: 300, grant: GRANT })).ok);
  assert.deepEqual(firstTime.replaced, []);

  // The Studio sends the save's key; the Replace button asks first and is on the admin page only.
  const studio = withoutComments(read("src/components/studio/sample/SampleStudio.tsx"));
  assert.match(studio, /uploadPrintOriginal\([\s\S]{0,300}?\{ saveKey: key \}/);
  const button = withoutComments(read("src/components/catalog/ReplacePrintOriginalButton.tsx"));
  assert.ok(button.indexOf("window.confirm(") > -1 && button.indexOf("window.confirm(") < button.indexOf("uploadPrintOriginal("));
  assert.match(button, /replace: true,/);
  assert.match(read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx"), /<ReplacePrintOriginalButton/);
  for (const file of ["src/app/page.tsx", "src/app/shop/design/[slug]/page.tsx", "src/components/catalog/DesignCard.tsx"]) {
    assert.equal(/ReplacePrintOriginal/.test(read(file)), false, file);
  }
  // A small piece: 300 dpi would give fewer pixels than the shop picture, so the original
  // is exported at the shop picture's size and passes the minimum.
  const smallPiece = { wMm: 76, hMm: 51, marginMm: 0 };
  const print = proofPixels(smallPiece);
  const shop = { width: 2000, height: Math.round((2000 * print.height) / print.width) };
  assert.ok(print.width < 1600, "the case this guards");
  const sized = printOriginalPixels(smallPiece, shop);
  assert.ok(sized.width >= shop.width && sized.height >= shop.height);
  assert.ok(sized.dpi > print.dpi && sized.dpi <= 1200);
  // A piece that already has enough pixels is exported as before.
  const large = { wMm: 300, hMm: 200, marginMm: 0 };
  assert.deepEqual(printOriginalPixels(large, { width: 2000, height: 1333 }), proofPixels(large));
});

test("Download for print: the original when there is one, the stored picture with a note for older samples", async () => {
  const original: StoredOriginalRecord = {
    objectKey: ORIGINAL_KEY, mimeType: "image/png", width: 4000, height: 2600, sizeBytes: 9_000_000, dpi: 300, lossless: true,
    uploadKey: UPLOAD,
  };
  const withOriginal = await originalDownload(originalDeps({ original }).deps, IMAGE_ID);
  assert.ok(withOriginal.ok);
  assert.equal(withOriginal.download.objectKey, ORIGINAL_KEY);
  assert.equal(withOriginal.download.printQuality, true);
  assert.equal(withOriginal.download.parts, 3);
  assert.equal(withOriginal.download.fileName, "thibut-nghia-me-cong-cha-print-4000x2600.png");

  // Saved before print-quality export: the best there is, and it says so.
  const legacy = await originalDownload(originalDeps().deps, IMAGE_ID);
  assert.ok(legacy.ok);
  assert.equal(legacy.download.objectKey, STORED_KEY);
  assert.equal(legacy.download.printQuality, false);
  assert.equal(legacy.download.dpi, null);
  assert.equal(legacy.download.parts, 1);
  assert.equal(legacy.download.fileName, "thibut-nghia-me-cong-cha-print-2000x1300.webp");
  const route = read("src/app/api/admin/catalog-images/[id]/original/route.ts");
  assert.match(route, /note: download\.printQuality \? null : LEGACY_ORIGINAL_NOTE/);
  assert.match(read("src/lib/catalog/printOriginal.ts"), /"Saved before print-quality export; re-save from the Studio for full resolution\."/);

  // Pieces: the right range, the last one shorter, nothing past the end.
  const deps = originalDeps({ original }).deps;
  const piece0 = await originalDownloadPart(deps, IMAGE_ID, 0);
  const piece2 = await originalDownloadPart(deps, IMAGE_ID, 2);
  assert.ok(piece0.ok && piece0.bytes.byteLength === DOWNLOAD_PART_BYTES);
  assert.ok(piece2.ok && piece2.bytes.byteLength === 1_000_000);
  for (const bad of [3, -1, 1.5, "0", null]) {
    const refused = await originalDownloadPart(deps, IMAGE_ID, bad);
    assert.ok(!refused.ok && refused.status === 404, String(bad));
  }
  for (const id of ["nope", `${IMAGE_ID}/..`, undefined]) {
    const refused = await originalDownload(deps, id);
    assert.ok(!refused.ok && refused.status === 404);
  }
  const missing = await originalDownload(originalDeps({ image: null }).deps, IMAGE_ID);
  assert.ok(!missing.ok && missing.status === 404);

  // The file name is safe whatever the design is called.
  const size = { width: 10, height: 20 };
  for (const slug of ['a"b\r\nSet-Cookie: x=1', "../../etc/passwd", "Đức Phật", "x".repeat(300), "", null, "a/b\\c;d"]) {
    const name = printFileName(slug, IMAGE_ID, size, "image/png");
    assert.match(name, /^thibut-[a-z0-9]+(-[a-z0-9]+)*-print-10x20\.png$/, name);
    assert.ok(name.length <= 100);
  }
  assert.equal(printFileName(null, IMAGE_ID, size, "image/png"), "thibut-sample-3f2b6c1e-print-10x20.png");
  assert.equal(printFileName("tam-an", IMAGE_ID, size, "image/jpeg"), "thibut-tam-an-print-10x20.jpg");
});

test("the print original's routes are for a signed-in administrator, and never cached", () => {
  const download = withoutComments(read("src/app/api/admin/catalog-images/[id]/original/route.ts"));
  const complete = withoutComments(read("src/app/api/admin/catalog-images/[id]/original/complete/route.ts"));
  // The access check is the first thing each handler does, before the id is even read.
  for (const name of ["GET", "POST"]) {
    const handler = download.slice(download.indexOf(`export async function ${name}(`));
    assert.match(
      handler,
      /^[^;]*\{\s*try \{\s*await assertAdminApi\(\);\s*\} catch \(error: unknown\) \{\s*if \(error instanceof AdminAuthError\) return notFound\(\);\s*throw error;\s*\}/,
      name
    );
    assert.ok(handler.indexOf("await assertAdminApi()") < handler.indexOf("await params"), name);
  }
  assert.ok(complete.indexOf("await assertAdminApi()") < complete.indexOf("await params"));
  assert.ok(complete.indexOf("await assertAdminApi()") < complete.indexOf("completeOriginal("));
  // Writes come from this site's own pages only, and the body is counted while it is read.
  const post = download.slice(download.indexOf("export async function POST("));
  assert.ok(post.indexOf("sameOrigin(request)") < post.indexOf("readBodyCapped("));
  assert.match(post, /readBodyCapped\(request\.body, ORIGINAL_PART_MAX_BYTES\)/);
  assert.ok(complete.indexOf("sameOrigin(request)") < complete.indexOf("readBodyCapped("));
  for (const source of [download, complete]) {
    assert.match(source, /"Cache-Control": "private, no-store"/);
    assert.match(source, /"X-Content-Type-Options": "nosniff"/);
    assert.match(source, /"X-Robots-Tag": "noindex, nofollow"/);
    assert.equal(/public, max-age|s-maxage/.test(source), false);
    // Someone who is not an administrator learns nothing: the same "not found".
    assert.equal(/status: 401|status: 403/.test(source), false);
  }
  // A print file never comes back as one answer (it is larger than the host allows): only
  // "what is it" and one piece at a time, as plain bytes the browser cannot display.
  assert.equal(/Content-Disposition|inline|readObjectRange\(|download\.objectKey/.test(download), false);
  assert.match(download, /"Content-Type": "application\/octet-stream"/);
  const get = download.slice(download.indexOf("export async function GET("), download.indexOf("export async function POST("));
  assert.match(get, /query\.get\("info"\) === "1"/);
  assert.match(get, /originalDownloadPart\(printOriginalDeps, id, part\)/);
  assert.match(get, /return notFound\(\);\s*\}\s*$/, "with neither, not found");
  // The button is shown on admin pages only.
  const users = ["src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx", "src/components/studio/sample/SampleStudio.tsx"];
  for (const file of users) assert.match(read(file), /<DownloadForPrintButton/, file);
  for (const file of ["src/app/page.tsx", "src/app/shop/design/[slug]/page.tsx", "src/components/catalog/DesignCard.tsx", "src/components/catalog/CatalogPicture.tsx"]) {
    assert.equal(/DownloadForPrint|printOriginal|\/original/.test(read(file)), false, file);
  }
});

// ---------------------------------------------------------------- schema

test("CatalogImageVariant: the store's columns, schema.prisma and migration 0007 agree; 0006 is untouched", () => {
  const schema = read("prisma/schema.prisma");
  const block = /model CatalogImageVariant \{([\s\S]*?)\n\}/.exec(schema);
  assert.ok(block, "model CatalogImageVariant is in schema.prisma");
  const fields = new Map<string, string>();
  for (const line of block[1].split("\n")) {
    const match = /^\s+(\w+)\s+(\w+\??)/.exec(line);
    if (match) fields.set(match[1], match[2]);
  }
  const store = read("src/lib/catalog/catalogImageStore.ts");
  const listed = /CATALOG_IMAGE_VARIANT_COLUMNS = \[([\s\S]*?)\] as const/.exec(store);
  assert.ok(listed);
  const columns = [...listed[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  // `image` is the relation to the picture, not a column.
  assert.deepEqual([...fields.keys()].filter((name) => name !== "image").sort(), [...columns].sort());
  assert.equal(fields.get("dpi"), "Int?");
  assert.equal(fields.get("uploadKey"), "String?");
  assert.match(block[1], /objectKey\s+String\s+@unique/);
  assert.match(block[1], /@@unique\(\[imageId, kind, bucket\]\)/);
  assert.match(block[1], /@@index\(\[kind, createdAt\]\)/);
  assert.equal(fields.get("partsTotal"), "Int?");
  assert.equal(fields.get("totalBytes"), "Int?");
  // The sized files and the original belong to their picture: they go when its row goes.
  assert.match(block[1], /image\s+CatalogImage\s+@relation\(fields: \[imageId\], references: \[id\], onDelete: Cascade\)/);
  const parent = /model CatalogImage \{([\s\S]*?)\n\}/.exec(schema);
  assert.ok(parent);
  assert.match(parent[1], /variants\s+CatalogImageVariant\[\]/);

  const sql = read("prisma/migrations/0007_catalog_image_variants/migration.sql");
  const code = sql.replace(/^--.*$/gm, "");
  for (const column of columns) assert.match(sql, new RegExp(`\\n\\s+"${column}" `), column);
  assert.equal((code.match(/CREATE TABLE/g) ?? []).length, 1);
  assert.match(sql, /CREATE TABLE "CatalogImageVariant"/);
  assert.match(sql, /CREATE UNIQUE INDEX "CatalogImageVariant_objectKey_key" ON "CatalogImageVariant"\("objectKey"\)/);
  assert.match(sql, /CREATE UNIQUE INDEX "CatalogImageVariant_imageId_kind_bucket_key" ON "CatalogImageVariant"\("imageId", "kind", "bucket"\)/);
  assert.match(sql, /CREATE INDEX "CatalogImageVariant_kind_createdAt_idx" ON "CatalogImageVariant"\("kind", "createdAt"\)/);
  assert.match(sql, /"dpi" INTEGER,/);
  assert.match(sql, /"uploadKey" TEXT,/);
  assert.match(sql, /"lossless" BOOLEAN NOT NULL DEFAULT false,/);
  assert.match(sql, /"partsTotal" INTEGER,/);
  assert.match(sql, /"totalBytes" INTEGER,/);
  // Additive only: one new table and its own foreign key; nothing that exists is changed.
  assert.equal(/\b(DROP|TRUNCATE|UPDATE "|DELETE FROM)\b/.test(code), false);
  const alters = code.match(/ALTER TABLE[^;]*;/g) ?? [];
  assert.equal(alters.length, 1);
  assert.match(
    alters[0],
    /^ALTER TABLE "CatalogImageVariant" ADD CONSTRAINT "CatalogImageVariant_imageId_fkey" FOREIGN KEY \("imageId"\) REFERENCES "CatalogImage"\("id"\) ON DELETE CASCADE ON UPDATE CASCADE;$/
  );
  assert.equal(/ALTER TABLE "CatalogImage"[ \n]/.test(code), false, "the CatalogImage table itself is not altered");
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  // 0007 follows 0006 directly, and no later migration touches the image tables.
  assert.equal(migrations[migrations.indexOf("0006_catalog_images") + 1], "0007_catalog_image_variants");
  for (const later of migrations.slice(migrations.indexOf("0007_catalog_image_variants") + 1)) {
    assert.equal(/CatalogImage/.test(read(`prisma/migrations/${later}/migration.sql`)), false, later);
  }
  assert.ok(migrations.includes("0006_catalog_images"));
  assert.equal(/Variant/.test(read("prisma/migrations/0006_catalog_images/migration.sql")), false);
});

// ---------------------------------------------------------------- storage folders

test("which folder a stored file is in is read from its address inside the store, not from text that may sit anywhere", () => {
  const store = "https://abc123.private.blob.vercel-storage.com";
  assert.equal(objectKeyInFolder(`${store}/catalog-images/a-XyZ.webp`, "catalog-images"), true);
  assert.equal(objectKeyInFolder("local-private://catalog-images/a.webp", "catalog-images"), true);
  assert.equal(isCatalogImageObjectKey(`${store}/catalog-images/a.webp`), true);
  assert.equal(isCatalogOriginalObjectKey(`${store}/catalog-originals/a.png`), true);
  assert.equal(isCatalogOriginalPartObjectKey(`${store}/catalog-original-parts/a.bin`), true);
  const refused = [
    // The folder name in the host, the query or the fragment, or deeper in the path.
    "https://catalog-images.example.com/catalog-originals/a.png",
    `${store}/catalog-originals/a.png?x=/catalog-images/`,
    `${store}/catalog-originals/a.png#/catalog-images/a.webp`,
    `${store}/catalog-originals/catalog-images/a.png`,
    `${store}/x/catalog-images/a.webp`,
    `${store}/catalog-images-old/a.webp`,
    // Another host, a public store, plain http, a bare path.
    "https://example.com/catalog-images/a.webp",
    "https://abc123.public.blob.vercel-storage.com/catalog-images/a.webp",
    "https://blob.vercel-storage.com.evil.test/catalog-images/a.webp",
    "http://abc123.private.blob.vercel-storage.com/catalog-images/a.webp",
    "catalog-images/a.webp",
    "/catalog-images/a.webp",
    "local-private://catalog-originals/a.png",
    "local-private://catalog-images/../catalog-originals/a.png",
    "local-private://catalog-images/",
    "",
  ];
  for (const key of refused) assert.equal(isCatalogImageObjectKey(key), false, key);
  for (const key of [7, null, undefined, {}]) assert.equal(isCatalogImageObjectKey(key), false);
});

// ---------------------------------------------------------------- the proof's display copy

test("a proof's display copy is made once, kept privately beside the proof, and read from there afterwards", async () => {
  const sourceKey = "https://abc123.private.blob.vercel-storage.com/custom-request-proofs/front-AbC123.png";
  const displayKey = proofDisplayKey(sourceKey) as string;
  assert.match(displayKey, /^https:\/\/abc123\.private\.blob\.vercel-storage\.com\/custom-request-proof-display\/[0-9a-f]{64}\.webp$/);
  assert.equal(proofDisplayKey(sourceKey), displayKey, "the same proof, the same address");
  assert.notEqual(proofDisplayKey(sourceKey.replace("AbC123", "AbC124")), displayKey);
  assert.equal(displayKey.includes("front-AbC123"), false, "the proof's own name is not in it");
  assert.match(
    proofDisplayKey("local-private://custom-request-proofs/p.png") as string,
    /^local-private:\/\/custom-request-proof-display\/[0-9a-f]{64}\.webp$/
  );
  // Only a proof file in private storage has a copy.
  for (const key of [
    "https://abc123.private.blob.vercel-storage.com/custom-request-photos/a.jpg",
    "https://abc123.public.blob.vercel-storage.com/custom-request-proofs/a.png",
    "https://example.com/custom-request-proofs/a.png",
    "local-private://custom-request-photos/a.jpg",
    "local-private://custom-request-proofs/../x/a.png",
    "custom-request-proofs/a.png", "", null, 7,
  ]) {
    assert.equal(proofDisplayKey(key), null, String(key));
  }

  function fake(options: { render?: () => Uint8Array | null; write?: boolean } = {}) {
    const kept = new Map<string, Uint8Array>();
    const count = { render: 0, write: 0, source: 0, readCopy: 0 };
    let now = 1_000_000;
    const display = createProofDisplay({
      async readCopy(key) { count.readCopy += 1; return kept.get(key) ?? null; },
      async writeCopy(key, bytes) {
        count.write += 1;
        if (options.write === false) return false;
        kept.set(key, bytes);
        return true;
      },
      async render() {
        count.render += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return options.render ? options.render() : new Uint8Array([4, 5, 6]);
      },
      now: () => now,
    });
    const source = async () => { count.source += 1; return new Uint8Array([1, 2, 3]); };
    return { display, kept, count, source, pass: (ms: number) => { now += ms; } };
  }

  // The first view makes and stores it; every later view reads it and renders nothing.
  const once = fake();
  const first = await once.display(sourceKey, once.source);
  assert.deepEqual(first, { kind: "copy", bytes: new Uint8Array([4, 5, 6]), mimeType: "image/webp", made: true });
  assert.deepEqual([...once.kept.keys()], [displayKey]);
  for (let view = 0; view < 5; view += 1) {
    const later = await once.display(sourceKey, once.source);
    assert.ok(later && later.kind === "copy" && later.made === false);
  }
  assert.equal(once.count.render, 1);
  assert.equal(once.count.write, 1);
  assert.equal(once.count.source, 1, "the full proof file is read once, to make the copy");
  // Another server process (nothing in memory) finds the stored copy too.
  const second = fake();
  second.kept.set(displayKey, new Uint8Array([4, 5, 6]));
  const found = await second.display(sourceKey, second.source);
  assert.ok(found && found.kind === "copy" && !found.made);
  assert.deepEqual(second.count, { render: 0, write: 0, source: 0, readCopy: 1 });

  // Several views at the same moment: one render, one write.
  const crowd = fake();
  const answers = await Promise.all(Array.from({ length: 6 }, () => crowd.display(sourceKey, crowd.source)));
  assert.ok(answers.every((answer) => answer && answer.kind === "copy"));
  assert.equal(crowd.count.render, 1);
  assert.equal(crowd.count.write, 1);

  // It cannot be made: the proof file itself is sent, and no new attempt for five minutes.
  const broken = fake({ render: () => null });
  for (let view = 0; view < 4; view += 1) {
    assert.deepEqual(await broken.display(sourceKey, broken.source), { kind: "source", bytes: new Uint8Array([1, 2, 3]) });
  }
  assert.equal(broken.count.render, 1);
  assert.equal(broken.count.write, 0);
  broken.pass(PROOF_DISPLAY_RETRY_MS);
  await broken.display(sourceKey, broken.source);
  assert.equal(broken.count.render, 2);
  // It was made but could not be stored: this view still gets the copy; the next waits.
  const unsaved = fake({ write: false });
  const shown = await unsaved.display(sourceKey, unsaved.source);
  assert.ok(shown && shown.kind === "copy" && shown.made);
  assert.deepEqual(await unsaved.display(sourceKey, unsaved.source), { kind: "source", bytes: new Uint8Array([1, 2, 3]) });
  assert.equal(unsaved.count.render, 1);
  // A file that is not a proof gets no stored copy; a missing proof file is "not found".
  const other = fake();
  assert.deepEqual(await other.display("local-private://custom-request-photos/a.jpg", other.source), { kind: "source", bytes: new Uint8Array([1, 2, 3]) });
  assert.deepEqual(other.count, { render: 0, write: 0, source: 1, readCopy: 0 });
  assert.equal(await fake().display(sourceKey, async () => null), null);

  // The route checks the customer's link and the proof before anything is read, sends it
  // private and uncached, and removing a proof file removes its copy first.
  const route = withoutComments(read("src/app/r/[token]/files/[proofId]/route.ts"));
  assert.ok(route.indexOf("customerProofSource(deps, token, proofId)") < route.indexOf("proofDisplayCopy("));
  assert.match(route, /"Cache-Control": "private, no-store"/);
  const files = withoutComments(read("src/lib/custom-orders/private-files.ts"));
  const remove = files.slice(files.indexOf("async remove(objectKey)"));
  assert.match(remove, /const displayKey = proofDisplayKey\(objectKey\);\s*if \(displayKey && !\(await removeOne\(displayKey\)\)\) return false;\s*return removeOne\(objectKey\);/);
  const wiring = withoutComments(read("src/lib/catalog/proofDisplay.ts"));
  assert.match(wiring, /writeCopy: \(displayKey, bytes\) => putPrivateObjectAt\(displayKey, bytes, "image\/webp"\)/);
  assert.equal(/new Map|kept\.set/.test(wiring), false, "no copy is held in memory");
  const objects = withoutComments(read("src/lib/catalog/catalogObjects.ts"));
  const put = objects.slice(objects.indexOf("export async function putPrivateObjectAt"), objects.indexOf("export async function readPrivateObject"));
  assert.match(put, /access: "private"/);
  assert.match(put, /addRandomSuffix: false/);
});
