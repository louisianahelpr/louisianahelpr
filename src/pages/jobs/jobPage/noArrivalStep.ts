/**
 * JOBS-15: the poster's line when the start has passed and the Helpr has not arrived. It read "Next: Hallie didn't show
 * up", which is not something the poster does and which nobody had reported. It asks, and names the two ways forward,
 * both on the bar under it (Report no-show, Message). A Helpr on the road that day is news, so it has no "Next:".
 */
import type { NextStepValue } from "@/components/ui/NextStep";
import { posterHelprRunningLate, posterStatusLine } from "@/components/job-card/jobStatusLine";
import type { Job } from "@/components/job-card/activityConstants";
import { youStep } from "@/lib/nextStepWords";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobLines";

export function noArrivalStep(job: Job, pending: number, helperFirst: string | null, now: Date = new Date()): NextStepValue {
  const line = posterStatusLine(job, pending, now, undefined, false, helperFirst);
  if (posterHelprRunningLate(line.id, job, now)) return { who: "info", text: line.detail };
  if (line.id !== "overdue_no_show") return youStep(line.detail, helperFirst);
  return { who: "you", text: line.detail, by: wordInLang("jl.noShowWays", "report a no-show, or message them") };
}
