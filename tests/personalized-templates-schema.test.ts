/**
 * Personalized templates: the hand-written migration 0010 against schema.prisma, the columns
 * the template store names, and source checks on the new pages, actions and routes: the admin
 * guard comes first, private files have no public address, the server decides the buttons and
 * refuses Buy Now, and every new customer sentence lives in customer-text.ts.
 * (No database and no generated Prisma client here.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as customerText from "@/lib/custom-orders/customer-text";
import { cartErrorText } from "@/i18n/cartErrors";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import { CUSTOMER_EMAIL_TEXT, FOUNDER_EMAIL_TEXT } from "@/lib/custom-orders/emails";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel: string) => fs.existsSync(path.join(ROOT, rel));
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const MIGRATION = "prisma/migrations/0010_design_templates/migration.sql";
const MODELS = ["DesignTemplate", "DesignTemplateSize", "DesignTemplateAsset"] as const;
const SCALARS = new Set(["String", "Int", "BigInt", "Boolean", "DateTime", "Json"]);
const SQL_TYPE: Record<string, RegExp> = {
  String: /^TEXT\b/,
  Int: /^INTEGER\b/,
  BigInt: /^BIGINT\b/,
  Boolean: /^BOOLEAN\b/,
  DateTime: /^TIMESTAMP\(3\)/,
  Json: /^JSONB\b/,
};

function modelBlock(schema: string, model: string): string {
  const block = new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
  assert.ok(block, `schema.prisma must define model ${model}`);
  return block[1];
}

function schemaFields(schema: string, model: string) {
  const fields: Array<{ name: string; type: string; optional: boolean; rest: string }> = [];
  for (const raw of modelBlock(schema, model).split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("//") || line.startsWith("@@")) continue;
    const [name, type, ...rest] = line.split(/\s+/);
    const base = type.replace(/[?\[\]]/g, "");
    if (!SCALARS.has(base) || type.endsWith("[]")) continue; // a relation, not a column
    fields.push({ name, type: base, optional: type.endsWith("?"), rest: rest.join(" ") });
  }
  return fields;
}

function migrationColumns(migration: string, model: string): Record<string, string> {
  const block = new RegExp(`CREATE TABLE "${model}" \\(([\\s\\S]*?)\\n\\);`).exec(migration);
  assert.ok(block, `migration must create table ${model}`);
  const columns: Record<string, string> = {};
  for (const line of block[1].split("\n")) {
    const column = /^\s*"(\w+)" (.+?),?$/.exec(line);
    if (column) columns[column[1]] = column[2];
  }
  return columns;
}

test("migration 0010 creates exactly the columns, indexes and keys schema.prisma describes", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read(MIGRATION);
  for (const model of MODELS) {
    const fields = schemaFields(schema, model);
    const columns = migrationColumns(migration, model);
    assert.deepEqual(Object.keys(columns).sort(), fields.map((f) => f.name).sort(), `${model}: columns`);
    for (const field of fields) {
      const sql = columns[field.name];
      assert.match(sql, SQL_TYPE[field.type], `${model}.${field.name}: type`);
      assert.equal(/NOT NULL/.test(sql), !field.optional, `${model}.${field.name}: nullability`);
      const hasSchemaDefault = /@default\((now\(\)|-?\d+|true|false|"[^"]*")\)/.test(field.rest);
      assert.equal(/ DEFAULT /.test(sql), hasSchemaDefault, `${model}.${field.name}: default`);
      if (/@unique\b/.test(field.rest)) {
        assert.ok(migration.includes(`CREATE UNIQUE INDEX "${model}_${field.name}_key" ON "${model}"("${field.name}")`), `${model}.${field.name}: unique`);
      }
    }
    assert.match(migration, new RegExp(`CONSTRAINT "${model}_pkey" PRIMARY KEY \\("id"\\)`), `${model}: primary key`);
    for (const match of modelBlock(schema, model).matchAll(/@@(index|unique)\(\[([^\]]+)\]\)/g)) {
      const names = match[2].split(",").map((part) => part.trim());
      const suffix = match[1] === "unique" ? "key" : "idx";
      const kind = match[1] === "unique" ? "CREATE UNIQUE INDEX" : "CREATE INDEX";
      assert.ok(
        migration.includes(`${kind} "${model}_${names.join("_")}_${suffix}" ON "${model}"(${names.map((n) => `"${n}"`).join(", ")})`),
        `${model}: index on ${names.join(", ")}`
      );
    }
  }
  // One template per design; one layer file per name; a stored image belongs to one template
  assert.match(modelBlock(schema, "DesignTemplate"), /designId\s+String\s+@unique/);
  assert.match(modelBlock(schema, "DesignTemplateAsset"), /@@unique\(\[templateId, fileName\]\)/);
  assert.match(modelBlock(schema, "DesignTemplateAsset"), /objectKey\s+String\s+@unique/);
  assert.match(modelBlock(schema, "DesignTemplate"), /active\s+Boolean\s+@default\(false\)/);

  // Foreign keys, with what happens on delete
  for (const [name, rule] of [
    ["DesignTemplate_designId_fkey", 'REFERENCES "Design"("id") ON DELETE RESTRICT'],
    ["DesignTemplateSize_templateId_fkey", 'REFERENCES "DesignTemplate"("id") ON DELETE CASCADE'],
    ["DesignTemplateSize_catalogVariantId_fkey", 'REFERENCES "CatalogVariant"("id") ON DELETE RESTRICT'],
    ["DesignTemplateAsset_templateId_fkey", 'REFERENCES "DesignTemplate"("id") ON DELETE CASCADE'],
    // The column has existed since migration 0005; this is its foreign key
    ["DesignRequest_templateId_fkey", 'FOREIGN KEY ("templateId") REFERENCES "DesignTemplate"("id") ON DELETE SET NULL'],
  ] as const) {
    const statement = new RegExp(`ADD CONSTRAINT "${name}"[^;]+;`).exec(migration);
    assert.ok(statement, name);
    assert.ok(statement[0].includes(rule), `${name}: ${rule}`);
  }
  assert.match(modelBlock(schema, "DesignRequest"), /template\s+DesignTemplate\?\s+@relation\(fields: \[templateId\], references: \[id\]\)/);
  assert.match(modelBlock(schema, "DesignRequest"), /templateId\s+String\?/);
  assert.match(read("prisma/migrations/0005_custom_orders/migration.sql"), /"templateId" TEXT,/);
});

test("migration 0010 is additive and is the newest migration", () => {
  const whole = read(MIGRATION).replace(/^\s*--.*$/gm, "").replace(/ ON UPDATE CASCADE/g, "").replace(/ON DELETE (SET NULL|CASCADE|RESTRICT)/g, "");
  // The one row change: a dangling templateId is cleared, and it comes before the foreign key
  const CLEAR = 'UPDATE "DesignRequest" SET "templateId" = NULL WHERE "templateId" IS NOT NULL AND "templateId" NOT IN (SELECT "id" FROM "DesignTemplate");';
  assert.equal(whole.split(CLEAR).length, 2, "exactly one clean-up statement");
  assert.ok(whole.indexOf(CLEAR) < whole.indexOf('ADD CONSTRAINT "DesignRequest_templateId_fkey"'));
  assert.ok(whole.indexOf(CLEAR) > whole.indexOf('CREATE TABLE "DesignTemplate"'));
  // The new columns: nullable, or with a default, so existing rows need no change
  const ADDED: Record<string, string[]> = {
    CustomOrderSettings: ['ADD COLUMN "maxPhotoSwapsPerOrder" INTEGER NOT NULL DEFAULT 3'],
    DesignRequest: [
      'ADD COLUMN "depositPercentAtSubmit" INTEGER',
      'ADD COLUMN "freePhotoSwapsAtSubmit" INTEGER',
      'ADD COLUMN "maxPhotoSwapsAtSubmit" INTEGER',
      'ADD COLUMN "extraPhotoSwaps" INTEGER NOT NULL DEFAULT 0',
    ],
  };
  const added = [...whole.matchAll(/ADD COLUMN "\w+" [A-Z ]+?(?: DEFAULT \d+)?(?=[,;])/g)].map((m) => m[0]);
  assert.deepEqual(added.sort(), Object.values(ADDED).flat().sort());
  for (const [table, columns] of Object.entries(ADDED)) {
    const statement = new RegExp(`ALTER TABLE "${table}" ADD COLUMN[^;]+;`).exec(whole);
    assert.ok(statement, table);
    for (const column of columns) assert.ok(statement[0].includes(column), column);
  }
  const schemaText = read("prisma/schema.prisma");
  assert.match(modelBlock(schemaText, "CustomOrderSettings"), /maxPhotoSwapsPerOrder\s+Int\s+@default\(3\)/);
  for (const column of ["depositPercentAtSubmit", "freePhotoSwapsAtSubmit", "maxPhotoSwapsAtSubmit"]) {
    assert.match(modelBlock(schemaText, "DesignRequest"), new RegExp(`${column}\\s+Int\\?`));
  }
  assert.match(modelBlock(schemaText, "DesignRequest"), /extraPhotoSwaps\s+Int\s+@default\(0\)/);
  const sql = whole.replace(CLEAR, "").replace(/ALTER TABLE "(CustomOrderSettings|DesignRequest)" ADD COLUMN[^;]+;/g, "");
  assert.equal(/\b(DROP|TRUNCATE|DELETE FROM|UPDATE|RENAME|INSERT)\b/i.test(sql), false);
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]).sort(), [...MODELS].sort());
  // Existing tables are not altered, except for the one foreign key on DesignRequest
  for (const alter of sql.matchAll(/ALTER TABLE "(\w+)" (\w+ \w+)/g)) {
    assert.ok([...MODELS, "DesignRequest"].includes(alter[1] as (typeof MODELS)[number]), `ALTER TABLE ${alter[1]}`);
    assert.equal(alter[2], "ADD CONSTRAINT");
  }
  assert.equal(/ADD COLUMN|ALTER COLUMN/i.test(sql), false);
  const migrations = fs.readdirSync(path.join(ROOT, "prisma/migrations")).filter((name) => /^\d{4}_/.test(name)).sort();
  // 0010 follows 0009 directly. It was the newest migration when written; 0011 (Vietnamese
  // catalog text, its own table) came after it, so "newest" became "no other migration
  // touches the template tables", which is the rule this test protects.
  const at = migrations.indexOf("0010_design_templates");
  assert.ok(at > 0);
  assert.equal(migrations[at - 1], "0009_variant_dimensions");
  // Earlier migrations were not touched to make room for it, and later ones leave it alone
  for (const other of migrations.filter((name) => name !== "0010_design_templates")) {
    assert.equal(/DesignTemplate/.test(read(`prisma/migrations/${other}/migration.sql`).replace(/^\s*--.*$/gm, "")), false, other);
  }
});

test("every column the template store names exists in schema.prisma with the same nullability", () => {
  const schema = read("prisma/schema.prisma");
  const store = read("src/lib/custom-orders/template-store.ts");
  const interfaces = [...store.matchAll(/^interface (\w+)Cols \{\n([\s\S]*?)\n\}/gm)];
  assert.deepEqual(interfaces.map((m) => m[1]).sort(), [...MODELS].sort());
  for (const [, model, body] of interfaces) {
    const columns = new Map<string, string>();
    for (const raw of modelBlock(schema, model).split("\n")) {
      const [name, type] = raw.trim().split(/\s+/);
      if (name && type && !name.startsWith("/") && !name.startsWith("@")) columns.set(name, type);
    }
    for (const raw of body.split("\n")) {
      const field = /^\s*(\w+): (.+);$/.exec(raw);
      if (!field) continue;
      const prismaType = columns.get(field[1]);
      assert.ok(prismaType, `${model}.${field[1]} is not a column in schema.prisma`);
      if (field[2] !== "unknown") {
        assert.equal(field[2].endsWith("| null"), prismaType.endsWith("?"), `${model}.${field[1]}: nullability differs`);
      }
    }
  }
  assert.match(store, /^import "server-only";/m);
  // Template changes and their activity record commit together
  assert.match(store, /\$transaction\(async/);
  // The workflow store reads the swap columns that migration 0005 already created
  const workflowStore = read("src/lib/custom-orders/workflow-store.ts");
  for (const column of ["freeSwapsUsed", "templateId", "replacedAt", "newPhotoId"]) assert.match(workflowStore, new RegExp(`\\b${column}\\b`));
  assert.match(modelBlock(schema, "DesignRequest"), /freeSwapsUsed\s+Int\s+@default\(0\)/);
  assert.match(modelBlock(schema, "DesignRequestFile"), /replacedAt\s+DateTime\?/);
  assert.match(modelBlock(schema, "CustomOrderSettings"), /freePhotoSwaps\s+Int\s+@default\(1\)/);
});

const TEMPLATE_PANEL = "src/app/adm/admin/(panel)/catalog/templates";
const TEMPLATE_API = "src/app/api/admin/design-templates/[designId]";
const ADMIN_PAGES = [`${TEMPLATE_PANEL}/[designId]/page.tsx`];
const ADMIN_ROUTES = [`${TEMPLATE_API}/layers/route.ts`, `${TEMPLATE_API}/files/[assetId]/route.ts`, `${TEMPLATE_API}/project/route.ts`];

test("every new admin page, action and route checks the admin session before anything else", () => {
  for (const file of ADMIN_PAGES) {
    const code = withoutComments(read(file));
    const body = code.slice(code.search(/export default async function/));
    const guardAt = body.indexOf("await requireAdmin()");
    assert.ok(guardAt > 0, `${file} must call requireAdmin()`);
    const firstOtherAwait = body.search(/await (?!requireAdmin\(\)|params\b|searchParams\b)/);
    assert.ok(firstOtherAwait === -1 || guardAt < firstOtherAwait, `${file} must check access before any work`);
    assert.match(code, /export const dynamic = "force-dynamic"/);
    assert.equal(/style=\{\{|\[#|dangerouslySetInnerHTML/.test(code), false, file);
    // Links are built from the admin base path, never written out
    assert.equal(/["'`]\/adm\/admin/.test(code), false, file);
  }
  for (const file of ADMIN_ROUTES) {
    const code = withoutComments(read(file));
    const handlers = [...code.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)/g)];
    assert.equal(handlers.length, 1, `${file}: one handler`);
    const body = code.slice(handlers[0].index);
    const guardAt = body.indexOf("await assertAdminApi(");
    assert.ok(guardAt > 0, `${file} must call assertAdminApi()`);
    const firstOtherAwait = body.search(/await (?!assertAdminApi\(|params\b)/);
    assert.ok(firstOtherAwait === -1 || guardAt < firstOtherAwait, `${file} must check access before any work`);
    // A signed-out visitor and a wrong id get the same answer
    assert.match(body, /AdminAuthError\) return (NOT_FOUND\(\)|new NextResponse\("Not found", \{ status: 404 \}\))/);
    assert.match(code, /const UUID = /);
    assert.match(code, /export const runtime = "nodejs"/);
  }
  const actions = withoutComments(read(`${TEMPLATE_PANEL}/actions.ts`));
  assert.match(actions, /^"use server";/);
  const exported = [...actions.matchAll(/export async function (\w+)\([^)]*\) \{\n([\s\S]*?)\n\}/g)];
  assert.deepEqual(
    exported.map((m) => m[1]).sort(),
    ["activateTemplateAction", "deactivateTemplateAction", "removeTemplateLayerAction", "saveTemplateAction"]
  );
  for (const [, name, body] of exported) {
    assert.match(body.trimStart(), /^await requireAdmin\(\);/, `${name} must check the admin session first`);
  }
  // Nothing exported from a "use server" file but the actions themselves
  assert.equal(/export (const|function|let|class) /.test(actions), false);
  // The layer upload refuses a form posted from another site and counts the body while reading
  const upload = withoutComments(read(`${TEMPLATE_API}/layers/route.ts`));
  assert.match(upload, /!sameOrigin\(request\)/);
  assert.match(upload, /readFormDataCapped\(request, MAX_UPLOAD_BODY_BYTES\)/);
  // The Custom Orders pages keep their guard with the new code in them
  for (const file of ["src/app/adm/admin/(panel)/custom-orders/page.tsx", "src/app/adm/admin/(panel)/custom-orders/[id]/page.tsx"]) {
    const code = withoutComments(read(file));
    const body = code.slice(code.search(/export default async function/));
    const firstOtherAwait = body.search(/await (?!requireAdmin\(\)|params\b|searchParams\b)/);
    assert.ok(body.indexOf("await requireAdmin()") < firstOtherAwait, file);
  }
  const queue = withoutComments(read("src/app/adm/admin/(panel)/custom-orders/page.tsx"));
  // The tier in the address is one of two fixed values, or nothing
  assert.match(queue, /rawTier === "CUSTOM" \|\| rawTier === "PERSONALIZED" \? rawTier : null/);
  assert.match(queue, /listRequests\(\{ status, tier, page, pageSize: PAGE_SIZE \}\)/);
});

test("template layers and customer photos are private: no public address, no public route", () => {
  // Layers are stored through the private upload service, in a fixed folder
  const runtime = read("src/lib/custom-orders/runtime.ts");
  assert.match(runtime, /const TEMPLATE_LAYER_FOLDER = "design-template-layers";/);
  assert.match(runtime, /storeLayer: \(bytes\) => storeIn\(TEMPLATE_LAYER_FOLDER, bytes\)/);
  // Read only through the admin routes, which send the bytes themselves and never a redirect
  const fileRoute = withoutComments(read(`${TEMPLATE_API}/files/[assetId]/route.ts`));
  assert.match(fileRoute, /privateFileStore\.read\(asset\.objectKey\)/);
  assert.match(fileRoute, /"Cache-Control": "private, no-store"/);
  assert.match(fileRoute, /"X-Content-Type-Options": "nosniff"/);
  assert.equal(/redirect|objectKey\s*[,}]\s*\)/.test(fileRoute.replace("asset.objectKey", "")), false);
  // The layer must belong to that design's template
  assert.match(fileRoute, /template\?\.assets\.find\(\(candidate\) => candidate\.id === assetId\)/);

  // No storage address reaches a page, a client component or the browser
  const leaky = /objectKey/;
  for (const file of [
    `${TEMPLATE_PANEL}/[designId]/page.tsx`,
    "src/app/shop/design/[slug]/page.tsx",
    "src/app/shop/design/[slug]/personalize/page.tsx",
    "src/app/shop/design/[slug]/personalize/received/page.tsx",
    "src/app/r/[token]/page.tsx",
    "src/components/custom/PersonalizeForm.tsx",
    "src/components/custom/PhotoTicketField.tsx",
    "src/components/custom/PhotoSwapForm.tsx",
    "src/components/custom/upload-image.ts",
  ]) {
    assert.equal(leaky.test(withoutComments(read(file))), false, file);
  }
  // There is no route under the public tree that serves a template file or a customer photo
  assert.equal(exists("src/app/api/design-templates"), false);
  assert.equal(exists("src/app/shop/design/[slug]/personalize/files"), false);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, "src/app/r/[token]/files")), ["[proofId]"]);
  // The customer's own route still serves sent previews only (never a photo, never a layer)
  const proofRoute = read("src/app/r/[token]/files/[proofId]/route.ts");
  assert.match(proofRoute, /customerProofSource|customerProofFile/);
  assert.equal(/designTemplate|templateStore|adminFile/.test(proofRoute), false);
  // Nothing in the public offer carries the project or the layers
  const templates = read("src/lib/custom-orders/templates.ts");
  const offer = /export interface TemplateOffer \{([\s\S]*?)\n\}/.exec(templates);
  assert.ok(offer);
  assert.equal(/scene|asset|notes/i.test(offer[1]), false);
});

test("the server decides the buttons, and refuses Buy Now and add-to-cart for a template design", () => {
  const page = withoutComments(read("src/app/shop/design/[slug]/page.tsx"));
  assert.equal(/^"use client"/.test(page), false);
  assert.match(page, /const standing = await storefrontTemplateStanding\(design\.slug\);/);
  assert.match(page, /hasActiveTemplate: standing\.state !== "none",\n\s*sellable: standing\.state === "offer",/);
  // Personalize comes first; Buy Now's panel is reached only when the server said so
  const personalizeAt = page.indexOf("buttons.personalize && offer ?");
  const buyAt = page.indexOf("buttons.buyNow && buyable ?");
  assert.ok(personalizeAt > 0 && buyAt > personalizeAt);
  assert.equal(page.slice(personalizeAt, buyAt).includes("DesignPurchasePanel"), false);
  // A template that is on but cannot be sold: the made-to-order block with one request
  // button (18 Dec 2026; it used to say "being updated"), reached BEFORE Buy Now, so the
  // page never falls back to selling the design as it is (PT-M1)
  const updatingAt = page.indexOf('standing.state !== "none" ?');
  assert.ok(updatingAt > personalizeAt && updatingAt < buyAt);
  // Since the Vietnamese version (phase L2) the page takes these sentences from the
  // dictionaries; the English dictionary is held to customer-text.ts word for word below.
  const madeToOrder = page.slice(updatingAt, page.indexOf("buttons.buyNow && buyable && !paymentsOpen ?"));
  assert.match(madeToOrder, /<Link href=\{customRequestHref\} className=\{PRIMARY_LINK\}>\s+\{d\.requestThisDesign\}/);
  assert.equal(/DesignPurchasePanel|personalizePath|addToCart/.test(madeToOrder), false, "nothing in it sells the design as it is");
  assert.equal("beingUpdated" in en.design, false);
  assert.equal("DESIGN_BEING_UPDATED" in customerText, false);
  assert.match(page, /href=\{personalizePath\(design\.slug\)\}/);
  // "Custom design" opens the custom form with this design as its reference
  assert.match(page, /const customRequestHref = `\/custom\/request\?design=\$\{encodeURIComponent\(design\.slug\)\}`;/);
  assert.match(read("src/app/custom/request/page.tsx"), /params\.ref \?\? params\.design/);
  assert.match(page, /\{d\.personalizeButton\}/);
  assert.match(page, /\{d\.customDesignButton\}/);
  assert.equal(en.design.personalizeButton, customerText.PERSONALIZE_BUTTON);
  assert.equal(en.design.customDesignButton, customerText.CUSTOM_DESIGN_BUTTON);

  const cart = withoutComments(read("src/app/actions/cart.ts"));
  const buyNow = cart.slice(cart.indexOf("export async function addCatalogItemToCartAction"), cart.indexOf("export async function addToCartAction"));
  const refusalAt = buyNow.indexOf("buyNowRefusedForTemplate(await designIsOfferedPersonalized(design.id))");
  assert.ok(refusalAt > 0, "Buy Now must be refused for a template design");
  // `say` gives the same refusal in the language of the page the customer is on (L2)
  assert.match(buyNow.slice(refusalAt, refusalAt + 200), /return \{ success: false, error: say\(BUY_NOW_REFUSED_FOR_TEMPLATE\) \}/);
  assert.equal(cartErrorText(customerText.BUY_NOW_REFUSED_FOR_TEMPLATE, "en"), customerText.BUY_NOW_REFUSED_FOR_TEMPLATE);
  assert.equal(cartErrorText(customerText.BUY_NOW_REFUSED_FOR_TEMPLATE, "vi"), vi.cartErrors.templateRefused);
  // Refused before the price is worked out and before anything is written
  assert.ok(refusalAt < buyNow.indexOf("calculateItemQuote("));
  assert.ok(refusalAt < buyNow.indexOf("prisma.$transaction"));
  const addToCart = cart.slice(cart.indexOf("export async function addToCartAction"));
  const second = addToCart.indexOf("buyNowRefusedForTemplate(await designIsOfferedPersonalized(effectiveCreatorDesignId))");
  assert.ok(second > 0 && second < addToCart.indexOf("prisma.$transaction"));

  // The storefront never throws. Only a database without migration 0010 keeps Buy Now; any
  // other failed read fails closed: "being updated" on the page, refused in cart and checkout
  const offer = withoutComments(read("src/lib/custom-orders/template-offer.ts"));
  assert.equal([...offer.matchAll(/\} catch \(error: unknown\) \{/g)].length, 3);
  assert.match(offer, /return missing \? \{ state: "none" \} : \{ state: "updating" \};/);
  assert.match(offer, /return !missing;/);
  assert.match(offer, /code === "P2021" \|\| code === "P2022"/);
  // It does not pull the upload and email code into the design page or the cart
  assert.equal(/from "\.\/runtime"|emails|UploadService/.test(offer), false);
});

test("the Personalized form, its action and the private link do their checking on the server", () => {
  const action = withoutComments(read("src/app/shop/design/[slug]/personalize/actions.ts"));
  assert.match(action, /^"use server";/);
  // The same limiter bucket, honeypot and per-address rule as the custom form
  assert.match(action, /bucket: "custom-request-try-ip"/);
  assert.match(action, /honeypotTripped\(formData\)/);
  assert.match(action, /if \(!clientHash && process\.env\.NODE_ENV === "production"\) return refuse\(text\.FORM_REFUSED_FOR_NOW\)/);
  // (Batch B + Wave 4a W4A-C2: live PaymentSettings switch + form language.)
  assert.match(
    action,
    /submitPersonalizedRequest\(\s*submitPersonalizedDeps\(await customOrderPaymentsOpen\(\)\),\s*raw,\s*\{ clientHash, locale, siteLocale, consent \}\s*\)/
  );
  // The number and the link travel in a sealed cookie, never in an address; nothing typed is logged
  assert.match(action, /sealReceipt\(/);
  assert.match(action, /httpOnly: true/);
  assert.equal(/redirect\([^)]*(token|requestNumber)/.test(action), false);
  assert.equal(/console\.(log|info|error)\([^)]*(formData|raw|email|customerName|token)/.test(action), false);

  // The use case never reads a price, a total, a deposit or a template id from the form
  const form = read("src/lib/custom-orders/personalize-form.ts");
  assert.match(form, /z\.strictObject\(/);
  // (Batch B: the same object, now built once per language so a refusal can be said in
  // Vietnamese; the fields are unchanged.)
  const fields = [.../return z\.strictObject\(\{([\s\S]*?)\n  \}\);/.exec(form)![1].matchAll(/^    (\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(fields.sort(), [
    "consentPhoto",
    "consentRights",
    "consentTerms",
    "customerName",
    "designSlug",
    "email",
    "notes",
    "phone",
    "photoTickets",
    "sizeChoice",
    "uploadSession",
    "verseId",
  ]);
  const submit = withoutComments(read("src/lib/custom-orders/submit-personalized.ts"));
  assert.match(submit, /tier: "PERSONALIZED"/);
  assert.match(submit, /amountMinor: size\.priceMinor/);
  assert.equal(/input\.(price|total|deposit)/i.test(submit), false);

  // The page: not found unless the offer exists; a session only for this showing
  const page = withoutComments(read("src/app/shop/design/[slug]/personalize/page.tsx"));
  assert.match(page, /if \(!offer\) notFound\(\);/);
  assert.match(page, /export const dynamic = "force-dynamic"/);
  assert.match(page, /uploadSession=\{issueUploadSession\("personalize"\)\}/);
  const received = read("src/app/shop/design/[slug]/personalize/received/page.tsx");
  assert.match(received, /robots: \{ index: false, follow: false \}/);
  assert.match(received, /referrer: "no-referrer"/);

  // The swap action re-validates the token like every other action on the link: the shape,
  // then the limiter, and only then the database; and it logs nothing
  const swap = withoutComments(read("src/app/r/[token]/swap-actions.ts"));
  assert.match(swap, /^"use server";/);
  assert.equal(swap.includes("@/utils/admin/auth"), false);
  assert.equal(/console\./.test(swap), false, "customer actions log nothing");
  assert.deepEqual([...swap.matchAll(/export (?:async )?(?:function|const) (\w+)/g)].map((m) => m[1]), ["swapPhotoAction"]);
  const shapeAt = swap.indexOf("if (!isWellFormedLinkToken(token)) notFound();");
  const limiterAt = swap.indexOf('bucket: "custom-request-link-action-ip"');
  const lookupAt = swap.indexOf("await resolveCustomerRequest(deps, token)");
  const useAt = swap.indexOf('requestPhotoSwap(deps, token, formData.get("uploadSession"), tickets)');
  assert.ok(shapeAt > 0 && shapeAt < limiterAt && limiterAt < lookupAt && lookupAt < useAt);
  assert.match(swap, /const detail = await resolveCustomerRequest\(deps, token\);\n\s*if \(!detail\) notFound\(\);/);
  // Nothing about money, status or the swap count is read from the form
  // (Batch B: "lang" is the language the page was being read in; it is "en" or "vi" or ignored.)
  assert.deepEqual([...swap.matchAll(/formData\s*\.get(?:All)?\("(\w+)"\)/g)].map((m) => m[1]).sort(), ["lang", "photoTicket", "token", "uploadSession"]);
  assert.match(swap, /redirect\(privatePageAddress\(token, \{ \[kind\]: code, lang \}\)\)/);
  // The use case repeats the link, the preview and the swap count inside the write
  const workflow = read("src/lib/custom-orders/workflow.ts");
  const useCase = workflow.slice(workflow.indexOf("export async function requestPhotoSwap"), workflow.indexOf("export async function customerProofSource"));
  for (const part of ["expectTokenHash: detail.linkTokenHash", "expectLatestSentProof:", "expectFreeSwapsUsed: detail.freeSwapsUsed", "photoSwapIsFree(", "depositsActive(", "canTransition("]) {
    assert.ok(useCase.includes(part), part);
  }
  const store = read("src/lib/custom-orders/workflow-store.ts");
  assert.match(store, /\.\.\.\(move\.photoSwap \? \{ freeSwapsUsed: move\.photoSwap\.expectFreeSwapsUsed \} : \{\}\)/);
  // The private page issues an upload session only when a swap can really be sent
  const linkPage = withoutComments(read("src/app/r/[token]/page.tsx"));
  // and only as a session bound to this request and this link (PT-M4); never a form's session
  assert.match(linkPage, /model\.photoSwap\?\.canSend \? issueSwapUploadSession\(detail\.id, detail\.linkTokenHash\) : ""/);
  assert.equal(/\bissueUploadSession\b/.test(linkPage), false);
  assert.ok(useCase.includes("openSwapUploadSession(rawSession, deps.ticketKey, now, detail.id, detail.linkTokenHash)"));
  assert.ok(useCase.includes("expectNotHeld: true"));
  // Wave 4a: deposit checkout is built and gated by PaymentSettings (`onlinePaymentsOpen()`).
  assert.match(read("src/lib/custom-orders/settings.ts"), /export const DEPOSIT_PAYMENT_BUILT = true;/);
});

test("every new customer sentence lives in customer-text.ts", () => {
  // The words a customer reads about price, deposit, photos and swaps are never written in a
  // page or a component: they are imported from the one module the founder can read.
  const NEW_FILES = [
    "src/app/shop/design/[slug]/personalize/page.tsx",
    "src/app/shop/design/[slug]/personalize/received/page.tsx",
    "src/app/shop/design/[slug]/personalize/actions.ts",
    "src/components/custom/PersonalizeForm.tsx",
    "src/components/custom/PhotoSwapForm.tsx",
    "src/components/custom/PhotoTicketField.tsx",
    "src/lib/custom-orders/submit-personalized.ts",
    "src/lib/custom-orders/template-offer.ts",
  ];
  const PROMISE_WORDS = /\b(deposit|refund|charged?|fixed price|no payment|free|swap|approve|preview)\b/i;
  for (const file of NEW_FILES) {
    const code = withoutComments(read(file))
      // imports, identifiers and property names are not sentences
      .replace(/^import[\s\S]*?;$/gm, "");
    for (const literal of code.matchAll(/"([^"\n]{12,})"|`([^`\n]{12,})`|>\s*([A-Z][^<>{}\n]{12,})\s*</g)) {
      const text = literal[1] ?? literal[2] ?? literal[3];
      if (/^[\w./\-[\]: ]+$/.test(text) && !/\s\w+\s\w+\s/.test(text)) continue; // a class list, a path or a key
      assert.equal(PROMISE_WORDS.test(text) && /\s/.test(text.trim()) && !/^[a-z0-9 :\-/[\]().%!]+$/.test(text), false, `${file}: "${text}" belongs in customer-text.ts`);
    }
  }
  // The pages take their wording from customer-text.ts
  const sources: Record<string, string[]> = {
    "src/app/shop/design/[slug]/personalize/page.tsx": [
      "PERSONALIZE_INTRO",
      "PERSONALIZE_NO_TEXT_NOTE",
      "PERSONALIZE_PHOTO_HELP",
      "PERSONALIZE_CONSENT_RIGHTS",
      "PERSONALIZE_CONSENT_PHOTO",
      "personalizedFormPaymentSentences",
      "personalizedTermsText",
    ],
    "src/app/shop/design/[slug]/personalize/received/page.tsx": ["PERSONALIZED_RECEIVED_INTRO", "PERSONALIZED_RECEIVED_EMAILED", "PERSONALIZED_RECEIVED_SAVE_LINK", "HELD_REQUEST_NOTE"],
    "src/app/r/[token]/page.tsx": [
      "PERSONALIZED_PRICE_HEADING",
      "PERSONALIZED_ACCEPT_BUTTON",
      "PERSONALIZED_APPROVE_NOTE",
      "personalizedDepositSentences",
      "photoSwapRuleSentence",
      "photoSwapsLeftSentence",
      "PHOTO_SWAP_NOT_CHARGED_NOW",
      "PAYMENT_PENDING_MESSAGE",
    ],
    "src/app/actions/cart.ts": ["BUY_NOW_REFUSED_FOR_TEMPLATE"],
  };
  const text = customerText as Record<string, unknown>;
  for (const [file, names] of Object.entries(sources)) {
    const code = read(file);
    // Batch B: the customer's pages take the sentences through customer-words.ts, which
    // hands back customer-text.ts for English and its Vietnamese twin under the same names.
    // The cart action is as it was. One exact module per file, as before Batch B.
    assert.match(
      code,
      file === "src/app/actions/cart.ts"
        ? /from "@\/lib\/custom-orders\/customer-text"/
        : /from "@\/lib\/custom-orders\/customer-words"/,
      file
    );
    if (file !== "src/app/actions/cart.ts") assert.equal(/custom-orders\/customer-text"/.test(code), false, file);
    for (const name of names) {
      assert.ok(name in text, `${name} must be exported from customer-text.ts`);
      assert.ok(new RegExp(`\\b${name}\\b`).test(code), `${file} must use ${name}`);
    }
  }
  // The design page reads the same four sentences through the dictionaries (it has a
  // Vietnamese version since phase L2). The English dictionary must say exactly what
  // customer-text.ts says, so there is still one English wording of each promise.
  const designPage = read("src/app/shop/design/[slug]/page.tsx");
  for (const [key, name] of [
    ["personalizeButton", "PERSONALIZE_BUTTON"],
    ["customDesignButton", "CUSTOM_DESIGN_BUTTON"],
    ["personalizeButtonsNote", "PERSONALIZE_BUTTONS_NOTE"],
    ["personalizePriceNote", "PERSONALIZE_PRICE_NOTE"],
  ] as const) {
    assert.equal(en.design[key], text[name], `en.design.${key} must equal ${name}`);
    assert.ok(designPage.includes(`{d.${key}}`), `the design page must use d.${key}`);
    assert.ok(vi.design[key].trim().length > 0 && vi.design[key] !== en.design[key], key);
  }
  // The emails take theirs from there too, and the swap result codes are fixed sentences
  assert.equal(CUSTOMER_EMAIL_TEXT.PERSONALIZED_RECEIVED, customerText.PERSONALIZED_EMAIL_TEXT.PERSONALIZED_RECEIVED);
  assert.equal(CUSTOMER_EMAIL_TEXT.PHOTO_SWAP_RECEIVED, customerText.PERSONALIZED_EMAIL_TEXT.PHOTO_SWAP_RECEIVED);
  assert.ok(FOUNDER_EMAIL_TEXT.PHOTO_SWAP_REQUESTED);
  assert.deepEqual(Object.keys(customerText.PERSONALIZED_DONE_TEXT).sort(), ["photo-swapped", "price-accepted"]);
  assert.deepEqual(Object.keys(customerText.PERSONALIZED_PROBLEM_TEXT).sort(), ["photo-expired", "photo-needed", "swap-limit"]);
  assert.equal(CUSTOMER_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER, customerText.PERSONALIZED_EMAIL_TEXT.PERSONALIZED_UNPAID_REMINDER);
  // No sentence promises a refund feature, a payment step or editable text that does not exist
  const all = Object.entries(text)
    .filter(([name]) => /^(PERSONALIZ|PHOTO_SWAP|BUY_NOW)/.test(name))
    .map(([, value]) => (typeof value === "string" ? value : JSON.stringify(value)))
    .join(" ");
  assert.equal(/pay now|card|checkout/i.test(all), false);
  assert.match(customerText.personalizedDepositSentences(10, "$9.90").join(" "), /refunded/);
  assert.match(customerText.PERSONALIZE_NO_TEXT_NOTE, /fixed and cannot be edited/);
  // customer-text.ts stays pure: no database, no framework
  const source = read("src/lib/custom-orders/customer-text.ts");
  assert.equal(/from "(next|react|@\/lib\/prisma|server-only)/.test(source), false);
});
