/**
 * Stores the reviewed Vietnamese names and descriptions for the catalog rows that came with
 * the shop: the three collections, their reference categories, the seeded products and the
 * two seeded designs (src/lib/catalog/vietnameseReference.ts). Run by the founder, on the
 * founder's own computer, AFTER migration 0011 is applied.
 *
 *   node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/fill-vietnamese-text.ts
 *   node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/fill-vietnamese-text.ts --apply
 *
 * Without --apply it writes nothing: it lists what it would store. With --apply it stores
 * exactly that list.
 *
 * Safe to run again. It fills a field that is still empty, and only for a row whose English
 * text still reads exactly as the reviewed list has it. It also brings a stored text up to
 * date when that text still reads exactly as an earlier reviewed wording the list has since
 * replaced (18 Dec 2026: "quý khách" became "bạn"; src/lib/catalog/vietnameseSuperseded.ts).
 * A Vietnamese text typed or corrected in admin is never replaced, and a row renamed in
 * English is left for a person to translate.
 * Each text is stored together with the English it was written for: if that English is
 * changed later, the shop stops showing the Vietnamese until someone checks it in admin.
 *
 * The shop does not need this to show Vietnamese: until a row has stored text, Vietnamese
 * pages already show the same reviewed wording. Storing it makes it appear in the admin
 * fields, where it can be corrected.
 *
 * It prints the database HOST NAME and database name (never the user name or password) so
 * you can see which database it is looking at. It never prints any setting's value.
 */
import { PrismaClient } from "@prisma/client";
import { fillCatalogVietnamese } from "../src/lib/catalog/vietnameseFill";
import { vietnameseFailure } from "../src/lib/catalog/vietnameseText";
import { vietnameseFillDb } from "./vietnamese-fill-db";

function describeDatabase(url: string | undefined): string {
  try {
    const parsed = new URL(url ?? "");
    if (!parsed.hostname) return "unknown";
    return `${parsed.hostname} / ${parsed.pathname.replace(/^\//, "") || "(no name)"}`;
  } catch {
    return "unknown";
  }
}

async function main() {
  if (process.env.VERCEL) {
    console.error("This command is for the founder's own computer. It does not run on Vercel.");
    process.exit(1);
  }
  const apply = process.argv.includes("--apply");
  console.log(`Database (host / name): ${describeDatabase(process.env.DATABASE_URL)}`);
  console.log(apply ? "Mode: APPLY (the list below is stored)\n" : "Mode: dry run (nothing is written)\n");

  const prisma = new PrismaClient();
  try {
    const writes = await fillCatalogVietnamese(vietnameseFillDb(prisma), { apply });
    if (writes.length === 0) {
      console.log("Nothing to fill: every row that matches the reviewed list already has its Vietnamese text.");
      return;
    }
    for (const write of writes) {
      const what = [
        ...(write.filled.length > 0 ? [`fill: ${write.filled.join(", ")}`] : []),
        ...(write.replaced.length > 0 ? [`update earlier wording: ${write.replaced.join(", ")}`] : []),
      ];
      console.log(`${write.label}  [${what.join("; ")}]`);
      if (write.change.name) console.log(`    name: ${write.change.name.text}`);
      if (write.change.description) console.log(`    description: ${write.change.description.text}`);
    }
    console.log(
      apply
        ? `\nStored Vietnamese text for ${writes.length} rows.`
        : `\n${writes.length} rows would be written. Run again with --apply to store them.`
    );
  } catch (error: unknown) {
    // Only the error's code is shown; nothing from the database's own message is echoed.
    const failure = vietnameseFailure(error);
    console.error(
      failure.missing
        ? "The Vietnamese text table is not in this database. Apply migration 0011 first (npx prisma migrate deploy), then run this again."
        : `The Vietnamese text could not be read or stored (error code ${failure.code}). Nothing more was written.`
    );
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
