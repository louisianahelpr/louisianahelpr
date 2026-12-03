import { jobStartDateTime } from "@/lib/dateUtils";
import { CANCEL_OVER_24H_NOT_A_STRIKE, RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";
import { wordInLang } from "@/lib/i18n/inLang";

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
  /** JOB-431 / FTU-0531: the Helpr's strikes on file (job_denial rows apply_job_denial_consequence counts). Unknown
   *  (still loading, or the read failed): the whole ladder, as before. */
  priorStrikes?: number,
): string {
  const start = jobStartDateTime(dateNeeded, startTime);
  if (start && start.getTime() - nowMs >= DAY_MS) {
    return CANCEL_OVER_24H_NOT_A_STRIKE;
  }
  return strikeWouldSentence(priorStrikes) ?? CANCEL_LADDER_SENTENCE;
}

const CANCEL_LADDER_SENTENCE = `Cancelling a job you committed to counts as a reliability strike — ${RELIABILITY_LADDER_SENTENCE}.`;

/** JOB-431 / FTU-0531: which strike this one would be, from the Helpr's strikes on file; undefined while unknown. */
export function strikeWouldSentence(priorStrikes?: number): string | undefined {
  if (priorStrikes === 0) return wordInLang("jw.strikeWould1", "Inside 24 hours this is your 1st reliability strike. Nothing happens yet, but a 2nd is a final warning.");
  if (priorStrikes === 1) return wordInLang("jw.strikeWould2", "This would be your 2nd strike: a final warning. A 3rd suspends your account for 7 days.");
  if (priorStrikes === 2) return wordInLang("jw.strikeWould3", "This would be your 3rd strike: your account is suspended for 7 days.");
  if (priorStrikes !== undefined && priorStrikes >= 3) return wordInLang("jw.strikeWould4", "This would restrict your account for 7 days while our team reviews it.");
  return undefined;
}

/** FTU-0531: cancelling once the job is under way (helper_abort_job always files a strike). The count when it is
 *  known, else the whole ladder; then why telling us beats going quiet. */
export function activeCancelCallout(priorStrikes?: number): string {
  return `${strikeWouldSentence(priorStrikes) ?? CANCEL_LADDER_SENTENCE} Telling us costs exactly the same as going quiet, and going quiet costs the person who posted it their whole day.`;
}

/** FTU-0531: a crew member leaving after accepting (helper_cancel_booking strikes only inside 24 hours of the start).
 *  Inside 24 hours with the count known: which strike this would be. Otherwise the rule and the whole ladder. */
export function crewLeaveCallout(
  dateNeeded: string | null | undefined,
  startTime: string | null | undefined,
  nowMs: number,
  priorStrikes: number | undefined,
  lateLeaveRule: string,
): string {
  const start = jobStartDateTime(dateNeeded, startTime);
  const inside = !start || start.getTime() - nowMs < DAY_MS;
  return (inside ? strikeWouldSentence(priorStrikes) : undefined) ?? `${lateLeaveRule} — ${RELIABILITY_LADDER_SENTENCE}.`;
}

/** The count apply_job_denial_consequence escalates on: job_denial rows, an Elite-forgiven one excluded. */
export function countsTowardStrikes(row: { violation_type: string | null; action_taken: string | null }): boolean {
  return row.violation_type === "job_denial" && (row.action_taken ?? "") !== "forgiven_elite_shield";
}

/** The server's own answer (`action`), never the clock on this device. */
export function helperCancelToast(action: string | undefined): string {
  if (action === "temp_ban") return "Job cancelled — third strike: your account is suspended for 7 days.";
  if (action === "warning") return "Job cancelled — final warning. One more strike is a 7-day suspension.";
  if (action === "none") return "Job cancelled. No strike: the start was more than 24 hours away.";
  return "Job cancelled. This counts as a reliability strike.";
}
