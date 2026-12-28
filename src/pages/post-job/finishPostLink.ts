import { useEffect, useRef } from "react";

/**
 * FTU-0292 (audit 12-03): the "Finish posting your job" notice and email (supabase/functions/_shared/checkoutNudge.ts)
 * open /post-job?finish=<the unpaid job>, not the repost link. The repost link (?rebook=) called an unposted job "your
 * last job", dropped the date and time, and opened at Details. A finish link loads the same row the repost does plus
 * its day, time and window, then opens Review with its own line. Old ?rebook= notices still open as a repost.
 */
export const FINISH_POST_PARAM = "finish";

/**
 * JOB-078: the job page's Pay to post opens the finish link (FTU-0292), not the repost one: it keeps this job's day,
 * time and window and says "finish posting", where ?rebook= said "We copied your last job" and asked for the date
 * again. Still a copy paid at its own checkout.
 */
export function finishPostHref(jobId: string): string {
  return `/post-job?${FINISH_POST_PARAM}=${encodeURIComponent(jobId)}`;
}

/** The job id a Post a job link loads into the form: a repost's, else a finish link's. */
export function prefillJobId(searchParams: URLSearchParams): string | null {
  return searchParams.get("rebook") || searchParams.get(FINISH_POST_PARAM) || null;
}

/** A finish link (and not a repost): the form keeps the day and time and opens at Review. */
export function isFinishLink(searchParams: URLSearchParams): boolean {
  return !searchParams.get("rebook") && !!searchParams.get(FINISH_POST_PARAM);
}

export interface FinishScheduleRow {
  date_needed?: string | null;
  start_time?: string | null;
  is_flexible_schedule?: boolean | null;
  date_window_end?: string | null;
}

export interface FinishSchedule {
  dateNeeded: string;
  /** "HH:MM", as the time field writes it (the column reads back "HH:MM:SS"). */
  startTime: string;
  isFlexibleSchedule: boolean;
  dateWindowEnd: string | null;
}

/** The day, time and window the unpaid job was saved with. */
export function finishSchedule(row: FinishScheduleRow): FinishSchedule {
  return {
    dateNeeded: row.date_needed ?? "",
    startTime: row.start_time ? row.start_time.slice(0, 5) : "",
    isFlexibleSchedule: row.is_flexible_schedule === true,
    dateWindowEnd: row.date_window_end ?? null,
  };
}

/**
 * Once the finish link's job has loaded, open Review the way When and where's Continue does (`open` runs
 * handleReview, so a day that has passed stops on When and where with its own message).
 * Review N11: once for each job a link loads, not once per open form. `loads` counts them. A second link in a form still
 * open filled it in but never named its job as the one to pay for, so paying posted, and charged for, a copy.
 */
export function useOpenReviewWhenFinishLoaded(loads: number, open: () => void): void {
  const done = useRef(0);
  useEffect(() => {
    if (done.current === loads) return;
    done.current = loads;
    open();
  }, [loads, open]);
}
