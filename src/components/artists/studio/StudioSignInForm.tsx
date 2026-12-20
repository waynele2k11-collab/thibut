"use client";

// The studio's sign-in: first the invited email address, then the six-digit code that was
// sent to it. No password. The answer to "send me a code" is the same for every address.
import { useActionState, useId, useState } from "react";
import { INITIAL_SIGN_IN_STATE, type StudioSignInState } from "@/lib/artists/studioForms";

const LABEL = "block font-label-caps text-label-caps uppercase text-on-surface-variant";
const HINT = "font-body-md text-body-md text-on-surface-variant";
const FIELD =
  "w-full rounded border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 font-body-md text-body-md text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";
const BUTTON =
  "inline-flex items-center justify-center min-h-11 bg-primary text-on-primary px-6 rounded font-label-caps text-label-caps uppercase hover:bg-secondary hover:text-on-secondary transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary";

export interface StudioSignInWords {
  emailLabel: string;
  sendCode: string;
  codeLabel: string;
  codeHelp: string;
  signIn: string;
  startAgain: string;
}

type Action = (state: StudioSignInState, formData: FormData) => Promise<StudioSignInState>;

interface Props {
  requestCode: Action;
  verifyCode: Action;
  t: StudioSignInWords;
}

/** "Use a different address" starts the form again from its first step, with nothing kept. */
export default function StudioSignInForm(props: Props) {
  const [round, setRound] = useState(0);
  return <SignInSteps key={round} {...props} onStartAgain={() => setRound((value) => value + 1)} />;
}

function SignInSteps({ requestCode, verifyCode, t, onStartAgain }: Props & { onStartAgain: () => void }) {
  const id = useId();
  const [asked, askAction, asking] = useActionState(requestCode, INITIAL_SIGN_IN_STATE);
  const [tried, tryAction, trying] = useActionState(verifyCode, INITIAL_SIGN_IN_STATE);
  // The code step shows once a code was asked for; a failed try keeps it open. A closed
  // studio (the try answers with the first step and an error) goes back to the first step.
  const codeStep = asked.step === "code" && !(tried.error !== null && tried.step === "email");
  const error = tried.error ?? asked.error;

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="p-3.5 rounded border border-error/30 bg-error-container font-body-md text-body-md text-on-error-container">
          {error}
        </p>
      )}
      {!codeStep ? (
        <form action={askAction} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor={`${id}-email`} className={LABEL}>
              {t.emailLabel}
            </label>
            <input
              id={`${id}-email`}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              maxLength={254}
              className={FIELD}
            />
          </div>
          <button type="submit" disabled={asking} className={BUTTON}>
            {t.sendCode}
          </button>
        </form>
      ) : (
        <>
          {asked.notice && !tried.error && (
            <p role="status" className="p-3.5 rounded border border-primary bg-surface-container-lowest font-body-md text-body-md text-on-background">
              {asked.notice}
            </p>
          )}
          <form action={tryAction} className="space-y-4">
            <input type="hidden" name="email" value={asked.email} />
            <div className="space-y-2">
              <label htmlFor={`${id}-code`} className={LABEL}>
                {t.codeLabel}
              </label>
              <input
                id={`${id}-code`}
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 \-]{6,12}"
                required
                maxLength={12}
                aria-describedby={`${id}-code-help`}
                className={FIELD}
              />
              <p id={`${id}-code-help`} className={HINT}>
                {t.codeHelp}
              </p>
            </div>
            <button type="submit" disabled={trying} className={BUTTON}>
              {t.signIn}
            </button>
          </form>
          <button
            type="button"
            onClick={onStartAgain}
            className="min-h-11 font-label-caps text-label-caps uppercase text-secondary hover:underline cursor-pointer"
          >
            {t.startAgain}
          </button>
        </>
      )}
    </div>
  );
}
