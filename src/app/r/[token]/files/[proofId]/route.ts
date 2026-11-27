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
  return new Response(new Uint8Array(file.bytes), {
    status: 200,
    headers: {
      ...PRIVATE_HEADERS,
      "Content-Type": file.mimeType,
      "Content-Length": String(file.bytes.byteLength),
      "Content-Disposition": "inline",
    },
  });
}
