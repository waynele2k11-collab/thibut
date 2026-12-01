/**
 * Reads a request body while counting the bytes, and stops as soon as the cap is passed
 * (review finding CO-M7). The Content-Length header is the sender's claim and is not trusted:
 * a body sent in chunks carries none at all.
 */
export type CappedBody = { ok: true; bytes: Uint8Array } | { ok: false; reason: "too-large" | "unreadable" };

export async function readBodyCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number
): Promise<CappedBody> {
  if (!body) return { ok: false, reason: "unreadable" };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        // Stop reading: the rest of the body is never pulled into memory.
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too-large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

/**
 * Reads a multipart form whose whole body is at most `maxBytes`. The body is read with the cap
 * first and only then parsed, so an oversized upload is refused before it is held in memory.
 */
export async function readFormDataCapped(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; form: FormData } | { ok: false; reason: "too-large" | "unreadable" }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return { ok: false, reason: "unreadable" };
  }
  const read = await readBodyCapped(request.body, maxBytes);
  if (!read.ok) return read;
  try {
    const form = await new Response(read.bytes as BodyInit, {
      headers: { "content-type": contentType },
    }).formData();
    return { ok: true, form };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}
