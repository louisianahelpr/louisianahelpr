
export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Hard ceiling on a series, mirrored by the jobs_recurrence_weeks_range CHECK. */
export const MAX_RECURRENCE_WEEKS = 52;

function parseYmd(ymd: string): Date {
  // Noon UTC, not midnight: a date-only string parsed at midnight and then
  // shifted by any timezone lands on the previous day, which would silently
  // move every visit in the series back one day.
  return new Date(`${ymd}T12:00:00Z`);
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Every date this series runs, in order.
 *
 * The series runs for `weeks` weeks counted FROM `startDate` (owner,
 * 2026-10-01): every date in [startDate, startDate + 7*weeks) whose weekday is
 * picked, and no other. That is always exactly weeks x |days| visits, and an
 * unpicked weekday is never one of them — a Mon+Thu series started on Fri
 * 2 Oct for 2 weeks is Oct 5, 8, 12, 15.
 *
 * The first visit is the first picked weekday on/after `startDate`, and the
 * post saves the first job ON that date (jobSubmitHelpers). Re-running this on
 * that saved `date_needed` gives the same dates (the last visit is < start +
 * 7*weeks either way), so the charge cron, the SQL series_visit_dates and every
 * reader that re-expands from `date_needed` agree with what the poster saw.
 *
 * @param startDate  the poster's chosen start (or the saved `date_needed`), "YYYY-MM-DD"
 * @param days       weekdays the series runs, 0=Sun..6=Sat (order irrelevant)
 * @param weeks      how many weeks from the start, 1..MAX_RECURRENCE_WEEKS
 */
export function recurringVisitDates(
  startDate: string,
  days: readonly number[],
  weeks: number,
): string[] {
  if (!startDate || !days?.length || !(weeks >= 1)) return [];
  const capped = Math.min(Math.floor(weeks), MAX_RECURRENCE_WEEKS);
  const wanted = new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  if (wanted.size === 0) return [];

  const start = parseYmd(startDate);
  if (Number.isNaN(start.getTime())) return [];

  // N weeks FROM THE START DATE (owner, 2026-10-01): every day in
  // [start, start + 7N) whose weekday is picked. Not calendar weeks — those
  // dropped the picked days of the start's own week that fell before it, so a
  // Fri start on Mon+Thu for "2 weeks" gave 2 visits, not 4.
  const out: string[] = [];
  for (let i = 0; i < capped * 7; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    if (wanted.has(d.getUTCDay())) out.push(toYmd(d));
  }
  return out;
}

/**
 * Visits after the first. The first visit IS the parent job — paid for at
 * checkout like any other job — so these are the ones the charge cron has to
 * bill the saved card for.
 */
export function upcomingVisitDates(
  startDate: string,
  days: readonly number[],
  weeks: number,
): string[] {
  return recurringVisitDates(startDate, days, weeks).slice(1);
}

/** How many visits the series runs in total, including the first. */
export function visitCount(startDate: string, days: readonly number[], weeks: number): number {
  return recurringVisitDates(startDate, days, weeks).length;
}

/**
 * Total the poster commits to, in dollars — `budget` is PER VISIT.
 *
 * This is the number the Post-a-Task screen must show before they pay for the
 * first one. The old screen showed a total built from a guessed occurrence
 * count while charging for a single visit, which is how "roughly $600 total"
 * sat above a $50 charge.
 */
export function seriesTotalDollars(
  budgetPerVisit: number,
  startDate: string,
  days: readonly number[],
  weeks: number,
): number {
  if (!(budgetPerVisit > 0)) return 0;
  return budgetPerVisit * visitCount(startDate, days, weeks);
}

/**
 * A series' SHAPE, not just the word (owner, 2026-08-24: a sitter deciding
 * whether to take a series needs "Mon, Wed, Fri × 6 wks", not "weekly").
 * Falls back to the interval word for legacy rows without a day set.
 */
export function recurrenceShapeLabel(job: {
  recurrence_days?: readonly number[] | null;
  recurrence_weeks?: number | null;
  recurrence_interval?: string | null;
}): string {
  const days = job.recurrence_days;
  const weeks = job.recurrence_weeks;
  if (days && days.length > 0 && weeks) {
    return `${days.map((d) => WEEKDAY_LABELS[d]).join(", ")} × ${weeks} wk${weeks === 1 ? "" : "s"}`;
  }
  return job.recurrence_interval || "Recurring";
}

/**
 * JOB-523 (audit 12-03): a series parent IS visit 1, so once that visit completes the row's status is 'completed'
 * while later visits are still booked and charged. True while the series has not ended and a visit date after today
 * (America/Chicago, the charge cron's calendar) is still ahead. False for a child visit or a one-off job.
 */
export function seriesHasFutureVisit(
  job: {
    parent_job_id?: string | null;
    recurrence_days?: readonly number[] | null;
    recurrence_weeks?: number | null;
    date_needed?: string | null;
    series_ended_on?: string | null;
  },
  now: Date = new Date(),
): boolean {
  if (job.parent_job_id || job.series_ended_on || !job.date_needed || !job.recurrence_days?.length || !job.recurrence_weeks) return false;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return recurringVisitDates(job.date_needed, job.recurrence_days, job.recurrence_weeks).some((d) => d > today);
}
