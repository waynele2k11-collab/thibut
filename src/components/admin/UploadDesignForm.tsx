"use client";

// Admin only: "New Buy Now design from an image" and "Replace image" (Catalog, Designs).
// The administrator chooses a finished artwork; it becomes a Buy Now design as it is. The
// picture itself is not edited. The browser reads it once and makes two files from it: the
// picture the shop's sized files are made from (long side at most 2000 pixels) and the
// private print original (a lossless PNG at the picture's own pixel size). Drawing the
// picture again leaves camera data (place, device) behind. On a size of another shape the
// artwork is shown whole with a margin or trimmed at the edges; the administrator chooses
// that per size on the design afterwards. The rules are in src/lib/catalog/uploadedDesign.ts.
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { completeUploadedDesignAction } from "@/app/actions/uploaded-design";
import { ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import {
  MATERIAL_FINISHES,
  MATERIAL_FINISH_ADMIN_HINT,
  MATERIAL_FINISH_ADMIN_LABEL,
  MATERIAL_FINISH_ADMIN_NAMES,
  MATERIAL_FINISH_ADMIN_NOT_SET,
  MATERIAL_FINISH_FIELD,
  MATERIAL_FINISH_NOT_SAVED_NOTE,
  MATERIAL_FINISH_UNAVAILABLE_NOTE,
} from "@/lib/catalog/materialFinish";
import { uploadPrintOriginal } from "@/lib/catalog/printOriginalClient";
import {
  UPLOAD_DESCRIPTION_MAX,
  UPLOAD_DISPLAY_MAX_BYTES,
  UPLOAD_RIGHTS_SENTENCE,
  UPLOAD_SOURCE_MAX_BYTES,
  UPLOAD_SOURCE_MAX_LABEL,
  UPLOAD_SOURCE_TYPES,
  UPLOAD_TITLE_MAX,
  UPLOAD_TITLE_MIN,
  displayTargetSize,
  fitSentence,
  printFits,
  printTargetSize,
  type PixelSize,
  type SizeToJudge,
} from "@/lib/catalog/uploadedDesign";

const PRINT_FILE_MAX_BYTES = UPLOAD_SOURCE_MAX_BYTES;
const DEFAULT_DPI = 300;

export interface UploadCategoryOption {
  division: string;
  /** The category's own part of its stored name (after "<division>-"). */
  slug: string;
  /** The stored name, unique across collections. */
  key: string;
  label: string;
}
export interface UploadProductOption {
  id: string;
  name: string;
  sizes: SizeToJudge[];
}

type Props =
  | {
      mode: "create";
      categories: UploadCategoryOption[];
      products: UploadProductOption[];
      /** False when the material and finish cannot be stored yet (migration 0020 not applied). */
      materialAvailable: boolean;
    }
  | { mode: "replace"; designId: string; sizes: SizeToJudge[] };

interface Chosen {
  file: File;
  bitmap: ImageBitmap;
  source: PixelSize;
  print: PixelSize;
}

function draw(bitmap: ImageBitmap, size: PixelSize, type: "image/png" | "image/jpeg"): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("This browser could not prepare the picture."));
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("This browser could not prepare the picture."))),
      type,
      type === "image/jpeg" ? 0.92 : undefined
    );
  });
}

/** The picture the shop's files are made from: under the server's limit, the artwork's shape kept. */
async function displayCopy(chosen: Chosen): Promise<Blob> {
  // A JPEG has no see-through parts; a PNG or WebP may, so it stays a PNG.
  const type = chosen.file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  let size = displayTargetSize(chosen.source);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const blob = await draw(chosen.bitmap, size, type);
    if (blob.size <= UPLOAD_DISPLAY_MAX_BYTES) return blob;
    size = { width: Math.max(1, Math.round(size.width * 0.8)), height: Math.max(1, Math.round(size.height * 0.8)) };
  }
  throw new Error("The picture could not be made small enough to show in the shop.");
}

/** The print original: a lossless PNG at the picture's own pixel size (smaller only when over the limits). */
async function printOriginal(chosen: Chosen): Promise<Uint8Array> {
  let size = chosen.print;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const blob = await draw(chosen.bitmap, size, "image/png");
    if (blob.size <= PRINT_FILE_MAX_BYTES) return new Uint8Array(await blob.arrayBuffer());
    size = { width: Math.max(1, Math.round(size.width * 0.85)), height: Math.max(1, Math.round(size.height * 0.85)) };
  }
  throw new Error("The print file is too large to store.");
}

export function UploadDesignForm(props: Props) {
  const router = useRouter();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [productId, setProductId] = useState(props.mode === "create" ? (props.products[0]?.id ?? "") : "");
  // "" is "Not set": the design's page then says the material and finish are confirmed before making.
  const [materialFinish, setMaterialFinish] = useState("");
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ heading: string; lines: string[]; warning: string | null } | null>(null);

  const sizes: SizeToJudge[] =
    props.mode === "replace" ? props.sizes : (props.products.find((product) => product.id === productId)?.sizes ?? []);
  const fits = chosen ? printFits(chosen.print, sizes) : [];

  const pick = async (file: File | undefined) => {
    setError(null);
    setDone(null);
    chosen?.bitmap.close();
    setChosen(null);
    if (!file) return;
    if (!(UPLOAD_SOURCE_TYPES as readonly string[]).includes(file.type)) {
      setError("Choose a JPEG, PNG or WebP file.");
      return;
    }
    if (file.size > UPLOAD_SOURCE_MAX_BYTES) {
      setError(`That file is larger than ${UPLOAD_SOURCE_MAX_LABEL}.`);
      return;
    }
    try {
      // Turned the way the camera recorded it; the camera's data itself is not copied.
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      const source = { width: bitmap.width, height: bitmap.height };
      const print = printTargetSize(source);
      if (print.width < 1 || print.height < 1) throw new Error("empty");
      setChosen({ file, bitmap, source, print });
    } catch {
      setError("That file could not be read as a picture.");
    }
  };

  const submit = async () => {
    if (busy || !chosen) return;
    setError(null);
    setDone(null);
    if (!rights) {
      setError(`Tick the box to confirm: “${UPLOAD_RIGHTS_SENTENCE}”`);
      return;
    }
    const saveKey = crypto.randomUUID();
    let details: Record<string, unknown>;
    if (props.mode === "replace") {
      const agreed = window.confirm(
        "Replace the image of this design? Its address stays the same. Customers keep seeing and buying the current image until the new one is fully stored and checked; then the design switches to it in one step, with its sizes judged afresh. If that does not finish, nothing changes."
      );
      if (!agreed) return;
      details = { designId: props.designId, rightsConfirmed: true, saveKey };
    } else {
      const picked = props.categories.find((option) => option.key === category);
      if (title.trim().length < UPLOAD_TITLE_MIN) return setError("Enter a title.");
      if (!picked) return setError("Choose a category.");
      if (!productId) return setError("Choose the product this design is sold on.");
      details = {
        title,
        description,
        division: picked.division,
        subcategory: picked.slug,
        productId,
        ...(props.materialAvailable ? { [MATERIAL_FINISH_FIELD]: materialFinish } : {}),
        rightsConfirmed: true,
        saveKey,
      };
    }

    let designId: string | null = null;
    try {
      setBusy("Preparing the picture…");
      const display = await displayCopy(chosen);
      const png = await printOriginal(chosen);

      setBusy("Storing the picture…");
      const form = new FormData();
      form.set("image", display, "artwork");
      form.set("details", JSON.stringify(details));
      const response = await fetch("/api/admin/catalog/designs/upload", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as
        | { ok?: boolean; message?: string; designId?: string; imageId?: string; title?: string; materialSaved?: boolean }
        | null;
      if (!response.ok || !body || body.ok !== true || !body.designId || !body.imageId) {
        throw new Error(body?.message ?? "The design could not be saved. Sign in again and retry.");
      }
      designId = body.designId;

      setBusy("Storing the print file…");
      const stored = await uploadPrintOriginal(body.imageId, png, DEFAULT_DPI, { saveKey });

      setBusy("Checking the sizes…");
      const judged = await completeUploadedDesignAction(designId, body.imageId);
      if (!judged.ok) throw new Error(judged.message);
      setDone({
        heading:
          props.mode === "replace"
            ? `The image was replaced: the design now shows the new image, with its sizes judged afresh. Print file: ${stored.width} × ${stored.height} pixels, lossless PNG.`
            : `“${body.title ?? title}” was saved as a hidden draft. Print file: ${stored.width} × ${stored.height} pixels, lossless PNG. Open it in the list below, check the sizes and how the artwork sits on each, then tick “Published on the storefront”.`,
        lines:
          body.materialSaved === false
            ? [...judged.sentences, `${MATERIAL_FINISH_NOT_SAVED_NOTE} (Open the design in the list below to choose it.)`]
            : judged.sentences,
        warning:
          judged.switchedOn === 0
            ? "No size is switched on: the artwork's shape matches none of them. Open the design, tick the sizes to sell under “Uploaded artwork: sizes” and choose how the artwork sits on each. Until then it cannot be published or bought."
            : null,
      });
      setRights(false);
      setTitle("");
      setMaterialFinish("");
      setDescription("");
      chosen.bitmap.close();
      setChosen(null);
      if (fileInput.current) fileInput.current.value = "";
      router.refresh();
    } catch (problem: unknown) {
      const text = problem instanceof Error ? problem.message : "The design could not be saved.";
      setError(
        !designId
          ? text
          : props.mode === "replace"
            ? `${text} Nothing was changed: the design keeps its current image and sizes. The unfinished files are removed by the clean-up. You can try again.`
            : `${text} The design was stored hidden with every size switched off. Reload the page, open the design and use “Replace image” to send the file again.`
      );
      if (designId) router.refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {props.mode === "create" && (
        <>
          <div>
            <label htmlFor={`${id}-title`} className={ADMIN_LABEL}>
              Title
            </label>
            <input
              id={`${id}-title`}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={UPLOAD_TITLE_MAX}
              className={ADMIN_FIELD}
            />
          </div>
          <div>
            <label htmlFor={`${id}-category`} className={ADMIN_LABEL}>
              Collection and category
            </label>
            <select
              id={`${id}-category`}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={ADMIN_FIELD}
            >
              <option value="" disabled>
                Choose…
              </option>
              {props.categories.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label htmlFor={`${id}-description`} className={ADMIN_LABEL}>
              Description (optional)
            </label>
            <textarea
              id={`${id}-description`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={UPLOAD_DESCRIPTION_MAX}
              rows={3}
              className={`${ADMIN_FIELD} h-auto py-2`}
            />
          </div>
          <div>
            <label htmlFor={`${id}-product`} className={ADMIN_LABEL}>
              Product
            </label>
            <select
              id={`${id}-product`}
              value={productId}
              onChange={(event) => setProductId(event.target.value)}
              className={ADMIN_FIELD}
            >
              {props.products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-material`} className={ADMIN_LABEL}>
              {MATERIAL_FINISH_ADMIN_LABEL}
            </label>
            {props.materialAvailable ? (
              <>
                <select
                  id={`${id}-material`}
                  value={materialFinish}
                  onChange={(event) => setMaterialFinish(event.target.value)}
                  className={ADMIN_FIELD}
                >
                  <option value="">{MATERIAL_FINISH_ADMIN_NOT_SET}</option>
                  {MATERIAL_FINISHES.map((code) => (
                    <option key={code} value={code}>
                      {MATERIAL_FINISH_ADMIN_NAMES[code]}
                    </option>
                  ))}
                </select>
                <p className="font-body-md text-body-md text-on-surface-variant mt-1">{MATERIAL_FINISH_ADMIN_HINT}</p>
              </>
            ) : (
              <p id={`${id}-material`} className="font-body-md text-body-md text-on-surface-variant">
                {MATERIAL_FINISH_UNAVAILABLE_NOTE}
              </p>
            )}
          </div>
        </>
      )}
      <div>
        <label htmlFor={`${id}-file`} className={ADMIN_LABEL}>
          {props.mode === "replace" ? "New image (JPEG, PNG or WebP)" : "Image (JPEG, PNG or WebP)"}
        </label>
        <input
          ref={fileInput}
          id={`${id}-file`}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => void pick(event.target.files?.[0])}
          disabled={busy !== null}
          className="block w-full min-h-11 font-body-md text-body-md text-on-surface"
        />
        <p className="font-body-md text-body-md text-on-surface-variant mt-1">
          Up to {UPLOAD_SOURCE_MAX_LABEL}. The image itself is not edited and nothing is added to it. On a size of
          a different shape the artwork is either shown whole with a margin around it, or fills the piece with its
          edges trimmed: you choose which, per size, after saving.
        </p>
      </div>

      {chosen && (
        <div className="md:col-span-2 rounded border border-outline-variant px-4 py-3 space-y-1">
          <p className="font-label-caps text-label-caps uppercase text-on-surface-variant">Print check</p>
          <p className="font-body-md text-body-md text-on-surface">
            This image is {chosen.source.width} × {chosen.source.height} pixels.
            {(chosen.print.width !== chosen.source.width || chosen.print.height !== chosen.source.height) &&
              ` It is larger than a print file may be, so the print file is stored at ${chosen.print.width} × ${chosen.print.height} pixels.`}
          </p>
          {fits.length === 0 ? (
            <p className="font-body-md text-body-md text-error">This product has no size switched on, so nothing can be checked.</p>
          ) : (
            <ul className="list-disc pl-5 font-body-md text-body-md">
              {fits.map((fit) => (
                <li key={fit.variantId} className={fit.defaultOn ? "text-on-surface" : "text-on-surface-variant"}>
                  {fitSentence(fit)}{" "}
                  {fit.defaultOn
                    ? "Switched on."
                    : fit.known
                      ? "Starts switched off: to sell it, switch it on after saving and choose how the artwork sits."
                      : ""}
                </li>
              ))}
            </ul>
          )}
          <p className="font-body-md text-body-md text-on-surface-variant">
            A size is switched on by itself only when the artwork&rsquo;s shape matches it (at most 3% would be
            trimmed) and it has at least 150 pixels per inch. The sizes are checked again against the stored print
            file after saving.
          </p>
          {props.mode === "replace" && (
            <p className="font-body-md text-body-md text-on-surface-variant">
              Customers keep seeing and buying the current image until the new one is fully stored and checked. Then
              the design switches to it in one step. If the upload is abandoned or fails, nothing changes for
              customers.
            </p>
          )}
        </div>
      )}

      <label className="md:col-span-2 inline-flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface">
        <input
          type="checkbox"
          checked={rights}
          onChange={(event) => setRights(event.target.checked)}
          className="w-5 h-5 mt-0.5 accent-black"
        />
        <span>
          {UPLOAD_RIGHTS_SENTENCE} <span className="text-on-surface-variant">(Required. Recorded with your name and the time.)</span>
        </span>
      </label>

      <div className="md:col-span-2 flex flex-wrap items-center gap-4">
        <button type="button" onClick={() => void submit()} disabled={busy !== null || !chosen} className={`${ADMIN_BUTTON} disabled:opacity-60`}>
          {busy ?? (props.mode === "replace" ? "Replace image" : "Save as a hidden draft")}
        </button>
        {props.mode === "create" && (
          <span className="font-body-md text-body-md text-on-surface-variant">
            The design is not shown in the shop until you publish it.
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="md:col-span-2 font-body-md text-body-md text-error">
          {error}
        </p>
      )}
      {done && (
        <div role="status" className="md:col-span-2 rounded border border-outline-variant px-4 py-3 space-y-1 font-body-md text-body-md text-on-surface">
          <p>{done.heading}</p>
          <ul className="list-disc pl-5">
            {done.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {done.warning && <p className="text-error">{done.warning}</p>}
        </div>
      )}
    </div>
  );
}
