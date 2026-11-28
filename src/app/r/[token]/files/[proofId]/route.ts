import { proofDisplayCopy } from "@/lib/catalog/proofDisplay";
import { workflowDeps } from "@/lib/custom-orders/runtime";
import { customerProofFile } from "@/lib/custom-orders/workflow";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";

/**
 * A design image for the customer's private page. The link token in the address is the only
 * key: it is checked again here, and only an image that was sent to this customer is served.
 * Every refusal is the same empty 404.
 *
 * The customer gets a display-size copy (at most 1600 pixels wide, WebP), which loads quickly
 * on a phone. The file as uploaded stays with the administrator, who downloads it from the
 * request page. If the copy cannot be made, the stored image is sent as before.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

function gone(): Response {
  return new Response(null, { status: 404, headers: PRIVATE_HEADERS });
}

export async function GET(request: Request, context: { params: Promise<{ token: string; proofId: string }> }) {
  const { token, proofId } = await context.params;
  if (!UUID.test(proofId)) return gone();
  try {
    await enforceDistributedRateLimit({
      bucket: "custom-request-link-file-ip",
      key: getClientIpFromHeaders(request.headers),
      limit: 300,
      windowMs: 60 * 60_000,
    });
  } catch (error: unknown) {
    if (error instanceof RateLimitError) return gone();
    throw error;
  }
  const file = await customerProofFile(workflowDeps(), token, proofId);
  if (!file) return gone();
  const copy = await proofDisplayCopy(proofId, new Uint8Array(file.bytes));
  const bytes = copy ? copy.bytes : new Uint8Array(file.bytes);
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": copy ? copy.mimeType : file.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": "inline",
    },
  });
}
