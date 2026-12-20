"use client";

// Admin only: "New Buy Now design from an image" and "Replace image" (Catalog, Buy Now).
// The administrator chooses a finished artwork; it becomes a Buy Now design as it is. The
// picture itself is not edited. The browser reads it once and makes two files from it: the
// picture the shop's sized files are made from (long side at most 2000 pixels) and the
// private print original (a lossless PNG at the picture's own pixel size). Drawing the
// picture again leaves camera data (place, device) behind. On a size of another shape the
// artwork is shown whole with a margin or trimmed at the edges. For a new design the
// administrator ticks the sizes it is sold in here (each with its real dimensions and its
// price from Catalog, Products & Prices) and chooses how the artwork sits on a size of another
// shape; the server checks that choice. It is saved hidden unless "Publish now" is ticked.
// The rules are in src/lib/catalog/uploadedDesign.ts and src/lib/catalog/buyNow.ts.
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { completeUploadedDesignAction } from "@/app/actions/uploaded-design";
import { ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import { TranslateToVietnamese } from "@/components/admin/TranslateToVietnamese";
import {
  UPLOAD_VI_DESCRIPTION_FIELD,
  UPLOAD_VI_TITLE_FIELD,
  chosenSizes,
  type BuyNowSizeOption,
} from "@/lib/catalog/buyNow";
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
  FIT_CHOICE_LABEL,
  PRINT_MIN_PPI,
  displayTargetSize,
  fillChoiceLabel,
  fitSentence,
  printFits,
  printTargetSize,
  type PixelSize,
  type SizeToJudge,
} from "@/lib/catalog/uploadedDesign";
import { VIETNAMESE_DESCRIPTION_MAX, VIETNAMESE_NAME_MAX } from "@/lib/catalog/vietnameseText";
import { assignDesignArtistAction } from "@/app/adm/admin/(panel)/artists/actions";
import {
  ARTIST_PROOF_MAX_BYTES,
  ARTIST_TEXT_TRANSLATE_NOTE,
  REPLACED_IMAGE_PROOF_REMINDER,
  SHOP_OWN_DESIGN_LABEL,
  type ArtistChoice,
} from "@/lib/artists/artist";
import { withArtListTick, type ArtListValue } from "@/lib/artists/artLists";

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
  /** The same sizes as the form offers them: real dimensions and price, by size. */
  options: BuyNowSizeOption[];
}

type Props =
  | {
      mode: "create";
      categories: UploadCategoryOption[];
      products: UploadProductOption[];
      /** False when the material and finish cannot be stored yet (migration 0020 not applied). */
      materialAvailable: boolean;
      /** False when Vietnamese text cannot be stored right now (migration 0011, or a failed read). */
      vietnameseAvailable: boolean;
      /**
       * The artists added in admin, Artists (migration 0021). Empty when there is none or
       * they cannot be read: the form then makes one of the shop's own designs, as before.
       */
      artists: readonly ArtistChoice[];
      /** The visible values of the two admin lists (Styles & specialties). */
      artLists: { styles: readonly ArtListValue[]; specialties: readonly ArtListValue[] };
    }
  | {
      mode: "replace";
      designId: string;
      sizes: SizeToJudge[];
      /** True when the design belongs to an artist: a reminder about its proof follows a replacement. */
      artistOwned?: boolean;
    };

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
  // Optional. Typed, or drafted by "Translate to Vietnamese" and read before saving.
  const [titleVi, setTitleVi] = useState("");
  const [descriptionVi, setDescriptionVi] = useState("");
  // Who made it: "" is one of the shop's own designs. For an artist's work the art style and
  // a private proof picture go with it (step 2a-2 of docs/PHASE2_PLAN.md).
  const [artistId, setArtistId] = useState("");
  // The styles (at least one) and specialties ticked for an artist's work.
  const [styleIds, setStyleIds] = useState<string[]>([]);
  const [specialtyIds, setSpecialtyIds] = useState<string[]>([]);
  const proofInput = useRef<HTMLInputElement>(null);
  // The sizes ticked by hand (a size not touched keeps its default) and how the artwork sits on each.
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [modes, setModes] = useState<Record<string, "fit" | "fill">>({});
  // Hidden unless ticked: the design is shown in the shop only by the administrator's own choice.
  const [publish, setPublish] = useState(false);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ heading: string; lines: string[]; warning: string | null } | null>(null);

  const sizes: SizeToJudge[] =
    props.mode === "replace" ? props.sizes : (props.products.find((product) => product.id === productId)?.sizes ?? []);
  const fits = chosen ? printFits(chosen.print, sizes) : [];
  const options: BuyNowSizeOption[] =
    props.mode === "create" ? (props.products.find((product) => product.id === productId)?.options ?? []) : [];
  const wanted = chosenSizes(ticked, modes, fits);

  const pick = async (file: File | undefined) => {
    setError(null);
    setDone(null);
    chosen?.bitmap.close();
    setChosen(null);
    // A new picture: the sizes start again from what its shape suits.
    setTicked({});
    setModes({});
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
      if (wanted.length === 0) return setError("Tick at least one size to sell this design in.");
      if (artistId !== "") {
        if (styleIds.length === 0) return setError("Tick at least one style for this artist’s work.");
        const proof = proofInput.current?.files?.[0];
        if (publish && !proof) {
          return setError("An artist’s work is published only with its proof picture. Choose the proof picture, or untick “Publish now”.");
        }
        if (proof && !(UPLOAD_SOURCE_TYPES as readonly string[]).includes(proof.type)) {
          return setError("The proof picture must be a JPEG, PNG or WebP file.");
        }
      }
      details = {
        title,
        description,
        ...(props.vietnameseAvailable ? { [UPLOAD_VI_TITLE_FIELD]: titleVi, [UPLOAD_VI_DESCRIPTION_FIELD]: descriptionVi } : {}),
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
        | { ok?: boolean; message?: string; designId?: string; imageId?: string; title?: string; materialSaved?: boolean; vietnameseNote?: string | null }
        | null;
      if (!response.ok || !body || body.ok !== true || !body.designId || !body.imageId) {
        throw new Error(body?.message ?? "The design could not be saved. Sign in again and retry.");
      }
      designId = body.designId;

      setBusy("Storing the print file…");
      const stored = await uploadPrintOriginal(body.imageId, png, DEFAULT_DPI, { saveKey });

      // An artist's work: the artist and art style are recorded, then the private proof
      // picture, before anything is published. If either step fails the design stays hidden
      // as one of the shop's own, and the note says how to finish it from the list below.
      let artistProblem: string | null = null;
      let artistNote: string | null = null;
      if (props.mode === "create" && artistId !== "") {
        setBusy("Recording the artist…");
        const assigned = await assignDesignArtistAction(designId, artistId, styleIds, specialtyIds);
        if (!assigned.ok) {
          artistProblem = `The artist was not recorded: ${assigned.message}`;
        } else {
          artistNote = assigned.note;
          const proof = proofInput.current?.files?.[0];
          if (proof) {
            setBusy("Storing the proof picture…");
            try {
              await sendProof(designId, proof);
            } catch (problem: unknown) {
              artistProblem = `The proof picture was not stored: ${problem instanceof Error ? problem.message : "try again."}`;
            }
          }
        }
      }

      setBusy("Checking the sizes…");
      // A new design: the sizes ticked above and "Publish now" go with it, and the server checks them.
      const judged =
        props.mode === "replace"
          ? await completeUploadedDesignAction(designId, body.imageId)
          : await completeUploadedDesignAction(designId, body.imageId, { sizes: wanted, publish: publish && artistProblem === null });
      if (!judged.ok) throw new Error(judged.message);
      const notes = [
        ...(body.materialSaved === false ? [`${MATERIAL_FINISH_NOT_SAVED_NOTE} (Open the design in the list below to choose it.)`] : []),
        ...(body.vietnameseNote ? [`${body.vietnameseNote} (Open the design in the list below to type it.)`] : []),
        // The Vietnamese may be a draft made before the artist was chosen: the admin is told.
        ...(artistNote ? [artistNote] : []),
        // "Replace image" on an artist's design: the proof on record may no longer match.
        ...(props.mode === "replace" && props.artistOwned ? [REPLACED_IMAGE_PROOF_REMINDER] : []),
      ];
      const problems: string[] = [];
      if (artistProblem) {
        problems.push(
          `${artistProblem} The design was saved hidden. Open it in the list below and finish “Artist and proof” there, then publish it.`
        );
      }
      if (judged.sizesProblem) problems.push(judged.sizesProblem);
      if (judged.publishProblem) problems.push(judged.publishProblem);
      setDone({
        heading:
          props.mode === "replace"
            ? `The image was replaced: the design now shows the new image, with its sizes judged afresh. Print file: ${stored.width} × ${stored.height} pixels, lossless PNG.`
            : judged.published
              ? `“${body.title ?? title}” was saved and is now shown in the shop, sold as it is in ${judged.switchedOn} of ${judged.total} sizes. Print file: ${stored.width} × ${stored.height} pixels, lossless PNG.`
              : `“${body.title ?? title}” was saved hidden, with ${judged.switchedOn} of ${judged.total} sizes switched on. Print file: ${stored.width} × ${stored.height} pixels, lossless PNG. It is in the list below: press “Publish” there when you are ready to show it in the shop.`,
        lines: [...judged.sentences, ...notes],
        warning:
          problems.length > 0
            ? problems.join(" ")
            : judged.switchedOn === 0
              ? "No size is switched on. Open the design in the list below, tick the sizes to sell under “Uploaded artwork: sizes” and choose how the artwork sits on each. Until then it cannot be published or bought."
              : null,
      });
      setRights(false);
      setTitle("");
      setMaterialFinish("");
      setDescription("");
      setTitleVi("");
      setDescriptionVi("");
      setArtistId("");
      setStyleIds([]);
      setSpecialtyIds([]);
      if (proofInput.current) proofInput.current.value = "";
      setTicked({});
      setModes({});
      setPublish(false);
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
          {/* "Made by" comes first: the server decides from it whether the words typed below may
              be sent for a draft translation, so it is chosen before anything is typed (review L1). */}
          {props.artists.length > 0 && (
            <div className="md:col-span-2 rounded border border-outline-variant px-4 py-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor={`${id}-artist`} className={ADMIN_LABEL}>
                  Made by
                </label>
                <select
                  id={`${id}-artist`}
                  value={artistId}
                  onChange={(event) => setArtistId(event.target.value)}
                  className={ADMIN_FIELD}
                >
                  <option value="">{SHOP_OWN_DESIGN_LABEL}</option>
                  {props.artists.map((artist) => (
                    <option key={artist.id} value={artist.id}>
                      {artist.name}
                      {artist.handMadeAgreed ? "" : " (hand-made confirmation not recorded)"}
                    </option>
                  ))}
                </select>
              </div>
              {artistId !== "" && (
                <>
                  <fieldset className="md:col-span-2">
                    <legend className={ADMIN_LABEL}>Styles of this work (at least one)</legend>
                    <div className="flex flex-wrap gap-x-6">
                      {props.artLists.styles.map((value) => (
                        <label key={value.id} className="inline-flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                          <input
                            type="checkbox"
                            checked={styleIds.includes(value.id)}
                            onChange={(event) =>
                              setStyleIds((now) => withArtListTick(now, value.id, event.target.checked))
                            }
                            className="mt-1"
                          />
                          {value.nameEn}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {props.artLists.specialties.length > 0 && (
                    <fieldset className="md:col-span-2">
                      <legend className={ADMIN_LABEL}>Specialties of this work (optional)</legend>
                      <div className="flex flex-wrap gap-x-6">
                        {props.artLists.specialties.map((value) => (
                          <label key={value.id} className="inline-flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                            <input
                              type="checkbox"
                              checked={specialtyIds.includes(value.id)}
                              onChange={(event) =>
                                setSpecialtyIds((now) => withArtListTick(now, value.id, event.target.checked))
                              }
                              className="mt-1"
                            />
                            {value.nameEn}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  <div className="md:col-span-2">
                    <label htmlFor={`${id}-proof`} className={ADMIN_LABEL}>
                      Proof picture (private)
                    </label>
                    <input
                      ref={proofInput}
                      id={`${id}-proof`}
                      type="file"
                      accept={UPLOAD_SOURCE_TYPES.join(",")}
                      className="block w-full font-body-md text-body-md text-on-surface file:mr-4 file:min-h-11 file:rounded file:border file:border-outline-variant file:bg-surface-container-lowest file:px-4 file:font-label-caps file:text-label-caps file:uppercase"
                    />
                    <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                      A photo of the original, or of the work in progress, sent by the artist. Kept privately as your
                      record that the work was made by hand; never shown on the site. Needed before the design can be
                      published. The artwork and the proof are never sent to an AI service.
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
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
          {props.vietnameseAvailable ? (
            <>
              <div className="md:col-span-2">
                <label htmlFor={`${id}-title-vi`} className={ADMIN_LABEL}>
                  Vietnamese title (optional)
                </label>
                <input
                  id={`${id}-title-vi`}
                  lang="vi"
                  value={titleVi}
                  onChange={(event) => setTitleVi(event.target.value)}
                  maxLength={VIETNAMESE_NAME_MAX}
                  className={ADMIN_FIELD}
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor={`${id}-description-vi`} className={ADMIN_LABEL}>
                  Vietnamese description (optional)
                </label>
                <textarea
                  id={`${id}-description-vi`}
                  lang="vi"
                  value={descriptionVi}
                  onChange={(event) => setDescriptionVi(event.target.value)}
                  maxLength={VIETNAMESE_DESCRIPTION_MAX}
                  rows={3}
                  className={`${ADMIN_FIELD} h-auto py-2`}
                />
                <p className="font-body-md text-body-md text-on-surface-variant mt-1">
                  Shown on the Vietnamese pages (/vi). Left empty, those pages show the English text.
                </p>
              </div>
              <TranslateToVietnamese
                className="md:col-span-2"
                owner={{ form: "new-design", artistId }}
                english={() => ({ title, description })}
                vietnamese={() => ({ title: titleVi, description: descriptionVi })}
                onDraft={(draft) => {
                  setTitleVi(draft.title);
                  setDescriptionVi(draft.description);
                }}
              />
              {artistId !== "" && (
                // An artist's work: the words may be drafted, the artwork and proof are never sent.
                <p className="md:col-span-2 font-body-md text-body-md text-on-surface-variant">{ARTIST_TEXT_TRANSLATE_NOTE}</p>
              )}
            </>
          ) : (
            <p className="md:col-span-2 font-body-md text-body-md text-on-surface-variant">
              The Vietnamese title and description cannot be stored right now, so they are not asked for here. You
              can type them on the design after saving, once they can be read again.
            </p>
          )}
          <div>
            <label htmlFor={`${id}-product`} className={ADMIN_LABEL}>
              Product
            </label>
            <select
              id={`${id}-product`}
              value={productId}
              onChange={(event) => {
                setProductId(event.target.value);
                // Another product has other sizes: the ticks start again.
                setTicked({});
                setModes({});
              }}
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
          edges trimmed: you choose which, per size{props.mode === "create" ? ", below" : ", after saving"}.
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
          ) : props.mode === "replace" ? (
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
          ) : (
            <fieldset className="space-y-1">
              <legend className={ADMIN_LABEL}>Sizes to sell (tick at least one)</legend>
              {fits.map((fit) => {
                const option = options.find((entry) => entry.variantId === fit.variantId);
                const on = fit.known && (ticked[fit.variantId] ?? fit.defaultOn);
                const mode = modes[fit.variantId] === "fill" ? "fill" : "fit";
                const ppi = mode === "fill" ? fit.ppiFill : fit.ppiFit;
                return (
                  <div key={fit.variantId} className="border-t border-surface-variant pt-2">
                    <label className="flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={!fit.known || busy !== null}
                        onChange={(event) => setTicked((before) => ({ ...before, [fit.variantId]: event.target.checked }))}
                        className="w-5 h-5 mt-0.5 accent-black"
                      />
                      <span>
                        <span className="font-semibold">
                          {option?.label ?? fit.name}
                          {option ? ` · ${option.price}` : ""}
                        </span>
                        <br />
                        <span className={fit.defaultOn ? "text-on-surface" : "text-on-surface-variant"}>{fitSentence(fit)}</span>
                      </span>
                    </label>
                    {on && fit.known && !fit.shapeMatches && (
                      <div className="pl-7 flex flex-col">
                        <label className="inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                          <input
                            type="radio"
                            name={`${id}-mode-${fit.variantId}`}
                            checked={mode === "fit"}
                            onChange={() => setModes((before) => ({ ...before, [fit.variantId]: "fit" }))}
                            className="w-5 h-5 accent-black"
                          />
                          {FIT_CHOICE_LABEL}
                        </label>
                        <label className="inline-flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface">
                          <input
                            type="radio"
                            name={`${id}-mode-${fit.variantId}`}
                            checked={mode === "fill"}
                            onChange={() => setModes((before) => ({ ...before, [fit.variantId]: "fill" }))}
                            className="w-5 h-5 accent-black"
                          />
                          {fillChoiceLabel(fit)}
                        </label>
                      </div>
                    )}
                    {on && ppi !== null && ppi < PRINT_MIN_PPI && (
                      <p className="pl-7 font-body-md text-body-md text-error">
                        Warning: this size would be sold with fewer than {PRINT_MIN_PPI} pixels per inch. It may look soft.
                      </p>
                    )}
                  </div>
                );
              })}
              <p className="font-body-md text-body-md text-on-surface-variant pt-1">
                {wanted.length} of {fits.length} ticked. Prices are the single-sided prices from Catalog, Products &amp;
                Prices; a design has no price of its own.
              </p>
            </fieldset>
          )}
          <p className="font-body-md text-body-md text-on-surface-variant">
            A size is {props.mode === "create" ? "ticked" : "switched on"} by itself only when the artwork&rsquo;s shape
            matches it (at most 3% would be trimmed) and it has at least 150 pixels per inch. The sizes are checked
            again against the stored print file after saving.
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

      {props.mode === "create" && (
        <label className="md:col-span-2 inline-flex items-start gap-2 min-h-11 font-body-md text-body-md text-on-surface">
          <input
            type="checkbox"
            checked={publish}
            onChange={(event) => setPublish(event.target.checked)}
            className="w-5 h-5 mt-0.5 accent-black"
          />
          <span>
            Publish now (show it in the shop as soon as it is saved).{" "}
            <span className="text-on-surface-variant">Left unticked, the design is saved hidden and you publish it from the list below.</span>
          </span>
        </label>
      )}

      <div className="md:col-span-2 flex flex-wrap items-center gap-4">
        <button type="button" onClick={() => void submit()} disabled={busy !== null || !chosen} className={`${ADMIN_BUTTON} disabled:opacity-60`}>
          {busy ?? (props.mode === "replace" ? "Replace image" : publish ? "Save and publish" : "Save hidden")}
        </button>
        {props.mode === "create" && (
          <span className="font-body-md text-body-md text-on-surface-variant">
            {publish
              ? "The design is shown in the shop once it is saved, sold as it is in the ticked sizes."
              : "The design is not shown in the shop until you publish it."}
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

/** The proof picture, drawn again at a size the server accepts (camera data is left behind) and sent. */
async function sendProof(designId: string, file: File): Promise<void> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    let scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const size = { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) };
      const drawn = await draw(bitmap, size, "image/jpeg");
      if (drawn.size <= ARTIST_PROOF_MAX_BYTES - 64 * 1024) {
        blob = drawn;
        break;
      }
      scale *= 0.8;
    }
    if (!blob) throw new Error("The proof picture could not be made small enough to store.");
    const form = new FormData();
    form.set("image", blob, "proof");
    const response = await fetch(`/api/admin/catalog/designs/${designId}/proof`, { method: "POST", body: form });
    const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    if (!response.ok || !body || body.ok !== true) throw new Error(body?.message ?? "The proof picture could not be saved.");
  } finally {
    bitmap.close();
  }
}
