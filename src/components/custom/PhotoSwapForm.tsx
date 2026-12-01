"use client";

import { useId, useState } from "react";
import { PhotoTicketField } from "./PhotoTicketField";

const QUIET_BUTTON =
  "inline-flex items-center justify-center min-h-12 border border-outline text-primary px-8 py-3 rounded font-label-caps text-label-caps uppercase hover:bg-surface-container-high transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";

/**
 * "Use a different photo" on the private page of a Personalized request. The photo is
 * uploaded on its own first; the form then carries its sealed ticket, the page's upload
 * session and the link token. The server checks all three again. Every sentence is passed in.
 */
export function PhotoSwapForm({
  action,
  token,
  uploadSession,
  maxPhotos,
  label,
  help,
  button,
  lang,
}: {
  action: (formData: FormData) => Promise<void>;
  token: string;
  uploadSession: string;
  maxPhotos: number;
  label: string;
  help: string;
  button: string;
  /** The language the page is being read in, when its address says so; kept through the form. */
  lang?: string;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="uploadSession" value={uploadSession} />
      {lang ? <input type="hidden" name="lang" value={lang} /> : null}
      <PhotoTicketField
        inputId={`${uid}-swap`}
        label={label}
        help={help}
        maxPhotos={maxPhotos}
        uploadSession={uploadSession}
        onBusyChange={setBusy}
        onCountChange={setCount}
      />
      <button type="submit" disabled={busy || count === 0} className={QUIET_BUTTON}>
        {button}
      </button>
    </form>
  );
}
