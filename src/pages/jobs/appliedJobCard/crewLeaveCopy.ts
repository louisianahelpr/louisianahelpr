import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The leave / turn-down dialog's sentence for a crew member (Q1-29 review, JOB-498). While the crew is open or
 * accepted the spot reopens for hire. Once the job is in_progress nobody can be hired into it
 * (accept_group_application takes only open and accepted jobs), so that sentence makes no hiring promise.
 */
export function crewLeaveDescription(job: { status: string; title: string }, turningDown: boolean): string {
  const base =
    job.status === "in_progress"
      ? wordInLang(
          "jw.crewLeaveInProgress",
          "You're taken off this crew and the person who posted it is told now. The rest of the crew carries on.",
        )
      : `Your spot on "${job.title}" reopens for other Helprs right away, and the person who posted it is told now.`;
  return turningDown ? `${base} ${wordInLang("jw.crewDeclineNoStrike", "Turning it down isn't a strike.")}` : base;
}
