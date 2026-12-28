import { jobStartDateTime } from "@/lib/dateUtils";
import { hasDateWindow, jobDaysLeft, jobLastDay } from "@/lib/jobDateWindow";

/**
 * A hire offer's answer-by time — the client's copy of the SERVER rule in
 * `accept_application` (supabase/migrations/20261005184940_offer_deadline_before_start.sql).
 *
 * The server is the source of truth: it writes `jobs.response_deadline` and the
 * cards read that column back. This module exists so the hire dialog can SAY
 * the window the server will set, and the optimistic card patch shows the same
 * instant the refetch will, instead of "23h 58m left" on a job that starts in 4
 * minutes (owner, 2026-10-05).
 *
 *   deadline = min(the poster's chosen window, 48 h, the job's start)
 *
 * The job's start is date_needed + start_time in the job's zone; a job with no
 * start time ("any time that day") runs to the END of its day. A hire into a
 * job that starts within OFFER_MIN_LEAD_MS is refused (`job_starts_too_soon`).
 * src/test/offerDeadlineBeforeStart.test.ts pins both constants to the migration.
 */
export const OFFER_MAX_WINDOW_HOURS = 48;
export const OFFER_MIN_LEAD_MINUTES = 15;

/** The instant an offer on this job must be answered by at the latest. */
export function jobOfferCutoff(dateNeeded: string | null | undefined, startTime?: string | null): Date | null {
  if (startTime) return jobStartDateTime(dateNeeded, startTime);
  const midnight = jobStartDateTime(dateNeeded, null);
  if (!midnight) return null;
  // The NEXT day's midnight in the job's zone (DST-safe: resolve that day's own
  // wall clock rather than adding 24 h).
  const [y, m, d] = (dateNeeded as string).split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const iso = next.toISOString().slice(0, 10);
  return jobStartDateTime(iso, null);
}

/**
 * Review N4: nobody can be hired for this open job any more: the last day it can be done has reached its cutoff. "Has it
 * started" is not that question: with no start time a day "starts" at midnight, so on the morning of an any-time job,
 * and on the last day of an any-time week, the card said the start had passed and offered only a new date.
 */
export function hiringClosed(
  job: { date_needed?: string | null; date_window_end?: string | null; start_time?: string | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  const cutoff = jobOfferCutoff(jobLastDay(job), job?.start_time);
  return !!cutoff && cutoff.getTime() <= now.getTime();
}

export type OfferDeadline =
  | { ok: true; deadline: Date; cappedByStart: boolean; cutoff: Date | null }
  | { ok: false; reason: "job_starts_too_soon"; cutoff: Date };

export function offerResponseDeadline(
  requestedHours: number,
  job: { date_needed?: string | null; start_time?: string | null },
  now: Date = new Date(),
): OfferDeadline {
  const cutoff = jobOfferCutoff(job.date_needed, job.start_time);
  if (cutoff && cutoff.getTime() <= now.getTime() + OFFER_MIN_LEAD_MINUTES * 60_000) {
    return { ok: false, reason: "job_starts_too_soon", cutoff };
  }
  const hours = Math.min(Math.max(requestedHours, 0), OFFER_MAX_WINDOW_HOURS);
  const chosen = now.getTime() + hours * 3_600_000;
  const cappedByStart = !!cutoff && cutoff.getTime() < chosen;
  return { ok: true, deadline: new Date(cappedByStart ? cutoff!.getTime() : chosen), cappedByStart, cutoff };
}

/** job_day_can_be_booked's notice: a job moved to another day starts at least this far out. */
const MOVE_NOTICE_MS = 2 * 3_600_000;

/**
 * JPO-09: the days of an "any day this week" job the poster can still book someone for, as the server decides them
 * (accept_application_on_day): the first day by the hire's own 15 minutes, any other by 2 hours' notice.
 */
export function bookableDays(
  job: { date_needed?: string | null; date_window_end?: string | null; start_time?: string | null } | null | undefined,
  now: Date = new Date(),
): string[] {
  const first = job?.date_needed?.slice(0, 10);
  return jobDaysLeft(job).filter((day) => {
    if (day === first) return offerResponseDeadline(1, { date_needed: day, start_time: job?.start_time }, now).ok;
    const start = jobOfferCutoff(day, job?.start_time);
    return !!start && start.getTime() >= now.getTime() + MOVE_NOTICE_MS;
  });
}

/**
 * The day an "any day this week" job is booked for: the first one a full 24 hours away by the cancellation fee's clock
 * (no start time = that day's midnight), so nobody is booked into a day they can only leave for a fee; else the last one
 * still ahead. The twin of window_booked_day, which books it when a Helpr accepts a direct offer; the Hire sheet opens on
 * it too. null on a one-day job, or when no day is left.
 */
export function windowBookedDay(
  job: { date_needed?: string | null; date_window_end?: string | null; start_time?: string | null } | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!hasDateWindow(job)) return null;
  const days = jobDaysLeft(job);
  return days.find((day) => (jobStartDateTime(day, job?.start_time ?? null)?.getTime() ?? 0) - now.getTime() >= 24 * 3_600_000)
    ?? days.filter((day) => (jobOfferCutoff(day, job?.start_time)?.getTime() ?? 0) > now.getTime()).pop()
    ?? null;
}

/** What a poster reads when the hire is refused for `job_starts_too_soon`
 *  (the dialog's pre-check and the RPC's refusal say the same sentence). */
export const JOB_STARTS_TOO_SOON_COPY =
  "This job starts too soon for your Helpr to answer an offer. Change its date or time first, then hire.";
