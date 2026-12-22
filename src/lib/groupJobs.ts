/**
 * Group jobs (crews) are ON for everyone (GROUP_JOBS_ENABLED = true; 20261006200446 dropped the server's reject trigger).
 * JOB-528 (audit 1216): this header used to describe the 2026-09-01 withdrawal, with reviews unfixed and the crew
 * RPCs uncalled; all of that was long out of date. The 2026-09-01 history is in git and docs/archive.
 *
 * WHERE IT STANDS
 *   - No lead (Q407, 20260925154606): every member is equal; jobs.helper_id is not "the Helpr" of a crew.
 *   - Per-member lifecycle on group_job_helpers (20260919192559): helper_confirmed_at, helper_on_the_way_at,
 *     helper_arrived_at, helper_arrival_verified_at and helper_completed_at mirror the jobs scalars, are server-owned
 *     (definer RPCs only) and carry the same gates per member (arrival, proof photos, 30-minute floor).
 *     Guards: src/test/groupJobRosterLifecycle.test.ts, src/test/crewLifecycleRpcsHaveCallers.test.ts.
 *   - Reviews: UNIQUE (job_id, reviewer_id, reviewee_id) (20260925154606), so poster and each member review each other.
 *   - Pay: a member's share can be paid on its own once the poster confirms their work
 *     (src/test/crewMemberPaidOnApproval.test.ts); a crew's tip is split per member.
 *   - Size: 2 to 10 Helprs, each share at least the job minimum (below; src/test/crewSizeIsBounded.test.ts).
 *
 * The flag stays as the one switch the post form and the server-side guard read
 * (src/pages/post-job/groupJobsGate.test.ts links it to the roster lifecycle columns).
 */
import { wordInLang } from "@/lib/i18n/inLang";
export const GROUP_JOBS_ENABLED = true;

/**
 * JOB-045 (audit 12-03): a crew is 2 to 10 Helprs, whatever is typed (the field's min/max only bound its buttons), and
 * with owner Q18 answer A every Helpr's share is at least the job minimum ($10). Mirrored on the server by
 * jobs_helpers_needed_range and jobs_crew_share_floor (20261215232357).
 */
const CREW_MIN_HELPRS = 2;
const CREW_MAX_HELPRS = 10;
const CREW_MIN_SHARE_DOLLARS = 10;

/** The crew size a typed value stands for: digits only, clamped to 2..10 (empty or junk is 2). */
export function clampCrewSize(raw: string | number | null | undefined): number {
  const n = typeof raw === "number" ? Math.trunc(raw) : parseInt(String(raw ?? "").replace(/[^0-9]/g, ""), 10);
  if (!Number.isFinite(n)) return CREW_MIN_HELPRS;
  return Math.min(CREW_MAX_HELPRS, Math.max(CREW_MIN_HELPRS, n));
}

/** Why a crew can't post as typed (null when it can). `budget` is the whole job price the crew splits. */
export function crewSizeProblem(raw: string, budget: number): string | null {
  const n = parseInt(raw, 10);
  if (!/^[0-9]+$/.test(raw.trim()) || n < CREW_MIN_HELPRS || n > CREW_MAX_HELPRS) {
    return wordInLang("pjs.crewSize", `A group job needs ${CREW_MIN_HELPRS} to ${CREW_MAX_HELPRS} Helprs.`, { min: CREW_MIN_HELPRS, max: CREW_MAX_HELPRS });
  }
  if (Number.isFinite(budget) && budget > 0 && budget < CREW_MIN_SHARE_DOLLARS * n) {
    return wordInLang("pjs.crewShare", `Each Helpr needs at least $${CREW_MIN_SHARE_DOLLARS}. For ${n} Helprs, set a price of at least $${CREW_MIN_SHARE_DOLLARS * n}, or pick fewer Helprs.`, { share: CREW_MIN_SHARE_DOLLARS, n, total: CREW_MIN_SHARE_DOLLARS * n });
  }
  return null;
}
