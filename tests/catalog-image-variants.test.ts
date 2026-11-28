/**
 * Catalog picture sizes (CO-16): small files for the shop, the print original for the
 * administrator only. The fixed widths, the never-enlarge rule, which file the public route
 * sends, that the print original cannot be reached publicly, single-flight making of a
 * missing file, the picture component's loader, the print original's upload and download
 * rules with fakes, and schema.prisma against migration 0007.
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
  catalogImageVariantUrl,
  catalogVariantKind,
  catalogVariantSize,
  catalogWidthFor,
  isCatalogImageObjectKey,
  isCatalogOriginalObjectKey,
  isCatalogOriginalPartObjectKey,
  parseCatalogWidth,
  storedCatalogImage,
  type CatalogPublicWidth,
} from "@/lib/catalog/catalogImages";
import {
  serveCatalogImage,
  type CatalogVariantRecord,
  type ServeCatalogImageDeps,
} from "@/lib/catalog/serveCatalogImage";
import { createSingleFlight } from "@/lib/catalog/singleFlight";
import {
  DOWNLOAD_PART_BYTES,
  ORIGINAL_MAX_BYTES,
  ORIGINAL_MAX_PARTS,
  ORIGINAL_PART_MAX_BYTES,
  acceptOriginalPart,
  completeOriginal,
  isPng,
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

  const picture = withoutComments(read("src/components/catalog/CatalogPicture.tsx"));
  assert.match(read("src/components/catalog/CatalogPicture.tsx"), /^"use client";/);
  assert.match(picture, /loader=\{stored \? catalogImageLoader : undefined\}/);
  assert.match(picture, /\bfill\b/);
  assert.match(picture, /sizes=\{sizes\}/);
  assert.match(picture, /priority=\{priority\}/);
  assert.equal(/unoptimized/.test(picture), false);
  // Each place says how wide the picture is drawn; only the first picture on a page is eager.
  const card = withoutComments(read("src/components/catalog/DesignCard.tsx"));
  assert.match(card, /sizes="\(max-width: 640px\) 100vw, \(max-width: 1280px\) 50vw, 33vw"/);
  assert.match(card, /priority = false,/);
  assert.match(card, /priority=\{priority\}/);
  assert.match(withoutComments(read("src/app/design/[slug]/page.tsx")), /priority=\{index === 0\}/);
  assert.match(withoutComments(read("src/app/page.tsx")), /sizes="\(max-width: 768px\) 100vw, 50vw"/);
  assert.match(withoutComments(read("src/app/design/[slug]/page.tsx")), /sizes="\(max-width: 1024px\) 100vw, 50vw"/);
  const thumb = withoutComments(read("src/components/catalog/CatalogThumb.tsx"));
  assert.match(thumb, /sizes=\{sizes\}/);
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
}) {
  const calls: string[] = [];
  const deps: ServeCatalogImageDeps = {
    async findImage(id) {
      calls.push(`find:${id}`);
      return { ...FACTS, objectKey: STORED_KEY, deletedAt: null };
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
        // The shop still gets a picture: the stored display picture, never the original.
        assert.ok(sent.ok && !sent.notModified);
        assert.equal(sent.etag, catalogImageEtag(SHA));
        assert.deepEqual(reads(calls), [`read:${STORED_KEY}`], JSON.stringify(disguise));
      }
    }
  }
  // A display file recorded for another width is not used for this one either.
  const crossed = serveDeps({ found: () => variantFor(1600) });
  await serveCatalogImage(crossed.deps, IMAGE_FILE, null, 480);
  assert.deepEqual(reads(crossed.calls), [`read:${STORED_KEY}`]);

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

  // When the file cannot be made the shop still shows the stored display picture.
  const broken = serveDeps({ found: () => null });
  broken.deps.makeVariant = async () => { throw new Error("image library missing"); };
  const fallback = await serveCatalogImage(broken.deps, IMAGE_FILE, null, 480);
  assert.ok(fallback.ok && !fallback.notModified);
  assert.deepEqual(reads(broken.calls), [`read:${STORED_KEY}`]);

  // The store makes files through the single flight, keyed by picture and width, and saving
  // a sample makes them straight away.
  const store = withoutComments(read("src/lib/catalog/catalogImageStore.ts"));
  assert.match(store, /variantFlight\(`\$\{image\.id\}:\$\{width\}`/);
  const save = withoutComments(read("src/app/api/admin/studio/samples/route.ts"));
  assert.match(save, /ensureCatalogImageVariants\(/);
});

// ---------------------------------------------------------------- the print original

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function pngBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size).fill(7);
  bytes.set(PNG_HEAD);
  return bytes;
}

function originalDeps(options: {
  image?: { width: number; height: number; deletedAt?: Date | null; designId?: string | null } | null;
  encoded?: { width: number; height: number } | null;
  original?: StoredOriginalRecord | null;
  slug?: string | null;
} = {}) {
  const objects = new Map<string, Uint8Array>();
  const parts: (OriginalPartRecord & { uploadKey: string })[] = [];
  const removed: string[] = [];
  const recorded: { objectKey: string; width: number; height: number; dpi: number }[] = [];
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
      parts.push({ uploadKey: input.uploadKey, part: input.part, objectKey: input.objectKey, sizeBytes: input.sizeBytes });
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
      return [];
    },
    async findOriginal() {
      return options.original ?? null;
    },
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
  return { deps, objects, parts, removed, recorded };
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
  assert.deepEqual(
    await acceptOriginalPart(good.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 2, bytes: first }),
    { ok: true, received: 0 }
  );
  // Complete before every piece arrived: refused, nothing stored.
  const early = await completeOriginal(good.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 2, dpi: 300 });
  assert.ok(!early.ok && early.status === 409);
  assert.equal(good.recorded.length, 0);
  assert.deepEqual(
    await acceptOriginalPart(good.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, part: 1, of: 2, bytes: last }),
    { ok: true, received: 1 }
  );
  const done = await completeOriginal(good.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 2, dpi: 300 });
  assert.deepEqual(done, { ok: true, width: 4000, height: 2600, sizeBytes: 64, dpi: 300 });
  assert.deepEqual(good.recorded, [{ objectKey: ORIGINAL_KEY, width: 4000, height: 2600, dpi: 300 }]);
  assert.ok(good.recorded.every((row: { objectKey: string }) => isCatalogOriginalObjectKey(row.objectKey)));
  assert.equal(good.parts.length, 0, "the pieces are forgotten");
  assert.equal(good.removed.length, 2, "and their files removed");

  // Refused pieces. Nothing is stored for any of them.
  const part = (over: Record<string, unknown>) => {
    const fresh = originalDeps(over.image === null ? { image: null } : {});
    return acceptOriginalPart(fresh.deps, {
      imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 1, bytes: pngBytes(100), ...over,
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
    [{ bytes: pngBytes(ORIGINAL_PART_MAX_BYTES + 1) }, 413],
    // A piece that is not the last must be full, so the total cannot creep past the cap.
    [{ of: 2, bytes: pngBytes(100) }, 400],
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
  const gone = await acceptOriginalPart(deleted.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 1, bytes: pngBytes(100) });
  assert.ok(!gone.ok && gone.status === 404);

  // Refused at completion: unreadable, too many pixels, too long a side, another shape, bad dpi.
  const finish = async (options: Parameters<typeof originalDeps>[0], dpi: unknown = 300) => {
    const fresh = originalDeps(options);
    await acceptOriginalPart(fresh.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, part: 0, of: 1, bytes: pngBytes(500) });
    const result = await completeOriginal(fresh.deps, { imageId: IMAGE_ID, uploadKey: UPLOAD, parts: 1, dpi });
    return { result, fresh };
  };
  for (const options of [
    { encoded: null },
    { encoded: { width: 4400, height: 2860 } },   // 12.6 megapixels
    { encoded: { width: 5200, height: 1 } },
    { encoded: { width: 2600, height: 4000 } },   // turned round: not the saved picture
    { encoded: { width: 3000, height: 3000 } },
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

test("Download for print: the original when there is one, the stored picture with a note for older samples", async () => {
  const original: StoredOriginalRecord = {
    objectKey: ORIGINAL_KEY, mimeType: "image/png", width: 4000, height: 2600, sizeBytes: 9_000_000, dpi: 300, lossless: true,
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
  assert.match(download, /"Content-Disposition": `attachment; filename="\$\{download\.fileName\}"`/);
  assert.equal(/inline/.test(download), false);
  // The button is shown on admin pages only.
  const users = ["src/app/adm/admin/(panel)/catalog/designs/page.tsx", "src/components/studio/sample/SampleStudio.tsx"];
  for (const file of users) assert.match(read(file), /<DownloadForPrintButton/, file);
  for (const file of ["src/app/page.tsx", "src/app/design/[slug]/page.tsx", "src/components/catalog/DesignCard.tsx", "src/components/catalog/CatalogPicture.tsx"]) {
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
  assert.deepEqual([...fields.keys()].sort(), [...columns].sort());
  assert.equal(fields.get("dpi"), "Int?");
  assert.equal(fields.get("uploadKey"), "String?");
  assert.match(block[1], /objectKey\s+String\s+@unique/);
  assert.match(block[1], /@@unique\(\[imageId, kind, bucket\]\)/);
  assert.match(block[1], /@@index\(\[kind, createdAt\]\)/);
  assert.equal(/@relation/.test(block[1]), false, "no foreign key, so CatalogImage is not changed");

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
  // Additive only: one new table, no change to anything that exists.
  assert.equal(/\b(DROP|ALTER|DELETE|UPDATE|TRUNCATE|REFERENCES|FOREIGN)\b/.test(code), false);
  assert.equal(/"CatalogImage"[ (]/.test(code), false);
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  assert.equal(migrations[migrations.length - 1], "0007_catalog_image_variants");
  assert.ok(migrations.includes("0006_catalog_images"));
  assert.equal(/Variant/.test(read("prisma/migrations/0006_catalog_images/migration.sql")), false);
});
