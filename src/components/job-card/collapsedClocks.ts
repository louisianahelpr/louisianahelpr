import { inLang } from "./cardLineLang";
import { confirmationOpensClock } from "./confirmationOpensClock";
import { jobStartTarget, type CountdownClock } from "./CountdownRows";
import { jobDayStart } from "@/lib/jobDate";
import { repostsOnMissedConfirm } from "@/components/jobConfirmationWords";

/**
 * The clocks a COLLAPSED booked card draws under its status line, beside the
 * line's own (owner, 2026-10-07, Q1399): "until the job starts" and, once the
 * Helpr has accepted and while the day-before window is shut, "until
 * confirmation opens". CountdownRows orders them soonest first.
 *
 * ONE CLOCK, THE NEXT ONE (owner, 2026-10-23, card critique items 7 and 8): "18d 17h 13m until confirmation opens"
 * over "20d 8h 13m until the job starts" was two minute-precise timers for one fact. Now only the next clock (the
 * confirm window, while it is shut; else the start), more than 2 days out as a date ("Starts Thu, Nov 12",
 * CountdownRows `farLabel`), and no start clock once the job is more than 12 hours past its start ("Job time has
 * arrived" eight days later). A strip whose line carries its own clock adds none of these (PosterStatusStrip,
 * HelperCollapsedStrip).
 */
const PAST_START_DROP_MS = 12 * 60 * 60 * 1000;
export function collapsedClocks(
  job: { date_needed: string | null; start_time: string | null; status: string; helper_confirmed_at?: string | null; helper_on_the_way_at?: string | null; is_group_job?: boolean | null; parent_job_id?: string | null },
  isOwner: boolean,
): CountdownClock[] {
  if (!job.date_needed) return [];
  // Q2589 (Jobs audit 1102b row 3): once the Helpr has set out, "21h 0m until the job starts" under "Eli is on the
  // way" says the job starts tomorrow-ish. No start clock then.
  if (job.helper_on_the_way_at) return [];
  const opens = job.helper_confirmed_at ? confirmationOpensClock(job.date_needed, job.status, isOwner, undefined, job.start_time ?? null, repostsOnMissedConfirm(job)) : null;
  // F270 (owner 11-11): the confirm row is plain words with its own day and time, so no farLabel date swap.
  if (opens) return [opens.clock];
  const start = jobStartTarget(job.date_needed, job.start_time);
  // Q2588/Q2589: a no-start-time job is "any time that day" (anyTimeThatDay.ts): on its day there is nothing to count
  // down to (the clock ran to midnight, "20h 57m until the job starts" at 3 AM); the tracker line says "any time".
  if (!job.start_time && Date.now() >= jobDayStart(job.date_needed).getTime()) return [];
  if (!start || Date.now() - start.getTime() > PAST_START_DROP_MS) return [];
  // JOB-220: in the member's language (cardLineLang).
  return [{ id: "start", at: start, text: inLang("cl.clk.untilStart", "until the job starts"), expiredText: inLang("cl.clk.startArrived", "It's start time"), farLabel: inLang("cl.clk.starts", "Starts") }];
}
