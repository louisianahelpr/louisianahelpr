/**
 * JOB-417 (owner decision 2026-12-22): after a no-show the poster has 24 hours to pick a new date. The clock is
 * jobs.no_show_reported_at, which the server stamps each time a booked Helpr is reported, drops the job or backs out
 * after the start time. auto-expire-jobs leaves the job open that long; the app and the notices
 * (pick_new_date_by_words, 20261222200202) name the same moment. One-time jobs only: a series visit keeps its date.
 *
 * Zero imports on purpose: the browser app reads this file too.
 */
export const PICK_NEW_DATE_HOURS = 24;

export interface NoShowGraceRow {
  parent_job_id?: string | null;
  no_show_reported_at?: string | null;
}

/** The moment the poster's time to pick a new date runs out, or null when nobody failed to show up. */
export function pickNewDateBy(job: NoShowGraceRow): Date | null {
  if (job.parent_job_id || !job.no_show_reported_at) return null;
  const at = Date.parse(job.no_show_reported_at);
  return Number.isNaN(at) ? null : new Date(at + PICK_NEW_DATE_HOURS * 60 * 60 * 1000);
}

/** True while the poster still has time to pick a new date. */
export function canStillPickNewDate(job: NoShowGraceRow, nowMs: number): boolean {
  const by = pickNewDateBy(job);
  return by !== null && nowMs < by.getTime();
}
