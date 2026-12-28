/** JobConfirmation's words, as pure helpers (moved out of JobConfirmation.tsx to keep it under its size ratchet). */
import { FLEXIBLE_TIME_LABEL, confirmDeadlineMs, confirmReposts, type ConfirmHire } from "@/lib/jobDate";
import { JOB_TIMEZONE } from "../../supabase/functions/_shared/cancellationFee";
import { compactCountdown } from "@/components/job-card/DeadlineCountdown";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";

/** How long until the job, for the confirm dialog. */
export function confirmUrgencyText(hoursUntilJob: number): string {
  if (hoursUntilJob <= 0) return wordInLang("jw.cf.datePassed", "Job date has passed");
  if (hoursUntilJob < 24) return wordInLang("jw.cf.under24", "less than 24 hours");
  const h = Math.round(hoursUntilJob);
  return h === 1 ? wordInLang("jw.cf.hour1", "1 hour") : wordInLang("jw.cf.hoursN", `${h} hours`, { n: h });
}

/** "Thursday, October 22, 2037 at 9:00 AM": the day being confirmed, and the time when the job has one. */
export function confirmScheduledFor(jobDate: Date, timeLabel: string | null): string {
  // timeLabel is jobStartTimeLabel(start_time) (the one rule, jobStartTimeClass): a Louisiana wall-clock "9:00 AM";
  // nothing for a flexible or unset time (the old toLocaleTimeString path also printed nothing then).
  const at = timeLabel && timeLabel !== FLEXIBLE_TIME_LABEL ? `${wordInLang("jh.ap.at", " at ")}${timeLabel}` : "";
  return `${jobDate.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: JOB_TIMEZONE, weekday: "long", month: "long", day: "numeric", year: "numeric" })}${at}`;
}

/**
 * JOB-633: whether a missed day-before confirm gets the job reposted. sweep_confirm_reminders_and_repost reposts only a
 * solo job that is not a series visit (`parent_job_id IS NULL`, never a crew job). A row that did not read
 * parent_job_id keeps the ordinary words (only a known visit or crew job drops the promise).
 */
export function repostsOnMissedConfirm(job: { is_group_job?: boolean | null; parent_job_id?: string | null }): boolean {
  return job.is_group_job !== true && !job.parent_job_id;
}

/** Beyond this the words name the date too ("Thu, Nov 12"): a bare weekday 3 weeks out reads as this week's (JOB-249). */
const WEEKDAY_ONLY_MS = 6 * 86_400_000;

/**
 * "Thu 7:00 AM" in Louisiana time, in the reader's language ("jue 7:00 a.m." for Spanish, like jobProgressState's when()).
 * JOB-249: more than 6 days away it names the date too ("Thu, Nov 12, 7:00 AM"), the rule confirmOpensWords uses.
 */
export function confirmByWhen(deadlineMs: number, nowMs: number = Date.now()): string {
  const far = deadlineMs - nowMs > WEEKDAY_ONLY_MS;
  return new Date(deadlineMs).toLocaleString(getLang() === "es" ? "es-US" : "en-US", {
    timeZone: JOB_TIMEZONE, weekday: "short", ...(far ? { month: "short", day: "numeric" } : {}), hour: "numeric", minute: "2-digit",
  });
}

/**
 * The Helpr's confirm deadline in one sentence, from the shared deadline (confirmDeadlineMs, the sweep's own rule).
 * JOB-245: the time left reads in minutes under an hour ("6m left"), never a rounded-up "1h left".
 * JOB-616: a job with no start time is due the night before, so "2 hours before it starts" is never said for it.
 * Pass `nowMs` to add the time left; leave it out for the before-window note.
 */
export function confirmDeadlineSentence(dateNeeded: string, startTime: string | null | undefined, nowMs?: number, hire?: ConfirmHire | null, reposts = true): string {
  // FTU-1728: a late hire's deadline is an hour after the hire (never past the start), as the sweep reposts.
  const deadlineMs = confirmDeadlineMs(dateNeeded, startTime ?? null, hire);
  // JOB-236 (owner Q1 A): a Helpr hired inside the last 2.5 hours is never reposted (their deadline is the start), so
  // the line asks them to confirm and promises no repost the sweep never makes.
  if (!confirmReposts(deadlineMs, dateNeeded, startTime ?? null)) {
    if (nowMs === undefined) return wordInLang("jw.confirmNoRepost", "Confirm before it starts so the person who posted it knows you're coming.");
    const leftToStart = compactCountdown((deadlineMs - nowMs) / 60_000);
    return wordInLang("jw.confirmNoRepostLeft", `Confirm before it starts (${leftToStart} left) so the person who posted it knows you're coming.`, { left: leftToStart });
  }
  const when = confirmByWhen(deadlineMs, nowMs);
  // JOB-633: a series visit or a crew job is never reposted by the sweep, so its line promises no repost.
  if (!reposts) {
    if (nowMs === undefined) {
      return startTime
        ? wordInLang("jw.confirmByNoRepost", `Confirm by ${when}.`, { when })
        : wordInLang("jw.confirmByNightNoRepost", `Confirm by ${when}, the night before.`, { when });
    }
    const leftNr = compactCountdown((deadlineMs - nowMs) / 60_000);
    return startTime
      ? wordInLang("jw.confirmByLeftNoRepost", `Confirm by ${when} (${leftNr} left).`, { when, left: leftNr })
      : wordInLang("jw.confirmByNightLeftNoRepost", `Confirm by ${when}, the night before (${leftNr} left).`, { when, left: leftNr });
  }
  // JOB-616 review: in the reader's language (jw.confirmBy*), English as the fallback.
  if (nowMs === undefined) {
    return startTime
      ? wordInLang("jw.confirmBy", `Confirm by ${when}, or it's reposted to other Helprs.`, { when })
      : wordInLang("jw.confirmByNight", `Confirm by ${when}, the night before, or it's reposted to other Helprs.`, { when });
  }
  const left = compactCountdown((deadlineMs - nowMs) / 60_000);
  return startTime
    ? wordInLang("jw.confirmByLeft", `Confirm by ${when} (${left} left), or it's reposted to other Helprs.`, { when, left })
    : wordInLang("jw.confirmByNightLeft", `Confirm by ${when}, the night before (${left} left), or it's reposted to other Helprs.`, { when, left });
}


/** JOB-614: the Helpr confirmed, the poster has not. In the reader's language (jw.helprWaiting*), no period: " · Nudge" follows. */
export function helprWaitingLead(otherFirstName: string | null | undefined): string {
  return otherFirstName
    ? wordInLang("jw.helprWaitingNamed", `${otherFirstName} hasn't confirmed yet. The job is still on unless they cancel`, { name: otherFirstName })
    : wordInLang("jw.helprWaitingPoster", "The person who posted it hasn't confirmed yet. The job is still on unless they cancel");
}
