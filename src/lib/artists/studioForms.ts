/**
 * The states of the studio's forms (stage A2 of the artist area). Plain values a browser
 * component may import: no server code. A "use server" file may export functions only, so
 * these live here.
 */

/** The sign-in form: first the address, then the code. */
export interface StudioSignInState {
  step: "email" | "code";
  /** The address as typed, kept only so the second step can send it again. */
  email: string;
  notice: string | null;
  error: string | null;
}

export const INITIAL_SIGN_IN_STATE: StudioSignInState = { step: "email", email: "", notice: null, error: null };

/** The profile form. `values` echoes what was typed when the form is refused. */
export interface StudioProfileState {
  sent: boolean;
  error: string | null;
  values: Record<string, string> | null;
}

export const INITIAL_PROFILE_STATE: StudioProfileState = { sent: false, error: null, values: null };

export interface StudioAgreementState {
  accepted: boolean;
  error: string | null;
}

export const INITIAL_AGREEMENT_STATE: StudioAgreementState = { accepted: false, error: null };

/** The hidden field that carries the agreement wording's version the page showed. */
export const AGREEMENT_VERSION_FIELD = "agreementVersion";
export const AGREEMENT_TICK_FIELD = "agreementRead";

/** What the studio's picture route answers with when it refuses: the page says it in its own language. */
export type StudioPictureRefusal = "too-large" | "not-image" | "storage" | "not-saved";

/** The text values of a form, by name. Files and repeated names are left out. */
export function textFields(form: FormData): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string" && key.length <= 80 && !key.startsWith("$")) fields[key] = value.slice(0, 5000);
  }
  return fields;
}
