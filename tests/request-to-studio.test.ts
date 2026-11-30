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
  REPLACED_PHOTO_NOTE,
  STUDIO_PHRASE_MAX,
  TOOL_FILE_MAX_BYTES,
  TOOL_NAME_MAX,
  USE_WORDING_NOTE,
  buildToolRequestContext,
  matchTemplateLayers,
  parseRequestParam,
  requestFileUrl,
  studioStartingPhrase,
  templateFilesUrl,
  templateProjectName,
  toolCustomerName,
  toolFileName,
  toolFileProblem,
  toolFileUsable,
  toolPieceMm,
} from "../src/lib/custom-orders/tool-context";
import { addProofImage, proofRefusalStatus } from "../src/lib/custom-orders/workflow";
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

test("name: as the customer gave it (the request page shows the same), bounded; never cut to a first word", () => {
  assert.equal(toolCustomerName("Nguyễn Thị Lan"), "Nguyễn Thị Lan");
  assert.equal(toolCustomerName("  Lan   Nguyen "), "Lan Nguyen");
  assert.equal(toolCustomerName(""), null);
  assert.equal(toolCustomerName(null), null);
  assert.equal(toolCustomerName("x".repeat(200))!.length, TOOL_NAME_MAX);
  const page = read("src/app/adm/admin/(panel)/custom-orders/[id]/page.tsx");
  assert.match(page, /<Field label="Customer">\{detail\.customerName/, "the admin's request page already shows the full name");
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
  assert.equal(context.customerName, "Lan Nguyen");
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
  for (const secret of ["lan@example.com", "555-0100", "private note", detail.linkTokenHash, "custom-orders/photo-1"]) {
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
});

test("RS-M2: the public Studio pages render the Studio and pass it no request", () => {
  const workspace = read("src/components/studio/StudioWorkspace.tsx");
  assert.match(workspace, /requestContext=\{isAdmin \? requestContext : null\}/);
  assert.match(workspace, /const openedFromRequest = isAdmin && requestContext !== null;/);
  for (const rel of ["src/app/create/page.tsx", "src/app/create/[sessionId]/page.tsx"]) {
    const source = read(rel);
    // These are the pages that render the public Studio: the check below can fail.
    assert.match(source, /<StudioWorkspace\b/, `${rel} renders the Studio`);
    assert.match(source, /isAdmin=\{false\}/, `${rel} is not the admin Studio`);
    assert.equal(/requestContext|tool-context|loadToolRequestContext|searchParams\.request\b/.test(source), false, `${rel} passes no request`);
  }
  // The one page that passes a request is the admin Studio.
  assert.match(read("src/app/adm/admin/(panel)/studio/page.tsx"), /requestContext=\{loaded\.context\}/);
});

test("RS-M1: opening the Studio from a request never types the customer's wording in", () => {
  const page = read("src/app/adm/admin/(panel)/studio/page.tsx");
  const code = page.replace(/^\s*\/\/.*$/gm, "");
  assert.equal(/initialText|studioStartingPhrase|verseText/.test(code), false, "the page passes no wording to the Studio");
  const workspace = read("src/components/studio/StudioWorkspace.tsx");
  // The phrase box starts empty (so neither the wording nor the sample phrase is sent to the
  // session or the text check on opening), and the session is made without a phrase.
  assert.match(workspace, /const resolvedStartingText = openedFromRequest\s*\? ""/);
  assert.match(workspace, /\.\.\.\(resolvedStartingText\.trim\(\) \? \{ inputText: resolvedStartingText\.slice\(0, 200\) \} : \{\}\)/);
  // The text check does nothing for an empty phrase.
  assert.match(read("src/lib/studio/useStudioAnalysis.ts"), /if \(!cleanInput\) return;/);
  // The wording reaches the phrase box only from a button the admin presses, beside the note.
  const studio = read("src/components/studio/sample/SampleStudio.tsx");
  assert.equal((studio.match(/onUseWording\(/g) ?? []).length, 1);
  assert.match(studio, /onClick=\{\(\) => onUseWording\(usableWording\)\}/);
  assert.match(studio, /\{USE_WORDING_NOTE\}/);
  assert.equal(/useEffect\([^)]*onUseWording/.test(studio), false);
  assert.match(USE_WORDING_NOTE, /stores the phrase outside this request/);
});

test("RS-M3: the request panel's helpers only read listed admin routes; nothing is posted", () => {
  const panel = read("src/components/admin/RequestContextPanel.tsx");
  const calls = panel.match(/fetch\([^;]*;/g) ?? [];
  assert.equal(calls.length, 2);
  for (const call of calls) {
    // No method (so GET), no body.
    assert.equal(call, 'fetch(url, { cache: "no-store", credentials: "same-origin" });');
  }
  assert.equal(/method:|body:|FormData|sendBeacon|XMLHttpRequest|WebSocket|"use server"|@\/app\/actions/.test(panel), false);
  // Every address the tools hand to those helpers is one of these admin routes.
  assert.equal(requestFileUrl("r", "f"), "/api/admin/custom-orders/r/files/f");
  assert.equal(templateFilesUrl("d"), "/api/admin/design-templates/d");
  const editor = read("src/components/keepsake-editor/KeepsakeEditor.tsx");
  const urls = [...editor.matchAll(/fetch(?:PrivateImage|TemplateProjectText)\(([^,]+),/g)].map((m) => m[1]!.trim());
  assert.deepEqual(urls.sort(), ["`${base}/files/${item.layerId}`", "`${base}/project`"]);
  assert.match(editor, /const base = templateFilesUrl\(template\.designId\);/);
  assert.equal(/\bfetch\s*\(|POST|method:|FormData/.test(editor), false, "the editor itself posts nothing");
});

test("RS-L1: a replaced photo is shown greyed and can never be added", () => {
  assert.equal(toolFileUsable({ replaced: true }), false);
  assert.equal(toolFileUsable({ replaced: false }), true);
  const panel = read("src/components/admin/RequestContextPanel.tsx");
  assert.match(panel, /toolFileUsable\(file\) \? \(\s*fileActions\(file\)\s*\) : \(/);
  assert.match(panel, /if \(!toolFileUsable\(file\)\) throw new Error\(REPLACED_PHOTO_NOTE\);/);
  assert.match(REPLACED_PHOTO_NOTE, /cannot be added/);
  assert.match(read("src/components/studio/sample/SampleStudio.tsx"), /if \(!requestContext \|\| !toolFileUsable\(file\)\) return;/);
  const editor = read("src/components/keepsake-editor/KeepsakeEditor.tsx");
  assert.equal((editor.match(/!toolFileUsable\(file\)\) return;/g) ?? []).length, 2);
});

test("RS-L2: a loaded template keeps the request number first in the project name", () => {
  assert.equal(templateProjectName("TB-1042", "Parents Tribute", 80), "TB-1042 · Parents Tribute");
  assert.equal(templateProjectName("TB-1042", "", 80), "TB-1042");
  assert.equal(templateProjectName("TB-1042", "TB-1042", 80), "TB-1042");
  const long = templateProjectName("TB-1042", "x".repeat(200), 80);
  assert.equal(long.length, 80);
  assert.ok(long.startsWith("TB-1042 · "));
  assert.match(read("src/components/keepsake-editor/KeepsakeEditor.tsx"), /name: templateProjectName\(request\.requestNumber, loaded\.name, MAX_NAME_CHARS\)/);
});

test("RS-L3: the editor is locked while a template loads, and frees what was attached at the end", () => {
  const editor = read("src/components/keepsake-editor/KeepsakeEditor.tsx");
  assert.match(editor, /inert=\{templateLoading\}/);
  assert.match(editor, /setTemplateLoading\(true\);/);
  assert.match(editor, /finally \{\s*setBusy\(false\);\s*setTemplateLoading\(false\);/);
  assert.match(editor, /const old = Array\.from\(imagesRef\.current\.values\(\)\);/);
});

test("RS-L4, RS-L8: from a request the stage starts empty; attach needs real content; the hint says to reload", () => {
  const studio = read("src/components/studio/sample/SampleStudio.tsx");
  assert.match(studio, /disabled=\{busy \|\| !hasContent \|\| !requestContext\.canAttachProof\}/);
  assert.match(studio, /if \(!hasContent\) throw new Error\("There is nothing on the stage yet/);
  assert.match(studio, /If the status has changed since, reload this page\./);
  // No phrase in the box means no brush text on the stage.
  assert.match(read("src/components/studio/StudioWorkspace.tsx"), /const sampleHasText = sampleActive && state\.inputText\.trim\(\) !== "";/);
});

test("RS-L5: the JSON answer's status fits the refusal; the form post still redirects", async () => {
  const none = await addProofImage({ store: { getRequest: async () => null } } as never, "x", new Uint8Array([1]), "front");
  assert.equal(none.ok, false);
  if (!none.ok) assert.equal(proofRefusalStatus(none.message), 404);
  const notInDesign = await addProofImage(
    { store: { getRequest: async () => requestDetail({ status: "DESIGN_READY" }) } } as never,
    "x",
    new Uint8Array([1]),
    "front"
  );
  if (!notInDesign.ok) assert.equal(proofRefusalStatus(notInDesign.message), 409);
  const badSide = await addProofImage({ store: { getRequest: async () => null } } as never, "x", new Uint8Array([1]), "top");
  if (!badSide.ok) assert.equal(proofRefusalStatus(badSide.message), 400);
  const notImage = await addProofImage(
    { store: { getRequest: async () => requestDetail({ status: "IN_DESIGN" }) } } as never,
    "x",
    new Uint8Array([1, 2, 3]),
    "front"
  );
  if (!notImage.ok) assert.equal(proofRefusalStatus(notImage.message), 400);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const storageDown = await addProofImage(
    {
      store: { getRequest: async () => requestDetail({ status: "IN_DESIGN" }) },
      storeProof: async () => ({ ok: false, reason: "unavailable" }),
    } as never,
    "x",
    png,
    "front"
  );
  assert.equal(storageDown.ok, false);
  if (!storageDown.ok) assert.equal(proofRefusalStatus(storageDown.message), 503);
  assert.equal(proofRefusalStatus("The request changed while you were working. Reload the page and try again."), 409);
  const route = read("src/app/api/admin/custom-orders/[id]/proofs/route.ts");
  assert.equal((route.match(/, 413\);/g) ?? []).length, 2);
  assert.match(route, /read\.reason === "too-large" \? 413 : 400/);
  assert.match(route, /proofRefusalStatus\(result\.message\)/);
  assert.match(route, /status: kind === "notice" \? 200 : errorStatus/);
  assert.match(route, /NextResponse\.redirect\(url, 303\)/);
});
