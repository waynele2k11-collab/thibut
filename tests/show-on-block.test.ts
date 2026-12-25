/**
 * "Show on block" (keepsake editor) and the sample wording of 7 Dec 2026.
 *
 * The founder's rules: catalog pictures are samples; after Thi Bút designs and the customer
 * approves, they can expect the same product; pictures are as realistic as we can make them.
 * So the product picture is drawn by our own code from the real artwork, and the words say
 * "sample design" for the catalog and "your design" for a proof.
 *
 * After the review of 7 Dec 2026 (docs/SHOW_ON_BLOCK_REVIEW.md): the promise is about content
 * (the same photo, wording and layout) and no sentence claims more than every proof can back.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import { sampleNoteKind } from "@/lib/custom-orders/template-rules";
import {
  BLOCK_BACKDROPS,
  BLOCK_PICTURE_LONG_PX,
  DEFAULT_BLOCK_THICKNESS_MM,
  EDGE_ANGLE_DEG,
  EDGE_DEPTH_FACTOR,
  blockCaption,
  blockPictureLayout,
  blockPictureRefusal,
  blockThicknessOf,
  captionBandSpec,
  captionLocaleFor,
  faintColourCount,
  PROOF_CAPTIONS,
  proofPictureRefusal,
  SAMPLE_CAPTIONS,
  SAMPLE_FOOT_CLEAR,
  sizeLineText,
} from "@/lib/keepsake-editor/block-view";
import { CLEAR_FILM_WARNING } from "@/lib/keepsake-editor/color";
import { CONCEPT_BAND_LINES } from "@/lib/keepsake-editor/marks";
import { blockPictureFileName, sceneHash } from "@/lib/keepsake-editor/filenames";
import { resolveSheet } from "@/lib/keepsake-editor/units";
import { dimensionsText } from "@/lib/catalog/sizeLabel";
import { reduce } from "@/lib/keepsake-editor/reducer";
import { emptyScene, parseProjectFile, serializeProject } from "@/lib/keepsake-editor/scene";
import { STANDARD_KEEPSAKE_SIZES } from "@/lib/catalog/sizeLabel";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const near = (a: number, b: number, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;

const SAMPLE = blockCaption("sample", "en");
const PROOF = blockCaption("proof", "en");

test("block picture: the face keeps the piece's proportions, and the edge is the thickness at one stated factor", () => {
  const pieces = [
    ...STANDARD_KEEPSAKE_SIZES.map((size) => ({ w: size.widthMm, h: size.heightMm })),
    // Each standard size the other way round, and a custom size.
    ...STANDARD_KEEPSAKE_SIZES.map((size) => ({ w: size.heightMm, h: size.widthMm })),
    { w: 76, h: 210 },
    { w: 300, h: 90 },
  ];
  assert.ok(pieces.length >= 10);
  for (const piece of pieces) {
    for (const thicknessMm of [3, 12, DEFAULT_BLOCK_THICKNESS_MM, 50]) {
      for (const kind of ["sample", "proof"] as const) {
        for (const sizeLine of [true, false]) {
          const layout = blockPictureLayout({ kind, pieceWmm: piece.w, pieceHmm: piece.h, thicknessMm, sizeLine, caption: kind === "sample" ? SAMPLE : PROOF });
          const label = `${kind} ${piece.w}x${piece.h}, ${thicknessMm} mm`;
          // One scale for width and height: the artwork is never stretched.
          assert.ok(near(layout.face.w / piece.w, layout.pxPerMm), `${label}: face width`);
          assert.ok(near(layout.face.h / piece.h, layout.pxPerMm), `${label}: face height`);
          assert.ok(near(layout.face.w / layout.face.h, piece.w / piece.h), `${label}: proportions`);
          // The edge recedes by the real thickness at the same scale, times the one factor.
          const edge = Math.hypot(layout.edge.dx, layout.edge.dy);
          assert.ok(near(edge, thicknessMm * layout.pxPerMm * EDGE_DEPTH_FACTOR, 1e-6), `${label}: edge length`);
          assert.ok(near(Math.atan2(layout.edge.dy, layout.edge.dx), (EDGE_ANGLE_DEG * Math.PI) / 180), `${label}: edge angle`);
          // A sample is always 3:2, the shape the shop shows; a proof is 3:2 for a wide piece, 4:5 otherwise.
          const landscape = kind === "sample" || piece.w > piece.h * 1.05;
          assert.equal(Math.max(layout.canvasW, layout.canvasH), BLOCK_PICTURE_LONG_PX);
          assert.ok(near(layout.canvasW / layout.canvasH, landscape ? 3 / 2 : 4 / 5, 0.001), `${label}: picture shape`);
          // The band is at the head; the block and its ruler stay below it and inside the picture.
          assert.ok(layout.face.y - layout.edge.dy >= layout.bandH, `${label}: below the band`);
          assert.ok(layout.face.x >= 0, `${label}: left`);
          assert.ok(layout.face.x + layout.face.w + layout.edge.dx <= layout.canvasW + 1e-6, `${label}: right`);
          const lowest = layout.ruler ? layout.ruler.y + layout.ruler.tick : layout.face.y + layout.face.h;
          assert.ok(lowest <= layout.canvasH, `${label}: foot`);
          // A sample leaves its foot empty: the shop's badge sits in the bottom left corner there.
          if (kind === "sample") {
            assert.ok(lowest <= layout.canvasH * (1 - SAMPLE_FOOT_CLEAR) + 1, `${label}: clear of the badge`);
          }
          assert.equal(layout.ruler === null, !sizeLine);
          if (layout.ruler) {
            // The ruler is exactly as wide as the block's face, and the size line is the band's last line.
            assert.ok(near(layout.ruler.x1 - layout.ruler.x0, layout.face.w));
            assert.equal(layout.bandLines.at(-1), sizeLineText(piece.w, piece.h, thicknessMm));
          } else {
            assert.equal(layout.bandLines.some((line) => /not to scale/.test(line)), false);
          }
        }
      }
    }
  }
  // A proof gives the artwork most of the frame.
  const proof = blockPictureLayout({ kind: "proof", pieceWmm: 102, pieceHmm: 152, thicknessMm: 25, sizeLine: true, caption: PROOF });
  assert.ok(proof.face.h / (proof.canvasH - proof.bandH) > 0.8, "the face fills most of a proof picture");
  // A thicker block shows a deeper edge, in proportion, when the scale is the same.
  const thin = blockPictureLayout({ kind: "proof", pieceWmm: 102, pieceHmm: 152, thicknessMm: 10, sizeLine: false, caption: SAMPLE });
  const thick = blockPictureLayout({ kind: "proof", pieceWmm: 102, pieceHmm: 152, thicknessMm: 40, sizeLine: false, caption: SAMPLE });
  assert.ok(near((thick.edge.dx / thick.pxPerMm) / (thin.edge.dx / thin.pxPerMm), 4, 1e-6));
  // Out-of-range thickness is held to the limits, never drawn as given.
  const held = blockPictureLayout({ kind: "sample", pieceWmm: 102, pieceHmm: 102, thicknessMm: 500, sizeLine: true, caption: SAMPLE });
  assert.match(held.bandLines.at(-1) ?? "", /5 cm\) thick\. Edge not to scale\.$/);
});

test("block picture: the real size uses the shop's own numbers, and says the edge is not to scale", () => {
  // The same numbers as the size list on the site: 4 × 6 in is "10 × 15 cm" there, so here too.
  assert.equal(sizeLineText(102, 152, 25), "4 × 6 in (10 × 15 cm), 1 in (2.5 cm) thick. Edge not to scale.");
  assert.equal(sizeLineText(102, 152, 25, "vi"), "4 × 6 in (10 × 15 cm), dày 1 in (2.5 cm). Cạnh không theo tỉ lệ.");
  for (const size of STANDARD_KEEPSAKE_SIZES) {
    const shop = dimensionsText({ widthMm: size.widthMm, heightMm: size.heightMm });
    assert.ok(shop, "the shop has words for every standard size");
    assert.ok(sizeLineText(size.widthMm, size.heightMm, 25).startsWith(`${shop}, `), `${shop}: one formatter`);
  }
  assert.match(read("src/lib/keepsake-editor/block-view.ts"), /import \{[^}]*dimensionsText[^}]*\} from "\.\.\/catalog\/sizeLabel";/);
  // The size is on unless it is switched off, for a sample and for a proof.
  const panel = read("src/components/keepsake-editor/BlockPicturePanel.tsx");
  assert.match(panel, /const \[sizeLine, setSizeLine\] = useState\(true\);/);
  assert.match(read("src/components/keepsake-editor/export.ts"), /sizeLine: options\.sizeLine,/);
});

test("block picture: thickness and the white-ink tick are kept in the project and never change the films' job code", () => {
  const start = emptyScene(102, 152, 3);
  assert.equal("blockThicknessMm" in start, false, "a new project carries no thickness until it is changed");
  assert.equal("whiteInkBehind" in start, false, "white ink is off until it is ticked");
  assert.equal(blockThicknessOf(start), DEFAULT_BLOCK_THICKNESS_MM);
  const set = reduce(start, { type: "setBlockThickness", thicknessMm: 19 });
  assert.equal(blockThicknessOf(set), 19);
  assert.equal(blockThicknessOf(parseProjectFile(serializeProject(set))), 19, "kept in the project file");
  for (const bad of [2, 51, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(reduce(start, { type: "setBlockThickness", thicknessMm: bad }), start);
  }
  assert.throws(() => parseProjectFile(JSON.stringify({ ...start, blockThicknessMm: 80 })));
  // A project saved before this existed still opens.
  assert.equal(blockThicknessOf(parseProjectFile(serializeProject(start))), DEFAULT_BLOCK_THICKNESS_MM);

  const ticked = reduce(start, { type: "setWhiteInkBehind", whiteInkBehind: true });
  assert.equal(ticked.whiteInkBehind, true);
  assert.equal(parseProjectFile(serializeProject(ticked)).whiteInkBehind, true, "saved with the project");
  const cleared = reduce(ticked, { type: "setWhiteInkBehind", whiteInkBehind: false });
  assert.equal("whiteInkBehind" in cleared, false);
  assert.throws(() => parseProjectFile(JSON.stringify({ ...start, whiteInkBehind: false })));
  // The films are the same whatever these two say, so their job code is too.
  assert.equal(sceneHash(start), sceneHash(set));
  assert.equal(sceneHash(start), sceneHash(ticked));
  assert.equal(sceneHash(start), sceneHash(reduce(ticked, { type: "setBlockThickness", thicknessMm: 40 })));
  assert.notEqual(sceneHash(start), sceneHash(emptyScene(102, 152, 4)), "a real change to the films still changes it");
});

test("block picture: the caption follows the kind of picture, what the sample is for, and the language", () => {
  assert.deepEqual(blockCaption("sample", "en"), ["Sample design.", "Yours is made with your own photo."]);
  assert.deepEqual(blockCaption("sample", "en", "personalized"), ["Sample design.", "Yours is made with your own photo."]);
  assert.deepEqual(blockCaption("sample", "en", "ready-made"), ["Sample design.", "Made to order."]);
  assert.deepEqual(blockCaption("proof", "en"), ["Your design.", "Your piece is made with the same photo, wording and layout."]);
  // What a sample is for never changes a proof's line.
  assert.deepEqual(blockCaption("proof", "en", "ready-made"), blockCaption("proof", "en"));
  assert.deepEqual(blockCaption("sample", "vi"), ["Mẫu tham khảo.", "Sản phẩm của bạn được làm với ảnh của chính bạn."]);
  assert.deepEqual(blockCaption("sample", "vi", "ready-made"), ["Mẫu tham khảo.", "Làm theo đơn đặt hàng."]);
  assert.deepEqual(blockCaption("proof", "vi"), ["Bản thiết kế của bạn.", "Sản phẩm của bạn được làm với cùng ảnh, lời chữ và bố cục."]);
  assert.equal(captionLocaleFor("Vietnamese"), "vi");
  for (const other of ["English", "Not recorded", "", null, undefined, "vietnamese"]) assert.equal(captionLocaleFor(other), "en");
  const every = [
    ...Object.values(SAMPLE_CAPTIONS).flatMap((byLocale) => Object.values(byLocale)),
    ...Object.values(PROOF_CAPTIONS),
  ];
  assert.equal(every.length, 6);
  for (const sentences of every) {
    const text = sentences.join(" ");
    assert.equal(text, text.normalize("NFC"));
    // No caption calls the picture a concept or a render, claims "exactly", or names a material or a method.
    assert.equal(/concept|render|simulat|engrav|exactly|acrylic|resin|printed|ý tưởng|khắc|mô phỏng|đúng như|đúng theo|\bin\b/i.test(text), false, text);
  }
  // A sample's language is chosen in the panel (English first), never taken from a request.
  const panel = read("src/components/keepsake-editor/BlockPicturePanel.tsx");
  assert.match(panel, /const \[sampleLocale, setSampleLocale\] = useState<CaptionLocale>\("en"\);/);
  assert.match(panel, /const shownLocale = showing === "proof" \? proofLocale : sampleLocale;/);
  assert.match(read("src/components/keepsake-editor/KeepsakeEditor.tsx"), /captionLocale: kind === "proof" \? proofLocale : choice\.sampleLocale,/);
  // The band: the caption on one line on a wide picture, two on a narrow one, then the size line.
  const wide = captionBandSpec(2000, PROOF);
  assert.deepEqual(wide.lines, ["Your design. Your piece is made with the same photo, wording and layout."]);
  const sized = captionBandSpec(2000, PROOF, sizeLineText(102, 152, 25));
  assert.deepEqual(sized.lines, [PROOF.join(" "), "4 × 6 in (10 × 15 cm), 1 in (2.5 cm) thick. Edge not to scale."]);
  const narrow = captionBandSpec(300, blockCaption("sample", "vi"));
  assert.deepEqual(narrow.lines, [...blockCaption("sample", "vi")]);
  assert.ok(narrow.fontPx >= 7);
});

test("block picture: file names carry the job code, and a proof carries the request number only", () => {
  assert.equal(blockPictureFileName("20261207-1805-a3f9", "sample"), "keepsake-20261207-1805-a3f9-sample-on-block.png");
  assert.equal(blockPictureFileName("20261207-1805-a3f9", "proof", "TB-000123"), "keepsake-20261207-1805-a3f9-proof-on-block-TB-000123.png");
  assert.equal(blockPictureFileName("20261207-1805-a3f9", "proof", null), "keepsake-20261207-1805-a3f9-proof-on-block.png");
  // A sample never carries a request number; odd characters never reach the name.
  assert.equal(blockPictureFileName("20261207-1805-a3f9", "sample", "TB-000123"), "keepsake-20261207-1805-a3f9-sample-on-block.png");
  assert.equal(blockPictureFileName("x/../y", "proof", "TB 12/../Nguyễn"), "keepsake-00000000-0000-0000-proof-on-block-TB12Nguyn.png");
});

test("block picture: nothing is downloaded while a block stops export or warnings are unread (the films' rule)", () => {
  const ok = { hasSheet: true, hasArtwork: true, blocking: 0, warnings: 0, warningsAccepted: true };
  assert.equal(blockPictureRefusal(ok), null);
  assert.equal(blockPictureRefusal({ ...ok, warnings: 2, warningsAccepted: true }), null);
  assert.match(blockPictureRefusal({ ...ok, blocking: 1 }) ?? "", /^One block stops export\./);
  assert.match(blockPictureRefusal({ ...ok, blocking: 3 }) ?? "", /^3 blocks stop export\./);
  assert.match(blockPictureRefusal({ ...ok, warnings: 1, warningsAccepted: false }) ?? "", /Download anyway/);
  assert.match(blockPictureRefusal({ ...ok, hasArtwork: false }) ?? "", /Add text or an image/);
  assert.match(blockPictureRefusal({ ...ok, hasSheet: false }) ?? "", /piece size/);
  // The editor sends every block-picture download through the same gate as the films.
  const editor = read("src/components/keepsake-editor/KeepsakeEditor.tsx");
  assert.match(editor, /if \(!sheet \|\| busy \|\| blocksExport\(issues\) \|\| !accepted\) return;/);
  assert.match(editor, /const downloadBlockPicture = [\s\S]{0,320}void runExport\(/);
  assert.match(editor, /await assertFontsReady\(job\.scene, assets/);
  const panel = read("src/components/keepsake-editor/BlockPicturePanel.tsx");
  assert.match(panel, /const blocked = busy \|\| refusal !== null \|\| fontsPending;/);
  for (const note of ["BLOCK_PICTURE_COLOUR_NOTE", "BLOCK_PICTURE_FONT_NOTE", "BLOCK_PICTURE_ATTACH_NOTE", "BLOCK_PICTURE_SHOP_NOTE"]) {
    assert.match(panel, new RegExp(`\\{[^}]*${note}`));
  }
});

test("proof picture: light colours without white ink get no proof picture, and Download anyway does not lift that", () => {
  assert.equal(proofPictureRefusal({ whiteInkBehind: false, faintColours: 0 }), null);
  assert.equal(proofPictureRefusal({ whiteInkBehind: true, faintColours: 3 }), null);
  const one = proofPictureRefusal({ whiteInkBehind: false, faintColours: 1 }) ?? "";
  assert.match(one, /^One text block uses a light colour/);
  // The reason, and what to do about it.
  assert.match(one, /White ink is printed behind the artwork/);
  assert.match(one, /darken the colour/);
  assert.match(proofPictureRefusal({ whiteInkBehind: false, faintColours: 4 }) ?? "", /^4 text blocks use a light colour/);
  // It counts the editor's existing faint-colour warning, and nothing else.
  assert.equal(faintColourCount([{ message: CLEAR_FILM_WARNING }, { message: "Something else." }, { message: CLEAR_FILM_WARNING }]), 2);
  assert.equal(faintColourCount([]), 0);
  // "Download anyway" is no part of the rule: the refusal takes only the tick and the count.
  const rule = read("src/lib/keepsake-editor/block-view.ts").match(/export function proofPictureRefusal[\s\S]*?\n}/)?.[0] ?? "";
  assert.ok(rule.length > 0);
  assert.equal(/accept|warningsAccepted/.test(rule.replace(/“[^”]*”/g, "")), false);
  const editor = read("src/components/keepsake-editor/KeepsakeEditor.tsx");
  assert.match(editor, /const proofRefusal = proofPictureRefusal\(\{\s+whiteInkBehind: scene\.whiteInkBehind === true,\s+faintColours: faintColourCount\(issues\),\s+\}\);/);
  // Refused in the handler itself, not only by a disabled button.
  assert.match(editor, /if \(kind === "proof" && proofRefusal !== null\) return;/);
  const panel = read("src/components/keepsake-editor/BlockPicturePanel.tsx");
  assert.match(panel, /const proofBlocked = blocked \|\| proofRefusal !== null;/);
  assert.match(panel, /disabled=\{proofBlocked\}/);
  assert.match(panel, /label="White ink is printed behind the artwork"/);
  assert.match(panel, /dispatch\(\{ type: "setWhiteInkBehind", whiteInkBehind \}\)/);
  // A disabled button points at its reason.
  assert.match(panel, /aria-describedby=\{blocked \? reasonId : undefined\}/);
  assert.match(panel, /aria-describedby=\{blocked \? reasonId : proofRefusal \? proofReasonId : undefined\}/);
  // The picture never pretends to show transparency.
  const draw = read("src/components/keepsake-editor/block-picture.ts");
  assert.equal(/whiteInkBehind/.test(draw), false);
});

/** A stand-in for the canvas that records the calls made on it, in order. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: { name: string; args: unknown[] }[] } {
  const calls: { name: string; args: unknown[] }[] = [];
  const state: Record<string, unknown> = { font: "10px sans-serif" };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(_obj, prop: string) {
      if (prop === "measureText") return (text: string) => ({ width: text.length * 5, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 });
      if (prop === "createLinearGradient") return () => ({ addColorStop() {} });
      if (prop in state) return state[prop];
      return (...args: unknown[]) => {
        calls.push({ name: prop, args });
        return undefined;
      };
    },
    set(_obj, prop: string, value: unknown) {
      state[prop] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

test("block picture: the artwork is the last thing painted on the face", async () => {
  const { drawBlockPicture } = await import("@/components/keepsake-editor/block-picture");
  const sheet = resolveSheet(102, 152, 3);
  assert.ok(sheet);
  const scene = {
    ...emptyScene(102, 152, 3),
    blocks: [
      { id: "t-1", kind: "text" as const, layer: "front" as const, text: "ARTWORK", fontId: "great-vibes", sizeMm: 10, colorHex: "#112233", align: "center" as const, lineHeight: 1.2, xMm: 51, yMm: 60, rotationDeg: 0 },
    ],
  };
  const assets = { images: new Map(), fontFamily: (fontId: string) => `KE ${fontId}` };
  for (const kind of ["sample", "proof"] as const) {
    const layout = blockPictureLayout({ kind, pieceWmm: 102, pieceHmm: 152, thicknessMm: 25, sizeLine: true, caption: blockCaption(kind, "en") });
    const { ctx, calls } = recorder();
    drawBlockPicture(ctx, scene, sheet, assets, layout, { backdropId: "warm-white" });
    const names = calls.map((c) => c.name);
    const artwork = calls.findIndex((c) => c.name === "fillText" && c.args[0] === "ARTWORK");
    assert.ok(artwork > 0, `${kind}: the artwork is drawn`);
    // The face's own thin line comes before the artwork, never over it.
    const faceLine = names.indexOf("strokeRect");
    assert.ok(faceLine >= 0 && faceLine < artwork, `${kind}: the face line is under the artwork`);
    assert.equal(names.filter((n) => n === "strokeRect").length, 1);
    // Everything painted after the artwork is behind a clip that leaves the face out…
    const evenOdd = calls.findIndex((c) => c.name === "clip" && c.args[0] === "evenodd");
    assert.ok(evenOdd > artwork, `${kind}: the edges are clipped off the face`);
    const painting = new Set(["fill", "stroke", "fillRect", "strokeRect", "fillText", "strokeText", "drawImage"]);
    for (let i = artwork + 1; i < evenOdd; i += 1) assert.equal(painting.has(names[i]), false, `${kind}: ${names[i]} after the artwork`);
    const clipRects = calls.slice(artwork, evenOdd).filter((c) => c.name === "rect").map((c) => c.args);
    assert.deepEqual(clipRects.at(-1), [layout.face.x, layout.face.y, layout.face.w, layout.face.h]);
    // …or is the band at the head, above the block.
    const afterEdges = names.indexOf("restore", evenOdd);
    const later = calls.slice(afterEdges + 1).filter((c) => painting.has(c.name));
    assert.deepEqual(later.filter((c) => c.name === "fillRect").map((c) => c.args), [[0, 0, layout.canvasW, layout.bandH]]);
    assert.deepEqual(later.filter((c) => c.name === "fillText").map((c) => c.args[0]), layout.bandLines);
    assert.ok(layout.face.y >= layout.bandH);
    // The words on the picture are the caption and the size line, and nothing else.
    assert.deepEqual(calls.filter((c) => c.name === "fillText").map((c) => c.args[0]), ["ARTWORK", ...layout.bandLines]);
  }
});

test("block picture: drawn by our own code from the print layers, with nothing added and nothing sent", () => {
  const files = [
    "src/components/keepsake-editor/block-picture.ts",
    "src/components/keepsake-editor/BlockPicturePanel.tsx",
    "src/lib/keepsake-editor/block-view.ts",
  ];
  for (const file of files) {
    const source = read(file);
    assert.equal(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|FormData|navigator\.|<form|action=/.test(source), false, `${file} sends nothing`);
    assert.equal(/@\/lib\/design-help|@\/lib\/ai|BackgroundGenerator|@fal-ai|@google\/genai|openai/.test(source), false, `${file} uses no image generator`);
  }
  const draw = read("src/components/keepsake-editor/block-picture.ts");
  // The artwork is the layers' own drawing, at one scale, un-mirrored, with every layer shown.
  assert.match(draw, /const scale = face\.w \/ mmToPxExact\(sheet\.pieceWmm, sheet\.dpi\);/);
  assert.match(draw, /drawPreview\(ctx, scene, sheet, scale, assets, \{\s+backdrop: "none",\s+visible: \{ back: true, middle: true, front: true \},\s+guides: false,/);
  assert.equal(/ctx\.scale\(|ctx\.transform\(|setTransform\((?!1, 0, 0, 1, 0, 0\))/.test(draw), false, "no stretch and no perspective on the artwork");
  // Light is never invented: no radial glow, no bright shadow, no blend modes, no filters.
  assert.equal(/createRadialGradient|createConicGradient|globalCompositeOperation|ctx\.filter|lighter|screen|bloom|sparkle|flare/.test(draw.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")), false);
  assert.match(draw, /const SHADOW_COLOR = "rgba\(40, 34, 26, 0\.3\)";/);
  assert.equal(draw.split("shadowColor =").length, 2, "one shadow, under the block");
  // Three plain surfaces, all light, none a photograph.
  assert.deepEqual(BLOCK_BACKDROPS.map((b) => b.id), ["warm-white", "light-grey", "pale-wood"]);
  for (const backdrop of BLOCK_BACKDROPS) {
    for (const hex of [backdrop.top, backdrop.bottom]) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      assert.ok(Math.min(r, g, b) >= 0xa0, `${backdrop.id} is a light surface`);
    }
  }
  assert.equal(/drawImage\(|new Image\(|\.png|\.jpg|\.webp/.test(draw), false, "the surface is drawn, not loaded");
  // The flat preview keeps its own band, now in the same words as the rest: a design, not a concept.
  assert.match(read("src/components/keepsake-editor/draw.ts"), /CONCEPT_PREVIEW_BAND = "Design preview\. Not a photograph of the finished piece\."/);
  assert.deepEqual([...CONCEPT_BAND_LINES], ["Design preview.", "Not a photograph of the finished piece."]);
  assert.match(read("src/components/keepsake-editor/draw.ts"), /if \(options\.backdrop !== "none"\) fillBackdrop\(/);
});

test("sample wording: the catalog note promises approval only where the page offers that step", () => {
  assert.equal(sampleNoteKind({ personalizeOffered: true, hasActiveTemplate: true }), "withApproval");
  assert.equal(sampleNoteKind({ personalizeOffered: false, hasActiveTemplate: true }), "withApproval");
  // Buy Now, quote by e-mail, or not for sale: no approval is promised.
  assert.equal(sampleNoteKind({ personalizeOffered: false, hasActiveTemplate: false }), "madeToOrder");
  assert.equal(en.card.conceptRender, "Sample design");
  assert.equal(vi.card.conceptRender, "Mẫu tham khảo");
  // Only the photo is promised: a Personalized design keeps its own wording unless the customer asks.
  assert.equal(en.design.renderNote, "Sample design. Yours is made with your own photo, and you approve it before we make it.");
  assert.equal(vi.design.renderNote, "Mẫu tham khảo. Sản phẩm của bạn được làm với ảnh của chính bạn, và bạn duyệt trước khi chúng tôi làm.");
  assert.equal(en.design.renderNoteMadeToOrder, "Sample design. This piece is made to order.");
  assert.equal(vi.design.renderNoteMadeToOrder, "Mẫu tham khảo. Sản phẩm này được làm theo đơn đặt hàng.");
  assert.equal(/approv/i.test(en.design.renderNoteMadeToOrder), false);
  assert.equal(/duyệt/.test(vi.design.renderNoteMadeToOrder), false);
  const page = read("src/app/shop/design/[slug]/page.tsx");
  assert.match(page, /personalizeOffered: buttons\.personalize && offer !== null,\s+hasActiveTemplate: standing\.state !== "none",/);
  assert.match(page, /\? d\.renderNote\s+: d\.renderNoteMadeToOrder;/);
  assert.equal(page.includes("{d.renderNote}"), false, "the page never shows the approval note unconditionally");
});

test("proof wording: the promise is about content, true of every proof, in both languages", async () => {
  assert.equal(
    en.privatePage.conceptNote,
    "This is your design. Your piece is made with the same photo, wording and layout. This is a picture of the design, not a photograph of the finished piece: colours can look different, and pale or clear areas can be see-through."
  );
  assert.equal(
    vi.privatePage.conceptNote,
    "Đây là bản thiết kế của bạn. Sản phẩm của bạn được làm với cùng ảnh, lời chữ và bố cục. Đây là hình của bản thiết kế, không phải ảnh chụp sản phẩm đã hoàn thiện: màu sắc có thể trông khác, và những vùng nhạt màu hoặc trong suốt có thể nhìn xuyên qua được."
  );
  assert.equal(en.privatePage.approveNote, "Approving means the names, dates and wording are right. We make the piece from the approved design.");
  assert.equal(
    en.requestEmails.DESIGN_READY.body,
    "Open your private page to see the design. It shows the design we will make for you. You can approve it or ask for a change."
  );
  assert.equal(
    vi.requestEmails.DESIGN_READY.body,
    "Xin mở trang riêng của bạn để xem bản thiết kế. Đây là bản thiết kế chúng tôi sẽ làm cho bạn. Bạn có thể duyệt hoặc yêu cầu chỉnh sửa."
  );
  // Nothing about a proof says "exactly", in either language.
  for (const text of [en.privatePage.conceptNote, en.requestEmails.DESIGN_READY.body, ...blockCaption("proof", "en")]) assert.equal(/exact/i.test(text), false, text);
  for (const text of [vi.privatePage.conceptNote, vi.requestEmails.DESIGN_READY.body, ...blockCaption("proof", "vi")]) assert.equal(/đúng như|đúng theo|chính xác/.test(text), false, text);
  assert.equal(en.privatePage.proofCaption, "Your design: {side}, version {version}");
  assert.equal(en.privatePage.earlier, "Earlier versions of your design");
  // The picture opens at full size through the same private file route as the picture itself.
  assert.equal(en.privatePage.openFullSize, "Open at full size");
  assert.equal(vi.privatePage.openFullSize, "Mở ở kích thước đầy đủ");
  const page = read("src/app/r/[token]/page.tsx");
  assert.match(page, /<a\s+href=\{proofUrl\(proof\.id\)\}\s+target="_blank"\s+rel="noreferrer"\s+referrerPolicy="no-referrer"[\s\S]{0,200}\{t\.openFullSize\}/);
  // One name for the customer's own proof: "your design", on a custom request and a Personalized one.
  const { customerText } = await import("@/lib/custom-orders/customer-words");
  const english = customerText("en");
  const vietnamese = customerText("vi");
  assert.equal(english.PERSONALIZED_PREVIEW_HEADING, "Your Design");
  assert.equal(vietnamese.PERSONALIZED_PREVIEW_HEADING, "Bản thiết kế của bạn");
  assert.equal(english.PERSONALIZED_APPROVE_NOTE, "Approving means the photo and the design are right. We make the piece from the approved design.");
  assert.equal(vietnamese.PERSONALIZED_APPROVE_NOTE, "Duyệt nghĩa là ảnh và bản thiết kế đã đúng. Chúng tôi làm sản phẩm theo bản thiết kế đã được duyệt.");
  assert.equal(english.PERSONALIZED_ACCEPT_BUTTON, "Accept and Start My Design");
  assert.equal(vietnamese.PERSONALIZED_ACCEPT_BUTTON, "Chấp nhận và bắt đầu bản thiết kế");
  // How It Works says what the customer receives in the same words.
  const flat = JSON.stringify(en);
  assert.ok(flat.includes("You receive a picture of your design."));
  assert.ok(flat.includes("and prepares a picture of your design."));
  assert.equal(/simulated|realistic preview/i.test(flat), false);
  assert.equal(/mô phỏng|chân thực/.test(JSON.stringify(vi)), false);
});

test("what was approved is on record: the attached file's hash, and every picture of the approved version", () => {
  const workflow = read("src/lib/custom-orders/workflow.ts");
  assert.match(workflow, /type: "PROOF_ATTACHED", detail: \{ side, sha256: stored\.image\.sha256 \}/);
  assert.match(workflow, /proofVersion: proof\.version,\s+proofIds: approvedSides\.map\(\(p\) => p\.id\)\.join\(","\),/);
  assert.match(workflow, /proofSha256: proof\.sha256,/);
  assert.match(workflow, /proofFingerprint: fingerprint,/);
  assert.match(workflow, /const approvedSides = proofView\(detail\)\.latestSent;\s+const proof = approvedSides\[0\];/);
});

/** Every string value of a dictionary, with its key path. */
function sentences(value: unknown, at: string, out: [string, string][] = []): [string, string][] {
  if (typeof value === "string") out.push([at, value]);
  else if (Array.isArray(value)) value.forEach((item, i) => sentences(item, `${at}.${i}`, out));
  else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) sentences(inner, at ? `${at}.${key}` : key, out);
  return out;
}

/** The old words, in either language: none of them may reach a customer. */
const OLD_WORDS = /engrav|concept|simulated|exactly this|\bkhắc\b|Ảnh minh họa|xem trước ý tưởng|mô phỏng|đúng theo bản này/i;
/**
 * The one place "engraved" is said: the name of a real finish a design can be made in
 * (founder's decision, 17 December 2026; src/lib/catalog/materialFinish.ts). It describes how
 * the piece is made, never a picture of it, so the rule about pictures does not cover it.
 */
const MATERIAL_NAME_KEY = "design.material.ACRYLIC_ENGRAVED";

test("customer text: no old word in any sentence, written or built, in either language", async () => {
  const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  const english = sentences(en, "");
  const vietnamese = new Map(sentences(vi, ""));
  // The two dictionaries still have the same keys and the same {marks}.
  assert.deepEqual([...vietnamese.keys()].sort(), english.map(([key]) => key).sort());
  for (const [key, sentence] of english) {
    assert.deepEqual(marks(vietnamese.get(key) ?? ""), marks(sentence), `${key}: the {marks} differ`);
    if (key !== MATERIAL_NAME_KEY) assert.equal(OLD_WORDS.test(sentence), false, `en ${key}: ${sentence}`);
  }
  for (const [key, sentence] of vietnamese) {
    if (key !== MATERIAL_NAME_KEY) assert.equal(OLD_WORDS.test(sentence), false, `vi ${key}: ${sentence}`);
  }
  assert.equal(en.design.material.ACRYLIC_ENGRAVED, "Clear acrylic, laser engraved");
  assert.equal(vi.design.material.ACRYLIC_ENGRAVED, "Acrylic trong suốt, khắc laser");

  // The sentences kept outside the dictionaries (both languages). A sentence built by a
  // function is built here with sample values, so its words are read too.
  const { customerText } = await import("@/lib/custom-orders/customer-words");
  const status = await import("@/lib/custom-orders/status");
  const samples: unknown[][] = [
    ...status.DESIGN_REQUEST_STATUSES.flatMap((s) => [[s], [s, true], [s, false], [s, "TB-000123"], [s, 2]]),
    [], [1], [2], [3, 2], ["TB-000123"], ["$45.00"], ["$45.00", "$20.00"], [4500], [4500, 2000], [true], [false],
    ["front"], ["back"], [new Date("2026-12-07T12:00:00Z")], [{ number: "TB-000123", name: "Lan", amount: "$45.00", count: 2 }],
  ];
  let built = 0;
  for (const locale of ["en", "vi"] as const) {
    const text = customerText(locale) as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(text)) {
      const found: [string, string][] = [];
      if (typeof value === "function") {
        for (const args of samples) {
          try {
            sentences((value as (...a: unknown[]) => unknown)(...args), `${name}(${JSON.stringify(args)})`, found);
          } catch {
            // Not this function's kind of argument.
          }
        }
        if (found.length > 0) built += 1;
      } else sentences(value, name, found);
      for (const [key, sentence] of found) assert.equal(OLD_WORDS.test(sentence), false, `${locale} ${key}: ${sentence}`);
    }
  }
  assert.ok(built >= 6, `sentences built by functions were read (${built})`);

  // The status words every customer page shows, for every status.
  for (const s of status.DESIGN_REQUEST_STATUSES) {
    for (const [key, sentence] of sentences(status.customerView(s), `customerView(${s})`)) assert.equal(OLD_WORDS.test(sentence), false, `${key}: ${sentence}`);
  }
  for (const [key, sentence] of sentences([status.DESIGN_STATUS_LABEL, status.ORDER_STATUS_LABEL], "status")) assert.equal(OLD_WORDS.test(sentence), false, `${key}: ${sentence}`);

  // Every customer e-mail, in both languages.
  const emails = await import("@/lib/custom-orders/emails");
  const kinds = Object.keys(emails.CUSTOMER_EMAIL_TEXT) as (keyof typeof emails.CUSTOMER_EMAIL_TEXT)[];
  assert.ok(kinds.length >= 8);
  for (const kind of kinds) {
    for (const locale of ["en", "vi"] as const) {
      const words = emails.customerEmailWords(kind, locale);
      const whole = [words.subject, words.heading, words.body, words.button, emails.customerEmailPlain(kind, "TB-000123", "Lan", "https://example.test/r/x", locale)];
      for (const sentence of whole) assert.equal(OLD_WORDS.test(sentence), false, `${locale} e-mail ${kind}: ${sentence}`);
    }
  }

  // The words baked into pictures.
  const baked = [
    ...Object.values(SAMPLE_CAPTIONS).flatMap((byLocale) => Object.values(byLocale)).flat(),
    ...Object.values(PROOF_CAPTIONS).flat(),
    ...CONCEPT_BAND_LINES,
    sizeLineText(102, 152, 25, "en"),
    sizeLineText(102, 152, 25, "vi"),
  ];
  for (const sentence of baked) assert.equal(OLD_WORDS.test(sentence), false, `on a picture: ${sentence}`);

  // Customer pages and components carry none of these words in their own source either.
  const customerFiles: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (rel === "src/app/adm" || rel === "src/app/api") continue;
        walk(rel);
      } else if (/\.tsx?$/.test(entry.name)) customerFiles.push(rel);
    }
  };
  walk("src/app");
  walk("src/components/catalog");
  walk("src/components/custom");
  walk("src/components/layout");
  assert.ok(customerFiles.length > 40);
  for (const file of customerFiles) {
    const written = read(file).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(/["'`>][^"'`<>{}]*\b(engraved|concept render|concept preview|concept image|simulated|exactly this)\b/i.test(written), false, `${file} writes one of the old words`);
  }
});

test("admin text: what the admin is told the customer sees is what the customer sees", () => {
  const request = read("src/app/adm/admin/(panel)/custom-orders/[id]/page.tsx");
  assert.match(request, /The customer sees each image as “Your design”/);
  assert.match(read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx"), /Sample design \(shown on the site as “Sample design”\)/);
  const admin = [
    request,
    read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx"),
    read("src/components/studio/sample/SampleStudio.tsx"),
    read("src/components/keepsake-editor/PreviewCanvas.tsx"),
    read("src/components/keepsake-editor/KeepsakeEditor.tsx"),
    read("src/components/keepsake-editor/ExportPanel.tsx"),
    read("src/components/keepsake-editor/BlockPicturePanel.tsx"),
  ];
  for (const source of admin) {
    const written = source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(/["'`>][^"'`<>{}]*\b(concept preview|concept render|concept image)\b/i.test(written), false);
  }
  // The panel says what Catalog really supports, and never states a material or a method as fact to a customer.
  const panel = read("src/components/keepsake-editor/BlockPicturePanel.tsx");
  assert.equal(/Upload sample picture|upload it in Catalog/i.test(panel), false);
  for (const captions of [...Object.values(SAMPLE_CAPTIONS).flatMap((c) => Object.values(c)), ...Object.values(PROOF_CAPTIONS)]) {
    assert.equal(/acrylic|resin|UV|printed/i.test(captions.join(" ")), false);
  }
});
