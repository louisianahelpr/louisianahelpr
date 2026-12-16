/**
 * JOB-222 (Jobs deep audit 12-03): which open jobs a boost can be sold for. create-boost-payment checked only
 * status 'open' and an active boost, so it would take money to boost a job no Helpr can see: never paid (not
 * listed), a listing past its expires_at, or a job whose start has passed (nobody can be hired for it). The app
 * hides Boost in those cases; this is the server's own check.
 *
 * Pure: no I/O, so src/test reads it directly. "Listed" is public.job_payment_is_listed (20261027185146); the start
 * rule is public.job_offer_cutoff's twin (quoteJobPayable.ts): the date and start time in America/Chicago, or the
 * end of the day when there is no start time.
 */
import { jobLocalStartMs } from "./cancellationFee.ts";

export interface BoostableJob {
  payment_status: string | null;
  expires_at: string | null;
  date_needed: string | null;
  start_time: string | null;
}

/** public.job_payment_is_listed: funded or a held card. */
export const LISTED_PAYMENT_STATUSES: readonly string[] = ["escrow", "payout_pending", "released", "held"];

function startCutoffMs(dateNeeded: string | null, startTime: string | null): number | null {
  if (!dateNeeded) return null;
  if (startTime) return jobLocalStartMs(dateNeeded, startTime);
  const [y, m, d] = dateNeeded.split("-").map(Number);
  const next = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 1));
  return jobLocalStartMs(next.toISOString().slice(0, 10), "00:00");
}

/** The member-facing reason this open job cannot be boosted, or null when it can. */
export function boostRefusal(job: BoostableJob, now: number = Date.now()): string | null {
  if (!LISTED_PAYMENT_STATUSES.includes(job.payment_status ?? "")) {
    return "This job isn't posted yet. Finish paying for it first, then you can boost it.";
  }
  if (job.expires_at && new Date(job.expires_at).getTime() <= now) {
    return "This listing has closed, so a boost wouldn't reach anyone.";
  }
  const cutoff = startCutoffMs(job.date_needed, job.start_time);
  if (cutoff !== null && Number.isFinite(cutoff) && cutoff <= now) {
    return "This job's start time has passed. Pick a new date before boosting it.";
  }
  return null;
}
