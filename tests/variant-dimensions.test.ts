/**
 * Real sizes beside size names (migration 0009): the formatter and its rounding, the admin
 * input rules, the tolerant read, the migration against the schema, and source-level checks
 * that every place a customer reads a size goes through the one formatter.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  MAX_VARIANT_SIDE_MM,
  SIZE_ORIENTATION_NOTE,
  STANDARD_KEEPSAKE_SIZES,
  VARIANT_DIMENSIONS_PROBLEM_TEXT,
  centimetresText,
  dimensionsText,
  inchesText,
  parseVariantDimensions,
  sizeLabel,
  variantDimensionsFormValues,
  withinSizeLimits,
} from "@/lib/catalog/sizeLabel";
import {
  DIMENSIONS_READ_HOLD_MS,
  VARIANT_DIMENSIONS_SKIPPED_LOG,
  newDimensionsReadState,
  readVariantDimensions,
} from "@/lib/catalog/variantDimensionsRead";
import { KEEPSAKE_SIZES, KEEPSAKE_SIZES_NOTE } from "@/lib/keepsake-editor/sizes";

const read = (path: string) => readFileSync(path, "utf8");

test("the four standard sizes read as the founder gave them, inches first with centimetres in brackets", () => {
  const byKey = Object.fromEntries(STANDARD_KEEPSAKE_SIZES.map((s) => [s.key, s]));
  assert.deepEqual(Object.keys(byKey), ["small", "medium", "large", "extra-large"]);
  assert.equal(sizeLabel("Small", byKey["small"]), "Small · 4 × 4 in (10 × 10 cm)");
  assert.equal(sizeLabel("Medium", byKey["medium"]), "Medium · 4 × 6 in (10 × 15 cm)");
  assert.equal(sizeLabel("Large", byKey["large"]), "Large · 6 × 8 in (15 × 20 cm)");
  assert.equal(sizeLabel("Extra Large", byKey["extra-large"]), "Extra Large · 8 × 10 in (20 × 25 cm)");
  assert.deepEqual(
    STANDARD_KEEPSAKE_SIZES.map((s) => [s.widthMm, s.heightMm]),
    [[102, 102], [102, 152], [152, 203], [203, 254]]
  );
});

test("rounding: inches to one decimal with a trailing zero dropped; centimetres whole from 10 cm, one decimal below", () => {
  assert.equal(inchesText(102), "4");
  assert.equal(inchesText(127), "5");
  assert.equal(inchesText(95), "3.7");
  assert.equal(inchesText(254), "10");
  assert.equal(centimetresText(102), "10");
  assert.equal(centimetresText(152), "15");
  assert.equal(centimetresText(95), "9.5");
  assert.equal(centimetresText(50), "5");
  assert.equal(dimensionsText({ widthMm: 95, heightMm: 127 }), "3.7 × 5 in (9.5 × 13 cm)");
});

test("a size without usable dimensions shows its name alone, and names are never altered", () => {
  assert.equal(sizeLabel("Tabletop", null), "Tabletop");
  assert.equal(sizeLabel("Small", { widthMm: 102, heightMm: null }), "Small");
  assert.equal(sizeLabel("Small", { widthMm: 0, heightMm: 102 }), "Small");
  assert.equal(sizeLabel("Small", { widthMm: Number.NaN, heightMm: 102 }), "Small");
  assert.equal(dimensionsText(undefined), null);
  assert.equal(sizeLabel("Nhỏ 小", { widthMm: 102, heightMm: 102 }), "Nhỏ 小 · 4 × 4 in (10 × 10 cm)");
  assert.match(SIZE_ORIENTATION_NOTE, /width × height/);
  assert.match(SIZE_ORIENTATION_NOTE, /portrait or landscape/);
});

test("admin input: both or neither, inches or millimetres, positive, at most 1000 mm, stored as whole mm", () => {
  assert.deepEqual(parseVariantDimensions("", "", "in"), { ok: true, dimensions: null });
  assert.deepEqual(parseVariantDimensions(null, null, null), { ok: true, dimensions: null });
  assert.deepEqual(parseVariantDimensions("4", "6", "in"), {
    ok: true,
    dimensions: { widthMm: 102, heightMm: 152 },
  });
  assert.deepEqual(parseVariantDimensions(" 203 ", "254", "mm"), {
    ok: true,
    dimensions: { widthMm: 203, heightMm: 254 },
  });
  assert.deepEqual(parseVariantDimensions("4", "", "in"), { ok: false, problem: "both-or-neither" });
  assert.deepEqual(parseVariantDimensions("", "6", "mm"), { ok: false, problem: "both-or-neither" });
  assert.deepEqual(parseVariantDimensions("4", "6", "cm"), { ok: false, problem: "unit" });
  for (const bad of ["abc", "4x", "1e3", "-4", "4.555", "Infinity", "NaN"]) {
    const result = parseVariantDimensions(bad, "6", "in");
    assert.equal(result.ok, false, bad);
  }
  // A decimal comma is read like a decimal point, as on the custom request form.
  assert.deepEqual(parseVariantDimensions("101,6", "152,4", "mm"), {
    ok: true,
    dimensions: { widthMm: 102, heightMm: 152 },
  });
  assert.deepEqual(parseVariantDimensions("0", "6", "in"), { ok: false, problem: "out-of-range" });
  assert.deepEqual(parseVariantDimensions(String(MAX_VARIANT_SIDE_MM + 1), "100", "mm"), {
    ok: false,
    problem: "out-of-range",
  });
  assert.equal(parseVariantDimensions(String(MAX_VARIANT_SIDE_MM), "100", "mm").ok, true);
  assert.deepEqual(parseVariantDimensions("40", "6", "in"), { ok: false, problem: "out-of-range" });
  for (const text of Object.values(VARIANT_DIMENSIONS_PROBLEM_TEXT)) assert.ok(text.length > 10);
});

test("admin fields round-trip: saving an untouched row never drifts the stored millimetres", () => {
  const cases = [
    ...STANDARD_KEEPSAKE_SIZES.map((s) => ({ widthMm: s.widthMm, heightMm: s.heightMm })),
    { widthMm: 100, heightMm: 150 },
    { widthMm: 95, heightMm: 131 },
    { widthMm: 1, heightMm: 1000 },
  ];
  for (const stored of cases) {
    const fields = variantDimensionsFormValues(stored);
    assert.deepEqual(
      parseVariantDimensions(fields.width, fields.height, fields.unit),
      { ok: true, dimensions: stored },
      JSON.stringify(stored)
    );
  }
  assert.deepEqual(variantDimensionsFormValues({ widthMm: 102, heightMm: 152 }), {
    width: "4",
    height: "6",
    unit: "in",
  });
  assert.equal(variantDimensionsFormValues({ widthMm: 100, heightMm: 150 }).unit, "mm");
  const empty = variantDimensionsFormValues(null);
  assert.equal(empty.width, "");
  assert.equal(empty.height, "");
});

test("the outside-limits note is information only and accepts either orientation", () => {
  const limits = { minWidthMm: 50, minHeightMm: 50, maxWidthMm: 210, maxHeightMm: 300 };
  assert.equal(withinSizeLimits({ widthMm: 203, heightMm: 254 }, limits), true);
  assert.equal(withinSizeLimits({ widthMm: 254, heightMm: 203 }, limits), true);
  assert.equal(withinSizeLimits({ widthMm: 40, heightMm: 100 }, limits), false);
  assert.equal(withinSizeLimits({ widthMm: 250, heightMm: 350 }, limits), false);
});

test("the read is tolerant: a database without the columns gives no sizes, logs one fixed line, and holds off", async () => {
  const state = newDimensionsReadState();
  const logs: unknown[][] = [];
  const log = (...args: unknown[]) => void logs.push(args);
  let calls = 0;
  const failing = async () => {
    calls += 1;
    throw new Error('column "widthMm" does not exist: secret detail');
  };
  const first = await readVariantDimensions(["a"], failing, state, log, () => 1_000);
  assert.equal(first.size, 0);
  const second = await readVariantDimensions(["a"], failing, state, log, () => 1_000 + DIMENSIONS_READ_HOLD_MS - 1);
  assert.equal(second.size, 0);
  assert.equal(calls, 1, "held: the failing read is not repeated inside the hold");
  assert.equal(logs.length, 1);
  assert.deepEqual(logs[0], [VARIANT_DIMENSIONS_SKIPPED_LOG]);
  assert.doesNotMatch(JSON.stringify(logs), /secret detail/);

  const working = async (ids: readonly string[]) => {
    calls += 1;
    return ids.map((id) => ({ id, widthMm: id === "a" ? 102 : null, heightMm: id === "a" ? 152 : null }));
  };
  const later = await readVariantDimensions(["a", "b"], working, state, log, () => 1_000 + DIMENSIONS_READ_HOLD_MS);
  assert.deepEqual(later.get("a"), { widthMm: 102, heightMm: 152 });
  assert.equal(later.has("b"), false, "a size with no stored dimensions is left out");

  const none = await readVariantDimensions([], working, newDimensionsReadState(), log, () => 0);
  assert.equal(none.size, 0);
});

test("migration 0009 is additive, nullable, fills only the four keepsake sizes where both are empty, and matches the schema", () => {
  const sql = read("prisma/migrations/0009_variant_dimensions/migration.sql");
  const statements = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const alters = statements.filter((s) => s.startsWith("ALTER TABLE"));
  const updates = statements.filter((s) => s.startsWith("UPDATE"));
  assert.equal(alters.length + updates.length, statements.length, "only ALTER TABLE and UPDATE");
  assert.deepEqual(alters.sort(), [
    'ALTER TABLE "CatalogVariant" ADD COLUMN "heightMm" INTEGER',
    'ALTER TABLE "CatalogVariant" ADD COLUMN "widthMm" INTEGER',
  ]);
  assert.doesNotMatch(statements.join("\n"), /\b(DROP|DELETE|TRUNCATE|NOT NULL|RENAME|ALTER COLUMN)\b/i);
  assert.equal(updates.length, STANDARD_KEEPSAKE_SIZES.length);
  for (const size of STANDARD_KEEPSAKE_SIZES) {
    const update = updates.find((u) => u.includes(`'resin-keepsake-rectangle-${size.key}'`));
    assert.ok(update, size.key);
    assert.match(update, new RegExp(`SET "widthMm" = ${size.widthMm}, "heightMm" = ${size.heightMm}\\b`));
    assert.match(update, /"widthMm" IS NULL AND "heightMm" IS NULL$/);
    assert.match(update, /^UPDATE "CatalogVariant"/);
  }
  assert.doesNotMatch(statements.join("\n"), /tabletop|custom/i);

  const schema = read("prisma/schema.prisma");
  const model = schema.slice(schema.indexOf("model CatalogVariant {"));
  const body = model.slice(0, model.indexOf("\n}"));
  assert.match(body, /^\s+widthMm\s+Int\?/m);
  assert.match(body, /^\s+heightMm\s+Int\?/m);

  // The hand-typed access (the generated client may predate the columns) uses the same names.
  const access = read("src/lib/catalog/variantDimensions.ts");
  assert.match(access, /widthMm/);
  assert.match(access, /heightMm/);
  assert.match(access, /^import "server-only";/m);
});

test("the seed gives the same four sizes and never overwrites a size the founder set", () => {
  const seed = read("scripts/seed-keepsakes.ts");
  assert.match(seed, /STANDARD_KEEPSAKE_SIZES/);
  assert.match(seed, /widthMm: null, heightMm: null/);
});

test("every place a customer reads a size goes through the one formatter", () => {
  const usesFormatter = [
    "src/lib/custom-orders/request-store.ts",
    "src/lib/custom-orders/workflow-store.ts",
    "src/lib/catalog/keepsakeCatalog.ts",
    "src/app/shop/cart/page.tsx",
    "src/app/shop/checkout/checkoutLoader.ts",
  ];
  for (const path of usesFormatter) {
    const source = read(path);
    assert.match(source, /from "(@\/lib\/catalog|\.)\/sizeLabel"/, path);
    assert.match(source, /loadVariantDimensions/, path);
  }
  // Batch B: the form reads the note from the dictionaries (it has a Vietnamese version);
  // the English one there must be the formatter's own sentence, word for word.
  assert.match(read("src/components/custom/CustomRequestForm.tsx"), /\{t\.sizeOrientationNote\}/);
  assert.match(read("src/i18n/en.ts"), new RegExp(`sizeOrientationNote: "${SIZE_ORIENTATION_NOTE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  assert.match(read("src/components/catalog/DesignPurchasePanel.tsx"), /\.dimensions/);
  assert.match(read("src/app/custom/page.tsx"), /\.dimensions/);

  // No second formatter: the inch/centimetre arithmetic lives in one module.
  for (const path of [...usesFormatter, "src/components/catalog/DesignPurchasePanel.tsx"]) {
    assert.doesNotMatch(read(path), /25\.4/, path);
  }
  // Stored order snapshots are untouched: the orders page still prints the frozen size.
  assert.doesNotMatch(read("src/app/orders/page.tsx"), /sizeLabel|loadVariantDimensions/);
});

test("admin: the catalog page has width, height and unit fields, and the action checks access before reading them", () => {
  const page = read("src/app/adm/admin/(panel)/catalog/page.tsx");
  for (const name of ['name="width"', 'name="height"', 'name="unit"']) assert.ok(page.includes(name), name);
  assert.match(page, /variantDimensionsFormValues/);
  assert.match(page, /withinSizeLimits/);

  const actions = read("src/app/actions/keepsake-admin.ts");
  const start = actions.indexOf("export async function updateVariantFormAction");
  const body = actions.slice(start, actions.indexOf("\nexport async function", start + 10));
  const guard = body.indexOf("await requireAdmin()");
  const parse = body.indexOf("parseVariantDimensions(");
  const priceWrite = body.indexOf("prisma.catalogVariant.update(");
  const sizeWrite = body.indexOf("saveVariantDimensions(");
  assert.ok(guard > 0 && guard < parse, "guard first");
  assert.ok(parse < priceWrite, "validated before anything is written");
  assert.ok(priceWrite < sizeWrite);
  assert.match(body, /VARIANT_DIMENSIONS_PROBLEM_TEXT\[size\.problem\]/);
});

test("Studio presets are the four real sizes in both orientations", () => {
  assert.deepEqual(
    KEEPSAKE_SIZES.map((s) => s.id),
    [
      "small",
      "medium-portrait",
      "medium-landscape",
      "large-portrait",
      "large-landscape",
      "extra-large-portrait",
      "extra-large-landscape",
    ]
  );
  const byId = Object.fromEntries(KEEPSAKE_SIZES.map((s) => [s.id, s]));
  assert.deepEqual(
    [byId["medium-portrait"].wMm, byId["medium-portrait"].hMm],
    [102, 152]
  );
  assert.deepEqual(
    [byId["medium-landscape"].wMm, byId["medium-landscape"].hMm],
    [152, 102]
  );
  assert.deepEqual(
    [byId["extra-large-landscape"].wMm, byId["extra-large-landscape"].hMm],
    [254, 203]
  );
  assert.match(byId["medium-portrait"].label, /4 × 6 in \(10 × 15 cm\)/);
  assert.match(byId["medium-landscape"].label, /6 × 4 in \(15 × 10 cm\)/);
  assert.doesNotMatch(KEEPSAKE_SIZES_NOTE, /placeholder/i);
});
