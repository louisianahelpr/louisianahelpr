/**
 * A3-32 (audit 11-01): THE POSTER'S CREW LINE NAMES THE NEXT STEP, FROM THE ROSTER.
 *
 * A crew's job row carries no one Helpr's stamps, so the tracker's line for a crew said "Your crew is booked. Each
 * Helpr's step is under Your crew", then "Waiting on your crew to finish" while a member's Confirm work sat on the
 * poster, then "approve your Helpr's work" (singular). The roster holds each member's own stamps; this reads them in
 * the order the poster must act:
 *   1. a member arrived, not confirmed or verified -> "Confirm Yusef arrived"           (the roster's Confirm arrived)
 *   2. a member marked their part done, not checked -> "Confirm Yusef's work"            (the roster's Confirm work)
 *   3. before the start, a member has not confirmed -> "Waiting on Marcus to confirm their spot · by <their answer-by>"
 *      (JOB-504: the member's own group_job_helpers.response_deadline; the job's start only when the row has none)
 *   4. everyone confirmed, nobody set out -> "Waiting on your crew to head out · starts 9:00 AM" on the day (JOBS-10)
 *   5. the start has passed and nobody has left -> message them, or report a no-show and from when (JWO-10)
 * While a problem is reported (disputed) there is nothing to confirm, so null: the tracker's own dispute line stands
 * (W-CREWDISP, walk 12-29: it said "Next: confirm your Helpr's work", a button that is not there then).
 * Otherwise null, and the tracker keeps its own words. Drawn by <NextStep> through JobTracker's step override.
 * Guard: src/test/crewPosterStep.test.ts.
 */
import type { NextStepValue } from "@/components/ui/NextStep";
import { instantLabel, slotLabel } from "./jobProgressState";
import { jobStartDateTime } from "@/lib/dateUtils";
import { noShowOpensAt } from "@/lib/noShowOpens";
import { wordInLang } from "@/lib/i18n/inLang";

export interface CrewRosterRow {
  helper_id: string | null;
  status: string;
  helper_confirmed_at?: string | null;
  helper_on_the_way_at?: string | null;
  helper_arrived_at?: string | null;
  /** JOB-494: GPS verified the arrival (the 10-08 rule), so the poster owes no tap. */
  helper_arrival_verified_at?: string | null;
  poster_confirmed_arrival_at?: string | null;
  helper_completed_at?: string | null;
  poster_confirmed_completion_at?: string | null;
  /** JOB-504: when this member's unanswered spot offer runs out (expire_unanswered_offers closes the spot at it). */
  response_deadline?: string | null;
}

export function crewPosterStep(
  roster: readonly CrewRosterRow[] | null | undefined,
  names: Readonly<Record<string, string>>,
  job: { date_needed?: string | null; start_time?: string | null; status?: string | null; has_active_dispute?: boolean | null },
  now: number = Date.now(),
): NextStepValue | null {
  if (job.status === "disputed" || job.has_active_dispute) return null;
  const hired = (roster ?? []).filter((r) => r.status === "accepted");
  if (hired.length === 0) return null;
  const first = (r: CrewRosterRow) => ((r.helper_id ? names[r.helper_id] : "") ?? "").trim().split(/\s+/)[0] || wordInLang("jl.crewAHelpr", "a Helpr");
  // JOB-494: a GPS-verified arrival owes the poster nothing, so it is never "Confirm Yusef arrived".
  const arrived = hired.find(
    (r) => r.helper_arrived_at && !r.poster_confirmed_arrival_at && !r.helper_arrival_verified_at && !r.helper_completed_at,
  );
  if (arrived) return { who: "you", text: wordInLang("jl.crewConfirmArrived", `Confirm ${first(arrived)} arrived`, { name: first(arrived) }) };
  const done = hired.find((r) => r.helper_completed_at && !r.poster_confirmed_completion_at);
  if (done) return { who: "you", text: wordInLang("jl.crewConfirmWork", `Confirm ${first(done)}'s work`, { name: first(done) }) };
  const start = job.date_needed ? jobStartDateTime(job.date_needed, job.start_time ?? null) : null;
  const unconfirmed = hired.find((r) => !r.helper_confirmed_at);
  if (unconfirmed && start && now < start.getTime()) {
    const answerBy = unconfirmed.response_deadline ? new Date(unconfirmed.response_deadline) : null;
    const by = answerBy && Number.isFinite(answerBy.getTime()) && answerBy.getTime() > now ? instantLabel(answerBy.getTime()) : slotLabel(job.date_needed, job.start_time);
    return { who: "them", text: wordInLang("jl.crewWaitSpot", `Waiting on ${first(unconfirmed)} to confirm their spot`, { name: first(unconfirmed) }), by: wordInLang("jl.crewBy", `by ${by}`, { when: by }) };
  }
  // JOBS-10: everyone is in and nobody has set out. On the day it is the crew's move; before it, there is nothing to do.
  const setOut = hired.some((r) => r.helper_on_the_way_at || r.helper_arrived_at || r.helper_arrival_verified_at || r.helper_completed_at);
  if (!unconfirmed && !setOut && start && now < start.getTime()) {
    const today = job.date_needed === new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const when = slotLabel(job.date_needed, job.start_time);
    return today
      ? { who: "them", text: wordInLang("jl.crewWaitSetOut", "Waiting on your crew to head out"), by: wordInLang("jl.crewStarts", `starts ${when}`, { when }) }
      : { who: "info", text: wordInLang("jl.crewAllIn", "Your crew is booked"), by: wordInLang("jl.crewStarts", `starts ${when}`, { when }) };
  }
  // JWO-10: the start has passed and nobody has left (auto_start_due_jobs starts the job anyway). What the poster can do,
  // and from when: each member's No-show opens 30 minutes after the start (noShowOpensAt, the server's own clock).
  if (!setOut && job.start_time && start && now >= start.getTime()) {
    const opens = noShowOpensAt(job.date_needed, job.start_time);
    return opens && now < opens.getTime()
      ? { who: "you", text: wordInLang("jl.crewNotOut", "Message your crew. Nobody has said they're on the way"), by: wordInLang("jl.crewNoShowFrom", `you can report a no-show from ${instantLabel(opens.getTime())}`, { when: instantLabel(opens.getTime()) }) }
      : { who: "you", text: wordInLang("jl.crewNotOutReport", "Message your crew, or report who didn't come"), by: wordInLang("jl.crewNobodyLeft", "nobody has said they're on the way") };
  }
  return null;
}
