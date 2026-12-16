export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateServerEnv } = await import("@/lib/env");
    validateServerEnv();
    // Said once when the server starts (security audit of 15 Dec 2026, SEC-H3 and SEC-M4).
    const { startUpWarnings } = await import("@/lib/payments/server-facts");
    for (const line of startUpWarnings()) console.warn(line);
  }
}
