/**
 * CO-16: the Design and Prepare Films buttons carry the request (docs/CUSTOM_ORDER_PLAN.md).
 * Pure rules against the in-memory request fake, plus source checks that the pages read the
 * request behind the admin guard and that the tools use only admin-only routes.
 * No database, no network.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  STUDIO_PHRASE_MAX,
  TOOL_FILE_MAX_BYTES,
  buildToolRequestContext,
  firstNameOf,
  matchTemplateLayers,
  parseRequestParam,
  requestFileUrl,
  studioStartingPhrase,
  toolFileName,
  toolFileProblem,
  toolPieceMm,
} from "../src/lib/custom-orders/tool-context";
import { requestDetail } from "./helpers/custom-order-workflow-fakes";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
const ID = "11111111-2222-4333-8444-555555555555";
const FILE = (id: string, purpose: "PHOTO" | "REFERENCE", extra: Record<string, unknown> = {}) => ({
  id,
  purpose,
  objectKey: `custom-orders/${id}`,
  mimeType: "image/webp",
  width: 1200,
  height: 900,
  sizeBytes: 1000,
  deletedAt: null,
  ...extra,
});

test("request id: only one well-formed id is accepted", () => {
  assert.equal(parseRequestParam(ID), ID);
  assert.equal(parseRequestParam(ID.toUpperCase()), ID);
  for (const bad of [undefined, null, "", "abc", `${ID}x`, `${ID}/../x`, [ID], 7, { id: ID }]) {
    assert.equal(parseRequestParam(bad), null, JSON.stringify(bad));
  }
});

test("first name only", () => {
  assert.equal(firstNameOf("Nguyễn Thị Lan"), "Nguyễn");
  assert.equal(firstNameOf("  Lan  "), "Lan");
  assert.equal(firstNameOf(""), null);
  assert.equal(firstNameOf(null), null);
  assert.equal(firstNameOf("x".repeat(90))!.length, 40);
});

test("piece size: used only when both sides are real and in range", () => {
  assert.deepEqual(toolPieceMm({ widthMm: 102, heightMm: 152 }), { wMm: 102, hMm: 152 });
  for (const bad of [null, undefined, { widthMm: null, heightMm: 100 }, { widthMm: 5, heightMm: 100 }, { widthMm: 100, heightMm: 5000 }, { widthMm: Number.NaN, heightMm: 100 }]) {
    assert.equal(toolPieceMm(bad), null, JSON.stringify(bad));
  }
});

test("Studio phrase: a one-line verse that fits starts in the box; anything else is left alone", () => {
  assert.equal(studioStartingPhrase("  Công cha như núi Thái Sơn "), "Công cha như núi Thái Sơn");
  assert.equal(studioStartingPhrase("line one\nline two"), null);
  assert.equal(studioStartingPhrase("x".repeat(STUDIO_PHRASE_MAX + 1)), null);
  assert.equal(studioStartingPhrase("x".repeat(STUDIO_PHRASE_MAX))!.length, STUDIO_PHRASE_MAX);
  assert.equal(studioStartingPhrase(""), null);
  assert.equal(studioStartingPhrase(null), null);
});

test("context: what the tools are told, and what they are not", () => {
  const detail = requestDetail({
    id: ID,
    customerName: "Lan Nguyen",
    email: "lan@example.com",
    phone: "555-0100",
    internalNotes: "private note",
    verseText: "Nghĩa mẹ",
    notes: "Gold tones",
    status: "IN_DESIGN",
    catalogVariantId: "variant-1",
    sizeLabel: "Medium · 4 × 6 in (10 × 15 cm)",
    sides: "double",
    files: [
      FILE("ref-1", "REFERENCE"),
      FILE("old-1", "PHOTO", { replacedAt: new Date() }),
      FILE("gone-1", "PHOTO", { deletedAt: new Date() }),
      FILE("photo-1", "PHOTO"),
    ],
  });
  const context = buildToolRequestContext(detail, { catalogSizeMm: { widthMm: 102, heightMm: 152 }, template: null });
  assert.equal(context.firstName, "Lan");
  assert.deepEqual(context.pieceMm, { wMm: 102, hMm: 152 });
  assert.equal(context.sides, "double");
  assert.equal(context.canAttachProof, true);
  assert.equal(context.verseText, "Nghĩa mẹ");
  // Photos to use first, then replaced photos, then references; deleted files are not listed.
  assert.deepEqual(context.files.map((f) => [f.id, f.kind, f.replaced]), [
    ["photo-1", "photo", false],
    ["old-1", "photo", true],
    ["ref-1", "reference", false],
  ]);
  const sent = JSON.stringify(context);
  for (const secret of ["lan@example.com", "555-0100", "private note", "Nguyen", detail.linkTokenHash, "custom-orders/photo-1"]) {
    assert.equal(sent.includes(secret), false, `the context must not carry ${secret}`);
  }
});

test("context: a custom size opens the tool in that size; a catalog size without dimensions does not guess", () => {
  const custom = buildToolRequestContext(
    requestDetail({ catalogVariantId: null, sizeLabel: null, customWidthMm: 120, customHeightMm: 180 }),
    { catalogSizeMm: null, template: null }
  );
  assert.deepEqual(custom.pieceMm, { wMm: 120, hMm: 180 });
  assert.match(custom.sizeText, /120 × 180 mm/);
  const unknown = buildToolRequestContext(
    requestDetail({ catalogVariantId: "variant-1", sizeLabel: "Medium", customWidthMm: null, customHeightMm: null }),
    { catalogSizeMm: null, template: null }
  );
  assert.equal(unknown.pieceMm, null);
});

test("context: a proof can be attached only in design; a template shows only on a Personalized request", () => {
  const template = { designId: ID, designTitle: "Parents", hasProject: true, layers: [] };
  for (const status of ["SUBMITTED", "DESIGN_READY", "APPROVED", "PAID"] as const) {
    assert.equal(
      buildToolRequestContext(requestDetail({ status }), { catalogSizeMm: null, template: null }).canAttachProof,
      false,
      status
    );
  }
  assert.equal(buildToolRequestContext(requestDetail({ tier: "CUSTOM" }), { catalogSizeMm: null, template }).template, null);
  assert.deepEqual(
    buildToolRequestContext(requestDetail({ tier: "PERSONALIZED" }), { catalogSizeMm: null, template }).template,
    template
  );
});

test("files: loaded names are fixed words; types and size are bounded", () => {
  const file = { id: "abcdef12-0000-4000-8000-000000000000", kind: "photo" as const, width: 1, height: 1, replaced: false };
  assert.equal(toolFileName({ requestNumber: "TB-1042" }, file, "image/png"), "TB-1042-photo-abcdef12.png");
  assert.equal(toolFileName({ requestNumber: "TB-1042" }, file, "image/jpeg"), "TB-1042-photo-abcdef12.jpg");
  assert.equal(requestFileUrl(ID, file.id), `/api/admin/custom-orders/${ID}/files/${file.id}`);
  assert.equal(toolFileProblem("image/webp", 10), null);
  assert.notEqual(toolFileProblem("text/html", 10), null);
  assert.notEqual(toolFileProblem("image/svg+xml", 10), null);
  assert.notEqual(toolFileProblem("image/png", 0), null);
  assert.notEqual(toolFileProblem("image/png", TOOL_FILE_MAX_BYTES + 1), null);
});

test("template layers: attached by file name; the photo slot is left for the customer's photo", () => {
  const plan = matchTemplateLayers(
    [
      { id: "t1", kind: "text" },
      { id: "i1", kind: "image", fileName: "background.png", isCustomerPhoto: false },
      { id: "i2", kind: "image", fileName: "photo.jpg", isCustomerPhoto: true },
      { id: "i3", kind: "image", fileName: "frame.png", isCustomerPhoto: false },
    ],
    [{ id: "a1", fileName: "background.png" }]
  );
  assert.deepEqual(plan.attach, [{ blockId: "i1", layerId: "a1", fileName: "background.png" }]);
  assert.deepEqual(plan.missing, ["frame.png"]);
  assert.deepEqual(plan.photoSlotIds, ["i2"]);
});

test("source: both tools read the request on the server, after the admin guard, and never fail the page", () => {
  for (const rel of [
    "src/app/adm/admin/(panel)/studio/page.tsx",
    "src/app/adm/admin/(panel)/keepsake-editor/page.tsx",
  ]) {
    const source = read(rel);
    const guard = source.indexOf("await requireAdmin()");
    const load = source.indexOf("loadToolRequestContext(");
    assert.ok(guard > 0 && load > guard, `${rel} loads the request after the guard`);
    assert.match(source, /loaded\.notice/, `${rel} shows the notice`);
  }
  const loader = read("src/lib/custom-orders/tool-context.server.ts");
  assert.match(loader, /import "server-only"/);
  assert.match(loader, /catch \{/);
  assert.equal(/notFound\(|redirect\(/.test(loader), false, "an unknown id is a notice, not an error page");
  const order = read("src/app/adm/admin/(panel)/custom-orders/[id]/page.tsx");
  assert.match(order, /adminPath\("\/studio"\)\}\?request=\$\{detail\.id\}/);
  assert.match(order, /adminPath\("\/keepsake-editor"\)\}\?request=\$\{detail\.id\}/);
});

test("source: the tools use admin-only routes, send no email and move no status", () => {
  const panel = read("src/components/admin/RequestContextPanel.tsx");
  assert.match(panel, /cache: "no-store"/);
  assert.match(panel, /unoptimized/, "private pictures never pass through the image optimizer");
  // Every request the panel's helpers make is a read: no method, no body.
  assert.equal(/method:|body:|FormData/.test(panel), false);
  const studio = read("src/components/studio/sample/SampleStudio.tsx");
  assert.match(studio, /\/api\/admin\/custom-orders\/\$\{requestContext\.requestId\}\/proofs/);
  const editor = read("src/components/keepsake-editor/KeepsakeEditor.tsx");
  for (const [name, source] of [["panel", panel], ["studio", studio], ["editor", editor]] as const) {
    assert.equal(/sendDesign|sendQuote|moveRequest|\/api\/(?!admin\/)/.test(source), false, `${name} sends nothing and uses admin routes only`);
  }
  // The attach route keeps its guard, its same-origin check and the workflow's own rule.
  const route = read("src/app/api/admin/custom-orders/[id]/proofs/route.ts");
  assert.ok(route.indexOf("assertAdminApi()") < route.indexOf("readFormDataCapped("));
  assert.match(route, /sameOrigin\(request\)/);
  assert.match(route, /addProofImage\(workflowDeps\(\), id, bytes/);
  // Only the admin Studio receives the request; the public Studio passes nothing.
  const workspace = read("src/components/studio/StudioWorkspace.tsx");
  assert.match(workspace, /requestContext=\{isAdmin \? requestContext : null\}/);
  assert.equal(/requestContext/.test(read("src/app/studio/page.tsx")), false);
});
