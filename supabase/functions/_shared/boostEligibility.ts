// JOB-106 (Jobs deep audit 12-03): a boost is "24 hours at the top of the feed", so it is sold only for a job the
// feed can show (a listed payment, public.job_payment_is_listed) whose listing stays up for the whole boost.
// create-boost-payment checked only owner, status 'open' and not-already-boosted, so a poster could pay for a job
// nobody can see (unfunded, bank pending) or one that stops listing in 30 minutes.
//
// The listing close is open_jobs_browse's own cutoff (20261208035957): COALESCE(date_window_end, date_needed) at
// start_time, or the END of that day when there is no start time, in America/Chicago. A job with no date never
// closes on its own.
import { jobLocalStartMs } from "./cancellationFee.ts";
import { LISTED_PAYMENT_STATUSES } from "./listedPaymentStatus.ts";
import { BOOST_DURATION_HOURS } from "./productPrices.ts";

export type BoostJob = {
  payment_status?: string | null;
  date_needed?: string | null;
  date_window_end?: string | null;
  start_time?: string | null;
};

export const BOOST_NOT_LISTED = "Only a posted job that's still taking applicants can be boosted.";
export const boostClosesTooSoon = (hours: number = BOOST_DURATION_HOURS) =>
  `This job's listing closes in under ${hours} hours, so a boost wouldn't run its full time.`;

/** When the job stops listing (ms), or null when it has no date. */
export function listingClosesMs(job: BoostJob): number | null {
  const day = job.date_window_end || job.date_needed;
  if (!day) return null;
  if (job.start_time) return jobLocalStartMs(day, job.start_time);
  const [y, m, d] = day.split("-").map(Number);
  const next = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 1));
  return jobLocalStartMs(next.toISOString().slice(0, 10), null);
}

/** The refusal sentence, or null when the boost can run its full time on a listed job. */
export function boostRefusal(job: BoostJob, nowMs: number = Date.now()): string | null {
  if (!(LISTED_PAYMENT_STATUSES as readonly string[]).includes(String(job.payment_status ?? ""))) return BOOST_NOT_LISTED;
  const closes = listingClosesMs(job);
  if (closes !== null && Number.isFinite(closes) && closes - nowMs < BOOST_DURATION_HOURS * 3_600_000) {
    return closes <= nowMs ? BOOST_NOT_LISTED : boostClosesTooSoon();
  }
  return null;
}
