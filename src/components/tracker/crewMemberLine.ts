/**
 * A3-33 (audit 11-01): A CREW MEMBER'S JOB PAGE SAYS THEIR OWN STEP.
 *
 * The page read the crew from the job row only (confirmed or not): a member who had checked in and waited on the
 * poster read "You're on the crew. Your spot is confirmed · Job time has arrived"; one whose work the poster had
 * already confirmed read "With Dana for approval", because the slot read never selected poster_confirmed_completion_at.
 * This reads the member's OWN roster row (useCrewSlot, CREW_SLOT_COLUMNS) through crewMemberStep, the same rule the
 * member's Working card follows, and says the step in the page's next-step words. Before the member confirms their
 * spot the tracker's own crew line stands (JA-33), so this returns null there.
 * Guard: src/test/crewMemberLine.test.ts.
 */
import type { NextStepValue } from "@/components/ui/NextStep";
import { instantLabel } from "./jobProgressState";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobLines";
import { crewMemberStep, type CrewSlot } from "@/lib/crewLifecycle";

// Walk 3 (12-01): the job page hands its tracker the member's OWN roster stamps (the Working card's rule), so the bar
// never says "Offered" once they are on the crew. Re-exported here so the page reads the crew member's two rules from one place.
export { withCrewSlotStamps } from "@/lib/crewLifecycle";

export function crewMemberLine(
  slot: Pick<CrewSlot, "helper_confirmed_at" | "helper_on_the_way_at" | "helper_arrived_at" | "poster_confirmed_arrival_at" | "helper_completed_at"> & { poster_confirmed_completion_at?: string | null; helper_arrival_verified_at?: string | null; response_deadline?: string | null } | null | undefined,
  jobStatus: string | null | undefined,
  posterFirst: string | null | undefined,
  /** Walk 3 (12-01): the job's day has passed (jobIsOverdue). Before arriving, the tracker's own line then stands: it is
   *  the Working card's sentence ("Day passed — tap I'm on my way"), so the page and the card say the same thing. */
  dayPassed = false,
  /** W-CREWDISP: whether the open report is about THIS member (crew_dispute_sides, their own row) and still unanswered. */
  report: { aboutMe: boolean; answered: boolean } | null = null,
): NextStepValue | null {
  if (!slot) return null;
  if (jobStatus === "disputed") {
    // The pay of the whole crew is on hold. The member the report is about answers it; one still at work carries on
    // (the crew's own steps stay open, 20261228154153 F1); anyone else reads the tracker's dispute line.
    if (report?.aboutMe && !report.answered) {
      return { who: "you", text: wordInLang("jl.crewAnswerReport", "Answer the report about your part"), body: wordInLang("jl.crewReportHold", "A problem was reported about your part. Say what happened and add photos. Pay is on hold until it's settled.") };
    }
    // A spot not accepted yet cannot be accepted on a disputed job (the server refuses it), so there is no step to offer.
    if (!slot.helper_confirmed_at) return null;
    const mine = crewMemberLine(slot, "in_progress", posterFirst, dayPassed);
    return mine?.who === "you" && !slot.helper_completed_at
      ? { ...mine, body: wordInLang("jl.crewReportCarryOn", "A problem was reported on this job. You can still finish your part. Pay is on hold until it's settled.") }
      : null;
  }
  const named = (posterFirst ?? "").trim();
  const poster = named || wordInLang("jl.crewThePoster", "the person who posted this job");
  const step = crewMemberStep(slot, jobStatus);
  if (dayPassed && (step === "set_out" || step === "arrive")) return null;
  switch (step) {
    case "confirm":
      // W-CREWOFFERPAGE: an offered spot says by when, as a one-Helpr offer does (JOB-504's answer-by).
      return slot.response_deadline && Date.parse(slot.response_deadline) > Date.now()
        ? { who: "you", text: wordInLang("jl.crewAcceptSpot", "Accept your spot on the crew"), by: wordInLang("jl.crewBy", `by ${instantLabel(Date.parse(slot.response_deadline))}`, { when: instantLabel(Date.parse(slot.response_deadline)) }) }
        : null;
    case "waiting_for_crew":
      return { who: "them", text: wordInLang("jl.crewWaitRest", "You're on the crew. Waiting for the rest of the crew to be hired") };
    case "set_out":
      return { who: "you", text: wordInLang("jl.crewSetOut", "Tap I'm on my way when you leave") };
    case "arrive":
      return { who: "you", text: wordInLang("jl.crewArrive", "Tap I've arrived when you get there") };
    case "awaiting_poster":
      return { who: "them", text: wordInLang("jl.crewWaitArrived", `Waiting on ${poster} to confirm you arrived`, { name: poster }) };
    case "finish":
      return { who: "you", text: wordInLang("jl.crewFinish", "Mark your part done when you finish") };
    case "done":
      return slot.poster_confirmed_completion_at
        ? { who: "info", text: named ? wordInLang("jl.crewWorkConfirmed", `${named} confirmed your work`, { name: named }) : wordInLang("jl.crewWorkConfirmedAnon", "The person who posted this job confirmed your work") }
        : { who: "them", text: wordInLang("jl.crewWaitWork", `You marked your part done. Waiting on ${poster} to confirm your work`, { name: poster }) };
  }
}
