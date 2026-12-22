import { hasJobStarted, jobStartDateTime } from "@/lib/dateUtils";
import { wordInLang } from "@/lib/i18n/inLang";
import { CANCEL_OVER_24H_NOT_A_STRIKE, RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What happens to the job. Before the start it reopens for other Helprs; after it nobody can be hired for that time,
 * so the poster picks a new date (JOB-417, helper_cancel_booking 20261222200202). A job with no start time runs to
 * the end of its day, as the server reads it.
 */
export function helperCancelDescription(
  job: { title: string | null; date_needed: string | null; start_time?: string | null },
  now = new Date(),
): string {
  const title = job.title ?? "";
  return hasJobStarted(job.date_needed, job.start_time || "23:59", now)
    ? wordInLang(
        "jw.cancelAfterStart",
        `The start time has passed, so nobody else can be hired for that time. The person who posted "${title}" is told now and can pick a new date.`,
        { title },
      )
    : wordInLang(
        "jw.cancelBeforeStart",
        `"${title}" reopens for other Helprs right away, and the person who posted it is told now, while there's still time to rebook.`,
        { title },
      );
}

/**
 * What cancelling costs the Helpr, said before and after the tap (JOBS-13). helper_cancel_booking files a strike only
 * within 24 hours of the start (is_late_cancellation, owner decisions Q407 (6) and (11)) and otherwise returns
 * { action: "none" }; the dialog and the toast said it was a strike either way.
 */
export function helperCancelCallout(
  dateNeeded: string | null | undefined,
  startTime: string | null | undefined,
  nowMs = Date.now(),
  /** JOB-431: the Helpr's own counted job_denial strikes (apply_job_denial_consequence's v_prior_count); null = unknown. */
  priorStrikes: number | null = null,
): string {
  const start = jobStartDateTime(dateNeeded, startTime);
  if (start && start.getTime() - nowMs >= DAY_MS) {
    return CANCEL_OVER_24H_NOT_A_STRIKE;
  }
  // JOB-431: say which strike this cancel would be, from the same count the server ladders on.
  if (priorStrikes != null && Number.isFinite(priorStrikes) && priorStrikes >= 0) {
    if (priorStrikes === 0) return "Inside 24 hours this is your 1st reliability strike. Nothing happens yet, but a 2nd is a final warning.";
    if (priorStrikes === 1) return "This would be your 2nd strike: a final warning. A 3rd suspends your account for 7 days.";
    if (priorStrikes === 2) return "This would be your 3rd strike: your account is suspended for 7 days.";
    return "This would restrict your account for 7 days while our team reviews it.";
  }
  return `Cancelling a job you committed to counts as a reliability strike: ${RELIABILITY_LADDER_SENTENCE}.`;
}

/** helper_cancel_booking's answer, as it comes back (JOB-410). */
export interface HelperCancelResult {
  action?: string;
  reason?: string;
  prior_count?: number;
}

/**
 * The server's own answer, never the clock on this device. `action: "none"` means two different things (JOB-410):
 * with a `reason` ('more_than_24h_before_start', 'spot_never_confirmed') nothing was recorded, but with no reason it
 * is the ladder's first rung (apply_job_denial_consequence's p_rungs[1] = 'none'): a strike WAS recorded. 'shielded'
 * is an Elite member's forgiven strike, which does not count.
 */
export function helperCancelToast(result: HelperCancelResult | null | undefined): string {
  const action = result?.action;
  const reason = result?.reason;
  if (action === "temp_ban") return "Job cancelled. Third strike: your account is suspended for 7 days.";
  if (action === "warning") return "Job cancelled. Final warning. One more strike is a 7-day suspension.";
  if (action === "shielded") return "Job cancelled. Your Elite protection covered this strike, so it doesn’t count.";
  if (reason === "more_than_24h_before_start") return "Job cancelled. No strike: the start was more than 24 hours away.";
  if (reason === "spot_never_confirmed") return "Job cancelled. No strike: you hadn’t confirmed your spot yet.";
  if (action === "none") return "Job cancelled. This is your 1st reliability strike. Nothing happens yet, but a 2nd is a final warning.";
  return "Job cancelled. This counts as a reliability strike.";
}
