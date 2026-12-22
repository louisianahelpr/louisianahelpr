/**
 * FTU-1713: Boost is offered only once a job has had its chance: up for 12 hours with nobody applied. It used to be
 * on the row two minutes after posting, and beside a list of applicants the poster had not read yet.
 */
export const BOOST_OFFER_AFTER_HOURS = 12;

export function boostIsDue(job: { created_at?: string | null }, applicants: number, now: number = Date.now()): boolean {
  if (applicants > 0) return false;
  const posted = job.created_at ? Date.parse(job.created_at) : NaN;
  return Number.isFinite(posted) && now - posted >= BOOST_OFFER_AFTER_HOURS * 3_600_000;
}
