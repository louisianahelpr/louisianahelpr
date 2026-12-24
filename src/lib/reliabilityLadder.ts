/**
 * reliabilityLadder — the ONE statement of the shared reliability-strike
 * ladder the backend actually enforces (`apply_job_denial_consequence`,
 * migration 20260829030000_consolidate_consequence_ladders.sql, where it shares
 * `apply_consequence_ladder` with the message and cancellation ladders; also
 * applied by `helper_cancel_booking`). This used to cite 20260829010000, which
 * is `stagger_http_cron_schedules` and contains no ladder code at all — the
 * correct file is the one already cited 40 lines below:
 *
 *   strike 1  — recorded, courtesy warning only
 *   strike 2  — FINAL WARNING (ban_status 'final_warning', RPC action "warning")
 *   strike 3  — 7-DAY SUSPENSION (temp_banned + auto_suspended_until,
 *               RPC action "temp_ban")
 *   strike 4+ — 7-DAY RESTRICTION + HUMAN BAN REVIEW (RPC action
 *               "pending_ban_review"; an admin confirms or dismisses in
 *               /admin?view=banreview — a permanent ban is never automatic)
 *
 * Every surface that DESCRIBES the ladder reads these strings. Two surfaces
 * (the decline confirm and the poster's denial-policy bullets) were still
 * describing the retired 5-strike ladder after the RPC moved on — copy that
 * quotes a consequence must not be able to drift from the code that applies it.
 */

/** Bullet-list rungs, e.g. for the community rules (CommunitySection). */
export const RELIABILITY_LADDER_RUNGS = [
  "1st — recorded, no penalty",
  "2nd — final warning",
  "3rd — 7-day suspension",
  "4th — 7-day restriction, admin reviews for a permanent ban",
] as const;

/**
 * One-sentence version for confirm callouts. Callers prepend what earns the
 * strike ("Cancelling a job you committed to counts as a reliability strike: …").
 */
export const RELIABILITY_LADDER_SENTENCE =
  "a second is a final warning, a third suspends your account for 7 days, and a fourth restricts it for 7 days while an admin decides on a permanent ban";

/** A cancel 24 or more hours out, either side: helper_cancel_booking and poster_cancel_job both gate on is_late_cancellation. */
export const CANCEL_OVER_24H_NOT_A_STRIKE =
  "The start is more than 24 hours away, so this isn't a strike. Inside 24 hours, cancelling counts as one.";

/* ─────────────────────────  NO-SHOW LADDER  ───────────────────────── */

/**
 * The POSTER-cancellation ladder. Three rungs, not four — a different ladder
 * from RELIABILITY_LADDER_RUNGS above, which is the Helpr-side job-denial one.
 *
 * Verified against apply_cancellation_violation_consequence
 * (20260829030000_consolidate_consequence_ladders.sql:69-83):
 *   p_rungs   = ['warning', 'final_warning', 'pending_ban_review']
 *   p_effects = ['notify',  'final_warning', 'permanent']
 *   p_permanent_requires_review = true   → 'permanent' becomes 'review'
 *   p_suspension_days           = 7
 *
 * WHY IT EXISTS. Three surfaces hand-typed this list — CancellationDialog,
 * WarningsTab and the Community policy page — and all three were TRUE, which
 * is exactly why it needed a constant rather than a correction. They were true
 * last time too, and then the RPC moved and "five strikes is a ban" shipped in
 * front of users for weeks. Three copies is three chances to miss the next
 * change.
 *
 * Do NOT substitute RELIABILITY_LADDER_RUNGS here. The two ladders genuinely
 * differ in length and in what each rung does; interchanging them would
 * replace true copy with false copy, which is worse than undereived copy.
 */
export const CANCELLATION_LADDER_RUNGS = [
  "1st — written warning recorded, admins notified",
  "2nd — final warning",
  "3rd and beyond — 7-day restriction, admin reviews for a permanent ban",
] as const;

/**
 * The no-show ladder, which is a DIFFERENT ladder with its own counter — it
 * counts confirmed no-show reports, not reliability strikes — but as of
 * migration 20260831183302 it ends on the same rung as every other ladder in
 * the app. `report_helper_no_show` now delegates to the same
 * `apply_consequence_ladder` core with `p_permanent_requires_review => true`:
 *
 *   report 1  — FINAL WARNING (ban_status 'final_warning', RPC action "warning")
 *   report 2+ — 7-DAY RESTRICTION + HUMAN BAN REVIEW (temp_banned +
 *               auto_suspended_until, RPC action "pending_ban_review"; an admin
 *               confirms or dismisses in /admin?view=banreview)
 *
 * "Report 2" means the second report from a DIFFERENT poster: the RPC counts
 * DISTINCT reporters (GUARD 3b), so one poster acting alone can warn a Helpr
 * but can never reach the top rung.
 *
 * Until that migration the second report was an automatic, irreversible
 * permanent ban — triggered by one counterparty tapping a button on an event
 * the platform never independently verifies. It was the last ladder still
 * doing that. Any surface that DESCRIBES this consequence reads this string.
 *
 * One-sentence form, for confirm callouts and the legal page; callers prepend
 * what earns it ("This will go on the Helpr's record — …"). There is
 * deliberately no bullet-list sibling: with only two rungs, no surface needs
 * one, and an unused export is one more thing that can drift.
 */
export const NO_SHOW_LADDER_SENTENCE =
  "a first report is a final warning, and a second one from a different person who posted a job restricts their account for 7 days while an admin decides whether to ban it permanently";

/** FTU-0956: the Community rules row "No-show: final warning, then admin review" (in "What you owe each other"), so a
 *  link can open that row itself. /rules#no-show opens the section and the row. */
export const NO_SHOW_ROW_ANCHOR = "no-show";

/** FTU-1652 (owner 2026-12-22): final_warning_ends_at() in 20261222200200. Strikes stay on record; an open ban review holds the warning. */
export const FINAL_WARNING_ENDS =
  "A final warning ends after 90 days with no new strike, unless our team is still reviewing your account. Earlier strikes still count toward the next step.";
