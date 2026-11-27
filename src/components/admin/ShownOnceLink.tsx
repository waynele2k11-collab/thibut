"use client";

import { useEffect } from "react";

/**
 * Shows the customer's new private link to the admin once. As soon as it is on screen the
 * server is told to forget it, so a reload (or anyone opening the page later) sees nothing.
 * The link stays visible here until the admin leaves or reloads the page.
 */
export function ShownOnceLink({ link, forgetUrl }: { link: string; forgetUrl: string }) {
  useEffect(() => {
    void fetch(forgetUrl, { method: "POST", credentials: "same-origin", cache: "no-store" }).catch(() => undefined);
  }, [forgetUrl]);
  return <p className="font-body-md text-body-md text-on-surface break-all">{link}</p>;
}
