"use client";

// Admin only: the "Translate to Vietnamese" button beside an artist's two bios (Admin,
// Artists). Thi Bút provides the translation for its artists (founder's decision, 19
// December 2026, evening); the rules are in src/lib/design-help/translate.ts. One press
// sends only the English bio that is in the form right now, never the artist's name, a
// picture or a proof. The answer is put into the Vietnamese bio as a draft the administrator
// can edit. Nothing is stored here: the form's own Save stores it. When the English is
// changed after a draft was made, the note says the Vietnamese may no longer match; nothing
// is sent again.
import { useRef, useState } from "react";
import { translateArtistBioAction } from "@/app/adm/admin/(panel)/artists/translate-bio-actions";
import { ADMIN_BUTTON } from "@/components/admin/AdminNotice";
import { ARTIST_TEXT_TRANSLATE_NOTE } from "@/lib/artists/artist";
import {
  TRANSLATE_BIO_HINT,
  TRANSLATE_BUTTON_LABEL,
  TRANSLATE_DRAFT_NOTE,
  TRANSLATE_STALE_NOTE,
} from "@/lib/design-help/translate";

function areaById(id: string): HTMLTextAreaElement | null {
  const element = document.getElementById(id);
  return element instanceof HTMLTextAreaElement ? element : null;
}

type Props = {
  className?: string;
  /** Which artist this form holds: the artist's id, or "" for an artist being added. Required. */
  artistId: string;
  /** The ids of the English and the Vietnamese bio fields of this form. */
  ids: { bio: string; bioVi: string };
};

export function TranslateBioToVietnamese({ className, artistId, ids }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(false);
  const [changed, setChanged] = useState(false);
  const watched = useRef<string | null>(null);
  const watching = useRef(false);

  const press = async () => {
    if (busy) return;
    setError(null);
    const english = areaById(ids.bio)?.value ?? "";
    if (english.trim().length === 0) {
      setError("Type the English bio first. Nothing was sent.");
      return;
    }
    const target = areaById(ids.bioVi);
    if ((target?.value ?? "").trim() && !window.confirm("Replace the Vietnamese bio that is in the field now with a new draft translation?")) {
      return;
    }
    setBusy(true);
    try {
      const result = await translateArtistBioAction({ bio: english }, { form: "artist-bio", artistId });
      if (!result.ok) {
        // The field is left exactly as it was.
        setError(result.message);
        return;
      }
      if (target) target.value = result.bio;
      setDraft(true);
      setChanged(false);
      watched.current = english;
      if (!watching.current) {
        watching.current = true;
        areaById(ids.bio)?.addEventListener("input", () =>
          setChanged(watched.current !== null && watched.current.trim() !== (areaById(ids.bio)?.value ?? "").trim())
        );
      }
    } catch {
      setError("The translation could not be asked for. Sign in again and retry. The Vietnamese bio was left as it was.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={className}>
      <button type="button" onClick={() => void press()} disabled={busy} className={`${ADMIN_BUTTON} disabled:opacity-60`}>
        {busy ? "Translating…" : TRANSLATE_BUTTON_LABEL}
      </button>
      <p className="font-body-md text-body-md text-on-surface-variant mt-1">{TRANSLATE_BIO_HINT}</p>
      <p className="font-body-md text-body-md text-on-surface-variant mt-1">{ARTIST_TEXT_TRANSLATE_NOTE}</p>
      {draft && !error && (
        <p role="status" className="mt-2 rounded bg-error-container text-on-error-container px-3 py-2 font-body-md text-body-md">
          {changed ? TRANSLATE_STALE_NOTE : TRANSLATE_DRAFT_NOTE}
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
