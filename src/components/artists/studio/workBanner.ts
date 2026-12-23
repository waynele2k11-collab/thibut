import type { Dictionary } from "@/i18n/dictionaries";
import { isWorkErrorCode, isWorkNoticeCode } from "@/lib/artists/workSubmission";

type StudioStrings = Dictionary["studio"];

/**
 * Resolves closed-set query-string notice codes to trusted dictionary strings (W1-M6).
 * Unknown or arbitrary URL values are ignored so untrusted text is never shown in studio banners.
 */
export function resolveWorkNotice(code: string | undefined, s: StudioStrings): string | null {
  if (!isWorkNoticeCode(code)) return null;
  switch (code) {
    case "draft-saved":
      return s.worksDraftSaved;
    case "submitted":
      return s.worksSubmittedNotice;
    case "withdrawn":
      return s.worksWithdrawnSuccess;
  }
}

export function resolveWorkError(code: string | undefined, s: StudioStrings): string | null {
  if (!isWorkErrorCode(code)) return null;
  switch (code) {
    case "title":
      return s.worksErrTitle;
    case "title-vi":
      return s.worksErrTitleVi;
    case "description":
      return s.worksErrDescription;
    case "style":
      return s.worksErrStyle;
    case "not-found":
      return s.worksErrNotFound;
    case "locked":
      return s.worksErrLocked;
    case "missing-artwork":
      return s.worksErrMissingArtwork;
    case "missing-proof":
      return s.worksErrMissingProof;
    case "declaration":
      return s.worksErrNeedsDeclaration;
    case "confirmation-withdrawn":
      return s.worksErrConfirmationWithdrawn;
    case "unavailable":
      return s.worksUnavailable;
    case "already-closed":
      return s.worksErrAlreadyClosed;
    case "not-saved":
      return s.worksErrNotSaved;
  }
}
