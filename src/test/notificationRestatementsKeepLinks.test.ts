/*
 * CLASS CHECK — a restated notification producer must not undo a link the
 * database already writes (Q139, 2026-09-23).
 *
 * FOUND 2026-09-23. The first Q139 branch restated 16 notification functions
 * from their newest CREATE FUNCTION text to add job_id. But 20260831232514 and
 * 20260901021929 had changed eight of them IN PLACE (pg_get_functiondef +
 * regexp_replace + EXECUTE): the bare '/posts' and the fixed '?filter='
 * links had become '/my-…?job=' || <id>. The newest TEXT never showed that, so
 * the restatement would have reverted 14 direct links on prod. A review against
 * live pg_get_functiondef caught it; nothing in the repo could.
 *
 * THE CHECK. src/test/helpers/effectiveFunctionDefs.ts replays every migration
 * (definitions AND the regexp rewrite tuples) to get the definition each
 * migration actually replaces. Then:
 *   (a) every function the Q139 migration restates is that effective body
 *       plus ONLY the intended additions: `, job_id` / `, <id>` in an insert,
 *       or '&user=' || <id> on a link. Any removed or changed token fails.
 *   (b) every notification producer restated by any migration since Q194
 *       (20260923152630, the owner's "links go direct") writes the same links
 *       as the definition it replaces, two-way, except the '&user=' addition,
 *       unless the change is listed in INTENDED_LINK_CHANGES (itself two-way:
 *       an entry whose link did not change fails).
 *   (c) the replay itself: every migration that EXECUTEs a rewritten
 *       pg_get_functiondef is either parsed or listed in NOT_LINK_REWRITES.
 *
 * Shown red (2026-09-23) with the first branch's migration
 * (origin/cloud/q139-notification-subjects, 20260923162545) in place of
 * 20260923205635: (a) 8 functions, (b) the same 8 (14 links).
 *
 * @mutate supabase/migrations/20261222070101_saved_search_hourly_rollup.sql | v_link := '/home?job=' \|\| v_job.id::text; | v_link := '/home';
 * @mutate supabase/migrations/20261222070101_saved_search_hourly_rollup.sql | v_link := '/home?job=' \|\| v_job.id::text; | v_link := '/home';
 * @mutate supabase/migrations/20261222070202_ftu1456_add_your_bank_notice_words.sql | '/posts?job=' \|\| v_locked.id::text, | '/posts',
 * @mutate supabase/migrations/20260927060952_low_rating_alert_links_person.sql | '/admin?view=people&user=' \|\| p_reviewee_id, | '/admin?view=fraud&user=' \|\| p_reviewee_id,
 * @mutate src/test/helpers/effectiveFunctionDefs.ts | const next = pgRegexpReplace(cur.stmt, r.pattern, r.replacement, r.flags); | const next = cur.stmt;
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import {
  applyMigration,
  effectiveDefs,
  migrationFiles,
  parseDefs,
  parseRewrites,
  type FnDef,
} from "./helpers/effectiveFunctionDefs";

const REPO = resolve(__dirname, "..", "..");
const MIGRATIONS = join(REPO, "supabase", "migrations");
const Q139 = "20260923205635_notification_producers_carry_their_subject.sql";
const Q194 = "20260923152630_notification_links_point_direct_not_at_redirects.sql";

/**
 * `file::function` restatements since Q194 that change a link ON PURPOSE.
 * Two-way: each must actually change one.
 */
const INTENDED_LINK_CHANGES = new Set([
  // JWO (audit 12-27): each crew member is asked "Still on for today?" by name, linked to the job like the solo ask.
  "20261228101502_job_day_notices_one_rule.sql::sweep_dayof_confirm_reminders",
  // JOB-389 (owner 12-22): a tip held because the Helpr has no working bank opens their payment settings, where they add
  // one; every other tip still opens '/tips/<id>'.
  "20261222200101_tip_waits_for_the_bank.sql::notify_helper_on_tip",
  // JOB-503 (audit 12-22): a late crew removal tells the poster what was kept and that the spot stays closed, and tells
  // admins when a fee has no payment to come from; each opens that job. The removed Helpr's own link is unchanged.
  "20261222200207_removing_crew_member_late_is_a_late_cancel.sql::rpc_poster_remove_crew_member",
  // JOB-035 (audit 12-21): an hourly alert that covers several jobs opens Browse ('/jobs?tab=browse'); an alert for one
  // job still opens that job.
  "20261222070101_saved_search_hourly_rollup.sql::deliver_saved_search_alert",
  // JOB-415 (audit 12-21): a hired Helpr's block puts the job back up, and the poster's new "is off your job" notice
  // opens that job ('/posts?job=<id>'). The other links are unchanged.
  "20261221202008_helpr_block_reopens_the_job.sql::block_user_and_settle",
  // Shops train audit-ml-1216 (12-16): the "your pickup address could not be used for tax" notice lands on the pickup
  // section of My shop (/shops/mine#pickup) instead of the top of the page, where the shop fixes it.
  "20261216121200_shops_refused_address_notice_lands_on_pickup.sql::shops_mark_pickup_address_refused",
  // JOB-186 (audit 12-03): a lapsed direct offer now tells the Helpr too ("You lost a job offer"), linked to the job
  // like expire_unanswered_offers' notice; the poster's notice and its link are unchanged.
  "20261217110050_direct_offer_lapse_tells_helpr.sql::expire_pending_direct_offers",
  // JOB-236 (owner Q1 A, 12-15): a Helpr hired or moved inside the last 2.5 hours is asked to confirm every 30 minutes
  // instead of being reposted; the new ask links the same /jobs?job=<id> as the 3-hourly one.
  "20261215232828_confirm_repost_spares_late_hires.sql::sweep_confirm_reminders_and_repost",
  // Train audit-highs-1215: FTU-1728 (20261215233146, a parallel lane) restated the sweep from the body before JOB-236,
  // so replayed in order it drops the 30-minute ask and its /jobs?job=<id> link for a moment; the combined restatement
  // right after puts it back (PGlite: confirmRepostSparesLateHires.pglite.mjs, RED train-order case).
  "20261215233146_confirm_repost_late_hire_grace.sql::sweep_confirm_reminders_and_repost",
  // Train audit-highs-1215: FTU-1728 (20261215233146) restated the sweep without that ask; the combined restatement
  // puts it back with the same /jobs?job=<id> link.
  "20261216002531_confirm_repost_late_hires_combined.sql::sweep_confirm_reminders_and_repost",
  // JOB-500/JOB-501 (12-15): on a split-days series the other applicants stay pending and are told "First visit
  // filled", linking their Working list (/jobs); the poster's accept notice keeps its link.
  "20261215234942_series_date_holders_keep_the_series.sql::complete_job_accept",
  // FTUD-193 (fix lane M12, 12-11): "Referral bonus removed" became versions for the member's own refunded order
  // (buyer / seller) and a friend's ("on hold"); each new insert links the same /profile?tab=referral as the old one.
  "20261211235100_ftud_m12_referral_removed_words_friends_and_paid_out_stands.sql::referral_unsettle_for",
  // JOB-542 (fix queue 12-03 Q4-61): a job chat is no longer emailed per message; the first unread reminder (15 min)
  // emails it instead, so the sweep now posts to send-notification-email with the same chat link its bell row writes.
  "20261209214117_q4_61_message_alerts_follow_the_chat.sql::sweep_unread_message_reminders",
  // FTU-0245 (fix queue 12-03 Q3-22): "<Name> applied ... Next: review and pick a Helpr" opens that job's applicants,
  // '/posts?job=<id>&applicants=1' (useManageDeepLink applicantsLinkJobId), not only its card ('/posts?job=<id>').
  "20261207173930_application_notice_opens_applicants.sql::notify_on_application",
  // DEC-569 review (fix queue 12-03 Q1-05): the two admin alerts for a sold Declutter listing whose check flagged it or
  // never finished linked to /admin?view=payouts, where an admin can only lift the hold. They open /admin?view=declutter
  // now ("Sales waiting on a check" refunds the buyer or lifts the hold), like the held-listing alert. Link only, no
  // words. Proof: src/test/pglite/declutterCheckAlertsOpenAdminDeclutter.pglite.mjs.
  "20261207110215_declutter_check_alerts_open_admin_declutter.sql::declutter_hold_unchecked_listings",
  "20261207110215_declutter_check_alerts_open_admin_declutter.sql::declutter_record_ai_check",
  // DEC-351 (fix queue 12-03 Q4-53): an edit's re-check keeps free asks open, so a FLAGGED re-check now closes them
  // itself with a new notice to each asker ('"X" was taken down for a check, so your ask is closed.'), linking their
  // Buying tab ('/declutter?tab=buying'; the item page is hidden while it waits for an admin). The other links are
  // unchanged. Proof: src/test/pglite/fixQueueQ453.pglite.mjs.
  "20261209210000_q4_53_declutter_offers_bundles_recheck.sql::declutter_record_ai_check",
  // JOB-603 (fix queue 12-03 Q1-22): an 'objectionable' hide no longer runs the contact ladder; the sender gets one new
  // "Message not delivered" notice whose link opens that chat ('/messages?jobId=<job>&userId=<reader>', or '/messages'
  // without a job). The ladder branch below it is unchanged. Proof: src/test/pglite/jobTalkNotObjectionable.pglite.mjs.
  "20261206162933_job_talk_not_objectionable.sql::apply_message_scan_consequence",
  // JOB-011 (fix queue 12-03 Q4-35): the daily "New jobs in <parish>" list said "Tap to browse" but linked '/home', the
  // Home dashboard (feedLinkTarget forwards only feed params). It links '/jobs?tab=browse' now.
  "20261204004751_job_alerts_take_home_and_map_description.sql::sweep_daily_job_digest",
  // FTU-1649 (fix queue 12-03 Q5-156): an expired auto-ban writes the one shared "Your account is open again" notice
  // (supabase/functions/_shared/accountReopenedNotice.ts), whose link is '/home' (ACCOUNT_REOPENED_LINK: the member can
  // post, apply and message again), not '/profile'. Proof: src/test/pglite/accountReopenedNotice.pglite.mjs.
  "20261204003000_account_reopened_one_notice.sql::sweep_expired_auto_bans",
  // FTU-1633 (fix queue 12-03 Q3-36 review): the sweep holds an open ban-review case instead of lifting it, and tells
  // the member once that the pause is still on ('/account-banned', where a restricted member lands). The release
  // branch keeps its '/home' notice. Proof: src/test/pglite/banReviewHoldsRestriction.pglite.mjs.
  "20261209120100_ban_review_holds_restriction_and_warning_never_lowers_a_ban.sql::sweep_expired_auto_bans",
  // FTU-1652 (owner, Dec 22): the sweep also ends a final warning after 90 days with no new strike, a third INSERT whose
  // link is the member's own Warnings tab. Proof: src/test/pglite/finalWarningEnds.pglite.mjs.
  "20261222200200_final_warning_ends_after_90_days.sql::sweep_expired_auto_bans",
  // JOB-054 (audit 12-03): the Helpr holding a funded direct offer gets the same edit notice the applicants get, a
  // second INSERT with the same '/jobs/<id>' link.
  "20261203200000_passed_notice_and_offered_helpr_hears_edits.sql::jobs_open_edit_tells_applicants",
  // JOB-239 (Q4-08, 12-03): at the repost the poster gets a bell + push row at once, linking their job '/posts?job=<id>'
  // (the back-out banner's own link); before, only the Helpr's '/jobs?job=' row was written.
  "20261203192005_confirm_reminders_say_the_deadline.sql::sweep_confirm_reminders_and_repost",
  // Q5-154 (20261203210000, train) restated the same sweep from the body BEFORE 20261203192005, so in version order it
  // drops that poster row; 20261205180016 (Q4-08 reconcile, newest) restates the union and puts the poster's
  // '/posts?job=<id>' row back. Net effect on the database: the 20261203192005 link stands.
  "20261203210000_q5_154_notice_wording.sql::sweep_confirm_reminders_and_repost",
  "20261205180016_confirm_repost_keeps_no_strike_line.sql::sweep_confirm_reminders_and_repost",
  // Jobs audit 11-08 #1 (lead money review): a poster's block on a started single job no longer settles it; the admins get
  // a new "Block on a started job" alert linking '/admin?view=jobs&job=<id>' (the crew branch already wrote that link).
  "20261108200000_poster_cancel_refused_once_work_started.sql::block_user_and_settle",
  // JOB-414 (12-21): a block before the Helpr accepted closes the offer and reopens the job. The Helpr's notice links
  // '/jobs?job=<id>' and the poster's '/posts?job=<id>', each their own list. Proof: blockQuoteMatchesSettle.pglite.mjs.
  "20261221203030_block_quote_and_unaccepted_offer_reopens.sql::block_user_and_settle",
  // Q2076: the poster's failed-bank-payment cancel notice links to the Repost prefill of the cancelled job,
  // '/post-job?rebook=<id>', instead of a blank '/post-job' (a 'failed' job is hidden from My Posts).
  "20261103010231_failed_bank_cancel_reposts_the_job.sql::cancel_job_after_failed_bank_payment",
  // JOB-499 (fix queue 12-03 Q1-09): the failed-bank cancel also tells each hired-but-unconfirmed crew member, an
  // unconfirmed single Helpr and a pending offeree ("This job was cancelled; nothing is owed."), on the same
  // '/jobs?job=<id>' link the confirmed Helprs' notice already uses. Nothing gone, one notice added.
  "20261203202032_failed_bank_cancel_tells_unaccepted.sql::cancel_job_after_failed_bank_payment",
  // Q2606 (lead PASS 11-02): when the poster proposed the new day, the Helpr's answer now notifies the POSTER, on the
  // poster's link '/posts?job=<id>' (the same rule as propose_job_continue_day's CASE); the Helpr's '/jobs?job=' stays.
  "20261102102402_poster_continue_day_goes_to_the_helpr.sql::answer_job_continue_day",
  // Audit 11-01 JA-58 + owner 11-01: the direct-offer notice opens the job page itself, '/jobs/<id>', instead of
  // the jobs list '/jobs?job=<id>' (lead verdict b100: "link to the job page the recipient can already open").
  "20261101180708_direct_offer_notice_next_step.sql::notify_helper_on_direct_offer",
  // Quotes (owner answer 10, 2026-10-17): quote_notify is a thin wrapper; the
  // same '/quotes' / '/quotes?user=<actor>' link is now written by
  // quote_notify_about, which it calls with auth.uid() as the actor.
  "20261018155222_quote_hire_on_pay_alerts.sql::quote_notify",
  // 2026-10-09: a "Louisiana Helpr Team" thread row (no job) links to
  // '/messages?teamThread=<user>&userId=<sender>'; the job thread's
  // '/messages?jobId=…&userId=…' link is unchanged beside it (nothing gone).
  "20261011161100_team_thread_direct_messages.sql::notify_message_recipient",
  // Q194: '/earnings' (a retired redirect) -> '/profile?tab=earnings'.
  `${Q194}::notify_helper_on_tip`,
  // Board 181 (owner 2026-10-21): the tip notice opens the tip's own moment,
  // '/tips/' || NEW.id, instead of Money ('/profile?tab=earnings').
  "20261021094843_tip_notice_names_the_tipper.sql::notify_helper_on_tip",
  `${Q194}::notify_on_payment_escrowed`,
  // Q310: the four referral-bonus links '/profile' -> '/profile?tab=referral'
  // (20260831232514 had made that change; 20260902014651 restated older text).
  "20260923211309_referral_bonus_links_and_apostrophe.sql::check_referral_bonus",
  // V-008: the trigger no longer sends; its '/home?job=' || id link and the
  // email call live in deliver_saved_search_alert, the one saved-search send
  // path (called by the queue sweep), with the same link.
  "20260925053412_saved_search_alerts_wait_for_early_access.sql::notify_saved_searches_on_new_job",
  // Q225: same move for the parish fan-out; notify_helpers_on_job_post only
  // queues, and deliver_parish_match_alert sends with the same '/home?job='
  // link and email call.
  "20260926041132_parish_match_alerts_wait_for_early_access.sql::notify_helpers_on_job_post",
  // Q393: a crew member leaving tells the poster "A Helpr left your crew",
  // linking to the job on /posts?job=<id>, like the poster's other job
  // notifications (the single-helper "Your Helpr cancelled" beside it too).
  "20260925140148_group_roster_departure.sql::helper_cancel_booking",
  // Q1390: a block that closes a crew spot tells the poster ('/posts?job=<id>')
  // and, when every spot is closed, every admin ('/admin?view=jobs&job=<id>'):
  // the same links the function already writes, added beside them (nothing gone).
  "20261007073145_crew_block_fee_ledger.sql::block_user_and_settle",
  // Q407: a crew has no lead, so the notices a single Helpr gets go to EVERY
  // crew member: the same links, once per member (completion, cancellation,
  // payout released, and each member's own cancellation-fee share).
  "20260925154606_group_crew_has_no_lead.sql::notify_on_job_update",
  "20260925154606_group_crew_has_no_lead.sql::notify_on_payment_escrowed",
  "20260925154606_group_crew_has_no_lead.sql::poster_cancel_job",
  // Q728: dispute notices reach every crew member ('/jobs?job=<id>') and,
  // when a member files or escalates, the poster ('/posts?job=<id>'): the
  // same links as the single-Helpr notices, added beside them (nothing gone).
  // Q1185 (re-review should-fix C): a Helpr whose direct accept was pending is
  // told the offer lapsed, on the job itself, as expire_unanswered_offers does.
  "20261003214350_direct_offer_accept_works_like_an_offer.sql::expire_pending_direct_offers",
  "20260927012240_group_crew_disputes.sql::open_dispute_as",
  // Q1262 schedule part: a clash declines the change request and notifies
  // both parties on the job (poster '/posts?job=<id>', Helpr '/jobs?job=<id>');
  // links only added, nothing gone.
  "20261005064336_schedule_clash_declines_with_notice.sql::respond_job_schedule_change",
  // Board 141 (Q2326): a "Come back and finish" offer answered after it lapsed
  // tells the Helpr who offered it, on the job ('/jobs?job=<id>', the link the
  // ordinary expiry notice gives a Helpr); links only added, nothing gone.
  "20261021102943_refund_requests.sql::respond_job_schedule_change",
  "20260927012240_group_crew_disputes.sql::rpc_escalate_dispute",
  // Q728: a crew's day-of, start and no-show reminders: the poster on
  // '/posts?job=<id>', each member on '/jobs?job=<id>' (nothing gone).
  "20260927012241_group_crew_reminders_and_counts.sql::sweep_dayof_confirm_reminders",
  "20260927012241_group_crew_reminders_and_counts.sql::sweep_job_start_reminders",
  "20260927012241_group_crew_reminders_and_counts.sql::sweep_no_show_alerts",
  // JOB-605 (deep audit 12-03): the crew poster's T-12h "haven't confirmed" pass is deleted (a crew owes no
  // day-of confirm), so its one '/posts?job=<id>' link goes with it; every other row keeps its link.
  "20261203154839_crew_dayof_heads_up.sql::sweep_dayof_confirm_reminders",
  // Q407 (6): a Helpr's end_recurring_series now LEAVES the series; the poster
  // is told by series_release_dates (same '/posts?job=' || parent link), and
  // the poster ending it tells every Helpr on the series ('/jobs?job=').
  "20260927012806_recurring_split_days.sql::end_recurring_series",
  // Review LOW-1: a Helpr cancelling a series visit with nothing to release
  // (no hold on the date) tells the poster on the SERIES card
  // ('/posts?job=' || parent_job_id), where the date can be offered again.
  "20260927012806_recurring_split_days.sql::helper_cancel_booking",
  // Q752: the low-rating admin alert opens the flagged person
  // ('/admin?view=people&user='), whose profile lists user_violations; the
  // fraud dashboard it opened reads only fraud_flags.
  "20260927060952_low_rating_alert_links_person.sql::apply_low_rating_flag",
  // Q729/Q1282: new crew paths, every old link kept. The crew block tells the
  // member ('/jobs?job=') or the poster ('/posts?job=') and alerts admins
  // ('/admin?view=jobs&job='); the expired crew spot tells both sides.
  "20261005172453_crew_block_and_unanswered_spot.sql::block_user_and_settle",
  "20261005172453_crew_block_and_unanswered_spot.sql::expire_unanswered_offers",
  // 2026-10-09 review: the stuck-payment admin notice still links
  // '/admin?view=people&user=%s'. The other copy was the per-POSTER dedupe
  // lookup (n.link = ...), now per JOB through error_logs' job_id tag: per
  // poster hid a second stuck job by the same poster entirely.
  "20261009223355_stuck_payment_needs_stripe_proof.sql::detect_stuck_payments",
  // Q1500: respond_job_detail_change's "accepted" notice (poster '/posts?job=',
  // crew '/jobs?job=') moved, links unchanged, into settle_job_detail_change,
  // which a crew member leaving also runs.
  "20261012053253_detail_change_settles_after_crew_departure.sql::respond_job_detail_change",
  // Owner 2026-10-27 (referral pays only once BOTH people have a completed job):
  // check_referral_bonus's notices, links unchanged ('/profile?tab=referral'),
  // moved into referral_settle_for, which it calls once per party.
  "20261027201034_referral_bonus_needs_a_job_from_each.sql::check_referral_bonus",
  // Q2429 (Declutter price-drop alerts, Train D): the evening sweep no longer
  // sends; its watcher notice and '/declutter/item/' || id link live in the
  // trg_declutter_items_price_drop_alert trigger function
  // declutter_price_drop_alert (v_link, the same link), which every price drop runs.
  "20261027204745_declutter_price_drop_alerts.sql::declutter_price_drop_sweep",
  // Messages audit H1 (owner 2026-10-30): the bell's two '/messages?…' links are
  // unchanged (nothing gone; held in v_link so the email links the same place);
  // the only addition is the send-notification-email URL the new email posts to.
  "20261030150631_message_email_throttle_mute.sql::notify_message_recipient",
  // UX-3 (Q2484 follow-up, 2026-10-30): notify_on_application keeps every link it had (nothing gone); the
  // only addition is the new job-filled notice to the other applicants, linking the Browse feed filtered to
  // the job's category ('/jobs?tab=browse' || CASE ... '&cat=' ...).
  "20261030150630_applicant_nudges_and_filled_notice.sql::notify_on_application",
  // New member summary (owner pop-up 2026-10-30, audit E4 M8): notify_admins_new_member stops writing a notice (its
  // claim row is the queue), so its '/admin?view=people&user=<id>' link goes on purpose. The admins' link lives on in
  // send_new_member_daily_summary's one daily notice, '/admin?view=people' (several members, so the People list).
  "20261031152136_new_member_daily_summary.sql::notify_admins_new_member",
  // JOB-407 (audit 12-03): the one-Helpr no-show alert now reaches hired Helprs; the poster's row links their own card
  // ('/posts?job=<id>', where No-show is) and the Helpr's the job in Working ('/jobs?job=<id>'), both with job_id,
  // instead of '/jobs/<id>' for both.
  "20261206163414_no_show_alert_reaches_hired_helpr.sql::sweep_no_show_alerts",
  // JOB-497 (fix queue 12-03 Q1-29): a crew member marking their part done now tells the poster, and the last part
  // sends one "Your crew finished" notice instead; both link the poster's own card ('/posts?job=<id>', where approve
  // is), with job_id. The roll-up wrote no notice before, so the links are added, none removed.
  "20261206175918_crew_gps_arrival_notices_and_on_the_way_window.sql::rpc_group_member_mark_done",
  // JOB-505 (fix queue 12-03 Q4-74): an under-filled crew starting at its hire cutoff now also tells each member who
  // accepted their spot, on the job's Working link ('/jobs?job=<id>'), with job_id. The poster's notice and its link
  // are unchanged; nothing gone, one notice added. Proof: src/test/pglite/crewStartTellsMembers.pglite.mjs.
  "20261209234500_crew_start_notice_tells_members.sql::start_underfilled_crews",
  // JOB-417: the poster is now told too, on their own card, that they have 24 hours to pick a new date. None removed.
  "20261222200203_no_show_poster_has_24_hours.sql::report_helper_no_show",
  // DEC-569 review: the Declutter check alerts to the team now open Admin > Declutter ('/admin?view=declutter'), where
  // the held listings are, instead of Admin > Payouts.
  "20261207110215_declutter_check_alerts_open_admin_declutter.sql::declutter_hold_unchecked_listings",
  "20261207110215_declutter_check_alerts_open_admin_declutter.sql::declutter_record_ai_check",
]);

/**
 * Migrations that EXECUTE a rewritten pg_get_functiondef but carry no
 * (ord, 'fn', $p$…$p$, $q$…$q$, 'flags') tuples, with what they rewrite. None
 * touches a notification link. Two-way.
 */
const NOT_LINK_REWRITES = new Set([
  "20260819070000_strengthen_server_phone_scan.sql", // scan_message_content
  "20260907194734_remove_helper_preferred_parishes.sql", // purge_user_data
  // shops_admin_set_hidden: 20261221210830 already writes both links with ?order=, so this patch finds nothing to change.
  "20261221210904_shops_notices_name_and_open_the_order.sql",
  "20261221210906_shops_unread_chats_in_the_badge_read.sql", // my_badge_reads: adds a count, no link
]);

const INSERTS_NOTIFICATION = /\binsert\s+into\s+(?:public\.)?notifications\b/i;
const TOKEN = /'(?:[^']|'')*'|\|\||::|:=|[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*|\d+(?:\.\d+)?|\S/g;
const IDENT = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;

function tokens(stmt: string): string[] {
  return blankSqlComments(stmt).match(TOKEN) ?? [];
}

/** '…&user=' || <ident>[::type]  ->  '…'. Returns tokens and how many folded. */
function foldUserParam(t: string[]): { toks: string[]; folded: number } {
  const out: string[] = [];
  let folded = 0;
  for (let i = 0; i < t.length; i++) {
    if (/&user='$/.test(t[i]) && t[i + 1] === "||" && IDENT.test(t[i + 2] ?? "")) {
      out.push(t[i].replace(/&user='$/, "'"));
      i += 2;
      if (t[i + 1] === "::" && IDENT.test(t[i + 2] ?? "")) i += 2;
      folded++;
      continue;
    }
    out.push(t[i]);
  }
  return { toks: out, folded };
}

/** Tokens of `b` not in an LCS with `a` (inserted runs) and of `a` not matched (removed). */
function tokenDiff(a: string[], b: string[]): { removed: string[]; inserted: string[][] } {
  const n = a.length;
  const m = b.length;
  const L = new Int32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * (m + 1) + j] =
        a[i] === b[j] ? L[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(L[(i + 1) * (m + 1) + j], L[i * (m + 1) + j + 1]);
  const removed: string[] = [];
  const inserted: string[][] = [];
  let run: string[] = [];
  let i = 0;
  let j = 0;
  const flush = () => {
    if (run.length) inserted.push(run);
    run = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (j < m && (i >= n || L[i * (m + 1) + j + 1] >= L[(i + 1) * (m + 1) + j])) {
      run.push(b[j++]);
    } else {
      flush();
      removed.push(a[i++]);
    }
  }
  flush();
  return { removed, inserted };
}

/** An allowed insertion: one or more `, <ident>[::type]` (or the mirror `<ident> ,`). */
function isAddedColumnOrValue(run: string[]): boolean {
  const s = run.join(" ");
  const item = "[A-Za-z_]\\w*(?:\\.[A-Za-z_]\\w*)*(?: :: \\w+)?";
  return new RegExp(`^(?:, ${item})+$`).test(s) || new RegExp(`^(?:${item} ,)+$`).test(s);
}

/** Every link a body writes: a '/…' literal plus any `|| operand` chain after it. */
function links(stmt: string): string[] {
  const t = tokens(stmt);
  const out: string[] = [];
  for (let i = 0; i < t.length; i++) {
    if (!/^'\//.test(t[i])) continue;
    const parts = [t[i]];
    let k = i + 1;
    while (t[k] === "||") {
      parts.push("||");
      k++;
      if (t[k] === "(") {
        let depth = 0;
        do {
          if (t[k] === "(") depth++;
          if (t[k] === ")") depth--;
          parts.push(t[k++]);
        } while (depth > 0 && k < t.length);
      } else {
        parts.push(t[k++]);
      }
      while (t[k] === "::") parts.push(t[k++], t[k++]);
    }
    out.push(parts.join(" "));
    i = k - 1;
  }
  return out;
}

/** Links of `after` vs `before`, two-way; an added '&user=' || x is not a change. */
function linkChanges(before: string, after: string): { gone: string[]; added: string[] } {
  const pool = links(before);
  const added: string[] = [];
  for (const l of links(after)) {
    let at = pool.indexOf(l);
    if (at === -1) {
      const folded = foldUserParam(l.split(" ")).toks.join(" ");
      at = pool.indexOf(folded);
    }
    if (at === -1) added.push(l);
    else pool.splice(at, 1);
  }
  return { gone: pool, added };
}

describe("Q139: a restated notification producer keeps the links the database writes", () => {
  it("(c) the replay reads every link-rewrite migration", () => {
    const withTuples: string[] = [];
    const unparsed: string[] = [];
    let tuples = 0;
    for (const f of migrationFiles(MIGRATIONS)) {
      const sql = readFileSync(join(MIGRATIONS, f), "utf8");
      const code = blankSqlComments(sql);
      const dynamic =
        /pg_get_functiondef\s*\(/i.test(code) && /\bEXECUTE\s+(?:v_\w+|(?:regexp_)?replace\s*\()/i.test(code);
      const rw = parseRewrites(sql, f);
      tuples += rw.length;
      if (rw.length) withTuples.push(f);
      else if (dynamic) unparsed.push(f);
    }
    expect(withTuples).toEqual([
      "20260831232514_notification_links_land_on_the_right_spot.sql",
      "20260901021929_notification_links_never_carry_a_fixed_filter.sql",
      // Copy, not links: the same mechanism rewording SQL notification copy.
      "20260925143327_notification_copy_names_the_person.sql",
      // Drift repair: re-runs 20260925143327's two helper_cancel_booking rewrites.
      "20260926193844_helper_cancel_booking_copy_reapply.sql",
      // Copy, not links: members never see a fee name (owner 2026-10-25).
      "20261025203540_notices_never_name_the_helpr_fee.sql",
      // Not links: the SQL fee default follows the 10% rule.
      "20261025214015_helpr_fee_sql_default_is_ten.sql",
      // Copy, not links: Declutter notices name no fee (hide-fees, owner 2026-10-27).
      "20261027172503_declutter_notices_name_no_fee.sql",
      // Not links: the setup-job card-fee debt is capped at the order total (code edits only).
      "20261027174633_declutter_setup_job_fee_debt_order_cap.sql",
      // Copy: members never read "escrow"; notify_on_application's not-selected branch also gains a /jobs?tab=browse link.
      "20261030220537_notices_say_no_escrow.sql",
      // Copy, not links: JOB-458 (audit 12-03), the refund-request and Guarantee notices say "our team".
      "20261217110440_refund_guarantee_notices_our_team.sql",
      // Not links: a shop's special joins the shop columns read by the member export.
      "20261221210909_shop_specials.sql",
      // Not links: a member's saved addresses join the member export (V-324).
      "20261222070201_saved_addresses.sql",
      // Audit 12-25, not links: words with no em dash; the back-out email's words and its one-email rule; the email list;
      // the poster's payment text kind; who the crew payout notice goes to.
      "20261226052635_export_my_data_visits_returns_funnel.sql",
      "20261226052717_member_notices_without_dashes.sql",
      "20261226052718_backout_email_says_what_is_true.sql",
      "20261226052720_must_act_notices_are_emailed.sql",
      "20261226052721_poster_payment_text_opens_the_job.sql",
      "20261226052723_crew_payout_notice_once.sql",
      "20261226064431_backout_reopens_the_applicants.sql",
      "20261228053333_notice_switches_agree.sql",
      // Copy, not links: one alert for Running late, a night text, how to stop a reminder (messages audit 12-27).
      "20261228084053_one_tap_one_alert_and_night_cancels.sql",
      // Copy, not links: the notices around a job's day follow one rule (audit 12-27, JWO).
      "20261228101502_job_day_notices_one_rule.sql",
      // Copy, not links: a reported Declutter message is called a message (MNO-16).
      "20261228102835_declutter_chats_report_and_block.sql",
      // Not links: a rental emergency passes the push switch, quiet hours and the text caps (HOM-03).
      "20261228140254_homes_emergency_tells_the_landlord.sql",
      // Homes audit 12-27: who joined, the rent record, search, chats and receipts, no links; then every Homes notice
      // gets its side of the page (/rentals?tab=own|rent, HOM-16).
      "20261228141430_homes_landlord_sees_who_joined.sql",
      "20261228141830_homes_rent_changes_keep_the_record.sql",
      "20261228141833_homes_search_and_listing_life.sql",
      "20261228141836_homes_every_home_has_a_chat.sql",
      "20261228141837_homes_lease_terms_and_receipt_names.sql",
      "20261228141838_homes_notices_open_the_right_place.sql",
      "20261228144647_saved_searches_match_the_town_not_the_street.sql",
      // Copy, not links: one confirm deadline; what a crew member reads while one part is reported (JWO review).
      "20261228154117_one_confirm_deadline.sql",
      "20261228154153_crew_reports_are_fair.sql",
      // Not links: when a waiting email stops helping (JWO-19).
      "20261228172854_email_ends_for_crew_notices.sql",
      // Not links: a crew's words follow a changed decision (JWO-23).
      "20261228175206_crew_words_follow_a_changed_decision.sql",
      // Not links: a server flag nobody raised refuses (disputes.helper_response).
      "20261228191408_an_unset_setting_never_opens_a_door.sql",
      // Not links: the words about a missed return leave the rows both sides read; Slack once in 15 minutes.
      "20261229014615_missed_return_words_are_private.sql",
      // Not links: when the ready notice names a later day (Shops).
      "20261229035727_shop_ready_near_closing_is_late.sql",
      // Not links: the photos in a report about one crew member.
      "20261229040221_crew_report_photos_reach_who_they_are_about.sql",
      // Not links to a member: a danger said outside a dispute reaches the owner (Q2919).
      "20261229040948_danger_words_outside_a_dispute.sql",
      // Not links: the third "New job posted" of a day outside the member's parish rings no phone (JOB-549).
      "20261230001213_new_job_pushes_two_a_day_outside_parish.sql",
      // Copy, not links: the owed-fix reminder names its button, Mark fix done (MNO-13).
      "20261230001504_fix_reminder_names_the_button.sql",
      // Not links: "This job closed" is never a text (sms_kind_for, GRO-02 b).
      "20261230003153_applicants_told_when_a_job_closes_without_a_hire.sql",
      // Not links: purge_user_data gains one call (gift card money goes back to its buyer).
      "20261230155755_departed_gift_money_goes_back.sql",
      // Not links: the member export gains the kept rent and deposit copies (HOM-32) and the lease signatures (HOM-10).
      "20261230171103_rentals_tenant_keeps_the_record.sql",
      "20261230171104_rentals_every_adult_signs.sql",
      // Not links: the export gains the job boosts the member paid for.
      "20261230181838_export_my_data_job_boosts.sql",
    ]);
    expect(tuples).toBeGreaterThan(28);
    expect(unparsed.sort()).toEqual([...NOT_LINK_REWRITES].sort());

    // The replay reproduces a rewrite the newest text does not show.
    const before = effectiveDefs(MIGRATIONS, { before: Q139 }).get("notify_poster_on_status_change")!;
    expect(before.file).toBe("20260829061546_helper_mark_on_the_way_atomic.sql");
    expect(before.stmt).toContain("'/posts?job=' || NEW.id::text");
    expect(before.stmt).not.toContain("?filter=scheduled");
  });

  it("(a) the Q139 migration restates each function as its effective body plus only job_id / &user=", () => {
    const prior = effectiveDefs(MIGRATIONS, { before: Q139 });
    const defs = parseDefs(readFileSync(join(MIGRATIONS, Q139), "utf8"));
    expect(defs.length).toBeGreaterThan(15);
    const problems: string[] = [];
    for (const d of defs) {
      const was = prior.get(d.name);
      if (!was) {
        problems.push(`${d.name}: no prior definition`);
        continue;
      }
      const { toks, folded } = foldUserParam(tokens(d.stmt));
      const { removed, inserted } = tokenDiff(tokens(was.stmt), toks);
      const bad = inserted.filter((r) => !isAddedColumnOrValue(r));
      const addsJobId = inserted.some((r) => r.includes("job_id"));
      if (removed.length || bad.length)
        problems.push(
          `${d.name} (was ${was.file}${was.rewrites.length ? " + " + was.rewrites.join(", ") : ""}): ` +
            `removed [${removed.join(" ")}] inserted [${bad.map((r) => r.join(" ")).join(" | ")}]`,
        );
      else if (!addsJobId && folded === 0) problems.push(`${d.name}: restated with no job_id / &user= added`);
    }
    expect(problems).toEqual([]);
  });

  it("(b) every notification producer restated since Q194 keeps its links (two-way)", () => {
    const defs = new Map<string, FnDef>();
    const changed: string[] = [];
    const unexpected: string[] = [];
    let checked = 0;
    for (const f of migrationFiles(MIGRATIONS)) {
      const sql = readFileSync(join(MIGRATIONS, f), "utf8");
      if (f >= Q194) {
        for (const d of parseDefs(sql)) {
          const was = defs.get(d.name);
          if (!was || !INSERTS_NOTIFICATION.test(blankSqlComments(was.stmt))) continue;
          checked++;
          const { gone, added } = linkChanges(was.stmt, d.stmt);
          if (!gone.length && !added.length) continue;
          const key = `${f}::${d.name}`;
          changed.push(key);
          if (!INTENDED_LINK_CHANGES.has(key))
            unexpected.push(`${key} (was ${was.file}): gone [${gone.join(" ; ")}] added [${added.join(" ; ")}]`);
        }
      }
      applyMigration(defs, f, sql);
    }
    expect(checked).toBeGreaterThan(20);
    expect(unexpected).toEqual([]);
    expect([...INTENDED_LINK_CHANGES].filter((k) => !changed.includes(k))).toEqual([]);
  });
});
