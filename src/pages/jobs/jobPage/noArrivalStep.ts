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
  // JWO-14: "Next: Hallie hasn't said they're on the way" was news, not something the reader does. What they can do, then why.
  if (line.id === "started_no_checkin") {
    const why = wordInLang("jl.noArrivalWhy", "they haven't said they're on the way");
    return helperFirst
      ? { who: "you", text: wordInLang("jl.noArrivalDo", `Message ${helperFirst} or report a no-show`, { name: helperFirst }), by: why }
      : { who: "you", text: wordInLang("jl.noArrivalDoHelpr", "Message your Helpr or report a no-show"), by: why };
  }
  if (line.id !== "overdue_no_show") return youStep(line.detail, helperFirst);
  return { who: "you", text: line.detail, by: wordInLang("jl.noShowWays", "report a no-show, or message them") };
}
