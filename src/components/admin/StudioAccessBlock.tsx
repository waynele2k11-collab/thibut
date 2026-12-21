// Admin, Artists, one artist: the studio access block (stage A2 of the artist area). Drawn on
// the server, English only. It shows no sign-in code and no session token: only whether the
// artist may sign in, with which address, and what they accepted.
import { ADMIN_BUTTON, ADMIN_FIELD, ADMIN_LABEL } from "@/components/admin/AdminNotice";
import {
  STUDIO_EMAIL_MISSING_TEXT,
  STUDIO_MIGRATION_TEXT,
  STUDIO_SECRET_MISSING_TEXT,
  type StudioLocale,
} from "@/lib/artists/studio";
import type { AdminStudioRead } from "@/lib/artists/studioStore";

const WHEN = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const when = (at: Date | null): string => (at ? `${WHEN.format(at)} UTC` : "never");

export function StudioAccessBlock({
  artistId,
  read,
  prefill,
  secretReady,
  emailReady,
  inviteAction,
  suspendAction,
  clearLockAction,
}: {
  artistId: string;
  read: AdminStudioRead;
  /** The address and language of the artist's approved application, when there is one. */
  prefill: { email: string; locale: StudioLocale } | null;
  secretReady: boolean;
  emailReady: boolean;
  inviteAction: (formData: FormData) => Promise<void>;
  suspendAction: (formData: FormData) => Promise<void>;
  clearLockAction: (formData: FormData) => Promise<void>;
}) {
  const alert = "rounded border border-error bg-error-container text-on-error-container px-4 py-3 font-body-md text-body-md";
  const text = "font-body-md text-body-md text-on-surface";
  const hint = "font-body-md text-body-md text-on-surface-variant";
  if (!read.ok) {
    return (
      <p role="alert" className={alert}>
        {read.missing ? STUDIO_MIGRATION_TEXT : "Studio access could not be read just now. Reload this page."}
      </p>
    );
  }
  const access = read.access;
  const agreement = read.agreement;
  const ready = secretReady && emailReady;
  const email = access?.email ?? prefill?.email ?? "";
  const locale: StudioLocale = access?.locale ?? prefill?.locale ?? "vi";
  return (
    <div className="space-y-4">
      {!secretReady && (
        <p role="alert" className={alert}>
          {STUDIO_SECRET_MISSING_TEXT}
        </p>
      )}
      {!emailReady && (
        <p role="alert" className={alert}>
          {STUDIO_EMAIL_MISSING_TEXT}
        </p>
      )}
      {access?.lockedUntil && (
        <div role="alert" className={`${alert} space-y-3`}>
          <p>
            Sign-in is paused until {when(access.lockedUntil)}: three sign-in codes for this artist were used up by wrong
            tries within a day{access.lockedAt ? ` (paused on ${when(access.lockedAt)})` : ""}. Nobody was signed in by
            it, and sessions that were already open keep working. This can be the artist mistyping, or someone else
            guessing: if you did not expect it, confirm the address with the artist before clearing.
          </p>
          <form action={clearLockAction}>
            <input type="hidden" name="artistId" value={artistId} />
            <button type="submit" className={ADMIN_BUTTON}>
              Clear lock
            </button>
          </form>
        </div>
      )}
      {access ? (
        <dl className={`${text} grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1`}>
          <div>
            <dt className="inline text-on-surface-variant">Access: </dt>
            <dd className="inline">{access.status === "ACTIVE" ? "on" : `suspended`}</dd>
          </div>
          <div>
            <dt className="inline text-on-surface-variant">Sign-in address: </dt>
            <dd className="inline">{access.email}</dd>
          </div>
          <div>
            <dt className="inline text-on-surface-variant">Invitations sent: </dt>
            <dd className="inline">
              {access.invitationsSent}, last on {when(access.invitedAt)}
            </dd>
          </div>
          <div>
            <dt className="inline text-on-surface-variant">Last sign-in: </dt>
            <dd className="inline">{when(access.lastSignInAt)}</dd>
          </div>
          <div>
            <dt className="inline text-on-surface-variant">Open sessions: </dt>
            <dd className="inline">{access.openSessions}</dd>
          </div>
          <div>
            <dt className="inline text-on-surface-variant">Agreement: </dt>
            <dd className="inline">{agreement ? `accepted ${when(agreement.acceptedAt)} (${agreement.version})` : "not accepted yet"}</dd>
          </div>
        </dl>
      ) : (
        <p className={hint}>
          This artist has no studio access. Inviting gives them a sign-in at thibut.com/studio with a one-time code sent
          to the address below; there is no password. They can then propose profile changes, which wait for your approval.
        </p>
      )}
      <form action={inviteAction} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
        <input type="hidden" name="artistId" value={artistId} />
        <div className="md:col-span-2">
          <label htmlFor="studio-email" className={ADMIN_LABEL}>
            The artist’s own email address
          </label>
          <input id="studio-email" name="email" type="email" required maxLength={254} defaultValue={email} autoComplete="off" className={ADMIN_FIELD} />
        </div>
        <div>
          <label htmlFor="studio-locale" className={ADMIN_LABEL}>
            Language of emails
          </label>
          <select id="studio-locale" name="locale" defaultValue={locale} className={ADMIN_FIELD}>
            <option value="vi">Vietnamese</option>
            <option value="en">English</option>
          </select>
        </div>
        <div className="md:col-span-3 space-y-2">
          <button type="submit" disabled={!ready} className={`${ADMIN_BUTTON} disabled:opacity-60`}>
            {access ? (access.status === "ACTIVE" ? "Resend invitation" : "Invite to the studio again") : "Invite to the studio"}
          </button>
          <p className={hint}>
            {access
              ? "Changing the address here ends every open session of the artist at once; they sign in again with the new address."
              : "The address must not belong to another artist or to any account on this site."}
          </p>
        </div>
      </form>
      {access && access.status === "ACTIVE" && (
        <form action={suspendAction} className="space-y-2">
          <input type="hidden" name="artistId" value={artistId} />
          <button type="submit" className={ADMIN_BUTTON}>
            Suspend studio access
          </button>
          <p className={hint}>Ends every open session at once and stops new sign-ins. Nothing on the profile changes.</p>
        </form>
      )}
    </div>
  );
}
