"use client";

// "I confirm and accept" on the studio's Account page. The form carries the version of the
// wording the server drew; the server records an acceptance only for that exact wording.
import { useActionState, useId } from "react";
import {
  AGREEMENT_TICK_FIELD,
  AGREEMENT_VERSION_FIELD,
  INITIAL_AGREEMENT_STATE,
  type StudioAgreementState,
} from "@/lib/artists/studioForms";

const BUTTON =
  "inline-flex items-center justify-center min-h-11 bg-primary text-on-primary px-6 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";

export default function StudioAgreementForm({
  action,
  version,
  tick,
  accept,
}: {
  action: (state: StudioAgreementState, formData: FormData) => Promise<StudioAgreementState>;
  /** The version of the wording shown above this form, worked out on the server. */
  version: string;
  tick: string;
  accept: string;
}) {
  const id = useId();
  const [state, formAction, pending] = useActionState(action, INITIAL_AGREEMENT_STATE);
  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name={AGREEMENT_VERSION_FIELD} value={version} />
      {state.error && (
        <p role="alert" className="p-3.5 rounded border border-error/30 bg-error-container font-body-md text-body-md text-on-error-container">
          {state.error}
        </p>
      )}
      <label htmlFor={`${id}-read`} className="flex items-start gap-3 font-body-md text-body-md text-on-surface min-h-11 py-2 cursor-pointer">
        <input id={`${id}-read`} type="checkbox" name={AGREEMENT_TICK_FIELD} required className="mt-1" />
        {tick}
      </label>
      <button type="submit" disabled={pending} className={BUTTON}>
        {accept}
      </button>
    </form>
  );
}
