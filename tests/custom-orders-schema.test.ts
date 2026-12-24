/**
 * Custom orders: the hand-written migration against schema.prisma, the columns the database
 * store relies on, and source checks on the public form, its action and the upload route.
 * (The generated Prisma client is not available to these tests, so the store's hand-typed
 * view of the database is pinned here instead.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CUSTOM_ORDER_SETTINGS } from "@/lib/custom-orders/settings";
import { DESIGN_REQUEST_STATUSES } from "@/lib/custom-orders/status";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
const withoutComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const MODELS = [
  "DesignRequest",
  "DesignRequestFile",
  "DesignRequestUpload",
  "DesignRequestReference",
  "DesignRequestQuote",
  "DesignRequestPayment",
  "DesignRequestChange",
  "DesignProof",
  "DesignRequestEvent",
  "CustomOrderSettings",
] as const;
const SCALARS = new Set(["String", "Int", "BigInt", "Boolean", "DateTime", "Json", "DesignRequestStatus"]);

interface Field {
  name: string;
  type: string;
  optional: boolean;
  rest: string;
}

function schemaFields(schema: string, model: string): Field[] {
  const block = new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
  assert.ok(block, `schema.prisma must define model ${model}`);
  const fields: Field[] = [];
  for (const raw of block[1].split("\n")) {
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

/** Columns added to these tables later, by migration 0010 (checked in personalized-templates-schema.test.ts). */
const ADDED_BY_0010: Record<string, readonly string[]> = {
  DesignRequest: ["depositPercentAtSubmit", "freePhotoSwapsAtSubmit", "maxPhotoSwapsAtSubmit", "extraPhotoSwaps"],
  CustomOrderSettings: ["maxPhotoSwapsPerOrder"],
};

const SQL_TYPE: Record<string, RegExp> = {
  String: /^TEXT\b/,
  Int: /^INTEGER\b/,
  BigInt: /^BIGINT\b/,
  Boolean: /^BOOLEAN\b/,
  DateTime: /^TIMESTAMP\(3\)/,
  Json: /^JSONB\b/,
  DesignRequestStatus: /^"DesignRequestStatus"/,
};

test("migration 0005 creates exactly the columns schema.prisma describes, with the same types", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read("prisma/migrations/0005_custom_orders/migration.sql");

  for (const model of MODELS) {
    const fields = schemaFields(schema, model).filter((field) => !(ADDED_BY_0010[model] ?? []).includes(field.name));
    const columns = migrationColumns(migration, model);
    assert.deepEqual(Object.keys(columns).sort(), fields.map((f) => f.name).sort(), `${model}: columns`);
    for (const field of fields) {
      const sql = columns[field.name];
      assert.match(sql, SQL_TYPE[field.type], `${model}.${field.name}: type`);
      assert.equal(/NOT NULL/.test(sql), !field.optional, `${model}.${field.name}: nullability`);
      // A column the database must fill in has a database default (updatedAt is set by Prisma)
      const hasSchemaDefault = /@default\((now\(\)|-?\d+|true|false|"[^"]*"|[A-Z_]+)\)/.test(field.rest);
      assert.equal(/ DEFAULT /.test(sql), hasSchemaDefault, `${model}.${field.name}: default`);
    }
    assert.match(migration, new RegExp(`CONSTRAINT "${model}_pkey" PRIMARY KEY \\("id"\\)`), `${model}: primary key`);
    // Every @unique and @@index in the schema has its index in the migration
    for (const field of fields) {
      if (/@unique\b/.test(field.rest)) {
        assert.match(migration, new RegExp(`CREATE UNIQUE INDEX "${model}_${field.name}_key" ON "${model}"\\("${field.name}"\\)`));
      }
    }
    const block = new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`).exec(schema)![1];
    for (const match of block.matchAll(/@@(index|unique)\(\[([^\]]+)\]\)/g)) {
      const names = match[2].split(",").map((part) => part.trim());
      const suffix = match[1] === "unique" ? "key" : "idx";
      const kind = match[1] === "unique" ? "CREATE UNIQUE INDEX" : "CREATE INDEX";
      assert.ok(
        migration.includes(`${kind} "${model}_${names.join("_")}_${suffix}" ON "${model}"(${names.map((n) => `"${n}"`).join(", ")})`),
        `${model}: index on ${names.join(", ")}`
      );
    }
  }
});

test("migration 0005 is additive, and its status list is the one the code uses", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read("prisma/migrations/0005_custom_orders/migration.sql");
  // Comments aside, and "ON UPDATE CASCADE" is part of a foreign key, not a statement
  const sql = migration.replace(/^\s*--.*$/gm, "").replace(/ ON UPDATE CASCADE/g, "");

  assert.equal(/\b(DROP|TRUNCATE|DELETE FROM|UPDATE|RENAME)\b/i.test(sql), false);
  // Existing tables are not altered: every ALTER adds a foreign key to one of the new tables
  for (const alter of sql.matchAll(/ALTER TABLE "(\w+)" (\w+ \w+)/g)) {
    assert.ok((MODELS as readonly string[]).includes(alter[1]), `ALTER TABLE ${alter[1]}`);
    assert.equal(alter[2], "ADD CONSTRAINT");
  }
  assert.deepEqual(
    [...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((m) => m[1]).sort(),
    [...MODELS].sort()
  );

  const sqlEnum = /CREATE TYPE "DesignRequestStatus" AS ENUM \(([^)]+)\)/.exec(sql);
  assert.ok(sqlEnum);
  assert.deepEqual(sqlEnum[1].split(",").map((v) => v.trim().replace(/'/g, "")), [...DESIGN_REQUEST_STATUSES]);
  const schemaEnum = /enum DesignRequestStatus \{([\s\S]*?)\}/.exec(schema);
  assert.ok(schemaEnum);
  assert.deepEqual(
    schemaEnum[1].split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//")),
    [...DESIGN_REQUEST_STATUSES]
  );

  // A payment record outlives everything: deleting a request with payments is refused
  assert.match(sql, /"DesignRequestPayment_requestId_fkey" FOREIGN KEY \("requestId"\) REFERENCES "DesignRequest"\("id"\) ON DELETE RESTRICT/);
  for (const child of ["DesignRequestFile", "DesignRequestReference", "DesignRequestQuote", "DesignRequestChange", "DesignProof"]) {
    assert.match(sql, new RegExp(`"${child}_requestId_fkey" FOREIGN KEY \\("requestId"\\) REFERENCES "DesignRequest"\\("id"\\) ON DELETE CASCADE`));
  }
  assert.match(sql, /"DesignRequestEvent_requestId_fkey"[^;]+ON DELETE SET NULL/);
  // One payment per Stripe session, one request per order, one request per link
  for (const unique of ["DesignRequest_requestNumber_key", "DesignRequest_linkTokenHash_key", "DesignRequest_orderId_key", "DesignRequestUpload_objectKey_key", "DesignRequestFile_objectKey_key"]) {
    assert.match(sql, new RegExp(`CREATE UNIQUE INDEX "${unique}"`), unique);
  }
});

test("settings: the database defaults, the seed and the code agree with the founder's answers", () => {
  const schema = read("prisma/schema.prisma");
  const migration = read("prisma/migrations/0005_custom_orders/migration.sql");
  const columns = migrationColumns(migration, "CustomOrderSettings");
  const fields = schemaFields(schema, "CustomOrderSettings");
  const later = read("prisma/migrations/0010_design_templates/migration.sql");
  for (const [name, value] of Object.entries(DEFAULT_CUSTOM_ORDER_SETTINGS)) {
    if (ADDED_BY_0010.CustomOrderSettings.includes(name)) {
      // Added by migration 0010, with the same default the code uses
      assert.ok(later.includes(`ALTER TABLE "CustomOrderSettings" ADD COLUMN "${name}" INTEGER NOT NULL DEFAULT ${value};`), `migration default for ${name}`);
    } else {
      assert.match(columns[name], new RegExp(` DEFAULT ${value}$`), `migration default for ${name}`);
    }
    const field = fields.find((f) => f.name === name);
    assert.ok(field, name);
    assert.ok(field.rest.includes(`@default(${value})`), `schema default for ${name}`);
  }
  const seed = read("scripts/seed-keepsakes.ts");
  assert.match(seed, /seedCustomOrderSettings/);
  // The seed creates the single row and leaves every value to the database defaults above;
  // run again, it changes nothing the founder has set.
  assert.match(seed, /settings\.upsert\(\{ where: \{ id: 1 \}, update: \{\}, create: \{ id: 1 \} \}\)/);
  assert.match(seed, /CUSTOM_KEEPSAKE_PRODUCT_SLUG/);
});

test("the database store names only tables and columns that exist", () => {
  const schema = read("prisma/schema.prisma");
  const store = read("src/lib/custom-orders/request-store.ts");
  assert.match(store, /^import "server-only";/m);
  for (const delegate of ["customOrderSettings", "catalogVariant", "design", "designRequest", "designRequestUpload"]) {
    const model = delegate[0].toUpperCase() + delegate.slice(1);
    assert.match(schema, new RegExp(`^model ${model} \\{`, "m"), model);
    assert.ok(store.includes(`${delegate}:`) || store.includes(`.${delegate}.`), delegate);
  }
  const all = (model: string) => {
    const block = new RegExp(`model ${model} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(block, model);
    return new Set(block[1].split("\n").map((l) => l.trim().split(/\s+/)[0]).filter(Boolean));
  };
  const request = all("DesignRequest");
  for (const column of ["requestNumber", "tier", "status", "customerName", "email", "phone", "division", "occasion", "catalogVariantId", "customWidthMm", "customHeightMm", "sides", "names", "eventDate", "verseId", "verseText", "language", "notes", "consentRightsAt", "consentPhotoAt", "consentTermsAt", "createdAt", "linkTokenHash", "files", "references", "events"]) {
    assert.ok(request.has(column), `DesignRequest.${column}`);
    assert.ok(store.includes(column), `the store writes ${column}`);
  }
  for (const column of ["id", "sessionId", "objectKey", "purpose", "sizeBytes", "createdAt", "claimedAt", "deletedAt"]) {
    assert.ok(all("DesignRequestUpload").has(column), `DesignRequestUpload.${column}`);
  }
  for (const column of ["purpose", "objectKey", "mimeType", "sha256", "width", "height", "sizeBytes"]) {
    assert.ok(all("DesignRequestFile").has(column), `DesignRequestFile.${column}`);
  }
  for (const column of Object.keys(DEFAULT_CUSTOM_ORDER_SETTINGS)) {
    assert.ok(all("CustomOrderSettings").has(column), `CustomOrderSettings.${column}`);
    assert.ok(store.includes(`${column}: true`), `the store reads ${column}`);
  }
  // A duplicate number or link is reported as such, not thrown at the customer
  assert.match(store, /P2002/);
  assert.match(store, /"file-reused"/);
  // The request and the claim of its uploads are one database step
  assert.match(store, /\$transaction\(/);
});

test("the pure rule modules stay pure: no database, storage, network or framework imports", () => {
  for (const name of ["status", "deposit", "quote", "size", "token", "retention", "settings", "verses", "upload-rules", "upload-ticket", "request-form", "form-state", "ports", "submit-request", "upload-file"]) {
    const source = read(`src/lib/custom-orders/${name}.ts`);
    for (const banned of ["@/lib/prisma", "@prisma/client", "@vercel/blob", "next/", "server-only", "stripe", "@/lib/services", "process.env", "fetch("]) {
      assert.equal(source.includes(banned), false, `${name}.ts must not use ${banned}`);
    }
  }
});

test("nothing in this part touches payments, checkout, pricing or the ledger", () => {
  const files = [
    ...fs.readdirSync(path.join(process.cwd(), "src/lib/custom-orders")).map((f) => `src/lib/custom-orders/${f}`),
    "src/app/custom/request/actions.ts",
    "src/app/custom/request/page.tsx",
    "src/app/custom/request/received/page.tsx",
    "src/app/api/custom-requests/uploads/route.ts",
    "src/components/custom/CustomRequestForm.tsx",
  ];
  for (const file of files) {
    const source = withoutComments(read(file));
    assert.equal(/from\s+"[^"]*(stripe|checkout|ledger|pricing|PaymentService|OrderService)[^"]*"/i.test(source), false, file);
  }
});

test("the form action decides everything on the server and logs nothing the customer typed", () => {
  const action = read("src/app/custom/request/actions.ts");
  const code = withoutComments(action);
  assert.match(action, /^"use server";/);
  // Public: it must not look like an admin action to the sign-in wiring test
  assert.equal(code.includes("@/utils/admin/auth"), false);
  assert.match(code, /submitCustomRequest\(submitRequestDeps\(\), /);
  assert.match(code, /honeypotTripped\(formData\)/);
  assert.match(code, /enforceDistributedRateLimit\(/);
  assert.ok(code.indexOf("honeypotTripped(") < code.indexOf("submitCustomRequest("), "the honeypot is checked before anything is stored");
  assert.ok(code.indexOf("enforceDistributedRateLimit(") < code.indexOf("submitCustomRequest("), "the rate limit is checked before anything is stored");
  // The receipt cookie cannot be read by scripts and goes only to the confirmation page
  assert.match(code, /httpOnly: true/);
  assert.match(code, /sameSite: "lax"/);
  // Batch B: one cookie, whose path is exactly the confirmation page of the address the
  // form was sent from (English or /vi) and nothing wider.
  assert.match(code, /const received = receivedAddress\(RECEIVED_PATH, siteLocale\);/);
  assert.match(code, /cookieStore\.set\(RECEIPT_COOKIE, sealed, \{[^}]*\bpath: received,/);
  assert.equal(code.split("cookieStore.set(").length, 2, "one cookie");
  assert.equal(/path: "\/"/.test(code), false, "never the whole site");
  // Money, status and tier are never read from the form
  assert.equal(/formData\.get\("(status|tier|price|total|totalMinor|deposit|depositPercent)"\)/.test(code), false);

  const logged = [
    "src/app/custom/request/actions.ts",
    "src/app/api/custom-requests/uploads/route.ts",
    "src/lib/custom-orders/runtime.ts",
    "src/lib/custom-orders/request-store.ts",
    "src/lib/custom-orders/submit-request.ts",
    "src/lib/custom-orders/upload-file.ts",
  ];
  for (const file of logged) {
    const source = withoutComments(read(file));
    for (const call of source.matchAll(/console\.\w+\(([\s\S]*?)\);/g)) {
      assert.equal(
        /\b(email|customerName|phone|notes|names|verseText|token|formData|raw|input|objectKey|error\.message|error\)|String\(error)/.test(call[1]),
        false,
        `${file} logs something it should not: ${call[1].slice(0, 80)}`
      );
    }
  }
});

test("the upload route: one image per request, checked by its bytes, never by its name", () => {
  const route = read("src/app/api/custom-requests/uploads/route.ts");
  const code = withoutComments(route);
  assert.ok(route.split("\n").length < 300);
  assert.match(code, /export const runtime = "nodejs"/);
  assert.match(code, /export async function POST\(/);
  assert.equal(/export async function (GET|PUT|DELETE|PATCH)\(/.test(code), false);
  assert.equal(/\.name\b/.test(code.replace(/error\.name/g, "")), false, "the file name is never read");
  assert.equal(/\.type\b/.test(code), false, "the type the browser claims is never read");
  assert.match(code, /enforceDistributedRateLimit\(/);
  assert.match(code, /MAX_UPLOAD_FILE_BYTES/);
  assert.match(code, /413/);
  assert.match(code, /uploadRequestFile\(uploadFileDeps\(\), /);
  assert.ok(code.indexOf("enforceDistributedRateLimit(") < code.indexOf("uploadRequestFile("), "limited before the file is read into the use case");

  // Storage: private only, and the address is never given to the browser
  const runtime = withoutComments(read("src/lib/custom-orders/runtime.ts"));
  assert.match(runtime, /UploadService\.uploadImage\(/);
  assert.equal(/access:\s*"public"/.test(runtime), false);
  const upload = withoutComments(read("src/lib/services/UploadService.ts"));
  assert.match(upload, /access:\s*"private"/);
  assert.equal(/access:\s*"public"/.test(upload), false);
  assert.equal(/objectKey|url/i.test(code.slice(code.indexOf("uploadRequestFile("))), false, "the route answers with a ticket, not an address");
});

test("the public pages: the form replaces the email link, states the real limits, and keeps the house rules", () => {
  const custom = read("src/app/custom/page.tsx");
  assert.equal(/mailto|orderMailto/.test(custom), false);
  assert.match(custom, /\/custom\/request/);
  const page = read("src/app/custom/request/page.tsx");
  assert.match(page, /searchParams/);
  assert.match(page, /findPublicDesignsBySlugs|listReferenceDesigns/);
  const received = read("src/app/custom/request/received/page.tsx");
  assert.match(received, /index: false/);
  assert.match(received, /openReceipt\(/);

  const form = read("src/components/custom/CustomRequestForm.tsx");
  assert.match(form, /^"use client";/);
  assert.match(form, /useActionState/);
  assert.match(form, /MAX_UPLOAD_FILE_LABEL/);
  // The deposit rule is shown only when deposits are ACTIVE (switched on and PaymentSettings open)
  assert.match(page, /const active = depositsActive\(settings, await customOrderPaymentsOpen\(\)\);/);
  // Batch B: the same function, taken from the page's language (customer-words.ts).
  assert.match(page, /depositSentences=\{text\.formPaymentSentences\(active, settings\.depositPercent\)\}/);
  assert.match(page, /const text = customerText\(locale\);/);
  assert.equal(/settings\.depositsEnabled/.test(page), false, "the switch alone never decides what the customer reads");
  assert.equal(/charged|Nothing is|counts toward|refund/i.test(form), false, "payment sentences come from customer-text.ts");
  assert.match(form, /depositSentences\.map\(/);
  assert.match(form, /HONEYPOT_FIELD/);
  for (const name of ["division", "occasion", "sizeChoice", "otherWidth", "otherHeight", "otherUnit", "sides", "names", "eventDate", "verseChoice", "verseText", "language", "notes", "customerName", "email", "phone", "uploadSession", "consentRights", "consentPhoto", "consentTerms"]) {
    assert.ok(form.includes(`name="${name}"`), `the form has a field named ${name}`);
  }
  // Images go one at a time to the upload route; the form itself carries no file
  assert.match(form, /UPLOAD_ENDPOINT/);
  assert.equal(/encType|multipart/.test(form), false);
  assert.equal(/name="(photo|reference|file)s?"[^>]*type="file"|type="file"[^>]*name=/.test(form), false, "file inputs are not submitted with the form");
  // House rules for pages (see tests/frontend-accessibility)
  for (const source of [form, page, received]) {
    assert.equal(/style=\{\{/.test(source), false);
    assert.equal(/\[#[0-9a-fA-F]{3,8}\]/.test(source), false);
    assert.equal(/dangerouslySetInnerHTML/.test(source), false);
  }
});
