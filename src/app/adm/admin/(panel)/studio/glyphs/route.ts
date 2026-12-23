import { NextResponse } from "next/server";
import { FontRegistryService } from "@/lib/fonts/FontRegistryService";
import { missingGlyphs } from "@/lib/studio/sample/geometry";
import { sentFromThisSite } from "@/lib/design-help/routes";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_CHECKS = 3;
const MAX_TEXT = 600;
const MAX_FAMILY = 80;

/**
 * Admin only: which characters of a text a font cannot draw. The Admin Studio asks before it
 * exports or saves a sample, so lettering is never silently drawn in a stand-in font. Uses the
 * font registry's own parsed font files (the same check the print generator uses).
 *
 * Answers per font: `checked: true` with the missing characters, or `checked: false` when the
 * registry has no file for that font (the Studio then relies on its in-browser check).
 */
export async function POST(request: Request) {
  try {
    await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return new NextResponse("Not found", { status: 404 });
    throw error;
  }
  // SEC-L1: answered only for this site's own admin pages.
  if (!sentFromThisSite(request.headers)) return new NextResponse("Not found", { status: 404 });

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 8000) return NextResponse.json({ ok: false }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const checks =
    typeof body === "object" && body !== null && Array.isArray((body as { checks?: unknown }).checks)
      ? ((body as { checks: unknown[] }).checks)
      : null;
  if (!checks || checks.length === 0 || checks.length > MAX_CHECKS) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const results: { fontFamily: string; checked: boolean; missing: string[] }[] = [];
  for (const raw of checks) {
    const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    const fontFamily = Object.hasOwn(record, "fontFamily") ? record.fontFamily : null;
    const text = Object.hasOwn(record, "text") ? record.text : null;
    if (
      typeof fontFamily !== "string" ||
      typeof text !== "string" ||
      fontFamily.length === 0 ||
      fontFamily.length > MAX_FAMILY ||
      text.length > MAX_TEXT
    ) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    try {
      const font = await FontRegistryService.parseOpenTypeFont(fontFamily);
      results.push({
        fontFamily,
        checked: true,
        missing: missingGlyphs(text, (ch) => font.charToGlyphIndex(ch) > 0),
      });
    } catch {
      // Unknown to the registry, not licensed for print, or no file on this server.
      results.push({ fontFamily, checked: false, missing: [] });
    }
  }
  return NextResponse.json({ ok: true, results }, { headers: { "Cache-Control": "no-store" } });
}
