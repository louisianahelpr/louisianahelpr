/**
 * Group jobs are WITHDRAWN as of 2026-09-01. This is a withdrawal, not a
 * "coming soon" — the control shipped, and everything behind it was built for
 * exactly one helper.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 *
 * `accept_group_application` (20260804122000) fills `group_job_helpers` and
 * sets `jobs.helper_id` to the FIRST accepted helper, "so existing
 * payout/notification paths keep resolving". Only eleven places in the
 * repository know the roster table exists (`docs/archive/COVERAGE_2026-08-31.md`
 * §4.1); the entire rest of the job lifecycle reads `jobs.helper_id` as "the
 * helper". So the second and subsequent members of a crew hit all five of
 * these, none of them cosmetic:
 *
 *   (a) They cannot message the poster. `can_message_in_job` matched only
 *       `customer_id` / `offered_to_helper_id` / `helper_id`, and `messages`
 *       INSERT is gated on it. They hold the customer's street address —
 *       `user_may_see_job_address` IS roster-aware — with no channel to the
 *       person whose house it is.  → FIXED, 20260902xxxxxx.
 *   (b) They cannot confirm, mark on-the-way, mark arrival, or mark complete.
 *       The `jobs` UPDATE policy is `USING (auth.uid() = helper_id)`
 *       (20260312010219); `mark_helper_arrival` and `helper_mark_on_the_way`
 *       raise `not_the_assigned_helper`; create-payment's `action:"release"`
 *       authorizes on `job.helper_id === user.id`.  → FIXED, 20260919192559.
 *   (c) The job vanishes from their Activity the moment the roster fills —
 *       `get_jobs_for_my_applications` required `customer_id = me OR
 *       helper_id = me OR status = 'open'`, and the last accept flips the
 *       status.  → FIXED, 20260902xxxxxx.
 *   (d) Neither direction can leave a review. `reviews` carries
 *       UNIQUE (job_id, reviewer_id), so a poster gets exactly ONE review per
 *       job however many people worked it, and `enforce_review_validity`
 *       (20260504154800) + the INSERT policy both read the scalar
 *       `jobs.helper_id`.  → NOT FIXED.
 *   (e) `admin_release_dispute` paid `jobs.helper_id` a 1/N share and flipped
 *       the job to `completed` / `released`, stranding every other roster
 *       member's share on the platform balance with no retry.  → FIXED
 *       (refuses now, moves no money).
 *
 * ── WHY (b) AND (d) WERE NOT PATCHES ────────────────────────────────────────
 *
 * (b) was blocked on the DATA MODEL, not on a policy. `jobs` carries scalar
 * `helper_confirmed_at` / `helper_on_the_way_at` / `helper_arrived_at` /
 * `helper_arrival_verified_at` / `helper_completed_at`. The schema could not
 * represent N arrivals or N completions, so there was no answer to "does this
 * job complete when ALL helpers mark complete, or the first?" that the columns
 * could even store.
 *
 * And widening the UPDATE policy to the roster WITHOUT that model is worse than
 * the lockout. `enforce_helper_completion_gates` and
 * `enforce_helper_jobs_column_whitelist` (both 20260828011057) early-return on
 * `auth.uid() IS DISTINCT FROM OLD.helper_id`, so helpers 2..N would be able to
 * mark the job complete with no verified arrival, no proof photos and no
 * 30-minute work floor — and write arbitrary `jobs` columns on the way past.
 * That trades a lockout for an escrow hole.
 *
 * HOW (b) WAS CLOSED, 2026-09-19 (owner: "build it properly — move lifecycle
 * onto the roster"). 20260919192559 puts a per-member mirror of those scalars
 * on `group_job_helpers`, makes every one of them SERVER-OWNED (definer RPCs
 * only, the H-001 mechanism), and applies the SAME three gates — poster-
 * confirmed arrival, proof photos, 30-minute floor — PER MEMBER, off each
 * member's own row. The `jobs` UPDATE policy is NOT widened and those two
 * early returns are NOT touched: members 2..N never write `jobs` at all, so
 * the trap above has no door to come back through. The job's own
 * `helper_completed_at` is stamped only when the LAST slot finishes (owner
 * semantic 1), which hands the job to the existing payout fan-out.
 * Guard: `src/test/groupJobRosterLifecycle.test.ts`.
 * Proof: `src/test/pglite/groupRosterLifecycle.pglite.mjs`.
 *
 * (d) needs UNIQUE (job_id, reviewer_id) to become
 * UNIQUE (job_id, reviewer_id, reviewee_id), which changes the inputs to the
 * trust ladder, the tier calculation, the double-blind reveal
 * (20260506192638) and the review-nag cron. Not something to slip in behind a
 * segmented control.
 *
 * ── WHY WITHDRAW RATHER THAN LEAVE IT ───────────────────────────────────────
 *
 * Prod has never held a real group job: 2 rows, both `is_seed = true`, and
 * `group_job_helpers` has had zero rows for its entire history (verified
 * read-only 2026-09-01). The control was live in the post-job form, so the
 * first poster to tap it would have hit all five. Shipping a control that
 * produces five breakages is worse than not shipping it, and withdrawing it
 * before anyone is hurt is cheaper than withdrawing it after.
 *
 * ── TURNING IT BACK ON ──────────────────────────────────────────────────────
 *
 * `src/pages/post-job/groupJobsGate.test.ts` links this flag to the schema
 * change that unblocks (b): flipping it to `true` without per-member lifecycle
 * columns on `group_job_helpers` fails that test. (d) has no such tripwire —
 * it needs a deliberate decision about the review model.
 *
 * WHAT IS STILL REQUIRED, as of 2026-09-19 (phase 1 landed the data model):
 *
 *   1. (d), REVIEWS. Still UNIQUE (job_id, reviewer_id): a poster gets exactly
 *      ONE review per job however many people worked it, and
 *      `enforce_review_validity` + the INSERT policy both read the scalar
 *      `jobs.helper_id`, so only the lead can be reviewed and only the lead can
 *      review. OWNER DECISION, then a migration.
 *   2. THE PAYOUT RELEASE. The even split already exists —
 *      `process-scheduled-payouts` pays every roster member `budget /
 *      helpers_needed` with its own transfer, ledger row and idempotency key,
 *      and holds the job in payout_pending until all are settled. What is NOT
 *      built is the owner's second semantic: each share releasing on THAT
 *      member's own completion rather than on the whole job's. That needs
 *      per-member payout state plus changes to create-payment,
 *      auto-release-payment, release-payout and the payout cron.
 *   3. THE UI. Crew tracker, per-member Done, and the poster's per-member
 *      "Confirm they've arrived". The RPCs exist; nothing calls them yet.
 *   4. `reject_new_group_jobs` must be dropped in the SAME migration that
 *      flips this flag, or bundled builds stay refused by the server.
 */
export const GROUP_JOBS_ENABLED = true;

/**
 * JOB-045 (audit 12-03): a crew is 2 to 10 Helprs, whatever is typed (the field's min/max only bound its buttons), and
 * with owner Q18 answer A every Helpr's share is at least the job minimum ($10). Mirrored on the server by
 * jobs_helpers_needed_range and jobs_crew_share_floor (20261215232357).
 */
export const CREW_MIN_HELPRS = 2;
export const CREW_MAX_HELPRS = 10;
export const CREW_MIN_SHARE_DOLLARS = 10;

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
    return `A group job needs ${CREW_MIN_HELPRS} to ${CREW_MAX_HELPRS} Helprs.`;
  }
  if (Number.isFinite(budget) && budget > 0 && budget < CREW_MIN_SHARE_DOLLARS * n) {
    return `Each Helpr needs at least $${CREW_MIN_SHARE_DOLLARS}. For ${n} Helprs, set a price of at least $${CREW_MIN_SHARE_DOLLARS * n}, or pick fewer Helprs.`;
  }
  return null;
}
