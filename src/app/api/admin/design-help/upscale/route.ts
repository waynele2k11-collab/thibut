import { NextResponse } from "next/server";
import { isJsonBody, sentFromThisSite } from "@/lib/design-help/routes";
import { upscaleDeps } from "@/lib/design-help/runtime.server";
import { UPSCALE_REQUEST_MAX_BYTES, upscaleBackground } from "@/lib/design-help/upscale";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
/**
 * The platform's limit for this route. The upscale's own time limit (UPSCALE_TIME_MS in
 * design-help/upscale.ts) ends everything by 52 seconds, inside this with room for the answer.
 */
export const maxDuration = 60;

const NOT_FOUND = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

function answer(body: Record<string, unknown>, status: number): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}

/** Reads at most `max` bytes of the body as text; null when it is longer or unreadable. */
async function readTextCapped(request: Request, max: number): Promise<string | null> {
  const declared = Number.parseInt(request.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declared) && declared > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Admin only: upscales ONE generated background (docs/ORDER_AUTOMATION_PLAN.md, AU-3c). The
 * body names it by id (a concept of a Custom request, or a temporary image of this admin's
 * own), with a mode and the film's size, as JSON of at most 512 bytes. A form, a file, a
 * picture, a data address or a link is refused: the server reads the image from private
 * storage itself, so nothing but a background the generator made can be upscaled. The answer
 * holds no picture either: it names the stored result, which is read by its own GET.
 */
export async function POST(request: Request) {
  let admin: { id: string };
  try {
    admin = await assertAdminApi();
  } catch (error: unknown) {
    if (error instanceof AdminAuthError) return NOT_FOUND();
    throw error;
  }
  if (!sentFromThisSite(request.headers)) return NOT_FOUND();
  if (!isJsonBody(request.headers)) {
    return answer({ ok: false, code: "bad-input", message: "Only a generated background's id, a mode and the piece size can be sent. Pictures are not accepted.", counted: false }, 400);
  }
  const text = await readTextCapped(request, UPSCALE_REQUEST_MAX_BYTES);
  let body: unknown = null;
  try {
    body = text === null ? null : JSON.parse(text);
  } catch {
    body = null;
  }
  if (body === null) return answer({ ok: false, code: "bad-input", message: "That request could not be read.", counted: false }, 400);

  const result = await upscaleBackground(upscaleDeps(), { id: admin.id }, body);
  if (!result.ok) {
    return answer(
      { ok: false, code: result.code, message: result.message, counted: result.counted, ...(result.aiLeft === undefined ? {} : { aiLeft: result.aiLeft }) },
      result.status
    );
  }
  return answer(
    {
      ok: true,
      mode: result.mode,
      image: result.image,
      ppiBefore: result.ppiBefore,
      ppiAfter: result.ppiAfter,
      counted: result.counted,
      aiLeft: result.aiLeft,
      dailyAi: result.dailyAi,
      notes: result.notes,
    },
    200
  );
}
