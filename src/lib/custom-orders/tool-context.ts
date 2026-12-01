/**
 * What the Admin Studio and the keepsake editor are told about a customer request when they
 * are opened from it (CO-16, docs/CUSTOM_ORDER_PLAN.md). The address carries the request id
 * only; everything here is read on the server behind the admin guard and handed to the tool.
 * Left out on purpose: the email, the phone, the link token, prices and private notes.
 */
import { customerLanguageLabel } from "./request-locale";
import { ADMIN_STATUS_LABEL } from "./status";
import type { RequestDetail } from "./workflow-ports";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The Studio's phrase box holds this many characters (StepMeaningPanel). */
export const STUDIO_PHRASE_MAX = 200;
/** A piece side the tools can open with; outside this the tool keeps its own size. */
export const TOOL_PIECE_MIN_MM = 20;
export const TOOL_PIECE_MAX_MM = 1000;
/** The largest stored request file a tool will load (matches the private store's read cap). */
export const TOOL_FILE_MAX_BYTES = 12 * 1024 * 1024;
export const TOOL_FILE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const TOOL_REQUEST_NOT_FOUND =
  "That request could not be found, so this tool opened without one. Open it again from Custom Orders.";

export interface ToolRequestFile {
  id: string;
  kind: "photo" | "reference";
  width: number;
  height: number;
  /** A photo the customer has since replaced. Shown last, marked, never the one to use. */
  replaced: boolean;
}

export interface ToolRequestTemplate {
  designId: string;
  designTitle: string;
  /** The stored project passes the editor's own checks and can be loaded. */
  hasProject: boolean;
  layers: { id: string; fileName: string }[];
}

export interface ToolRequestContext {
  requestId: string;
  requestNumber: string;
  /**
   * The name as the customer gave it, as the admin's request page already shows it. Not cut
   * to a "first name": a Vietnamese name starts with the family name. Email and phone are
   * never passed.
   */
  customerName: string | null;
  tier: "Custom" | "Personalized";
  statusLabel: string;
  /** The language of the wording the customer ticked, from the stored record (in English). */
  customerLanguage: "Vietnamese" | "English" | "Not recorded";
  sizeText: string;
  /** The piece's real size, when it is known and a tool can open with it. */
  pieceMm: { wMm: number; hMm: number } | null;
  sides: "single" | "double";
  names: string | null;
  eventDate: string | null;
  language: string;
  verseText: string | null;
  notes: string | null;
  /** A design image can be attached only while the request is in design. */
  canAttachProof: boolean;
  files: ToolRequestFile[];
  template: ToolRequestTemplate | null;
}

/** The request id from `?request=`, or null for anything that is not one id. */
export function parseRequestParam(raw: unknown): string | null {
  return typeof raw === "string" && UUID.test(raw) ? raw.toLowerCase() : null;
}

export const TOOL_NAME_MAX = 80;

/** The customer's name as given, trimmed and bounded; null when none was given. */
export function toolCustomerName(name: string | null | undefined): string | null {
  const text = (name ?? "").trim().replace(/\s+/g, " ");
  return text === "" ? null : text.slice(0, TOOL_NAME_MAX);
}

export function toolPieceMm(
  size: { widthMm: number | null | undefined; heightMm: number | null | undefined } | null | undefined
): { wMm: number; hMm: number } | null {
  const w = size?.widthMm;
  const h = size?.heightMm;
  if (typeof w !== "number" || typeof h !== "number" || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (w < TOOL_PIECE_MIN_MM || h < TOOL_PIECE_MIN_MM || w > TOOL_PIECE_MAX_MM || h > TOOL_PIECE_MAX_MM) return null;
  return { wMm: w, hMm: h };
}

/**
 * The verse as the Studio's phrase box can take it, or null when it cannot: the box holds one
 * line of at most 200 characters, and a verse is never cut or re-flowed to fit. The Studio
 * never puts it there by itself (RS-M1): typing a phrase into the Studio runs its text check,
 * which stores the phrase outside the custom-order tables, so the admin presses
 * "Use this wording" himself.
 */
export function studioStartingPhrase(verse: string | null | undefined): string | null {
  const text = (verse ?? "").trim();
  if (text === "" || text.length > STUDIO_PHRASE_MAX || /[\r\n]/.test(text)) return null;
  return text;
}

export function buildToolRequestContext(
  detail: RequestDetail,
  facts: {
    /** The chosen catalog size's real dimensions, when the catalog has them. */
    catalogSizeMm: { widthMm: number; heightMm: number } | null;
    template: ToolRequestTemplate | null;
    /** The request's stored language; absent or null when none is recorded. */
    customerLocale?: "en" | "vi" | null;
  }
): ToolRequestContext {
  const custom =
    detail.customWidthMm && detail.customHeightMm
      ? { widthMm: detail.customWidthMm, heightMm: detail.customHeightMm }
      : null;
  const pieceMm = toolPieceMm(detail.catalogVariantId ? facts.catalogSizeMm : custom);
  const referenceIds = new Set(detail.references.map((r) => r.fileId).filter((id): id is string => !!id));
  const files = detail.files
    .filter((file) => !file.deletedAt)
    .map<ToolRequestFile>((file) => ({
      id: file.id,
      kind: file.purpose === "PHOTO" && !referenceIds.has(file.id) ? "photo" : "reference",
      width: file.width,
      height: file.height,
      replaced: Boolean(file.replacedAt),
    }))
    // Photos to use first, then photos the customer replaced, then references.
    .sort((a, b) => rank(a) - rank(b));
  return {
    requestId: detail.id,
    requestNumber: detail.requestNumber,
    customerName: toolCustomerName(detail.customerName),
    tier: detail.tier === "PERSONALIZED" ? "Personalized" : "Custom",
    statusLabel: ADMIN_STATUS_LABEL[detail.status],
    customerLanguage: customerLanguageLabel(facts.customerLocale ?? null),
    sizeText:
      detail.sizeLabel ?? (custom ? `Other: ${custom.widthMm} × ${custom.heightMm} mm` : "Not set"),
    pieceMm,
    sides: detail.sides,
    names: detail.names,
    eventDate: detail.eventDate,
    language: detail.language,
    verseText: detail.verseText,
    notes: detail.notes,
    canAttachProof: detail.status === "IN_DESIGN",
    files,
    template: detail.tier === "PERSONALIZED" ? facts.template : null,
  };
}

function rank(file: ToolRequestFile): number {
  return file.kind === "reference" ? 2 : file.replaced ? 1 : 0;
}

export function requestFileUrl(requestId: string, fileId: string): string {
  return `/api/admin/custom-orders/${requestId}/files/${fileId}`;
}

export function templateFilesUrl(designId: string): string {
  return `/api/admin/design-templates/${designId}`;
}

/** The fixed word used for a loaded file's name: never anything a customer typed. */
export function toolFileName(context: Pick<ToolRequestContext, "requestNumber">, file: ToolRequestFile, mimeType: string): string {
  const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  return `${context.requestNumber}-${file.kind}-${file.id.slice(0, 8)}.${extension}`;
}

/** Why a fetched file is refused, or null when a tool may load it. */
export function toolFileProblem(mimeType: string, sizeBytes: number): string | null {
  if (!(TOOL_FILE_TYPES as readonly string[]).includes(mimeType)) return "That file is not a JPEG, PNG or WebP image.";
  if (sizeBytes <= 0) return "That file is empty.";
  if (sizeBytes > TOOL_FILE_MAX_BYTES) return "That file is too large to load here.";
  return null;
}

/**
 * Which stored layer goes on which image block of a template project: matched by file name,
 * as the editor's own "attach by name" does. Photo slots are left for the customer's photo.
 */
export function matchTemplateLayers(
  blocks: ReadonlyArray<{ id: string; kind: string; fileName?: string; isCustomerPhoto?: boolean }>,
  layers: ReadonlyArray<{ id: string; fileName: string }>
): { attach: { blockId: string; layerId: string; fileName: string }[]; missing: string[]; photoSlotIds: string[] } {
  const attach: { blockId: string; layerId: string; fileName: string }[] = [];
  const missing: string[] = [];
  const photoSlotIds: string[] = [];
  for (const block of blocks) {
    if (block.kind !== "image") continue;
    if (block.isCustomerPhoto) {
      photoSlotIds.push(block.id);
      continue;
    }
    const name = block.fileName ?? "";
    const layer = layers.find((candidate) => candidate.fileName === name);
    if (layer) attach.push({ blockId: block.id, layerId: layer.id, fileName: name });
    else missing.push(name || "an unnamed image");
  }
  return { attach, missing, photoSlotIds };
}

/** The sentence beside "Use this wording": what pressing it does with the customer's text. */
export const USE_WORDING_NOTE =
  "Pressing this puts the wording in the Studio's phrase box. The Studio's text check then stores the phrase outside this request, where the request's deletion rules do not reach it. Do not press it for wording the customer would want kept private; draw that in Prepare Films instead.";

/** A photo the customer replaced is shown, greyed, and can never be added to a tool. */
export const REPLACED_PHOTO_NOTE = "The customer replaced this photo. It cannot be added.";

/** A file a tool may load: live, and not a photo the customer has replaced. */
export function toolFileUsable(file: Pick<ToolRequestFile, "replaced">): boolean {
  return !file.replaced;
}

/**
 * The project name after a Personalized template is loaded: the request number stays first
 * (it is printed on the border label), followed by the template's own name.
 */
export function templateProjectName(requestNumber: string, templateName: string, max: number): string {
  const own = templateName.trim();
  const joined = own === "" || own === requestNumber ? requestNumber : `${requestNumber} · ${own}`;
  return joined.slice(0, Math.max(requestNumber.length, max));
}
