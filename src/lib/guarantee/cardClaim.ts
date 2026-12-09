/**
 * JOB-457 (fix queue 12-03 Q3-27): an open Helpr Guarantee request on a job card. After the poster taps "Not done
 * right" the Helpr has until helpr_answer_by to answer (else guarantee_sweep files a dispute and their pay waits for
 * our team). After the Helpr taps "Mark fixed" the poster has until poster_answer_by (else it counts as fixed). Those
 * deadlines lived only in a push and at the bottom of /jobs/:id, so a job with one sat under Done on both sides.
 *
 * get_my_activity_cores carries each side's open requests (20261209080010: poster_guarantee_claims in the posted
 * part, helpr_guarantee_claims in the applied part), useActivityData lays one on its job as `open_guarantee`, and the
 * buckets (activityFilters), the card's line (jobStatusLine) and Home's to-dos (needsYouTodos) read it from there.
 * No money and no rule here: the server's statuses and clocks, read as they are.
 */
export type GuaranteeCardStatus = "awaiting_helpr" | "fix_scheduled" | "fixed";

export interface GuaranteeCardClaim {
  job_id: string;
  status: GuaranteeCardStatus;
  helpr_answer_by: string | null;
  poster_answer_by: string | null;
  /** The day the Helpr picked to fix it (a date, no time). */
  fix_date: string | null;
}

const STATUSES = new Set<string>(["awaiting_helpr", "fix_scheduled", "fixed"]);

/** The payload's rows by job id; anything not an open request is left out. An older database sends none. */
export function guaranteeClaimMap(rows: unknown): Map<string, GuaranteeCardClaim> {
  const out = new Map<string, GuaranteeCardClaim>();
  if (!Array.isArray(rows)) return out;
  for (const r of rows as Partial<GuaranteeCardClaim>[]) {
    if (r && typeof r.job_id === "string" && typeof r.status === "string" && STATUSES.has(r.status)) {
      out.set(r.job_id, {
        job_id: r.job_id,
        status: r.status,
        helpr_answer_by: r.helpr_answer_by ?? null,
        poster_answer_by: r.poster_answer_by ?? null,
        fix_date: r.fix_date ?? null,
      });
    }
  }
  return out;
}

/** The job with its open request laid on it, or the job as it was. */
export function withGuaranteeClaim<J extends { id: string }>(job: J, claims: ReadonlyMap<string, GuaranteeCardClaim>): J {
  const claim = claims.get(job.id);
  return claim ? Object.assign({ ...job }, { open_guarantee: claim }) : job;
}

type WithClaim = { status?: string | null; open_guarantee?: GuaranteeCardClaim | null };

const ahead = (at: string | null, now: number) => {
  const ms = at ? Date.parse(at) : NaN;
  return Number.isFinite(ms) && ms > now;
};

/**
 * The Helpr's move on a done job, or null: "answer" while the poster's request waits on them (and the clock is still
 * running), "fix" once they picked a day (until they tap Mark fixed).
 */
export function guaranteeHelprMove(job: WithClaim | null | undefined, now: number = Date.now()): "answer" | "fix" | null {
  const c = job?.status === "completed" ? job.open_guarantee : null;
  if (!c) return null;
  if (c.status === "awaiting_helpr") return ahead(c.helpr_answer_by, now) ? "answer" : null;
  return c.status === "fix_scheduled" ? "fix" : null;
}

/** The poster's move on a done job: the Helpr says it's fixed and the poster's clock is still running. */
export function guaranteePosterMove(job: WithClaim | null | undefined, now: number = Date.now()): boolean {
  const c = job?.status === "completed" ? job.open_guarantee : null;
  return !!c && c.status === "fixed" && ahead(c.poster_answer_by, now);
}
