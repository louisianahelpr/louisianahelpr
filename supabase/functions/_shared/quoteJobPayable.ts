/**
 * Q2116 (lh-money-escrow@28a5ed3d7#2): a job booked from an agreed quote is a direct offer to the quoter
 * (book_accepted_quote). Paying it only makes sense while that offer can still be taken: the job open, the offer
 * pending, and the job's start not yet passed. Otherwise the payment lands on a job nobody can be hired into
 * (quote_job_funded_hires_quoter then has to cancel it for a refund), so create-payment refuses the checkout first.
 *
 * Pure: no I/O, so src/test reads it directly. The start rule is public.job_offer_cutoff's twin: the date and start
 * time in America/Chicago, or the end of the day when there is no start time.
 */
import { jobLocalStartMs } from "./cancellationFee.ts";

export interface QuoteJobPayState {
  status: string | null;
  direct_offer_status: string | null;
  helper_id: string | null;
  offered_to_helper_id: string | null;
  date_needed: string | null;
  start_time: string | null;
}

/** public.job_offer_cutoff in milliseconds: null without a date; no start time = midnight after the date. */
export function quoteOfferCutoffMs(dateNeeded: string | null, startTime: string | null): number | null {
  if (!dateNeeded) return null;
  if (startTime) return jobLocalStartMs(dateNeeded, startTime);
  const [y, m, d] = dateNeeded.split("-").map(Number);
  const next = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + 1));
  const iso = next.toISOString().slice(0, 10);
  return jobLocalStartMs(iso, "00:00");
}

export const QUOTE_OFFER_CLOSED = "This booking can't be paid for now: the offer to your Helpr has closed. Ask for quotes again to book this job.";
export const QUOTE_START_PASSED = "This job's start time has passed, so it can't be paid for now. Ask for quotes again with a new date.";

/**
 * Why a job booked as a direct offer to its quoter may not be paid for now, in the poster's words, or null when it may.
 * Only for a job linked to a quote request AND offered to a quoter: a request posted at the poster's own price is an
 * ordinary open job (no offered Helpr) and never reaches this.
 */
export function quoteJobPayRefusal(job: QuoteJobPayState, nowMs: number): string | null {
  if (!job.offered_to_helper_id) return null;
  if (job.status !== "open" || job.helper_id || job.direct_offer_status !== "pending") {
    return QUOTE_OFFER_CLOSED;
  }
  const cutoff = quoteOfferCutoffMs(job.date_needed, job.start_time);
  if (cutoff !== null && cutoff <= nowMs) return QUOTE_START_PASSED;
  return null;
}
