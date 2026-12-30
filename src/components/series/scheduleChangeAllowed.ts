import { hasJobStarted } from "@/lib/dateUtils";

/** A job as the two series and schedule-change controls read it (JobSeriesCardControls.tsx). */
export type SeriesCardJob = {
  id: string;
  title: string | null;
  status: string;
  parent_job_id?: string | null;
  recurrence_days?: number[] | null;
  recurrence_weeks?: number | null;
  date_needed?: string | null;
  start_time?: string | null;
  series_ended_on?: string | null;
  series_split_ok?: boolean | null;
  recurring_helper_id?: string | null;
  helper_id?: string | null;
  helper_completed_at?: string | null;
  helper_confirmed_at?: string | null;
  is_group_job?: boolean | null;
  recurrence_interval?: string | null;
  recurrence_end_date?: string | null;
  /** Per visit on a series (A2-C36: the poster's card names it). */
  budget?: number | string | null;
  /** Category key: a taxable one's later visits are charged sales tax too (JOBS-28). */
  category?: string | null;
  /** FTU-0398: the first visit's stamped fee and tax and the fee-model stamps, for one visit's total (seriesVisitTotal). */
  customer_fee_amount?: number | string | null;
  sales_tax_amount?: number | string | null;
  helper_fee_flat_cents?: number | string | null;
  helper_fee_percent?: number | string | null;
  poster_fee_flat_cents?: number | string | null;
  platform_fee_percent?: number | string | null;
  // Q1254: the place and details an agreed change request proposes to replace.
  description?: string | null;
  location?: string | null;
  materials_note?: string | null;
};

/** Whether this reader may ask to move this job's date or time (a booked
 *  or offered one-time job, before the Helpr has marked it done). */
export function scheduleChangeAllowed(
  job: SeriesCardJob,
  userId: string | null | undefined,
  viewer: "poster" | "helper",
): job is SeriesCardJob & { date_needed: string } {
  if (!userId || job.status !== "accepted" || !job.helper_id || job.helper_completed_at) return false;
  // Only once the Helpr has ACCEPTED (owner, 2026-10-08: "that should only show
  // once they accept"): an unanswered offer is not a booked job.
  if (!job.helper_confirmed_at) return false;
  // Not once the start has come: the RPC refuses it (schedule_change_too_late).
  if (hasJobStarted(job.date_needed, job.start_time ?? null)) return false;
  if (viewer === "helper" && job.helper_id !== userId) return false;
  if (job.parent_job_id || job.recurrence_days?.length || job.is_group_job || !job.date_needed) return false;
  return true;
}
