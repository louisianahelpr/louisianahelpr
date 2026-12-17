import { jobStartDateTime } from "@/lib/dateUtils";
import { CANCEL_OVER_24H_NOT_A_STRIKE, RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What cancelling costs the Helpr, said before and after the tap (JOBS-13). helper_cancel_booking files a strike only
 * within 24 hours of the start (is_late_cancellation, owner decisions Q407 (6) and (11)) and otherwise returns
 * { action: "none" }; the dialog and the toast said it was a strike either way.
 */
export function helperCancelCallout(
  dateNeeded: string | null | undefined,
  startTime: string | null | undefined,
  nowMs = Date.now(),
  /** FTU-0531: the Helpr's strikes so far (their counted job_denial rows), or null while unknown. */
  priorStrikes: number | null = null,
): string {
  const start = jobStartDateTime(dateNeeded, startTime);
  if (start && start.getTime() - nowMs >= DAY_MS) {
    return CANCEL_OVER_24H_NOT_A_STRIKE;
  }
  const where = priorStrikes == null ? "" : `${nthStrikeLine(priorStrikes)} `;
  return `${where}Cancelling a job you committed to counts as a reliability strike: ${RELIABILITY_LADDER_SENTENCE}.`;
}

const ORDINAL = ["1st", "2nd", "3rd", "4th"] as const;

/**
 * FTU-0531: where THIS cancel would put the Helpr on the ladder, first, so a newcomer reads that a first strike costs
 * nothing before the rungs that do. The count is apply_job_denial_consequence's: job_denial rows not forgiven by an
 * Elite shield. A 5th or later strike is the 4th rung again.
 */
export function nthStrikeLine(priorStrikes: number): string {
  const n = Math.max(0, Math.floor(priorStrikes));
  if (n === 0) return `This would be your ${ORDINAL[0]} strike: recorded, no penalty.`;
  if (n === 1) return `This would be your ${ORDINAL[1]} strike: a final warning.`;
  if (n === 2) return `This would be your ${ORDINAL[2]} strike: your account is suspended for 7 days.`;
  const which = n === 3 ? `your ${ORDINAL[3]} strike` : `strike ${n + 1}`;
  return `This would be ${which}: your account is restricted for 7 days while an admin decides on a permanent ban.`;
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
  if (action === "temp_ban") return "Job cancelled — third strike: your account is suspended for 7 days.";
  if (action === "warning") return "Job cancelled — final warning. One more strike is a 7-day suspension.";
  if (action === "shielded") return "Job cancelled. Your Elite protection covered this strike, so it doesn't count.";
  if (reason === "more_than_24h_before_start") return "Job cancelled. No strike: the start was more than 24 hours away.";
  if (reason === "spot_never_confirmed") return "Job cancelled. No strike: you hadn't confirmed your spot yet.";
  if (action === "none") return "Job cancelled. This is your 1st reliability strike. Nothing happens yet, but a 2nd is a final warning.";
  return "Job cancelled. This counts as a reliability strike.";
}
