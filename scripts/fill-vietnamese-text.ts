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
 * Safe to run again. It only fills a field that is still empty, and only for a row whose
 * English text still reads exactly as the reviewed list has it. A Vietnamese text typed in
 * admin is never replaced, and a row renamed in English is left for a person to translate.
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
      console.log(`${write.label}  [${write.filled.join(", ")}]`);
      if (write.filled.includes("name")) console.log(`    name: ${write.text.name}`);
      if (write.filled.includes("description")) console.log(`    description: ${write.text.description}`);
    }
    console.log(
      apply
        ? `\nStored Vietnamese text for ${writes.length} rows.`
        : `\n${writes.length} rows would be filled. Run again with --apply to store them.`
    );
  } catch {
    // Nothing from the database is echoed.
    console.error(
      "The Vietnamese text could not be read or stored. Is migration 0011 applied to this database? (npx prisma migrate deploy)"
    );
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
