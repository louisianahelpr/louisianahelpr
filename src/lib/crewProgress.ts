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
