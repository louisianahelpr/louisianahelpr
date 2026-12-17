import { recurringVisitDates } from "@/lib/recurringSchedule";
import type { SeriesFields } from "@/lib/format";

// Its own file, not format.ts: format.ts rides Home's first screen, and only the job sheet counts visits (Q178).
/**
 * JOB-518 (audit 1216): how many visits a series asks for, or null for a one-time job or a series without its days.
 * The job sheet says "for each visit · 12 visits" under the pay, since the figure is per visit.
 */
export function seriesVisitCount(job: SeriesFields): number | null {
  const days = job.recurrence_days ?? [];
  if (!job.date_needed || days.length === 0) return null;
  const n = recurringVisitDates(job.date_needed, days, job.recurrence_weeks ?? 0).length;
  return n > 0 ? n : null;
}
