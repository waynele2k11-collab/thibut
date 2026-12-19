"use client";

// Admin only: the "Translate to Vietnamese" button beside the Vietnamese title and
// description of a catalog form (Catalog, Buy Now and Designs). The one case in which an AI
// service writes text, by the founder's decision of 17 December 2026; the rules are in
// src/lib/design-help/translate.ts. One press sends only the English title and description
// that are in the form right now. The answer is put into the two Vietnamese fields as a
// draft the administrator can edit. Nothing is stored here: the form's own Save stores it.
// When the English is changed after a draft was made, the note under the button says the
// Vietnamese may no longer match (review L5). It only says so: nothing is sent again.
import { useRef, useState } from "react";
import { translateCatalogTextAction } from "@/app/adm/admin/(panel)/catalog/translate-actions";
import { ADMIN_BUTTON } from "@/components/admin/AdminNotice";
import {
  TRANSLATE_BUTTON_LABEL,
  TRANSLATE_DRAFT_NOTE,
  TRANSLATE_HINT,
  TRANSLATE_STALE_NOTE,
  englishChangedSince,
} from "@/lib/design-help/translate";

type Field = HTMLInputElement | HTMLTextAreaElement;

function fieldById(id: string): Field | null {
  const element = document.getElementById(id);
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : null;
}

type Props = {
  className?: string;
  /**
   * The design this form edits, when it has one. The server refuses the draft for a design
   * that belongs to an artist (an artist's words are never sent to an AI service).
   */
  designId?: string;
  /** The artist chosen in the upload form, when one is: the server then refuses the draft. */
  artistId?: string;
} & (
  | {
      /** A form drawn on the server: the four fields are found by their ids. */
      ids: { title: string; description: string; titleVi: string; descriptionVi: string };
    }
  | {
      /** A form that keeps its fields in state: it hands over the English and takes the draft. */
      english: () => { title: string; description: string };
      vietnamese: () => { title: string; description: string };
      onDraft: (draft: { title: string; description: string }) => void;
    }
);

export function TranslateToVietnamese(props: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(false);
  // The English the draft in the fields was made from, to tell when it has been changed since.
  const [translatedFrom, setTranslatedFrom] = useState<{ title: string; description: string } | null>(null);
  // A server-drawn form keeps its fields outside React: its two English fields are listened
  // to from the first draft on, and `changed` says what the listener found.
  const [changed, setChanged] = useState(false);
  const watched = useRef<{ title: string; description: string } | null>(null);
  const watching = useRef(false);

  const press = async () => {
    if (busy) return;
    setError(null);
    const english =
      "ids" in props
        ? { title: fieldById(props.ids.title)?.value ?? "", description: fieldById(props.ids.description)?.value ?? "" }
        : props.english();
    if (english.title.trim().length < 3) {
      setError("Type the English title first. Nothing was sent.");
      return;
    }
    const current =
      "ids" in props
        ? { title: fieldById(props.ids.titleVi)?.value ?? "", description: fieldById(props.ids.descriptionVi)?.value ?? "" }
        : props.vietnamese();
    if (
      (current.title.trim() || current.description.trim()) &&
      !window.confirm("Replace the Vietnamese text that is in the two fields now with a new draft translation?")
    ) {
      return;
    }
    setBusy(true);
    try {
      const result = await translateCatalogTextAction(
        { title: english.title, description: english.description },
        { designId: props.designId, artistId: props.artistId }
      );
      if (!result.ok) {
        // The fields are left exactly as they were.
        setError(result.message);
        return;
      }
      if ("ids" in props) {
        const title = fieldById(props.ids.titleVi);
        const description = fieldById(props.ids.descriptionVi);
        if (title) title.value = result.title;
        // An empty English description gives no Vietnamese one: what was there is left alone.
        if (description && english.description.trim()) description.value = result.description;
      } else {
        props.onDraft({ title: result.title, description: english.description.trim() ? result.description : current.description });
      }
      setDraft(true);
      setTranslatedFrom(english);
      setChanged(false);
      if ("ids" in props) {
        watched.current = english;
        if (!watching.current) {
          watching.current = true;
          const { title: titleId, description: descriptionId } = props.ids;
          const compare = () =>
            setChanged(
              englishChangedSince(watched.current, {
                title: fieldById(titleId)?.value ?? "",
                description: fieldById(descriptionId)?.value ?? "",
              })
            );
          fieldById(titleId)?.addEventListener("input", compare);
          fieldById(descriptionId)?.addEventListener("input", compare);
        }
      }
    } catch {
      setError("The translation could not be asked for. Sign in again and retry. The Vietnamese fields were left as they were.");
    } finally {
      setBusy(false);
    }
  };

  const stale = "ids" in props ? changed : englishChangedSince(translatedFrom, props.english());

  return (
    <div className={props.className}>
      <button type="button" onClick={() => void press()} disabled={busy} className={`${ADMIN_BUTTON} disabled:opacity-60`}>
        {busy ? "Translating…" : TRANSLATE_BUTTON_LABEL}
      </button>
      <p className="font-body-md text-body-md text-on-surface-variant mt-1">{TRANSLATE_HINT}</p>
      {draft && !error && (
        <p role="status" className="mt-2 rounded bg-error-container text-on-error-container px-3 py-2 font-body-md text-body-md">
          {stale ? TRANSLATE_STALE_NOTE : TRANSLATE_DRAFT_NOTE}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 font-body-md text-body-md text-error">
          {error}
        </p>
      )}
    </div>
  );
}
