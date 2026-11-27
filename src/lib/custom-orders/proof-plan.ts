/**
 * Where an uploaded proof image goes (review finding CO-M4). Pure, and used by BOTH the
 * database store and the test fake, so the two cannot drift apart.
 *
 * A proof version is the set of images the customer is shown together. The working version is
 * the newest one, while nothing in it has been sent. An upload joins the working version; if
 * that version already has an image for the same side, the new image REPLACES it. When there
 * is no working version (nothing yet, or the newest was sent), the upload starts the next one.
 */
export interface PlannedProofRow {
  id: string;
  version: number;
  side: "front" | "back";
  objectKey: string;
  sentAt: Date | null;
}

export interface ProofUploadPlan {
  version: number;
  /** The unsent image of the same side that the upload replaces, if any. */
  replace: { id: string; objectKey: string } | null;
}

/** `rows` are the request's proofs that have not been deleted. */
export function planProofUpload(
  rows: readonly PlannedProofRow[],
  side: "front" | "back"
): ProofUploadPlan {
  const newest = rows.reduce((max, row) => Math.max(max, row.version), 0);
  const inNewest = rows.filter((row) => row.version === newest);
  const working = newest > 0 && inNewest.every((row) => row.sentAt === null);
  if (!working) return { version: newest + 1, replace: null };
  const same = inNewest.find((row) => row.side === side);
  return { version: newest, replace: same ? { id: same.id, objectKey: same.objectKey } : null };
}

/** The sides a complete version must hold before it can be sent. */
export function requiredSides(sides: "single" | "double"): Array<"front" | "back"> {
  return sides === "double" ? ["front", "back"] : ["front"];
}
