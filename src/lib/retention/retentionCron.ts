import { inngest } from "@/lib/inngest";
import type { RetentionSweepResult } from "./retentionSweep";

/**
 * The daily retention job (security audit SEC-M2). Runs the same pass as the founder's
 * "Delete expired files" button, every day at 08:30 UTC (about 2:30 in the morning in
 * Chicago), a few rounds while work remains. It needs the Inngest app to be connected to the
 * live site; the button keeps working either way.
 */
export const RETENTION_CRON = "30 8 * * *";
/** At most this many passes a day; each pass is bounded by the batch sizes of its parts. */
export const RETENTION_MAX_ROUNDS = 5;

export interface RetentionStepRunner {
  run<T>(id: string, fn: () => Promise<T> | T): Promise<T>;
}

export interface RetentionJobSummary {
  rounds: number;
  files: number;
  orphans: number;
  sampleImages: number;
  failed: number;
  remaining: number;
  partsFailed: string[];
}

/**
 * Pure apart from `sweep`: runs passes until nothing remains, a pass removes nothing (the
 * rest is files a store keeps refusing; they are tried again tomorrow), or the round limit.
 */
export async function executeDailyRetention(params: {
  step: RetentionStepRunner;
  sweep: () => Promise<RetentionSweepResult>;
  maxRounds?: number;
}): Promise<RetentionJobSummary> {
  const maxRounds = params.maxRounds ?? RETENTION_MAX_ROUNDS;
  const summary: RetentionJobSummary = {
    rounds: 0,
    files: 0,
    orphans: 0,
    sampleImages: 0,
    failed: 0,
    remaining: 0,
    partsFailed: [],
  };
  for (let round = 1; round <= maxRounds; round += 1) {
    const pass = await params.step.run(`retention-pass-${round}`, params.sweep);
    summary.rounds = round;
    summary.files += pass.files;
    summary.orphans += pass.orphans;
    summary.sampleImages += pass.sampleImages;
    summary.failed = pass.failed;
    summary.remaining = pass.remaining;
    for (const name of pass.partsFailed) {
      if (!summary.partsFailed.includes(name)) summary.partsFailed.push(name);
    }
    const removed = pass.files + pass.orphans + pass.sampleImages;
    if (pass.remaining === 0 || removed === 0) break;
  }
  // Counts and part names only: never a file name, a request or anything about a customer.
  console.info(
    `[retention] rounds=${summary.rounds} files=${summary.files} orphans=${summary.orphans} samples=${summary.sampleImages} failed=${summary.failed} remaining=${summary.remaining}${
      summary.partsFailed.length > 0 ? ` partsFailed=${summary.partsFailed.join(",")}` : ""
    }`
  );
  return summary;
}

export const dailyRetentionSweep = inngest.createFunction(
  {
    id: "daily-retention-sweep",
    name: "Daily Retention Sweep (customer files, samples, sign-in rows)",
    triggers: [{ cron: RETENTION_CRON }],
  },
  async ({ step }) => {
    const { runRetentionSweep } = await import("./retentionSweep");
    return executeDailyRetention({
      step: {
        run: async <T,>(id: string, fn: () => Promise<T> | T): Promise<T> =>
          (await step.run(id, fn)) as T,
      },
      sweep: runRetentionSweep,
    });
  }
);
