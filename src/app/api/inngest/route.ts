/**
 * INNGEST HTTP ROUTE HANDLER
 * Serves the Inngest dev server and signed cloud webhook endpoint.
 */
import { serve } from "inngest/next";
import { validateServerEnv } from "@/lib/env";
import { inngest, inngestFunctions } from "@/lib/inngest";
import { dailyRetentionSweep } from "@/lib/retention/retentionCron";

export const runtime = "nodejs";
export const maxDuration = 60;

validateServerEnv();

// The order, personalization and clean-up jobs, and the daily retention pass (SEC-M2).
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [...inngestFunctions, dailyRetentionSweep],
});
