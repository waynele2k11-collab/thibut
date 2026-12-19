/**
 * Material and finish, chosen per design (founder's decision, 17 December 2026): a piece is
 * made in cast resin, in clear acrylic with a UV print, or in clear acrylic engraved. The
 * shop's general wording no longer says every piece is resin. (No database, no browser.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import {
  MATERIAL_FINISHES,
  MATERIAL_FINISH_ADMIN_NAMES,
  MATERIAL_FINISH_FIELD,
  MATERIAL_FINISH_INVALID,
  MATERIAL_FINISH_LOADED_FIELD,
  MATERIAL_FINISH_READ_FAILED_LOG,
  MATERIAL_FINISH_READ_HOLD_MS,
  isMaterialFinishSchemaMissing,
  MATERIAL_FINISH_SKIPPED_LOG,
  isMaterialFinish,
  materialFinishLine,
  materialFinishOr,
  newMaterialFinishReadState,
  parseMaterialFinish,
  readMaterialFinish,
  readMaterialFinishForm,
  strictMaterialFinishRead,
} from "@/lib/catalog/materialFinish";
import {
  PRODUCT_REWORDINGS,
  shouldRewordEnglish,
  shouldRewordVietnamese,
} from "@/lib/catalog/productRewording";
import { PRODUCT_REFERENCE } from "@/lib/catalog/vietnameseReference";

const REPO_ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

/** Every string value of a dictionary, with its key path. */
function sentences(value: unknown, at: string, out: [string, string][] = []): [string, string][] {
  if (typeof value === "string") out.push([at, value]);
  else if (Array.isArray(value)) value.forEach((item, i) => sentences(item, `${at}.${i}`, out));
  else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) sentences(inner, at ? `${at}.${key}` : key, out);
  return out;
}

test("there are exactly three ways a piece is made, and nothing else is accepted", () => {
  assert.deepEqual([...MATERIAL_FINISHES], ["RESIN", "ACRYLIC_UV_PRINT", "ACRYLIC_ENGRAVED"]);
  for (const code of MATERIAL_FINISHES) {
    assert.equal(isMaterialFinish(code), true);
    assert.deepEqual(parseMaterialFinish(code), { ok: true, value: code });
    assert.deepEqual(parseMaterialFinish(`  ${code} `), { ok: true, value: code });
    assert.ok(MATERIAL_FINISH_ADMIN_NAMES[code].length > 0);
  }
  // Nothing sent, or the empty choice, is "Not set".
  for (const empty of [undefined, null, "", "   "]) assert.deepEqual(parseMaterialFinish(empty), { ok: true, value: null });
  // Anything else is refused, never guessed: other words, other spellings, other types.
  for (const bad of ["resin", "ACRYLIC", "CRYSTAL", "GLASS", "RESIN,ACRYLIC_ENGRAVED", "NOT_SET", "null", 1, true, {}, ["RESIN"]]) {
    assert.deepEqual(parseMaterialFinish(bad), { ok: false, message: MATERIAL_FINISH_INVALID }, String(bad));
    assert.equal(isMaterialFinish(bad), false);
    assert.equal(materialFinishOr(bad), null);
  }
});

test("an admin form changes the choice only when it was drawn with it", () => {
  const form = (fields: Record<string, unknown>) => (name: string) => fields[name];
  // Drawn without the choice (the read failed): nothing is written, whatever else is posted.
  assert.deepEqual(readMaterialFinishForm(form({ [MATERIAL_FINISH_FIELD]: "RESIN" })), { ok: true, change: false });
  assert.deepEqual(readMaterialFinishForm(form({})), { ok: true, change: false });
  const drawn = { [MATERIAL_FINISH_LOADED_FIELD]: "1" };
  assert.deepEqual(readMaterialFinishForm(form({ ...drawn, [MATERIAL_FINISH_FIELD]: "ACRYLIC_UV_PRINT" })), {
    ok: true,
    change: true,
    value: "ACRYLIC_UV_PRINT",
  });
  assert.deepEqual(readMaterialFinishForm(form({ ...drawn, [MATERIAL_FINISH_FIELD]: "" })), { ok: true, change: true, value: null });
  assert.deepEqual(readMaterialFinishForm(form({ ...drawn, [MATERIAL_FINISH_FIELD]: "DIAMOND" })), {
    ok: false,
    message: MATERIAL_FINISH_INVALID,
  });
});

test("the design page's line: each value and 'not set', in English and Vietnamese", () => {
  assert.deepEqual(
    MATERIAL_FINISHES.map((code) => materialFinishLine(en.design, code).line),
    [
      "Material and finish: Clear cast resin",
      "Material and finish: Clear acrylic, UV printed",
      "Material and finish: Clear acrylic, laser engraved",
    ]
  );
  assert.deepEqual(
    MATERIAL_FINISHES.map((code) => materialFinishLine(vi.design, code).line),
    [
      "Chất liệu và hoàn thiện: Resin đúc trong suốt",
      "Chất liệu và hoàn thiện: Acrylic trong suốt, in UV",
      "Chất liệu và hoàn thiện: Acrylic trong suốt, khắc laser",
    ]
  );
  // Not set, and anything that is not one of the three, says it is confirmed before making.
  for (const none of [null, undefined, "", "GLASS", 3]) {
    assert.equal(materialFinishLine(en.design, none).line, "Material and finish: Confirmed before your piece is made");
    assert.equal(materialFinishLine(vi.design, none).line, "Chất liệu và hoàn thiện: Được xác nhận trước khi làm sản phẩm");
  }
  // Both dictionaries name the same three values.
  assert.deepEqual(Object.keys(en.design.material).sort(), [...MATERIAL_FINISHES].sort());
  assert.deepEqual(Object.keys(vi.design.material).sort(), [...MATERIAL_FINISHES].sort());
  // The page draws that line for every design, from a read of its own.
  const page = read("src/app/shop/design/[slug]/page.tsx");
  assert.match(page, /materialFinishLine\(d, \(await loadMaterialFinish\(\[design\.id\]\)\)\.get\(design\.id\) \?\? null\)/);
  assert.match(page, /\{material\.label\}: <\/span>\s+\{material\.text\}/);
});

test("the shop's read never throws; the admin's read says when it failed", async () => {
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  const rows = async (ids: readonly string[]) =>
    ids.flatMap((id) =>
      id === "a" ? [{ designId: "a", materialFinish: "ACRYLIC_ENGRAVED" }] : id === "b" ? [{ designId: "b", materialFinish: "GLASS" }] : []
    );
  const found = await readMaterialFinish(["a", "b", "c", null, "a"], rows, newMaterialFinishReadState(), log);
  assert.deepEqual([...found], [["a", "ACRYLIC_ENGRAVED"]], "an unknown stored value is not shown");

  // The table is missing: an empty answer, one fixed line, then quiet for a minute.
  let calls = 0;
  const failing = async () => {
    calls += 1;
    // Prisma's code for "the table does not exist": the only kind of failure that is held.
    throw Object.assign(new Error("secret detail: relation DesignMaterial does not exist"), { code: "P2021" });
  };
  const state = newMaterialFinishReadState();
  assert.equal((await readMaterialFinish(["a"], failing, state, log, () => 1_000)).size, 0);
  assert.equal((await readMaterialFinish(["a"], failing, state, log, () => 1_000 + MATERIAL_FINISH_READ_HOLD_MS - 1)).size, 0);
  assert.equal(calls, 1);
  assert.deepEqual(logs, [MATERIAL_FINISH_SKIPPED_LOG]);
  assert.doesNotMatch(logs.join(" "), /secret detail/);
  assert.equal((await readMaterialFinish(["a"], rows, state, log, () => 1_000 + MATERIAL_FINISH_READ_HOLD_MS)).get("a"), "ACRYLIC_ENGRAVED");

  // Review L6: any other failure (a dropped connection) is not held. The page that met it
  // shows "not set"; the very next read is tried, and succeeds.
  const otherLogs: string[] = [];
  let attempts = 0;
  const flaky = async (ids: readonly string[]) => {
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error("secret detail: connection reset"), { code: "P1001" });
    return rows(ids);
  };
  const flakyState = newMaterialFinishReadState();
  assert.equal((await readMaterialFinish(["a"], flaky, flakyState, (line) => otherLogs.push(line), () => 5_000)).size, 0);
  assert.equal(flakyState.skipUntil, 0, "not held");
  assert.equal((await readMaterialFinish(["a"], flaky, flakyState, (line) => otherLogs.push(line), () => 5_001)).get("a"), "ACRYLIC_ENGRAVED");
  assert.equal(attempts, 2);
  assert.deepEqual(otherLogs, [MATERIAL_FINISH_READ_FAILED_LOG]);
  assert.doesNotMatch(otherLogs.join(" "), /secret detail/);
  for (const [error, missing] of [
    [Object.assign(new Error("x"), { code: "P2021" }), true],
    [Object.assign(new Error("x"), { code: "P2022" }), true],
    [new TypeError("designMaterial is not available"), true],
    [Object.assign(new Error("x"), { code: "P1001" }), false],
    [new Error("timeout"), false],
    [null, false],
  ] as const) {
    assert.equal(isMaterialFinishSchemaMissing(error), missing);
  }

  // Admin: a failure is a failure (the form is then drawn without the choice), also with no design yet.
  assert.deepEqual(await strictMaterialFinishRead(["a"], failing), { ok: false });
  assert.deepEqual(await strictMaterialFinishRead([], failing), { ok: false });
  const strict = await strictMaterialFinishRead(["a", "c"], rows);
  assert.ok(strict.ok);
  assert.deepEqual([...strict.values], [["a", "ACRYLIC_ENGRAVED"]]);
});

test("migration 0020 is additive: one new table with the three values, matching the schema and the hand-typed access", () => {
  const sql = read("prisma/migrations/0020_design_material/migration.sql");
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  assert.equal(statements.length, 2);
  assert.match(statements[0], /^CREATE TABLE "DesignMaterial"/);
  assert.match(statements[0], /"designId" TEXT NOT NULL/);
  assert.match(statements[0], /"materialFinish" TEXT NOT NULL/);
  assert.match(statements[0], /CHECK \("materialFinish" IN \('RESIN', 'ACRYLIC_UV_PRINT', 'ACRYLIC_ENGRAVED'\)\)/);
  assert.match(statements[1], /^ALTER TABLE "DesignMaterial" ADD CONSTRAINT "DesignMaterial_designId_fkey" FOREIGN KEY \("designId"\) REFERENCES "Design"\("id"\) ON DELETE CASCADE/);
  // No existing table is altered and no row is changed.
  assert.doesNotMatch(statements.join("\n"), /\b(DROP|DELETE|TRUNCATE|UPDATE|INSERT|RENAME|ALTER COLUMN)\b(?! CASCADE)/);
  assert.doesNotMatch(statements.join("\n"), /ALTER TABLE "(?!DesignMaterial")/);

  const schema = read("prisma/schema.prisma");
  const model = schema.slice(schema.indexOf("model DesignMaterial {"));
  const body = model.slice(0, model.indexOf("\n}"));
  assert.match(body, /^\s+designId\s+String\s+@id/m);
  assert.match(body, /^\s+materialFinish\s+String$/m);
  assert.match(body, /onDelete: Cascade/);
  // The Design table itself has no new column: its rows are read whole in many places.
  const design = schema.slice(schema.indexOf("model Design {"));
  assert.doesNotMatch(design.slice(0, design.indexOf("\n}")), /^\s+materialFinish\s/m);

  const store = read("src/lib/catalog/materialFinishStore.ts");
  assert.match(store, /^import "server-only";/);
  assert.match(store, /designMaterial\?: \{/);
  assert.match(store, /select: \{ designId: true, materialFinish: true \}/);
});

test("admin: the choice is on all three forms, checked on the server before anything is written, behind the admin check", () => {
  const action = read("src/app/actions/keepsake-admin.ts");
  const save = action.slice(action.indexOf("export async function saveCatalogDesignFormAction"));
  const body = save.slice(0, save.indexOf("\n}\n"));
  assert.ok(body.indexOf("await requireAdmin()") > 0);
  assert.ok(body.indexOf("await requireAdmin()") < body.indexOf("readMaterialFinishForm("));
  // Refused before the design is saved; stored after it, on its own.
  assert.ok(body.indexOf("readMaterialFinishForm(") < body.indexOf("await saveCatalogDesign("));
  assert.ok(body.indexOf("await saveCatalogDesign(") < body.indexOf("await saveMaterialFinish("));
  assert.match(body, /if \(!material\.ok\) finish\(path, "error", material\.message\);/);
  assert.match(body, /if \(material\.change\) \{\s+try \{\s+await saveMaterialFinish\(result\.designId, material\.value\);/);

  // "New Buy Now design from an image": the route asks for the admin first, refuses a bad
  // value before storing anything, and never changes the choice on "Replace image".
  const route = read("src/app/api/admin/catalog/designs/upload/route.ts");
  assert.ok(route.indexOf("await assertAdminApi()") < route.indexOf("parseMaterialFinish("));
  assert.ok(route.indexOf("parseMaterialFinish(") < route.indexOf("await saveUploadedDesign("));
  assert.match(route, /if \(!material\.ok\) return refuse\(400, material\.message\);/);
  assert.match(route, /if \(!result\.pending && material\.value !== null\) \{\s+try \{\s+await saveMaterialFinish\(result\.designId, material\.value\);/);

  // The two forms of the designs page (new from existing pictures, and edit) and the upload form.
  const page = read("src/app/adm/admin/(panel)/catalog/DesignsScreen.tsx");
  assert.match(page, /const materials = await loadMaterialFinishForAdmin\(designs\.map\(\(design\) => design\.id\)\);/);
  assert.match(page, /<input type="hidden" name=\{MATERIAL_FINISH_LOADED_FIELD\} value="1" \/>/);
  assert.match(page, /name=\{MATERIAL_FINISH_FIELD\}/);
  assert.match(page, /material=\{materialFor\(null\)\}/);
  assert.match(page, /material=\{materialFor\(design\.id\)\}/);
  assert.match(page, /materialAvailable=\{materials\.ok\}/);
  const upload = read("src/components/admin/UploadDesignForm.tsx");
  assert.match(upload, /\[MATERIAL_FINISH_FIELD\]: materialFinish/);
  assert.match(upload, /MATERIAL_FINISHES\.map\(\(code\) => \(/);
  // Admin wording is English only.
  for (const name of Object.values(MATERIAL_FINISH_ADMIN_NAMES)) assert.doesNotMatch(name, /[ăâđêôơưàáảãạ]/i);
});

test("no customer sentence, in either language, still says every piece is resin", () => {
  // The only sentences that may say "resin" at all: the name of the resin finish, and the
  // general sentences that name it beside acrylic.
  for (const [locale, dictionary] of [["en", en], ["vi", vi]] as const) {
    for (const [key, sentence] of sentences(dictionary, "")) {
      if (!/resin/i.test(sentence)) continue;
      if (key === "design.material.RESIN") continue;
      assert.match(sentence, locale === "en" ? /resin or (in )?acrylic/i : /resin hoặc acrylic/i, `${locale} ${key}: ${sentence}`);
    }
    // No sentence says pieces are cast, or printed on film: that is one of three ways.
    for (const [key, sentence] of sentences(dictionary, "")) {
      if (key === "design.material.RESIN") continue;
      assert.equal(/\bcast\b|casting|\bfilm\b|crystal-look resin|\bđúc\b|\bphim\b|nhựa resin/i.test(sentence), false, `${locale} ${key}: ${sentence}`);
    }
  }
  // The seeded products: reworded, and the reference list carries exactly the new wording.
  for (const reference of PRODUCT_REFERENCE.values()) {
    for (const pair of [reference.name, reference.description]) {
      if (!pair) continue;
      if (/resin/i.test(pair.english)) assert.match(pair.english, /resin or acrylic/i, pair.english);
      if (/resin/i.test(pair.vietnamese)) assert.match(pair.vietnamese, /resin hoặc acrylic/i, pair.vietnamese);
      assert.equal(/crystal|\bcast\b|\bfilm\b|pha lê|\bđúc\b|\bphim\b/i.test(`${pair.english} ${pair.vietnamese}`), false, pair.english);
    }
  }
  for (const rewording of PRODUCT_REWORDINGS) {
    const reference = PRODUCT_REFERENCE.get(rewording.slug);
    assert.ok(reference, rewording.slug);
    const pair = rewording.field === "name" ? reference.name : reference.description;
    assert.deepEqual(pair, rewording.to, `${rewording.slug} ${rewording.field}`);
    assert.match(rewording.from.english, /resin/i);
  }
  const seed = read("scripts/seed-keepsakes.ts");
  assert.doesNotMatch(seed, /Crystal-Look Resin|Clear cast resin block|name: "Resin Tabletop"/);
  // Addresses and constants keep their names: only displayed text changed.
  assert.match(read("src/lib/catalog/divisions.ts"), /RESIN_KEEPSAKE_PRODUCT_SLUG = "resin-keepsake-rectangle"/);
});

test("the seed rewords a product only while it still reads as first seeded, and sets a material only where there is none", () => {
  const name = PRODUCT_REWORDINGS[0];
  assert.equal(shouldRewordEnglish("Crystal-Look Resin Keepsake — Rectangle", name), true);
  assert.equal(shouldRewordEnglish("  Crystal-Look  Resin Keepsake — Rectangle ", name), true);
  assert.equal(shouldRewordEnglish(name.to.english, name), false, "a second run changes nothing");
  assert.equal(shouldRewordEnglish("Our Crystal Block", name), false, "wording changed by hand is left alone");
  assert.equal(shouldRewordEnglish(null, name), false);
  assert.equal(shouldRewordVietnamese({ text: name.from.vietnamese, writtenFor: name.from.english }, name), true);
  assert.equal(shouldRewordVietnamese({ text: "Kỷ vật của tôi", writtenFor: name.from.english }, name), false);
  assert.equal(shouldRewordVietnamese({ text: name.from.vietnamese, writtenFor: "Something else" }, name), false);
  assert.equal(shouldRewordVietnamese({ text: name.to.vietnamese, writtenFor: name.to.english }, name), false);
  assert.equal(shouldRewordVietnamese({ text: null, writtenFor: null }, name), false);

  const seed = read("scripts/seed-keepsakes.ts");
  const material = (slug: string) => seed.match(new RegExp(`slug: "${slug}",\\n    material: "(\\w+)"`))?.[1] ?? null;
  for (const slug of ["tan-gia-dai-cat-blessing", "khai-truong-tan-phat-blessing", "khai-truong-hong-phat-horse", "phuc-loc-tho-blessing"]) {
    assert.equal(material(slug), "ACRYLIC_ENGRAVED", slug);
  }
  for (const slug of ["di-anh-memorial-portrait", "mother-child-photo-keepsake", "family-photo-keepsake", "salon-qr-counter-sign"]) {
    assert.equal(material(slug), "ACRYLIC_UV_PRINT", slug);
  }
  for (const slug of ["wedding-tram-nam-hanh-phuc", "parents-nghia-me-cong-cha"]) assert.equal(material(slug), null, slug);
  for (const code of seed.matchAll(/material: "(\w+)"/g)) assert.equal(isMaterialFinish(code[1]), true, code[1]);
  // Only where the design has no row yet; never an update of an existing choice.
  assert.match(seed, /if \(await table\.findUnique\(\{ where: \{ designId: design\.id \}, select: \{ designId: true \} \}\)\) continue;/);
  const step = seed.slice(seed.indexOf("async function seedDesignMaterials"), seed.indexOf("async function seedDesigns("));
  assert.doesNotMatch(step, /\.update\(|\.upsert\(|\.delete/);
});
