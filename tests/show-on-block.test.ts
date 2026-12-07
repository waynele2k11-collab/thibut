/**
 * "Show on block" (keepsake editor) and the sample wording of 7 Dec 2026.
 *
 * The founder's rules: catalog pictures are samples; after Thi Bút designs and the customer
 * approves, they can expect the same product; pictures are as realistic as we can make them.
 * So the product picture is drawn by our own code from the real artwork, and the words say
 * "sample design" for the catalog and "your design" for a proof.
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
  BLOCK_CAPTIONS,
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
  scaleCueLabel,
} from "@/lib/keepsake-editor/block-view";
import { blockPictureFileName } from "@/lib/keepsake-editor/filenames";
import { reduce } from "@/lib/keepsake-editor/reducer";
import { emptyScene, parseProjectFile, serializeProject } from "@/lib/keepsake-editor/scene";
import { STANDARD_KEEPSAKE_SIZES } from "@/lib/catalog/sizeLabel";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const near = (a: number, b: number, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;

const SAMPLE = blockCaption("sample", "en");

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
      for (const scaleCue of [true, false]) {
        const layout = blockPictureLayout({ pieceWmm: piece.w, pieceHmm: piece.h, thicknessMm, scaleCue, caption: SAMPLE });
        const label = `${piece.w}x${piece.h}, ${thicknessMm} mm`;
        // One scale for width and height: the artwork is never stretched.
        assert.ok(near(layout.face.w / piece.w, layout.pxPerMm), `${label}: face width`);
        assert.ok(near(layout.face.h / piece.h, layout.pxPerMm), `${label}: face height`);
        assert.ok(near(layout.face.w / layout.face.h, piece.w / piece.h), `${label}: proportions`);
        // The edge recedes by the real thickness at the same scale, times the one factor.
        const edge = Math.hypot(layout.edge.dx, layout.edge.dy);
        assert.ok(near(edge, thicknessMm * layout.pxPerMm * EDGE_DEPTH_FACTOR, 1e-6), `${label}: edge length`);
        assert.ok(near(Math.atan2(layout.edge.dy, layout.edge.dx), (EDGE_ANGLE_DEG * Math.PI) / 180), `${label}: edge angle`);
        // A 3:2 picture for a piece wider than tall, 4:5 otherwise; 2000 px on the longer side.
        const landscape = piece.w > piece.h * 1.05;
        assert.equal(Math.max(layout.canvasW, layout.canvasH), BLOCK_PICTURE_LONG_PX);
        assert.ok(near(layout.canvasW / layout.canvasH, landscape ? 3 / 2 : 4 / 5, 0.001), `${label}: picture shape`);
        // Everything stays inside the picture, above the caption band.
        assert.ok(layout.face.x >= 0 && layout.face.y - layout.edge.dy >= 0, `${label}: top left`);
        assert.ok(layout.face.x + layout.face.w + layout.edge.dx <= layout.canvasW, `${label}: right`);
        const lowest = layout.cue ? layout.cue.labelY + layout.cue.fontPx : layout.face.y + layout.face.h;
        assert.ok(lowest <= layout.canvasH - layout.bandH, `${label}: above the band`);
        assert.equal(layout.cue === null, !scaleCue);
        if (layout.cue) {
          // The cue line is exactly as wide as the block's face.
          assert.ok(near(layout.cue.x1 - layout.cue.x0, layout.face.w));
          assert.equal(layout.cue.label, scaleCueLabel(piece.w, piece.h, thicknessMm));
        }
      }
    }
  }
  // A thicker block shows a deeper edge, in proportion, when the scale is the same.
  const thin = blockPictureLayout({ pieceWmm: 102, pieceHmm: 152, thicknessMm: 10, scaleCue: false, caption: SAMPLE });
  const thick = blockPictureLayout({ pieceWmm: 102, pieceHmm: 152, thicknessMm: 40, scaleCue: false, caption: SAMPLE });
  assert.ok(near((thick.edge.dx / thick.pxPerMm) / (thin.edge.dx / thin.pxPerMm), 4, 1e-6));
  // Out-of-range thickness is held to the limits, never drawn as given.
  const held = blockPictureLayout({ pieceWmm: 102, pieceHmm: 102, thicknessMm: 500, scaleCue: true, caption: SAMPLE });
  assert.match(held.cue?.label ?? "", /5 cm\) thick$/);
});

test("block picture: the real size is said in numbers, and the thickness is remembered in the project", () => {
  assert.equal(scaleCueLabel(102, 152, 25), "4 × 6 in (10.2 × 15.2 cm), 1 in (2.5 cm) thick");
  assert.equal(scaleCueLabel(203, 254, 19), "8 × 10 in (20.3 × 25.4 cm), 0.7 in (1.9 cm) thick");
  const start = emptyScene(102, 152, 3);
  assert.equal("blockThicknessMm" in start, false, "a new project carries no thickness until it is changed");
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
});

test("block picture: the caption follows the kind of picture and the customer's language", () => {
  assert.deepEqual(blockCaption("sample", "en"), ["Sample design.", "Yours is made with your own photo and words."]);
  assert.deepEqual(blockCaption("proof", "en"), ["Your design.", "We make your piece from exactly this."]);
  assert.equal(captionLocaleFor("Vietnamese"), "vi");
  for (const other of ["English", "Not recorded", "", null, undefined, "vietnamese"]) assert.equal(captionLocaleFor(other), "en");
  for (const kind of ["sample", "proof"] as const) {
    const [first, second] = blockCaption(kind, "vi");
    assert.match(`${first} ${second}`, /quý khách/);
    assert.equal(`${first} ${second}`, `${first} ${second}`.normalize("NFC"));
    assert.equal(/[A-Za-z]{4,} [A-Za-z]{4,} [A-Za-z]{4,}/.test(`${first} ${second}`.normalize("NFD").replace(/[^\x00-\x7f]/g, "#")), false);
  }
  // No caption calls the picture a concept, a render or a photograph.
  for (const sentences of Object.values(BLOCK_CAPTIONS).flatMap((byLocale) => Object.values(byLocale))) {
    assert.equal(/concept|render|photograph|engrav|ý tưởng|khắc/i.test(sentences.join(" ")), false);
  }
  // One line on a wide picture, two on a narrow one; the words are never changed to fit.
  const wide = captionBandSpec(2000, blockCaption("proof", "en"));
  assert.deepEqual(wide.lines, ["Your design. We make your piece from exactly this."]);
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
  assert.match(editor, /const downloadBlockPicture = [\s\S]{0,200}void runExport\(/);
  assert.match(editor, /await assertFontsReady\(job\.scene, assets/);
  const panel = read("src/components/keepsake-editor/BlockPicturePanel.tsx");
  assert.match(panel, /const disabled = busy \|\| refusal !== null \|\| fontsPending;/);
  for (const note of ["BLOCK_PICTURE_COLOUR_NOTE", "BLOCK_PICTURE_FONT_NOTE", "BLOCK_PICTURE_ATTACH_NOTE"]) assert.match(panel, new RegExp(`\\{[^}]*${note}`));
  // A proof picture never carries the scale cue, whatever the tick box says.
  assert.match(panel, /onDownload\("proof", \{ backdropId, scaleCue: false \}\)/);
  assert.match(read("src/components/keepsake-editor/export.ts"), /scaleCue: options\.kind === "sample" && options\.scaleCue,/);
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
  // The existing preview and the films are untouched: the band and its words stay as they were.
  assert.match(read("src/components/keepsake-editor/draw.ts"), /CONCEPT_PREVIEW_BAND = "Concept preview\. Not a photograph of the finished piece\."/);
  assert.match(read("src/components/keepsake-editor/draw.ts"), /if \(options\.backdrop !== "none"\) fillBackdrop\(/);
});

test("sample wording: the catalog note promises approval only where the page offers that step", () => {
  assert.equal(sampleNoteKind({ personalizeOffered: true, hasActiveTemplate: true }), "withApproval");
  assert.equal(sampleNoteKind({ personalizeOffered: false, hasActiveTemplate: true }), "withApproval");
  // Buy Now, quote by e-mail, or not for sale: no approval is promised.
  assert.equal(sampleNoteKind({ personalizeOffered: false, hasActiveTemplate: false }), "madeToOrder");
  assert.equal(en.card.conceptRender, "Sample design");
  assert.equal(vi.card.conceptRender, "Mẫu thiết kế");
  assert.equal(en.design.renderNote, "Sample design. Yours is made with your own photo and words, and you approve it before we make it.");
  assert.equal(en.design.renderNoteMadeToOrder, "Sample design. This piece is made to order.");
  assert.equal(/approv/i.test(en.design.renderNoteMadeToOrder), false);
  assert.equal(/duyệt/.test(vi.design.renderNoteMadeToOrder), false);
  const page = read("src/app/design/[slug]/page.tsx");
  assert.match(page, /personalizeOffered: buttons\.personalize && offer !== null,\s+hasActiveTemplate: standing\.state !== "none",/);
  assert.match(page, /\? d\.renderNote\s+: d\.renderNoteMadeToOrder;/);
  assert.equal(page.includes("{d.renderNote}"), false, "the page never shows the approval note unconditionally");
});

test("proof wording: what the customer approves is what is made, in both languages, and the approve note is unchanged", () => {
  assert.equal(
    en.privatePage.conceptNote,
    "This is your design. We make your piece from exactly this: the same photo, wording and layout. Colours can look slightly different in print than on a screen."
  );
  // The Vietnamese carries the same three parts: your design, exactly this, the colour limit.
  assert.match(vi.privatePage.conceptNote, /^Đây là bản thiết kế của quý khách\. /);
  assert.match(vi.privatePage.conceptNote, /đúng theo bản này: cùng ảnh, lời chữ và bố cục\./);
  assert.match(vi.privatePage.conceptNote, /Màu sắc khi in có thể hơi khác so với trên màn hình\.$/);
  assert.equal(en.privatePage.approveNote, "Approving means the names, dates and wording are right. We make the piece from the approved design.");
  assert.equal(
    en.requestEmails.DESIGN_READY.body,
    "Open your private page to see the design. It shows your design as we will make it. You can approve it or ask for a change."
  );
  assert.match(vi.requestEmails.DESIGN_READY.body, /Bản này cho thấy bản thiết kế đúng như chúng tôi sẽ làm\./);
  assert.equal(en.privatePage.proofCaption, "Your design: {side}, version {version}");
  assert.equal(en.privatePage.earlier, "Earlier versions of your design");
});

/** Every string value of a dictionary, with its key path. */
function sentences(value: unknown, at: string, out: [string, string][] = []): [string, string][] {
  if (typeof value === "string") out.push([at, value]);
  else if (Array.isArray(value)) value.forEach((item, i) => sentences(item, `${at}.${i}`, out));
  else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) sentences(inner, at ? `${at}.${key}` : key, out);
  return out;
}

test("customer text: nothing calls the product engraved, or a picture a concept render or concept preview", async () => {
  const marks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  const english = sentences(en, "");
  const vietnamese = new Map(sentences(vi, ""));
  // The two dictionaries still have the same keys and the same {marks}.
  assert.deepEqual([...vietnamese.keys()].sort(), english.map(([key]) => key).sort());
  for (const [key, sentence] of english) {
    assert.deepEqual(marks(vietnamese.get(key) ?? ""), marks(sentence), `${key}: the {marks} differ`);
    assert.equal(/engrav|concept render|concept preview/i.test(sentence), false, `en ${key}: ${sentence}`);
  }
  for (const [key, sentence] of vietnamese) {
    assert.equal(/\bkhắc\b|Ảnh minh họa|xem trước ý tưởng|engrav|concept/i.test(sentence), false, `vi ${key}: ${sentence}`);
  }
  // The sentences kept outside the dictionaries (both languages), with sample values filled in.
  const { customerText } = await import("@/lib/custom-orders/customer-words");
  for (const locale of ["en", "vi"] as const) {
    const text = customerText(locale) as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(text)) {
      const all = sentences(typeof value === "function" ? null : value, name);
      for (const [key, sentence] of all) {
        assert.equal(/engrav|concept render|concept preview|\bkhắc\b|xem trước ý tưởng/i.test(sentence), false, `${locale} ${key}: ${sentence}`);
      }
    }
  }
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
    assert.equal(/["'`>][^"'`<>{}]*\b(engraved|concept render|concept preview)\b/i.test(written), false, `${file} writes one of the old words`);
  }
});
