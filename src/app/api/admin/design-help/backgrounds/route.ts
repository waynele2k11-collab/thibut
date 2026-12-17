import { NextResponse } from "next/server";
import { BACKGROUND_REQUEST_MAX_BYTES } from "@/lib/design-help/background-request";
import { generateBackgrounds } from "@/lib/design-help/generate";
import { isJsonBody, sentFromThisSite } from "@/lib/design-help/routes";
import { generateDeps } from "@/lib/design-help/runtime.server";
import { AdminAuthError, assertAdminApi } from "@/utils/admin/auth";

export const runtime = "nodejs";
/**
 * The platform's limit for this route. The run's own time limit (RUN_TIME_MS in
 * design-help/generate.ts) ends everything by 52 seconds, inside this with room for the answer.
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
 * Admin only: makes a set of text-free backgrounds for the keepsake editor
 * (docs/ORDER_AUTOMATION_PLAN.md, AU-3). The body is a few fields as JSON (mood, style,
 * colours, piece size, optional request id, optional image service for this press); a form, a
 * file or any other field is refused, so
 * no picture can be sent through here. No picture comes back in the answer either: it lists
 * each stored image's id, pixel size and byte size, and the browser reads each one by its own
 * GET (a Custom request's concept route, or the temporary-image route for the admin who made it).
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
    return answer({ ok: false, code: "bad-input", message: "Only the mood, style, colours and piece size can be sent. Pictures are not accepted." }, 400);
  }
  const text = await readTextCapped(request, BACKGROUND_REQUEST_MAX_BYTES);
  let body: unknown = null;
  try {
    body = text === null ? null : JSON.parse(text);
  } catch {
    body = null;
  }
  if (body === null) return answer({ ok: false, code: "bad-input", message: "That request could not be read." }, 400);

  const result = await generateBackgrounds(generateDeps(), { id: admin.id }, body);
  if (!result.ok) {
    return answer(
      {
        ok: false,
        code: result.code,
        message: result.message,
        counted: result.counted,
        ...(result.runsLeft === undefined ? {} : { runsLeft: result.runsLeft }),
        ...(result.provider === undefined ? {} : { provider: result.provider, other: result.other ?? null }),
      },
      result.status
    );
  }
  return answer(
    {
      ok: true,
      images: result.images,
      stored: result.stored,
      keeps: result.keeps,
      notes: result.notes,
      runsLeft: result.runsLeft,
      dailyRuns: result.dailyRuns,
      provider: result.provider,
      providerLabel: result.providerLabel,
      model: result.model,
      imageSize: result.imageSize,
    },
    200
  );
}
