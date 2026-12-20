import "server-only";
/**
 * The one question the public application form asks about the switch, on the page and again
 * in the action: are artist applications accepted right now, in this environment? The rules
 * are in applicationSwitch.ts.
 */
import prisma from "@/lib/prisma";
import { paymentsEnvironment, type PaymentsEnvironment } from "@/lib/payments/online-payments";
import {
  applicationSwitchStore,
  type ApplicationSwitchDb,
  type ApplicationSwitchRead,
  type ApplicationSwitchStore,
} from "./applicationSwitch";

let realStore: ApplicationSwitchStore | null = null;

export function applicationsSwitch(): ApplicationSwitchStore {
  realStore ??= applicationSwitchStore(
    () => prisma as unknown as ApplicationSwitchDb,
    (line) => console.error(line)
  );
  return realStore;
}

/** Which environment's switch this server reads and saves: each has its own stored position. */
export function applicationsEnvironment(): PaymentsEnvironment {
  return paymentsEnvironment();
}

/** The switch as stored for this environment. Never throws. */
export function applicationsSwitchState(): Promise<ApplicationSwitchRead> {
  return applicationsSwitch().load(applicationsEnvironment());
}

/** True when the form may be shown and sent. Never throws. */
export async function applicationsAccepted(): Promise<boolean> {
  return (await applicationsSwitchState()).open;
}
