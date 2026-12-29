/**
 * WHERE A CREW IS, FROM ITS OWN ROSTER (docs/JOB-STAGES.md, JWO-09 and JWO-10, 2026-12-28). A crew job's row carries nobody's
 * stamps (Q407), so the poster's line and tracker could only read its status: "Offer sent, they haven't accepted yet"
 * over a crew that was all in, and On the way and Arrived ticked the moment the start time passed. The surfaces that
 * have read the roster (the Posted card, the job page) lay this on the job; derivePosterWait reads it. No imports, so
 * it adds nothing to a first screen.
 */
export interface CrewProgress {
  /** Spots with a Helpr in them. */
  hired: number;
  /** Of those, how many said yes. */
  accepted: number;
  /** How many tapped On my way, or got further. */
  setOut: number;
  /** How many got there, by their own word or proved, or are done. */
  arrived: number;
}

interface Row {
  helper_id: string | null;
  status?: string | null;
  helper_confirmed_at?: string | null;
  helper_on_the_way_at?: string | null;
  helper_arrived_at?: string | null;
  helper_arrival_verified_at?: string | null;
  poster_confirmed_arrival_at?: string | null;
  helper_completed_at?: string | null;
}

/** The job with its crew's progress; the job as it is when it is not a crew or its roster has not been read. */
export function withCrewProgress<J extends { is_group_job?: boolean | null }>(job: J, roster: readonly Row[] | null | undefined): J & { crew_progress?: CrewProgress } {
  if (job.is_group_job !== true || !roster) return job;
  const on = roster.filter((r) => !!r.helper_id && (r.status ?? "accepted") === "accepted");
  const there = (r: Row) => !!(r.helper_arrived_at || r.helper_arrival_verified_at || r.poster_confirmed_arrival_at || r.helper_completed_at);
  return {
    ...job,
    crew_progress: {
      hired: on.length,
      accepted: on.filter((r) => !!r.helper_confirmed_at).length,
      setOut: on.filter((r) => !!r.helper_on_the_way_at || there(r)).length,
      arrived: on.filter(there).length,
    },
  };
}

/** A crew member's own roster stamps (group_job_helpers), as their card, page and bucket read them. */
export interface CrewMemberStamps {
  helper_confirmed_at: string | null;
  helper_on_the_way_at: string | null;
  helper_arrived_at: string | null;
  helper_arrival_verified_at: string | null;
  poster_confirmed_arrival_at: string | null;
  helper_completed_at: string | null;
  response_deadline?: string | null;
}

/**
 * The job AS THIS MEMBER LIVES IT: the job row with their own roster stamps in
 * place of the job's scalar ones (which belong to nobody on a crew). Lets the
 * shared single-Helpr readers (the collapsed card's status line) describe a
 * crew member's own step without a crew copy of each of them.
 */
export function withCrewSlotStamps<J extends object>(job: J, slot: CrewMemberStamps | null | undefined): J {
  if (!slot) return job;
  return {
    ...job,
    // Walk 3 (12-01): says these stamps are THIS member's own, so a reader can tell "has not set out" from "a crew's
    // job row carries no stamps" (helperOverdue in jobStatusLine.ts).
    crew_member_stamps: true,
    helper_confirmed_at: slot.helper_confirmed_at,
    helper_on_the_way_at: slot.helper_on_the_way_at,
    helper_arrived_at: slot.helper_arrived_at,
    helper_arrival_verified_at: slot.helper_arrival_verified_at,
    poster_confirmed_arrival_at: slot.poster_confirmed_arrival_at,
    helper_completed_at: slot.helper_completed_at,
    // JOB-504: the member's own answer-by, so the collapsed strip's "Accept your spot" carries its clock.
    ...(slot.response_deadline ? { response_deadline: slot.response_deadline } : {}),
  };
}

/**
 * W-NEEDS (walk 12-29): an application whose crew job is read as this member lives it, from the roster row the Jobs list
 * attached (`crew_slot`, useActivityData). The bucket, the badge and Home read the job row, which carries nobody's
 * stamps on a crew: a member whose part was done sat in Needs you, and a spot waiting on their answer sat in Active.
 */
export function asCrewMember<A extends { job?: object | null }>(app: A): A {
  const job = app.job as (object & { is_group_job?: boolean | null; crew_slot?: CrewMemberStamps | null; crew_member_stamps?: boolean }) | null | undefined;
  if (!job || job.is_group_job !== true || !job.crew_slot || job.crew_member_stamps) return app;
  return { ...app, job: withCrewSlotStamps(job, job.crew_slot) };
}
