import { ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import {
  VIETNAMESE_FORM_FIELDS,
  VIETNAMESE_KEEP_LABEL,
  VIETNAMESE_STALE_NOTE,
  vietnameseUnavailableNote,
  type StoredField,
  type VietnameseFieldState,
} from "@/lib/catalog/vietnameseText";

const HINT = "font-body-md text-body-md text-on-surface-variant mt-1";

/**
 * Put once inside a form that shows the Vietnamese fields. It tells the save that the fields
 * were drawn from what is really stored. A form without it (the stored text could not be
 * read, or an older page) leaves the stored Vietnamese text exactly as it is.
 */
export function VietnameseFieldsLoaded() {
  return <input type="hidden" name={VIETNAMESE_FORM_FIELDS.loaded} value="1" />;
}

/**
 * One optional Vietnamese field of an admin form (admin itself stays English).
 *
 * The field holds only what is stored. The shop's built-in wording is shown beside it as a
 * hint and is never the field's value, so saving the form for another reason does not store
 * it. Each field also posts what it was drawn with; the save stores a field only when it was
 * changed (planVietnameseChange in src/lib/catalog/vietnameseText.ts).
 */
export function VietnameseField({
  id,
  field,
  label,
  state,
  maxLength,
  multiline = false,
  className,
}: {
  id: string;
  field: StoredField;
  label: string;
  state: VietnameseFieldState;
  maxLength: number;
  multiline?: boolean;
  className?: string;
}) {
  const name = VIETNAMESE_FORM_FIELDS[field];
  const hintId = `${id}-hint`;
  const shared = {
    id,
    name,
    lang: "vi",
    defaultValue: state.value,
    maxLength,
    "aria-describedby": hintId,
  };
  return (
    <div className={className}>
      <label htmlFor={id} className={ADMIN_LABEL}>
        {label}
      </label>
      {multiline ? (
        <textarea {...shared} rows={3} className={`${ADMIN_FIELD} h-auto py-2`} />
      ) : (
        <input {...shared} className={ADMIN_FIELD} />
      )}
      <input type="hidden" name={`${name}Was`} value={state.value} />
      <div id={hintId}>
        {state.stale ? (
          <>
            <input type="hidden" name={`${name}Stale`} value="1" />
            <p role="note" className={`${HINT} text-on-error-container bg-error-container rounded px-3 py-2`}>
              {VIETNAMESE_STALE_NOTE}
            </p>
            <label className="mt-2 flex items-center gap-2 min-h-11 font-body-md text-body-md text-on-surface">
              <input type="checkbox" name={`${name}Keep`} className="w-5 h-5 accent-black" />
              {VIETNAMESE_KEEP_LABEL}
            </label>
          </>
        ) : state.value ? (
          <p className={HINT}>Shown on the Vietnamese pages (/vi). Empty it to stop using it.</p>
        ) : state.builtIn ? (
          <p className={HINT}>
            Empty. The Vietnamese pages show the built-in wording:{" "}
            <span lang="vi">&ldquo;{state.builtIn}&rdquo;</span>. Type here to replace it.
          </p>
        ) : (
          <p className={HINT}>Empty. The Vietnamese pages show the English text.</p>
        )}
      </div>
    </div>
  );
}

/** Shown in place of the Vietnamese fields when the stored text could not be read. */
export function VietnameseUnavailable({
  read,
  className,
}: {
  read: { missing: boolean };
  className?: string;
}) {
  return (
    <p role="note" className={`${HINT} ${className ?? ""}`}>
      {vietnameseUnavailableNote(read)}
    </p>
  );
}
