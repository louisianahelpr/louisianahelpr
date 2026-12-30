/**
 * EVERY NOTIFICATION PRODUCER, AND WHICH JOURNEY LEG ASSERTS ITS ROW (Q230).
 *
 * notifications.spec.ts promised that the legs it cannot drive are "annotated
 * uncovered". On 2026-09-26 five of them (direct offer, saved-search match,
 * job-match fan-out, tip, the cron notifications) had neither an annotation nor
 * a leg. This registry is the fix for the whole class, not the five:
 *
 *   - its keys are the producer inventory DERIVED FROM SOURCE by
 *     src/test/helpers/notificationProducers.ts (every SQL function that inserts
 *     into notifications, every edge-function file that does, every
 *     create-notification template), and
 *     src/test/notificationProducersCovered.test.ts fails in BOTH directions:
 *     a producer with no entry here, or an entry for a producer that is gone;
 *   - a `driven` entry names the journey spec and a code EVIDENCE string (the
 *     REST filter or copy it asserts on) that must appear in that spec's code,
 *     comments excluded — "driven" means a leg asserts the row, not that a leg
 *     happens to pass through the door;
 *   - every `uncovered` entry is announced at run time by
 *     notifications.spec.ts ("every producer no leg asserts is annotated
 *     uncovered"), so the reason is on the run, not only in this file.
 *
 * "GAP" reasons are honest open work: reachable with the two shared accounts,
 * not asserted by any leg yet.
 */

export type ProducerCoverage =
  | { driven: { spec: string; evidence: string } }
  | { uncovered: string };

const NOTIF = "e2e/journeys/notifications/notifications.spec.ts";
const MONEY = "e2e/journeys/04-money-outcomes.spec.ts";
const MARKET = "e2e/journeys/02-marketplace.spec.ts";
const DECLUTTER = "e2e/journeys/06-declutter-notices.spec.ts";
const ADMIN_SAFETY = "e2e/journeys/04-admin-safety.spec.ts";

/* Reasons shared by several producers. Each names the concrete obstacle. */
const CRON = (job: string) =>
  `pg_cron job "${job}" is its only caller and authenticated has no EXECUTE on it (has_function_privilege, prod, 2026-09-26), so no journey door can fire it on demand`;
const SCHEDULED_EDGE =
  "scheduled edge function (cron-invoked with the service-role key); a journey has no door that runs it on demand, and waiting for its schedule does not fit a nightly journey";
const STRIPE_EVENT = (event: string) =>
  `fires on the Stripe webhook event ${event}, which the journeys' test-mode 4242 checkout never produces`;
const STRIKE =
  "writes a strike/violation or a ban-status change against its target; the only targets a journey has are the two shared accounts, and striking them locks every lane (the same lock-out scenarios.ts REAL_BACKEND_UNREACHABLE records). Needs a dedicated seed account the run may strike and restore";
const ADMIN_ONLY = (what: string) =>
  `admin-only (${what}); the admin password exists only as a CI secret and no journey leg drives this door yet — GAP`;
const GAP = (door: string) =>
  `GAP — reachable with the two shared accounts via ${door}, but no journey leg asserts the notification row it writes`;
const FANOUT =
  "fans a funded job out to real Helprs (by parish, or by location for an urgent job); seed jobs were visible publicly when this was written (seed_jobs_hidden_publicly() = false on prod, measured 2026-09-26; true since 2026-10-06, measured 2026-10-14, which also stops the fan-out for is_seed jobs), so a journey job that carried a parish or location could notify real users whenever the switch is off. The journeys keep parish null on purpose";
const INSTANT_BOOK =
  "GAP — instant book (20261101063725 to 20261101074901): the poster books a Helpr straight from the top 3 against that Helpr's private floor and calendar, on a card hold or a paid job; no journey leg books one between the two shared accounts yet, so the notification rows it writes are not asserted";
const SERIES =
  "GAP — a recurring series; no journey posts one between the two shared accounts, and every visit of a funded series is its own Stripe test charge, so the series doors and the notification rows they write are not driven";
const BAN_SETTLE =
  "GAP — runs when an account becomes banned; 04-admin-safety bans a throwaway that holds no live job or series, so the settlement branches that notify the counter-party never fire. A throwaway with a funded job against a shared account is not driven yet";
const DISPUTE =
  "needs an open dispute; every rpc_open_dispute pages #ops-alerts (notify_ops_dispute_filed) and freezes an escrow for an admin, so the journeys do not open one per run (e2e/prod-audit/fundedOpenJob.ts keeps ONE disputed fixture instead)";

// @two-way src/test/notificationProducersCovered.test.ts:an entry whose producer is gone from source fails
export const NOTIFICATION_PRODUCERS: Record<string, ProducerCoverage> = {
  // ── SQL functions ───────────────────────────────────────────────────────
  "sql:identity_notify_posters_before_start": { uncovered: "tells a poster 24 hours before the start that their Helpr has not verified their ID, and only while the identity_check switch is on, which stays off until one real session works; a journey cannot wait out a real start. Proven in src/test/pglite/idCheckTiming.pglite.mjs (sent once, not again on a second run)." },
  "sql:shops_mark_pickup_address_refused": { uncovered: "tells a shop owner once that Stripe refused their pickup address for sales tax (Q2146); only shop-checkout calls it, when Stripe Tax answers a refusal for a real address, which a journey cannot make Stripe do on demand. Proven in src/test/pglite/shopsPickupTaxRefused.pglite.mjs (one notice per address, a new address tells again) and src/test/edge/shop-checkout.test.ts." },
  "sql:admin_reverse_violation": { uncovered: ADMIN_ONLY("reverses a violation from the admin user view") },
  "sql:admin_set_payout_hold": { uncovered: ADMIN_ONLY("holds a Helpr's payouts from Admin > Payouts and tells the Helpr (FTU-1634); proven in src/test/pglite/payoutHoldDenyTellsHelpr.pglite.mjs") },
  "sql:admin_deny_payout_hold": { uncovered: ADMIN_ONLY("denies a held payout from Admin > Payouts and tells the Helpr the reason (FTU-1634); proven in src/test/pglite/payoutHoldDenyTellsHelpr.pglite.mjs") },
  "sql:admin_delete_review": { uncovered: ADMIN_ONLY("removes a review from Admin > Reports and tells the reviewer once (JOB-373); asserted in src/test/auditMl1216/job09AdminReviewRemoval.test.ts") },
  "sql:respond_to_review": { uncovered: "tells a reviewer once when the reviewee first replies (JOB-378); the reply needs a revealed review on a finished job, which takes both sides' reviews or the closed review window, more than one journey run reaches on the shared accounts; asserted in src/test/auditMl1216/job09ReviewReply.test.ts" },
  "sql:apply_consequence_ladder": { uncovered: STRIKE },
  "sql:sweep_unanswered_applications": { uncovered: "needs a pending application 24 to 72 hours old in daytime; the journeys apply and answer in the same pass. Proven in src/test/pglite/applicantNudgesAndFilledNotice.pglite.mjs." },
  "sql:nudge_confirm": { uncovered: "a Nudge needs a booked job inside its day-before window with the other side unconfirmed; the journeys book same-pass seed jobs that never sit in that window. Proven in src/test/pglite/confirmRepost.pglite.mjs (sent, too soon, already confirmed, not a party, restricted)." },
  "sql:end_recurring_series_by_platform": { uncovered: "ends a recurring series for the platform (an admin with a reason, or a chargeback); the journeys create no recurring series with a booked Helpr, and Stripe is live, so a chargeback cannot be made. Proven in src/test/pglite/seriesEndByPlatform.pglite.mjs and src/test/edge/chargebackEndsSeries.test.ts." },
  "sql:sweep_unfilled_series_visit_reminders": { uncovered: "tells a poster a funded series visit is still empty the day before it; the journeys create no recurring series, and the sweep runs once a day. Proven on a fixed clock in src/test/pglite/unfilledSeriesVisitReminder.pglite.mjs." },
  "sql:propose_job_continue_day": { uncovered: "continue another day (B118, 20261101231015): the job's party proposes a new day for an unfinished job; the journeys finish every job in one pass. Proven in src/test/pglite/jobContinueDay.pglite.mjs." },
  "sql:notify_helper_work_confirmed": { uncovered: "JOB-229 (20261217110130): the Helpr's 'Work confirmed' notice, written by a jobs trigger when the poster first stamps poster_confirmed_working_at; the journeys' poster finishes without the optional working confirm. Proven in src/test/pglite/workConfirmedNoticeServerSide.pglite.mjs." },
  "sql:notify_helper_arrival_confirmed": { uncovered: "JOB-276 (20261221203130): the Helpr's 'Arrival confirmed' notice, written by a jobs trigger when the poster first stamps poster_confirmed_arrival_at; no journey reads the row yet. Proven in src/test/pglite/arrivalAndWorkStartedNotices.pglite.mjs." },
  "sql:notify_poster_work_started": { uncovered: "JOB-276 (20261221203130): the poster's '<Name> started work' notice, written by a job_tracking trigger when the step becomes working; no journey reads the row yet. Proven in src/test/pglite/arrivalAndWorkStartedNotices.pglite.mjs." },
  "sql:report_helper_no_show": { uncovered: "Jobs audit 11-08 (20261108202000, #7): the solo no-show notice, written by the server when the poster reports the Helpr did not come; the journeys never stage a no-show (it releases or refunds a real hold). Proven in src/test/pglite/noShowNoticeServerSide.pglite.mjs." },
  "sql:answer_job_continue_day": { uncovered: "continue another day (B118): the other party answers the proposed day; the journeys never leave a job unfinished. Proven in src/test/pglite/jobContinueDay.pglite.mjs." },
  "sql:continue_day_check_in": { uncovered: "continue another day (20261108160000): the agreed new day's check-in notice; the journeys finish every job in one pass, so no job reaches a second day. Proven in src/test/pglite/continueDayResumes.pglite.mjs." },
  "sql:reopen_filled_applications": {
    uncovered: "JOBS-12 (20261226064431): tells each applicant put back when the hired Helpr leaves that the job is open again; no journey leg backs out of a hire with another applicant waiting. Proven in src/test/pglite/backoutReopensApplicants.pglite.mjs.",
  },
  "sql:report_continue_day_missed": { uncovered: "owner #4 (20261108214605): the poster's Didn't come back / the Helpr's Can't come back on an agreed continue day 6 hours past its start; the journeys finish every job in one pass, so no job has a lapsed second day. Proven in src/test/pglite/continueDayMissedReturn.pglite.mjs." },
  "sql:confirm_job_still_on": { uncovered: "the day-before \"still on\" confirm (Q4-08 JOB-238, 20261206043000) opens only from midnight (Chicago) the day before a booked job and stamps the server clock, so a journey cannot reach the window without a job dated tomorrow it then has to keep alive past midnight. Proven in src/test/pglite/dayofConfirmThroughRpc.pglite.mjs (the other side's row once, the email only when the row landed)." },
  "sql:confirm_job_continue_day": { uncovered: "continue another day (B118): the poster confirms the new day; the journeys never leave a job unfinished. Proven in src/test/pglite/jobContinueDay.pglite.mjs." },
  "sql:request_job_visit": { uncovered: "job visits (20261209235000, owner 12-09): a Helpr asks to see an open, paid job before applying or quoting, and the poster gets 'Visit request'; no journey leg asks for a visit between the two shared accounts yet, so the row is not asserted (GAP). Proven in src/test/jobVisits1209/jobVisits.pglite.mjs." },
  "sql:answer_job_visit": { uncovered: "job visits (20261209235000): the poster accepts, suggests another time for, or declines a visit request (and the Helpr answers a suggested time), each a notice to the other; no journey leg asks for a visit yet (GAP). Proven in src/test/jobVisits1209/jobVisits.pglite.mjs." },
  "sql:cancel_job_visit": { uncovered: "job visits (20261209235000): either side calls a visit off and the other gets 'Visit cancelled'; no journey leg asks for a visit yet (GAP). Proven in src/test/jobVisits1209/jobVisits.pglite.mjs." },
  "sql:close_job_visits_on_job_change": { uncovered: "job visits (20261209235000): a trigger on the job leaving 'open' tells a Helpr whose accepted visit is still ahead 'Visit called off'; no journey leg has an accepted visit when it books or cancels a job. Proven in src/test/jobVisits1209/jobVisits.pglite.mjs." },
  "sql:sweep_job_visit_reminders": { uncovered: "job visits (20261209235000): 'Visit in 2 hours' to the Helpr and the poster of an accepted visit (cron sweep-job-visit-reminders); a journey cannot wait for a visit's 2-hour edge on the cron. Proven on a fixed clock in src/test/pglite/jobVisitReminderClock.pglite.mjs and in src/test/jobVisits1209/jobVisits.pglite.mjs (per-type opt-out, block, ban)." },
  "sql:quote_job_funded_hires_quoter": { uncovered: "Q2116 (20261209203135, 20261209211846): when a paid quote job's quoter can never be hired, the job is cancelled for a full refund and the poster is told 'Booking not completed'; the journeys never fund a quote job whose quoter is blocked, banned or past the start (it needs a real Stripe payment on an unhireable booking). Proven in src/test/pglite/quoteHireFailsRefunds.pglite.mjs." },
  "sql:sweep_job_continue_day_reminders": { uncovered: "continue another day (B118): reminders for the NEW day (2 h before, the day-of confirm, a not-confirmed alert); a journey cannot wait for a later day on the cron. Proven in src/test/pglite/jobContinueDay.pglite.mjs." },
  "sql:sweep_unread_message_reminders": { uncovered: "reminds a member of an unread message 15 minutes and 2 hours after it was sent (2 a day per conversation, quiet 9 PM to 8 AM); a journey cannot wait 15 minutes on the cron. Proven on explicit and fixed clocks in src/test/pglite/unreadMessageReminders.pglite.mjs." },
  "sql:sweep_job_post_drafts": { uncovered: "one reminder for a draft left a while, only for real (non-seed) members who have not posted since; the journeys' accounts are seed accounts (skipped by design) and a journey cannot wait that out. Proven in src/test/pglite/jobPostDrafts.pglite.mjs." },
  "sql:sweep_idv_review_waiting": { uncovered: "an hourly sweep tells every admin when a REAL (non-seed) member's ID check has sat in manual review over 24 hours; the journeys' shared accounts are seed accounts (skipped by design) and a journey cannot wait 24 h. Proven on a fixed clock in src/test/pglite/idvReviewWaitingClock.pglite.mjs and in src/test/pglite/idvRestartAfterManualReview.pglite.mjs (seed skip, history vs updated_at, grants)." },
  "sql:giveaway_reminder_sweep": { uncovered: "25 Days giveaway reminders (20261119200128, owner 11-19): the giveaway-reminders cron sends each row of public.giveaway_reminders once per real member inside its 6-hour window from Nov 30 to Dec 23; the journeys' accounts are seed accounts (skipped by design) and a journey cannot wait for a reminder date. Proven on fixed clocks in src/test/pglite/giveawayReminders.pglite.mjs." },
  "sql:sweep_backout_notice_reminders": { uncovered: "re-pushes only an unacknowledged back-out 30+ minutes old inside 24 h of a start; a journey cannot wait that out. Proven in src/test/pglite/backoutNotices.pglite.mjs." },
  "sql:sweep_confirm_reminders_and_repost": { uncovered: "reminds every 3 h and reposts at T-2h only on jobs posted by real (non-seed) accounts; the journeys post as is_seed and are exempt by design. Proven in src/test/pglite/confirmRepost.pglite.mjs." },
  "sql:send_new_member_daily_summary": { uncovered: "the daily cron (13:11 UTC, service_role only) sends each admin ONE notice naming the real members who confirmed since the last run (owner, 2026-10-30; it replaced the per-member \"New member joined\"); the journeys' shared accounts confirmed long ago and are test accounts, skipped by design, and a journey cannot click a real verification email or wait out the cron. Proven in src/test/pglite/newMemberDailySummary.pglite.mjs." },
  "sql:admin_activity_notice": { uncovered: "the admin bell's member-activity notice (owner 11-12, 20261112061000): it rings only for a real member's activity, and the journeys' shared accounts are test accounts (skipped by design); a real member's activity would ring the real admins. Proven in src/test/pglite/adminActivityBell.pglite.mjs." },
  "sql:shop_specials_tell_followers": { uncovered: "tells a shop's followers once when its special starts (SHO-502, 20261221210909); Shops is testers-only and the journeys' shared accounts are test accounts, whose shops never notify by design. Proven in src/test/pglite/shopSpecials.pglite.mjs." },
  "sql:shop_items_tell_followers": { uncovered: "tells a shop's followers that it listed something new (Q1948 L92, 20261112070000); Shops is testers-only and the journeys' shared accounts are test accounts, whose shops never notify by design. Proven in src/test/pglite/shopsFollowAlerts.pglite.mjs." },
  "sql:notify_admins_support_ticket": { uncovered: "rings every admin when a real member or a guest files a support ticket; the journeys' shared accounts are test accounts (skipped by design), and a guest ticket would ring the real admins. Proven in src/test/pglite/supportTicketAdminBell.pglite.mjs." },
  "sql:notify_reporter_report_outcome": { uncovered: "tells a real member their report was resolved or dismissed (A3-113); the journeys' shared accounts are test accounts (skipped by design), and closing a real member's report from a journey would send a real notice. Proven in src/test/pglite/reporterHearsTheOutcome.pglite.mjs (both outcomes, never the reported party or typed words, test/seed/support skipped, failing notice logged)." },
  "sql:expire_unanswered_schedule_changes": { uncovered: "the auto-expire-jobs sweep (service_role only) tells the asker once when their date/time request is still unanswered at the job's start; a journey cannot wait out a real start. Proven in src/test/pglite/scheduleChangeExpiryNotice.pglite.mjs (asker told once, a second run sends nothing, answered rows untouched)." },
  "sql:notify_schedule_change_expired": { uncovered: "fires only when a date/time request is answered after its new time or the original start has passed; a journey cannot wait out a real start. Proven in src/test/pglite/scheduleChangeLeadAndExpiry.pglite.mjs (both reasons, the asker told once each)." },
  "sql:apply_job_denial_consequence": { uncovered: STRIKE },
  "sql:apply_low_rating_flag": { uncovered: STRIKE },
  "sql:apply_message_scan_consequence": { uncovered: STRIKE },
  "sql:approve_early_crew_members": {
    uncovered: "needs a paid crew job whose member finished more than 24 hours ago; the journeys have no paid crew job (Stripe is live, no checkout is ever paid) and cannot move the clock, so the member's and the customer's notices, and that a second run tells nobody, are asserted in src/test/pglite/approveEarlyCrewMembersClock.pglite.mjs",
  },
  "sql:auto_escalate_reports": {
    uncovered: "fires only when 3+ DISTINCT reporters have open reports on one account inside 90 days; the two shared accounts can supply one reporter against each other",
  },
  "sql:auto_restrict_repeat_violators": { uncovered: STRIKE },
  "sql:block_user_and_settle": {
    uncovered: "blocks the other party; a block between the two shared accounts refuses every hire, message and offer the other lanes drive (are_users_blocked) until it is lifted",
  },
  "sql:referral_settle_for": {
    uncovered: "pays a referral once both the referrer and the referred member have a completed job (20261027201034, called by check_referral_bonus); no referrals row names either shared account (measured on prod 2026-09-26: 0 rows), and a new referred account needs a signup the journeys cannot complete (email verification)",
  },
  "sql:referral_unsettle_for": {
    uncovered: "takes back a referral bonus (and tells the member 'Referral bonus removed') when a full refund is recorded on the handed-over Declutter order that earned it (Q2838, 20261130030445, run by the declutter_refunds trigger); the journeys never refund a real Declutter payment (Stripe is live) and no referrals row names a shared account. Proven in src/test/pglite/referralBonusReversedOnRefund.pglite.mjs (the notice is sent, a redeemed credit is logged instead, a failing notice never undoes the refund).",
  },
  "sql:claim_series_dates": { uncovered: SERIES },
  "sql:clear_job_accept_pending": {
    uncovered:
      "tells a Helpr their pending direct accept ended because the poster changed the offer's terms; a pending accept needs a Helpr whose payout setup is unfinished, and every journey account is a seed account whose accept is never pending (helper_accept_missing's seed carve-out). Proven in PGlite instead (src/test/pglite/acceptCompletesAfterStripeSetup.pglite.mjs S14, P7, P9; Q1185)",
  },
  "sql:complete_job_accept": { driven: { spec: ADMIN_SAFETY, evidence: "rpc/accept_job_offer" } },
  "sql:complete_direct_offer_accept": {
    uncovered: "\"The day is set\": only when a Helpr accepts a funded direct offer on an \"any day this week\" job (JPO-09); a nightly never pays in LIVE mode (owner 2026-09-27), so no journey has a funded one. Proven in src/test/pglite/windowHiresAndEditNotices.pglite.mjs.",
  },
  "sql:end_accepts_whose_day_changed": {
    uncovered: "\"The day changed\": only when a yes waited on live Stripe setup and its day stopped working (review N2); a journey cannot finish Stripe onboarding (Stripe is LIVE). Proven in src/test/pglite/windowHiresAndEditNotices.pglite.mjs.",
  },
  "sql:jobs_crew_offer_takes_a_spot": {
    uncovered: "tells the poster when the Helpr they offered a crew spot can't take it, as the crew job is paid for (JPO-16); a nightly never pays in LIVE mode (owner 2026-09-27). Proven in src/test/pglite/crewDirectOffer.pglite.mjs.",
  },
  "sql:complete_pending_accepts_on_setup": {
    uncovered:
      "fires only when Stripe reports a Helpr's payout setup and Stripe ID done while their accept is pending; every account a journey has is a seed account whose accept is never pending (helper_accept_missing's seed carve-out), and a journey cannot finish live Stripe onboarding (Stripe is LIVE). Proven in PGlite instead (src/test/pglite/acceptCompletesAfterStripeSetup.pglite.mjs, Q1180)",
  },
  "sql:complete_pending_crew_confirms_on_setup": {
    uncovered:
      "fires only when Stripe reports payouts ready for a crew member whose Confirm is pending; journey accounts are seed accounts (never pending) and a journey cannot finish live Stripe onboarding (Stripe is LIVE). Proven in PGlite instead (src/test/pglite/crewHireBeforePayout.pglite.mjs C6, 20261007011530)",
  },
  "sql:start_underfilled_crews": {
    uncovered:
      "fires only for a funded crew at its hiring cutoff with a confirmed member and an empty spot; a journey cannot fund a crew on prod (Stripe is LIVE, no 4242). Proven in PGlite instead (src/test/pglite/crewUnderfilledStarts.pglite.mjs, Q1460)",
  },
  "sql:decline_job_offer": { uncovered: STRIKE },
  "sql:deliver_job_match": { uncovered: FANOUT },
  "sql:deliver_parish_match_alert": { uncovered: FANOUT },
  "sql:deliver_quote_request_alert": {
    uncovered: "JOBS-17 (20261226064903): tells nearby Helprs about a new quote request, through the job alert's switch and limits; a seeded poster's request reaches nobody by design, so no journey can see one. Proven in src/test/pglite/quoteRequestsReachHelprs.pglite.mjs.",
  },
  "sql:deliver_saved_search_alert": {
    uncovered:
      "every journey job is is_seed and seed_jobs_hidden_publicly() is true on prod (since 2026-10-06 19:26Z, measured 2026-10-14), so notify_saved_searches_on_new_job never queues a saved-search alert for one; 04-money-outcomes asserts the alert is NOT sent while the switch is on and asserts it sent only when the switch is off. The sent alert is proven in src/test/pglite (savedSearchAlertsWaitForEarlyAccess.test.ts)",
  },
  "sql:detect_stuck_payments": { uncovered: CRON("detect-stuck-payments") },
  "sql:end_recurring_series": { uncovered: SERIES },
  "sql:end_series_for_banned_account": { uncovered: BAN_SETTLE },
  "sql:enforce_retained_payment_ban": {
    uncovered: "needs a banned account's card or payout bank on a new account; live Stripe on prod cannot mint one (Q1324); asserted in src/test/pglite/banEvasionCardBankName.pglite.mjs",
  },
  "sql:expire_pending_direct_offers": {
    uncovered: "called only by the auto-expire-jobs edge function (scheduled) once a direct offer's window has passed; the shortest window is 1 hour",
  },
  "sql:jobs_new_photo_asks_again": { uncovered: "PRO-01 (20261228095857): tells a job's customer when a photo is added after they said the Helpr may show them; it needs a hired, paid job with proof photos, and a nightly never pays on live Stripe. Proven in src/test/pglite/jobPhotosWaitForCustomer.pglite.mjs" },
  "sql:jobs_offer_target_gone_retires_offer": {
    uncovered: "fires only when the Helpr a pending direct offer names deletes their account (purge or the Q448 FK); asserted in src/test/pglite/personFksQ448.pglite.mjs",
  },
  "sql:expire_unanswered_offers": {
    uncovered: "called only by the auto-expire-jobs edge function (scheduled) once a hire's response deadline has passed, and it records a no-response strike on the Helpr",
  },
  "sql:helper_abort_job": { uncovered: STRIKE },
  "sql:helper_cancel_booking": { uncovered: STRIKE },
  // JOB-610 (Q4-61): the notice's words and its start-time count are asserted in src/test/pglite/q461RunningLate*.pglite.mjs.
  "sql:helper_running_late": { uncovered: GAP("the 02-marketplace day-of ladder (the hired Helpr's running-late sheet)") },
  "sql:job_access_notes_changed": {
    uncovered: "Q1461: fires when the poster changes the access notes of a hired job; no journey edits them on a hired job yet (asserted in src/test/pglite/jobAccessNotes.pglite.mjs) — GAP",
  },
  "sql:mark_helper_arrival": { uncovered: GAP("the 02-marketplace day-of ladder and settleForward (mark_helper_arrival)") },
  "sql:notify_helper_application_viewed": { uncovered: GAP("02-marketplace J3 (the poster opens the applicant)") },
  "sql:notify_helper_on_direct_offer": {
    uncovered:
      "fires only on the job's FIRST funding (Q2093, owner 2026-10-17: no offer before the money is paid) and a nightly never pays in LIVE mode (owner 2026-09-27); notifications.spec.ts asserts the unfunded half on prod (an unpaid offer writes NO type=eq.new_offers row), and the funded half is proven in src/test/pglite/directOfferWaitsForFunding.pglite.mjs",
  },
  "sql:notify_helpr_of_booking_clash": {
    uncovered: "Q1326: fires when the test Helpr is hired for two funded journey jobs at overlapping times; no journey books two at once (asserted in src/test/pglite/helprDoubleBookingNotice.pglite.mjs). Not sent when a CREW job is moved (crew jobs leave jobs.helper_id NULL; the card notice still shows it) — GAP",
  },
  "sql:notify_helper_on_tip": { driven: { spec: MONEY, evidence: "type=eq.financial_alerts" } },
  "sql:notify_message_recipient": { driven: { spec: NOTIF, evidence: "type=eq.message" } },
  "sql:jobs_cancel_tells_offered_helpr": { uncovered: "Q2011: tells the offered Helpr \"Offer closed\" when the poster cancels a listed job with a pending direct offer; an offer reaches the Helpr only on a funded job (Q2093) and a nightly never pays in LIVE mode (owner 2026-09-27). Proven in src/test/pglite/offerClosedOnCancel.pglite.mjs." },
  "sql:close_pending_applications_on_job_cancel": { uncovered: "GRO-02 b (20261230003153): tells each waiting applicant \"This job closed\" when a paid-for job closes with nobody hired. It never tells a test account or anyone on a test account's job, the journeys' shared accounts are test accounts, and a nightly never pays in LIVE mode (owner 2026-09-27). Proven in src/test/pglite/applicantsToldWhenNobodyHired.pglite.mjs." },
  "sql:jobs_open_edit_tells_applicants": { uncovered: "tells a job's waiting applicants when its poster edits the date, time, place or details (at most hourly); the journeys never edit a job after someone applies. Proven in src/test/pglite/openJobEditTellsApplicants.pglite.mjs." },
  "sql:notify_on_application": { driven: { spec: MARKET, evidence: "poster gets a notification for the application" } },
  "sql:notify_on_job_update": { uncovered: GAP("the 02-marketplace hire and day-of ladder (jobs status updates)") },
  "sql:notify_on_payment_escrowed": { uncovered: GAP("any funded journey job (stripe-webhook flips payment_status to escrow)") },
  "sql:notify_poster_on_application_withdrawn": { uncovered: "F297 (20261111195445): tells the poster when an applicant withdraws a pending application; no journey leg withdraws an application yet. Proven in src/test/pglite/withdrawnApplicationTellsThePoster.pglite.mjs." },
  "sql:notify_poster_on_status_change": { uncovered: GAP("the 02-marketplace day-of ladder") },
  "sql:notify_user_on_review": {
    uncovered: GAP("02-marketplace J5 reviews both ways (the row is written after the blind-period reveal)"),
  },
  "sql:offer_series_dates": { uncovered: SERIES },
  "sql:open_dispute_as": { uncovered: DISPUTE },
  "sql:rpc_answer_dispute": { uncovered: DISPUTE },
  "sql:crew_finish_after_hold": { uncovered: "asks the poster to confirm a crew's work when a report is taken back after everyone marked their part done (20261228154153); the journeys have no paid crew job (Stripe is live, no checkout is ever paid). Proven in src/test/pglite/crewReportsAreFair.pglite.mjs." },
  "sql:sweep_come_back_reminders": { uncovered: "reminds a Helpr of the return visit they agreed to before its day (20261228101502); a journey cannot wait for a later day on the cron. Proven in src/test/pglite/jobDayNoticesOneRule.pglite.mjs." },
  "sql:poster_cancel_job": {
    uncovered: GAP("poster_cancel_job on an unfunded or unhired job (the notifying branches need a hired Helpr, which records a cancel_with_helper strike on the poster)"),
  },
  "sql:quote_notify_to": {
    uncovered:
      "the 'quotes' switch is created OFF (feature_switches, 20261015091114) and every caller (submit_job_quote, respond_to_job_quote) refuses with feature_disabled until it is on for the shared accounts; the hire-on-pay notice needs a live escrow payment (Stripe is LIVE, never paid by a journey) and sweep_quote_alerts a 4-hour reply deadline or a closed quote window, so a two-account quote journey waits for the switch to be on for testers (behaviour: src/test/pglite/quoteHireOnPay.pglite.mjs)",
  },
  "sql:rentals_notify": {
    uncovered:
      "Rentals S1 (20261017205605): every caller is a Rentals RPC behind the hidden 'rentals' switch, created OFF, so require_feature refuses the two shared accounts until the switch reaches testers. The rows (landlord told of a new / emergency request and a tenant joining; tenant told of approve / decline; owner told of the ownership check) are proven in src/test/pglite/rentalsMaintenance.pglite.mjs.",
  },
  "sql:rentals_tell_emergency": {
    uncovered:
      "Homes emergency (20261228140254): the landlord's notice, push, text and email; its callers (rentals_report_emergency, rentals_file_request) start with require_feature('rentals'), the hidden switch, so they refuse the shared accounts until the switch reaches testers. Proven in src/test/pglite/homesAudit1227.pglite.mjs (HOM-03).",
  },
  "sql:rentals_submit_ownership_proof": {
    uncovered:
      "Rentals S3 (20261017223352): the 'Ownership proof waits for review' admin alert; the RPC starts with require_feature('rentals'), the hidden switch created OFF, so it refuses the shared accounts until the switch reaches testers, and a test landlord's upload never pages a real admin (notification_crosses_seed_boundary). Proven in src/test/pglite/rentalsMaintenance.pglite.mjs (one alert per waiting spell to the admin, none to the landlord, the close rule maps it).",
  },
  "sql:rentals_submit_landlord_id": {
    uncovered:
      "Landlord ID by admin review (20261019051407): the 'Landlord ID waits for review' admin alert; the RPC starts with require_feature('rentals'), the hidden switch created OFF, so it refuses the shared accounts until the switch reaches testers, and a test landlord's upload never pages a real admin (notification_crosses_seed_boundary). Proven in src/test/pglite/landlordIdReview.pglite.mjs (one alert per waiting spell, the close rule maps it to rentals-landlord-id-review).",
  },
  "sql:cancel_job_after_failed_bank_payment": {
    uncovered:
      "Q1972 (20261017205845): runs only from the stripe-webhook payment_intent.payment_failed handler (EXECUTE service_role only) when a hired job's bank payment fails; Stripe is live and the journeys never pay, so no bank payment can be made to fail. Proven in src/test/pglite/failedBankPaymentCancelsHiredJob.pglite.mjs (the confirmed Helpr told once, the poster told plainly, no fee, no strike).",
  },
  "sql:rpc_open_refund_request": {
    uncovered:
      "Board 141 refund request (20261021102943): needs a hired job whose money is HELD in escrow, which on prod means a paid live Stripe checkout (Stripe is LIVE and the journeys never pay), and the RPC starts with require_feature('refund_requests'). The Helpr's 'Refund request' notice is proven in src/test/pglite/refundRequests.pglite.mjs (O9: First L., the amount, the 2-day clock).",
  },
  "sql:rpc_answer_refund_request": {
    uncovered:
      "Board 141 refund answer (20261021102943): needs an open refund request on an escrow-funded hired job (a paid live Stripe checkout, which the journeys never make). The poster's 'Refund agreed' and 'Offer to come back and finish' notices are proven in src/test/pglite/refundRequests.pglite.mjs (AG9, FN2).",
  },
  "sql:rpc_poster_withdraw_offer": {
    uncovered:
      "Q2604 (20261102103429): needs an unanswered offer, a Hire's offer or a direct offer, on a job that is listed, which on prod means a paid live Stripe checkout or a held card (Stripe is LIVE and the journeys never pay). The Helpr's 'Offer withdrawn' notice is proven in src/test/pglite/posterWithdrawsAnOffer.pglite.mjs (W4: the Helpr is told; W1: the poster is told nothing about their own act).",
  },
  "sql:rpc_withdraw_refund_request": {
    uncovered:
      "Board 141 withdraw (20261021102943): needs an open refund request on an escrow-funded hired job (a paid live Stripe checkout, which the journeys never make). The Helpr's 'Refund request withdrawn' notice is proven in src/test/pglite/refundRequests.pglite.mjs (W2).",
  },
  "sql:refund_requests_sweep": {
    uncovered:
      "Board 141 sweep (20261021102943): service-only, run by the refund-request-sweep cron on a request declined or unanswered for 2 days on an escrow-funded job (a paid live Stripe checkout, never made by a journey). The poster's 'Your refund request goes to Helpr' notice is proven in src/test/pglite/refundRequests.pglite.mjs (E3).",
  },
  "sql:refund_agreements_due": {
    uncovered:
      "Board 141 held agreement (20261021102943): service-only, run by the refund-request-sweep cron on an agreed refund on an escrow-funded job (a paid live Stripe checkout, never made by a journey) whose poster or Helpr is banned, suspended, under a ban review or on a payout hold. Both parties' 'Your refund is waiting on Helpr' notice is proven in src/test/pglite/refundRequests.pglite.mjs (HD-notify).",
  },
  "sql:request_job_schedule_change": { uncovered: GAP("request_job_schedule_change on a hired journey job (the other party answers with respond_job_schedule_change)") },
  "sql:respond_job_schedule_change": { uncovered: GAP("respond_job_schedule_change after the other party asks to move a hired journey job") },
  "sql:withdraw_job_schedule_change": { uncovered: GAP("withdraw_job_schedule_change after asking to move a hired journey job") },
  "sql:request_job_detail_change": { uncovered: GAP("request_job_detail_change on a hired journey job (each booked Helpr answers with respond_job_detail_change)") },
  "sql:respond_job_detail_change": { uncovered: GAP("respond_job_detail_change after the poster asks to change a hired journey job's details") },
  "sql:settle_job_detail_change": { uncovered: GAP("settle_job_detail_change when the last booked Helpr accepts, or a crew member leaves after the rest accepted (Q1500)") },
  "sql:respond_to_direct_offer": {
    uncovered:
      "tells the poster only when a PAID offer is declined (Q2116: an unpaid one is refused, job_not_funded) and a nightly never pays in LIVE mode (owner 2026-09-27); notifications.spec.ts asserts the refusal and that NO notice is written, and the paid decline is proven in src/test/pglite/acceptCompletesAfterStripeSetup.pglite.mjs",
  },
  "sql:review_credential": { uncovered: ADMIN_ONLY("the credential review queue; the shared helper has no pending credential to review") },
  "sql:rpc_decide_crew_dispute": { uncovered: DISPUTE },
  "sql:rpc_decide_dispute": { uncovered: DISPUTE },
  "sql:rpc_escalate_dispute": { uncovered: DISPUTE },
  "sql:rpc_group_member_mark_arrival": {
    uncovered: "group jobs are withdrawn (GROUP_JOBS_ENABLED = false in src/lib/groupJobs.ts), so no journey can post one",
  },
  "sql:rpc_group_member_mark_done": {
    uncovered: "group jobs are withdrawn (GROUP_JOBS_ENABLED = false in src/lib/groupJobs.ts), so no journey can post one; the 'Your offer closed' notice is asserted in src/test/pglite/crewUnconfirmedSpot.pglite.mjs (U2)",
  },
  // Fix queue 12-03 Q1-29 (20261206175918 JOB-497, 20261206175919 JOB-495): the crew RPCs that now notify by name.
  "sql:rpc_group_member_confirm": {
    uncovered: "needs a funded crew job with a hired member; the journeys have no paid crew job (Stripe is live, no checkout is ever paid), so the poster's '<Name> confirmed their spot' notice (once each) is asserted in src/test/pglite/crewLifecycleNoticesAndWindow.pglite.mjs (JOB-497)",
  },
  "sql:rpc_group_member_on_the_way": {
    uncovered: "needs a funded crew job with a hired member inside the on-the-way window; the journeys have no paid crew job (Stripe is live, no checkout is ever paid), so the poster's '<Name> is on the way' notice (once) is asserted in src/test/pglite/crewLifecycleNoticesAndWindow.pglite.mjs (JOB-497)",
  },
  "sql:rpc_poster_confirm_member_arrival": {
    uncovered: "needs a funded crew job with a member who marked their arrival; the journeys have no paid crew job (Stripe is live, no checkout is ever paid), so the member's '<Poster> confirmed you arrived' notice (once) is asserted in src/test/pglite/crewLifecycleNoticesAndWindow.pglite.mjs (JOB-497)",
  },
  "sql:rpc_poster_remove_crew_member": {
    uncovered: "needs a funded crew job still staffing with a member on its roster; the journeys have no paid crew job (Stripe is live, no checkout is ever paid), so the removed member's 'You're no longer on this group job' notice naming the poster is asserted in src/test/pglite/posterRemoveCrewMember.pglite.mjs (JOB-495)",
  },
  "sql:declutter_alert_overdue_checks": {
    uncovered: "admin-only alert from the declutter-check-sweep follow-up (20261101042045): it fires for a live listing unchecked 45+ minutes, which a journey cannot age; the alert and its one-open-notice dedupe are asserted in src/test/pglite/declutterCheckSweep.pglite.mjs",
  },
  "sql:declutter_alert_held_listing": {
    uncovered: "admin-only alert (20261203191654, DEC-568): it fires when the automatic photo check holds a listing for an admin (flagged, or the check failed 3 times), called only from its triggers (service_role); no journey leg posts a listing the declutter-ai-check edge function flags or fails 3 times; the notice, its one-unread-notice dedupe, the failing-checks wording and the close rule are asserted in src/test/pglite/fixQueueQ105Held.pglite.mjs",
  },
  "sql:rpc_poster_approve_member": {
    uncovered: "needs a funded crew job with a member who marked their part done; the journeys have no paid crew job (Stripe is live, no checkout is ever paid), so the member's work-confirmed notice and its payout day are asserted in src/test/pglite/crewMemberPaidOnApproval.pglite.mjs (A1)",
  },
  "sql:rpc_poster_report_member_no_show": {
    uncovered: "needs a funded crew job past its start time with a member who confirmed and never arrived; the journeys have no paid crew job and cannot move the clock past the start, so the member's no-show notice on both rungs is asserted in src/test/pglite/crewMemberNoShow.pglite.mjs (N9, N10)",
  },
  "sql:rpc_supersede_dispute_decision": { uncovered: DISPUTE },
  "sql:series_holds_on_hire": { uncovered: SERIES },
  "sql:series_release_dates": { uncovered: SERIES },
  "sql:settle_one_off_jobs_for_banned_account": { uncovered: BAN_SETTLE },
  "sql:sweep_daily_job_digest": { uncovered: CRON("sweep-daily-job-digest") },
  "sql:sweep_dayof_confirm_reminders": { uncovered: CRON("sweep-dayof-confirm-reminders") },
  "sql:sweep_expired_auto_bans": { uncovered: CRON("sweep-expired-auto-bans") },
  "sql:sweep_job_start_reminders": { uncovered: CRON("sweep-job-start-reminders") },
  "sql:sweep_no_show_alerts": { uncovered: CRON("sweep-no-show-alerts") },
  "sql:sweep_open_ban_settlement_reviews": { uncovered: CRON("ban-review-watch") },
  "sql:sweep_release_last_chance": { uncovered: CRON("sweep-release-last-chance") },
  "sql:sweep_helpr_start_reminders": { uncovered: CRON("sweep-helpr-start-reminders") },
  "sql:sweep_jobs_needs_you_reminders": { uncovered: "JOB-462 (20261221203040): job deadline reminders, called by the sweep_deadline_reminders cron; a journey cannot move the clock. Proven in src/test/pglite/jobsDeadlineReminders.pglite.mjs." },
  // Declutter (20261014210518 / 20261014224914): on for everyone since 2026-10-30 (feature_switches.declutter and
  // declutter_wanted audience 'everyone'); offers and Wanted are driven between the two
  // shared accounts (DEC-481, DEC-424). The paid notices are not: Declutter money is live Stripe, and journeys never pay it.
  "sql:bill_helpr_fault_card_fee": { uncovered: "the Helpr's 'Card fee added' notice after an admin rules the Helpr at fault (J4, 20261019015301): called only by create-payment's full-refund path (EXECUTE service_role only), which needs a real paid job refunded, and journeys never pay on live Stripe. Proven in src/test/edge/create-payment.test.ts (the bill call and its cents) and src/test/helprFaultFullRefund.test.ts." },
  // The one writer behind both Declutter and Shops notices (since 20261028162048; declutter_notify wraps it). The
  // Declutter notices journey drives it, and so do the Shops order journeys (06-shops-money.spec.ts, "Order accepted";
  // SHO-484). Its other kinds are pinned by src/test/pglite/declutterNoticeKinds.pglite.mjs.
  "sql:declutter_notify_strict": { driven: { spec: DECLUTTER, evidence: "type=eq.declutter_offers&link=eq." } },
  "sql:guarantee_tell": { uncovered: "GAP: the one notification writer of the Helpr Guarantee (Q2450, 20261027200455): a request opened, the Helpr answering, marked fixed, the poster answering, the sweep escalating or closing. No journey leg completes a job and opens a request yet. Its rows are proven in src/test/pglite/helprGuarantee.pglite.mjs (the Helpr is told on opening; each answer and the sweep tell the other side)." },
  "sql:declutter_decline_listed_for_me": { uncovered: "GAP — LEAD-LIST-FOR-SELLER (20261101034159): when the seller taps Not this one on a listing a hired Helpr wrote, that Helpr gets 'A listing wasn't used' (job_update, on their job; a seed seller never notifies a real Helpr). Declutter is on for everyone since 2026-10-30, but no journey leg hires a Helpr for Have a Helpr list it yet. Proven in src/test/pglite/declutterListForSeller.pglite.mjs (the row, its words, its link and job)." },
  // Wanted posts: both switches are 'everyone' on prod (read-only SQL 2026-12-13, DEC-424). Wording, caps and seed isolation: declutterWantedPriceHint.pglite.mjs.
  "sql:declutter_wanted_notify": { driven: { spec: DECLUTTER, evidence: "type=eq.declutter_wanted&link=eq." } },
  "sql:declutter_record_ai_check": { uncovered: "GAP — the photo check's verdict on a live listing (LEAD-POST-SLOW, 20261031152545): a flag takes the listing down and tells the seller 'Your listing is waiting for a check' and each offer or cart buyer 'Listing changed'; a flag on a reserved or sold listing holds the payout and sends every admin an admin_alert (test accounts skipped). service_role only, called by the declutter-ai-check edge function; Declutter is on for everyone since 2026-10-30, but no journey leg posts a listing the check flags. Proven in src/test/pglite/declutterCheckAfterPost.pglite.mjs." },
  "sql:declutter_hold_unchecked_listings": { uncovered: "GAP — the 15-minute sweep for listings whose photo check never came back (LEAD-POST-SLOW, 20261031152545): it holds the listing and tells the seller 'Your listing is waiting for a check' (or 'Your sale is waiting for a check' with an admin_alert to every admin, test accounts skipped, when it was reserved or sold) and each offer or cart buyer 'Listing changed'. service_role only, run by cron; a journey cannot wait 15 minutes on an unchecked live listing. Proven in src/test/pglite/declutterCheckAfterPost.pglite.mjs." },
  "sql:instant_book_captured_not_hired": { uncovered: INSTANT_BOOK },
  "sql:instant_book_end_if_unhireable": { uncovered: INSTANT_BOOK },
  "sql:instant_book_payment_failed": { uncovered: INSTANT_BOOK },
  "sql:instant_book_tell_helpr_on_close": { uncovered: INSTANT_BOOK },
  "sql:rpc_instant_book": { uncovered: INSTANT_BOOK },
  "sql:rpc_instant_book_decline": { uncovered: INSTANT_BOOK },
  "sql:declutter_price_drop_alert": { uncovered: "GAP — the AFTER UPDATE OF current_price_cents trigger on declutter_items (20261027204745, Q2429) that tells an item's watchers its price dropped or it is now free; it replaced the evening sweep's inline notice. Declutter is on for everyone since 2026-10-30, but no journey leg watches an item and lowers its price yet. Proven in src/test/pglite/declutterPriceDropAlerts.pglite.mjs (never the seller, blocked pairs skipped, 3-day per-item rate limit, a hidden seller tells nobody) and, on a uuid notifications.id like prod's (its old bigint v_notified rolled every alert back), src/test/pglite/declutterNoticeKinds.pglite.mjs." },
  "sql:track_revision_scope_creep": {
    uncovered: "notifies only on a job's THIRD revision request, and files a fraud_flags scope_creep row against the poster (a shared account) when it does",
  },

  // ── Edge functions ──────────────────────────────────────────────────────
  "edge:admin-support-reply": { uncovered: ADMIN_ONLY("an admin's reply to a support ticket; it emails the ticket's member, and the shared journey accounts file no support ticket") },
  "edge:admin-update-email": { uncovered: ADMIN_ONLY("changes another account's email; on a shared journey account it would lock that account's sign-in") },
  "edge:admin-user-actions": { uncovered: ADMIN_ONLY("ban / warning / verification actions on another account — see e2e/journeys/adminWritePaths.ts") },
  "edge:arrival-confirm-reminder": { uncovered: SCHEDULED_EDGE },
  "edge:auto-expire-jobs": { uncovered: SCHEDULED_EDGE },
  "edge:auto-release-payment": { uncovered: SCHEDULED_EDGE },
  "edge:auto-resolve-disputes": { uncovered: SCHEDULED_EDGE },
  "edge:auto-tip-charge": { uncovered: SCHEDULED_EDGE },
  "edge:cash-out-credits": {
    uncovered: "cashes out referral credits; neither shared account holds any (referral_credits, measured on prod 2026-09-26: 0 rows)",
  },
  "edge:card-hold-sweep": { uncovered: SCHEDULED_EDGE },
  "edge:charge-recurring-visits": { uncovered: SCHEDULED_EDGE },
  "edge:check-pro-subscription": {
    uncovered: "writes on a Pro subscription state change; the shared accounts are free tier and a Pro checkout is a recurring charge the journeys do not start",
  },
  "edge:create-notification": { driven: { spec: NOTIF, evidence: 'template: "test"' } },
  "edge:create-payment": { driven: { spec: MONEY, evidence: '"Refund issued: $*"' } },
  "edge:execute-dispute-split": { uncovered: DISPUTE },
  "edge:expire-subscriptions": { uncovered: SCHEDULED_EDGE },
  "edge:expiring-jobs-push": { uncovered: SCHEDULED_EDGE },
  "edge:payment-confirm-reminder": { uncovered: SCHEDULED_EDGE },
  "edge:payout-setup-reminders": { uncovered: "reminds a hired Helpr with no payout account (owner 2026-10-25); it sends only while payout_after_hire AND payout_setup are on, and payout_setup is off on prod (Stripe closed the platform account), so no journey can reach it. Proven in src/test/edge/payout-setup-reminders.test.ts and src/test/pglite/payoutAfterHire.pglite.mjs." },
  "edge:process-scheduled-payouts": { uncovered: SCHEDULED_EDGE },
  "edge:release-payout": {
    uncovered: GAP("the release in settleForward / 02-marketplace J5 (its notification rows are not asserted)"),
  },
  "edge:review-nag-cron": { uncovered: SCHEDULED_EDGE },
  "edge:saved-helper-availability-push": { uncovered: SCHEDULED_EDGE },
  "edge:stalled-completion-reminder": { uncovered: SCHEDULED_EDGE },
  // Q768: the turnover notice needs a test-owned STR calendar whose iCal feed has a checkout this week; no journey account has one.
  "edge:str-ical-sync": { uncovered: SCHEDULED_EDGE },
  "edge:str-ical-sync/changes": { uncovered: SCHEDULED_EDGE },
  "sql:sweep_credential_expiry": { uncovered: "PRF (20261228063352): the daily sweep that tells a Helpr their license or insurance ran out, and the customers of jobs still ahead; a nightly never holds a credential that expires. Proven in src/test/pglite/profileRules1227.pglite.mjs" },
  "edge:stripe-connect": {
    uncovered: "writes on Connect onboarding steps; the shared helper's Connect account is already onboarded and is load-bearing for every money leg",
  },
  "edge:stripe-idv-webhook": {
    uncovered: "fires on a Stripe Identity verification event; the shared helper is already verified and must stay so",
  },
  "edge:_shared/connectGateSync": {
    uncovered:
      "sends \"Payout account verified\" the first time a Helpr's Stripe Connect account turns payouts-enabled (stripe-connect status check or the recheck-pending-accepts sweep); the shared accounts' Connect state is fixed and a journey never completes Connect onboarding on live Stripe",
  },
  "edge:_shared/payDelayNotice": { uncovered: "tells a Helpr a payout is 12 hours past its promised day, on a failed transfer or an account that cannot be paid; never about a test job, and a journey cannot wait out a payout day. Proven in src/test/payDelayNotice.test.ts." },
  "edge:_shared/chargebackClawback": { uncovered: STRIPE_EVENT("charge.dispute.* (a chargeback)") },
  "edge:_shared/checkoutNudge": { uncovered: STRIPE_EVENT("checkout.session.expired on a new job's unpaid checkout (one \"Finish posting your job\" notice, switch checkout_nudge 'testers'); asserted in src/test/edge/checkoutNudge.test.ts") },
  // Q2399 card hold at post: the poster's hold notices and the Helpr's "waiting on payment" notice need a card HOLD
  // (a manual-capture authorization) that the journeys cannot place: Stripe is live on prod and the e2e 05-card-hold
  // legs are test.skip with their reason; the behaviour is asserted in src/test/edge/card-hold.test.ts.
  "edge:_shared/cardHold": { uncovered: STRIPE_EVENT("checkout.session.completed for a card-hold (manual capture) checkout, then a hire's capture") },
  "edge:stripe-webhook/handlers/cardHoldCheckout": { uncovered: STRIPE_EVENT("checkout.session.completed for a card-hold (manual capture or setup) checkout") },
  "edge:_shared/heldTipRepay": { uncovered: STRIPE_EVENT("checkout.session.completed for a tip to a Helpr under a payout hold") },
  "edge:stripe-webhook/handlers/accountUpdated": { uncovered: STRIPE_EVENT("account.updated with a requirements change") },
  "edge:stripe-webhook/handlers/chargeDisputeClosed": { uncovered: STRIPE_EVENT("charge.dispute.closed") },
  "edge:stripe-webhook/handlers/_payoutReversedNotice": { uncovered: STRIPE_EVENT("transfer.reversed outside a card dispute (JOB-312: the Helpr is told their job payout was reversed)") },
  "edge:stripe-webhook/handlers/_tipDispute": { uncovered: STRIPE_EVENT("charge.dispute.created / closed or charge.refunded on a paid tip (JOB-379: the Helpr is told a tip was taken back or returned); asserted in src/test/edge/tipDispute.test.ts") },
  "edge:stripe-webhook/handlers/chargeDisputeCreated": { uncovered: STRIPE_EVENT("charge.dispute.created") },
  "edge:stripe-webhook/handlers/_payoutFailedNotice": { uncovered: STRIPE_EVENT("transfer.failed / transfer.canceled on a Helpr payout or cancellation-fee transfer (Stripe fails a transfer only on its own side, never forced on prod); asserted in src/test/edge/transferFailedTellsHelpr.test.ts") },
  "edge:stripe-webhook/handlers/payoutFailed": { uncovered: STRIPE_EVENT("payout.failed on a member's connected account (board 143); a bank must return a real payout, never forced on prod") },
  "edge:stripe-webhook/handlers/chargeRefunded": {
    uncovered: GAP("any cancel_escrow / admin refund (charge.refunded arrives in test mode); its row is not asserted"),
  },
  "edge:_shared/crewBlockFees": {
    uncovered: "tells a crew member their block fee was paid (Q1390); needs a poster to block a committed crew member inside 24h of the start and the job to settle, a live payout on prod; asserted in src/test/edge/process-scheduled-payouts-crew.test.ts",
  },
  "edge:stripe-webhook/handlers/chargeRefundUpdated": { uncovered: STRIPE_EVENT("charge.refund.updated to failed (a refund the bank returned; Q1355), asserted in src/test/edge/chargeRefundUpdated.test.ts") },
  "edge:stripe-webhook/handlers/checkoutSessionExpired": { uncovered: STRIPE_EVENT("checkout.session.expired (an abandoned gift-card shortfall Checkout)") },
  "edge:stripe-webhook/handlers/checkoutSessionCompleted": {
    uncovered: GAP("the tip leg in 04-money-outcomes (it RECORDS whether this handler's \"You received a tip!\" row lands beside the trigger's, but does not assert it: two in-app rows for one tip is a suspected duplicate)"),
  },
  "edge:stripe-webhook/handlers/paymentIntentPaymentFailed": {
    uncovered:
      "fires on payment_intent.payment_failed for an ACH debit that bounced (R01 return); ACH bounces arrive 2–5 business days after checkout and only the expired-session path notifies (stripe_session_id already null). A real ACH R01 return cannot be triggered in automated tests on prod (Stripe is LIVE, no test-mode 4242). Asserted structurally by src/test/declineNoticeWaitsForSessionExpiry.test.ts (ME-046).",
  },
  // Q1714: THE refund notice every refund path sends (in the app and by email).
  // The admin full + partial refund leg asserts its two rows by their refund
  // link and copy.
  "edge:_shared/refundNotice": { driven: { spec: "e2e/journeys/04-admin-safety.spec.ts", evidence: "Refund issued: \\$" } },
  "edge:stripe-webhook/handlers/settleOnboardingFee": {
    uncovered: "fires on the one-time onboarding-fee checkout; both shared accounts paid it long ago",
  },
  "edge:void-cancelled-payments": { uncovered: SCHEDULED_EDGE },

  // ── create-notification templates (named by the client) ─────────────────
  "template:application_declined": { uncovered: GAP("the poster declining the helper's application") },
  "template:arrival_confirmed": { uncovered: GAP("the 02-marketplace day-of ladder") },
  "template:dispute_resolved": { uncovered: DISPUTE },
  "template:dispute_response": { uncovered: DISPUTE },
  "sql:refund_request_closed_notice": {
    uncovered:
      "Refund request closed (20261221202012): needs an open refund request on an escrow-funded hired job (a paid live Stripe checkout, which the journeys never make), closed by its deadline or by the job ending. It tells each side once.",
  },
  // Proven in src/test/pglite/job289FixRequestOneCall.pglite.mjs.
  "sql:rpc_request_fix": { uncovered: GAP("02-marketplace J5's revision") },
  // Proven in src/test/pglite/job171OfferNotice.pglite.mjs.
  "sql:write_job_offer_notice": { uncovered: GAP("the 02-marketplace hire (the poster's offer to an applicant)") },
  "template:dispute_withdrawn": { uncovered: DISPUTE },
  "template:job_confirmed": { uncovered: GAP("the 02-marketplace hire (the helper confirms)") },
  "template:job_offer": { uncovered: GAP("the 02-marketplace hire (the poster's offer to an applicant)") },
  // J11 reports a THROWAWAY Helpr's no-show and asserts the warning row.
  "template:no_show_reported": { driven: { spec: ADMIN_SAFETY, evidence: '.toContain("⚠️ No-show warning")' } },
  "template:revision_acknowledged": { uncovered: GAP("02-marketplace J5's revision") },
  "template:revision_requested": { uncovered: GAP("02-marketplace J5's revision") },
  "template:work_confirmed": { uncovered: GAP("the 02-marketplace day-of ladder") },
  "template:work_started": { uncovered: GAP("the 02-marketplace day-of ladder") },
};

/** Producers no leg asserts, with the reason — announced by notifications.spec.ts. */
export function uncoveredProducers(): Array<{ producer: string; why: string }> {
  return Object.entries(NOTIFICATION_PRODUCERS).flatMap(([producer, c]) =>
    "uncovered" in c ? [{ producer, why: c.uncovered }] : [],
  );
}
