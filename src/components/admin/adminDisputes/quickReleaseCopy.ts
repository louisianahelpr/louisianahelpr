import { formatPriceExact } from "@/lib/format";
import { helperTakeHomeDollars } from "@/lib/helperEarnings";
import { helperFeePercentOrLegacy } from "@/lib/legacyFeeFallback";
import type { DisputedJob } from "./types";

const usd = (n: number) => "$" + formatPriceExact(n);

/**
 * JOB-591: Quick Release's confirm said it "releases the escrowed $budget to <Helpr>", but the Helpr receives the
 * budget less the Helpr fee, floored to the dollar (helperTakeHomeDollars, the same figure the split panel and the
 * Helpr's own earnings show). The confirm now states both. A crew job keeps the plain sentence: its money is split
 * per member. Display only: what moves is decided by create-payment, unchanged.
 */
export function quickReleaseDescription(job: DisputedJob | undefined, helperName: string): string {
  const budget = job?.budget ?? 0;
  const tail = "and closes the dispute. This moves real money and can't be undone here.";
  if (!job || job.is_group_job) return `This releases the escrowed ${usd(budget)} to ${helperName} ${tail}`;
  const takeHome = helperTakeHomeDollars(job, helperFeePercentOrLegacy(job.helper_fee_percent));
  const fee = Math.max(0, budget - takeHome);
  return `This releases the escrowed ${usd(budget)}: ${helperName} receives ${usd(takeHome)} after the ${usd(fee)} Helpr fee, ${tail}`;
}
