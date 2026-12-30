import type { GroupHelper } from "@/components/groupHelper";
import { crewApprovedAloneBy, crewConfirmByNote } from "@/lib/crewLifecycle";

/** JOB-508: the line under a finished crew part that says when it is approved without the poster. Null when no time is known. */
export function crewPartNote(h: GroupHelper, helpers: readonly GroupHelper[], jobStatus: string | null | undefined): string | null {
  const crew = helpers.filter((x) => x.helper_id);
  const lastDone = crew.every((x) => x.helper_completed_at)
    ? crew.map((x) => x.helper_completed_at as string).sort((a, b) => Date.parse(a) - Date.parse(b)).pop() ?? null
    : null;
  const when = crewApprovedAloneBy(
    { helper_completed_at: h.helper_completed_at ?? null, poster_confirmed_completion_at: h.poster_confirmed_completion_at },
    { status: jobStatus, helper_completed_at: lastDone },
  );
  return when ? crewConfirmByNote(when) : null;
}

/**
 * JWO-05: a member who tapped "I've arrived" and nobody proved it (no location match, no tap from the poster; the roster's
 * arrivalConfirmable). That claim refuses the no-show report and the cancel, so the poster reports it and our team decides,
 * from 30 minutes after the start, as the no-show. Only 'in_progress', the one status rpc_report_crew_member_problem takes
 * (a check-in always moves the job there).
 */
export function saysHereUnproved(h: GroupHelper, jobStatus: string | null | undefined): boolean {
  return h.status === "accepted" && jobStatus === "in_progress";
}
