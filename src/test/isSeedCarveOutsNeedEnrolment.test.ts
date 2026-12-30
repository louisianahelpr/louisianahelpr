/**
 * Class guard: every rule that reads `is_seed` is classified, and every one
 * that lets money move or skips a money/payout/ID requirement needs a real
 * test-account ENROLMENT (public.test_accounts), never is_seed alone
 * (docs/OPEN.md Q2244; Oct 2026 money audit, finding 8).
 *
 * WHY: until 20261025161836, trg_profiles_seed_from_fixture_email made any
 * sign-up with a fixture-looking email (@mailinator.com, @helpr.test,
 * eli.test.*) is_seed = true, so a stranger could make their account "test"
 * and pass helper_award_block_reason's seed exemption (the payout-setup gate on
 * awarding a job). That trigger is gone (src/test/fixtureWritersSetIsSeed.test.ts
 * keeps any profiles INSERT trigger from deriving is_seed again), and the
 * client can never set it (prevent_self_escalation pins it, asserted below).
 *
 * WHAT IT CHECKS
 *   SQL  every function the migrations leave defined (effectiveDefs: newest
 *        definition, any dollar-quote tag, comments blanked) whose body reads
 *        is_seed is in SQL_CARVE_OUTS, EXACT both ways. A "money-gate" body
 *        must also read public.test_accounts.
 *   EDGE every supabase/functions file that reads is_seed is in EDGE_READERS,
 *        EXACT both ways; a "money-gate" file must also read test_accounts.
 * A new rule that reads is_seed fails here until someone decides which kind it
 * is. Categories:
 *   money-gate   is_seed would let money move or skip a money/payout/ID check:
 *                MUST read test_accounts.
 *   hides        a seed row is shown to fewer people, kept out of stats,
 *                matching, notifications or discovery (fails safe).
 *   tags         copies the flag onto a row it writes, or labels a log row.
 *   alerts       a seed row's alert is routed lower / never pages.
 *   safety-skip  a seed account skips a non-money rule (phone reuse, ban-
 *                evasion doubt-check, short notice, LA address, arrival
 *                window); safe only because is_seed is not self-grantable.
 *   locks        pins or derives the column itself.
 *   cleanup      the seed purge (money rows are listed, never deleted).
 *
 * RED ON THE ORIGINAL: at origin/main 8ca225a0e3 helper_award_block_reason is
 * a money-gate whose newest body (20261001222911) never reads test_accounts.
 *
 * @mutate supabase/migrations/20261025161836_seed_flag_not_self_grantable.sql |   IF v_seed IS TRUE AND v_acct IS NULL\n     AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = p_user_id) THEN | IF v_seed IS TRUE AND v_acct IS NULL THEN
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const defs = effectiveDefs(join(ROOT, "supabase", "migrations"));

type Kind = "money-gate" | "hides" | "tags" | "alerts" | "safety-skip" | "locks" | "cleanup";

/** Every SQL function whose newest body reads is_seed. EXACT both ways. */
// @two-way src/test/isSeedCarveOutsNeedEnrolment.test.ts:toEqual(Object.keys(SQL_CARVE_OUTS).sort())
const SQL_CARVE_OUTS: Record<string, Kind> = {
  // 20261121035500 (referral bonus counts Declutter): a test Declutter order never counts as the finished sale or
  // purchase that earns the $5; is_seed only keeps a bonus from paying (fails safe), it never lets one pay.
  admin_flagged_job_count: "hides", // JOB-582 (20261221201001): the Active Jobs badge leaves test jobs out; a read-only count
  admin_job_payout_holds: "tags", // JOB-577 (20261217110810): returns is_seed so the admin card hides test jobs; read-only
  check_referral_bonus_declutter: "hides",
  close_pending_applications_on_job_cancel: "hides", // GRO-02 b (20261230003153): the applications close on any job; a test job's applicants just get no "This job closed" notice. Nothing about money reads it
  referral_member_has_completed_job: "hides",
  // Q2838 (20261130030445): a refunded test order never earned the bonus, so its refund takes none back; fails safe.
  referral_bonus_reverse_on_declutter_refund: "hides",
  get_helper_completed_counts: "hides", // b62 (20261030015205): test data never counts in this total
  get_helper_on_time_percents: "hides", // b62 (20261030015205): test data never counts in this total
  get_helper_repeat_hire_percents: "hides", // b62 (20261030015205): test data never counts in this total
  get_user_repeat_hire_percent: "hides", // b62 (20261030015205): test data never counts in this total
  get_helper_tiers: "hides", // b62 (20261030015205): test data never counts in this total
  get_neighbor_hire_count: "hides", // b62 (20261030015205): test data never counts in this total
  get_applicant_category_counts: "hides", // b62 (20261030015205): test data never counts in this total
  shops_admin_pending_items: "tags", // b62 (20261030015205) hides test items from the approved total; S007 (20261112194629) returns is_seed so the owner's card drops test rows; admin-only, gates no money
  shop_review_public: "hides", // Shops H9 (20261105230819): a test review never shows publicly or counts in the shop rating (seed_jobs_hidden_publicly)
  shops_leave_review: "tags", // Shops H9 (20261105230819): the review row copies its order's is_seed
  declutter_admin_remove_question: "hides", // DEC-575 (Q4-55, 20261209205500): a test listing's question or answer tells nobody when an admin removes it; gates no money
  shops_admin_remove_review: "hides", // SHO-439/SHO-467 (20261217022409): a test review tells nobody when an admin removes it; gates no money
  declutter_admin_remove_review: "hides", // DEC-575 (Q4-55, 20261209205500): a test review tells nobody when an admin removes it; gates no money
  shops_notify_item_held: "hides", // SHO-112 (Q2-01, 20261206185508): an is_seed item, an item of an is_seed shop or a test subject's item gets no "held for review" notice; fails safe, gates no money
  is_test_member: "hides", // b62 (20261030015205): test data never counts in this total
  admin_sales_tax_adjustments: "hides", // Q1918 tax ledger (20261105021744): the admin export leaves seed and TEST rows out
  admin_activity_on_application: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_declutter_item: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_declutter_offer: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_declutter_order: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_declutter_refund_request: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_declutter_swap: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_declutter_wanted: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_job: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  admin_activity_on_shop_order: "alerts", // admin bell (20261112061000): a seed row never rings the admins
  shop_specials_tell_followers: "alerts", // 20261221210909 (shop specials): a test shop's special never tells a follower; a notice only, no money
  shops_inform_near_line_sweep: "alerts", // 20261221210908: test orders and test shops never count toward or send the admins' near-the-line alert; no money moves
  shop_items_tell_followers: "alerts", // L92 follow alerts (20261112070000): a seed item or seed shop never tells a follower
  shop_paperwork_ring_admins: "alerts", // SHO-423 (20261216121500): a seed permit or shop never rings the admin bell
  shop_review_tell_reviewee: "alerts", // SHO-419 (20261216121500): a seed review never tells the one it is about
  admin_list_category_suggestions: "tags", // SHO-451 (20261203210504): returns is_seed = is_test_subject(suggester) so the owner's card drops test rows; admin-only, gates no money
  admin_booking_sources: "hides", // B66 Book me (20261030013347): a test Helpr or test poster never counts in the admin tally
  declutter_item_sold_visible: "hides", // F061 (20261109194234): a test item's sold card is never shown publicly (seed_hidden_in_discovery)
  get_helprs_near_me: "hides", // Q2008 (20261104062747): a test member is never shown in Helprs near you (seed_hidden_in_discovery)
  instant_book_block_reason: "hides", // CMP-4 (20261101065105): a test job is instant-booked only to enrolled test accounts, a real one never to them
  instant_book_real_jobs_done: "hides", // CMP-4 (20261101063725): seed jobs and test posters never count toward the 3 real jobs
  admin_queue_still_pending: "hides",
  admin_rule_helpr_fault: "tags",
  bill_helpr_card_fee_debt: "tags", // Q2245 (20261102072106): the lapsed Helpr's debt copies its series job's is_seed
  admin_section_funnel: "hides",
  admin_signup_source_report: "hides", // OPS-5 (20261031220447): seed profiles and test accounts never count in the sign-up sources
  owner_daily_summary_stats: "hides", // OPS-1 review (20261031224638): the owner's daily counts leave out seed rows and test subjects
  check_push_token_health: "alerts",
  claim_come_back_emails: "hides",
  // the quiet-member email (20261226052724, audit 12-25): a seed account is never mailed, a seed job never counts
  win_back_recipients: "hides",
  // welcome emails (20261114234041, owner 11-14): a seed account is never mailed
  claim_welcome_emails: "hides",
  // saved-gift price alerts (owner 11-21): a sign-up by a test account or for a seed profile's address is marked is_seed
  gift_price_alert_subscribe: "tags",
  admin_queue_counts: "hides", // JOB-583 (20261221203050): the admin queue numbers leave out test rows, as the lists they count do; read only, no money
  // confirm-your-email reminders (20261025190000): a seed account gets no reminder email
  claim_confirm_reminders: "hides",
  // payout setup after the hire (20261025162003): an enrolled seed Helpr with no payout account gets no reminder
  claim_payout_setup_reminders: "hides",
  gift_wish_list_save: "tags", // gift guides wish list (20261120062130): a test account's synced list is is_seed (is_test_member); gates no money
  gift_wish_lists_share: "tags", // gift guides lists share (20261121204723): a test member's or test browser's share snapshot is is_seed; gates no money
  wish_link_pages_due: "hides", // Admin "Get shop details" (20261122034304): picks waiting link requests to read, NOT is_seed, so test rows are never fetched; gates no money
  wish_link_request_add: "tags", // gift lists links to create (20261121221514): a test member's or test browser's request is is_seed; gates no money
  admin_wish_link_requests: "hides", // Admin -> Wish list links (20261121221514): is_seed requests never show in the queue
  secret_santa_create: "tags", // gift guides Secret Santa (20261120062334): a group a test member draws is is_seed; gates no money
  giveaway_reminder_sweep: "hides", // 25 Days reminders (20261119200128): a seed or test account never gets a giveaway reminder; notifications only, gates no money
  profiles_end_accepts_whose_day_changed: "alerts",
  complete_pending_accepts_on_setup: "alerts",
  create_quote_request: "tags",
  // Admin review card leaves out test sellers' listings (owner rule, 2026-10-28).
  declutter_admin_waiting_orders: "hides", // Q1-05 quiet porch (20261203201745): the admin's waiting-orders read drops a test order (is_seed or a test buyer/seller) unless the admin asks for test data; admin-only, gates no money
  declutter_admin_flagged_sales: "hides", // DEC-569 Q1-05 (20261207102543): the admin's "Sales waiting on a check" drops a test order (is_seed or a test buyer/seller) unless the admin asks for test data; admin-only, gates no money
  declutter_admin_flagged_sale_to_problem: "tags", // DEC-569 Q1-05 (20261207102543): the system problem row copies its order's is_seed; admin-only, opens a problem, records no refund
  declutter_admin_decide_problem: "tags", // DEC-238 (20261215195408): a refund request the team's return makes copies its order's is_seed; moves no money itself
  declutter_bundle_sellers: "hides", // DEC-080 (20261215200747): a seed listing hidden from the caller never earns its seller the Browse "Bundle deal" chip; gates no money
  declutter_admin_stop_sale: "tags", // DEC-572 (20261213071933): the system problem row copies its order's is_seed; admin-only, opens a problem, records no refund
  declutter_admin_shipping_trouble: "hides", // FTUD H8 (20261212024256): the admin's shipping-trouble read drops a test order (is_seed or a test buyer/seller) unless the admin asks for test data; admin-gated (has_role first), STABLE read only, gates no money
  declutter_admin_claimable_orders: "hides", // FTUD H8 (20261212024256): the admin's claimable-orders read drops a test order the same way; read only, the claim itself is declutter_admin_record_ship_claim (classified below as tags), gates no money
  declutter_admin_orders: "hides", // DEC-570 Q1-05 (20261207103238): Find an order drops a test order (is_seed or a test buyer/seller) unless the admin asks for test data; admin-only, read only, gates no money
  declutter_alert_held_listing: "alerts", // Q1-05 held listings (20261203191654): a test listing never raises the held-listing admin alert
  declutter_alert_overdue_checks: "alerts", // check-sweep follow-up (20261101042045): a test listing never raises the overdue-check admin alert
  declutter_decline_listed_for_me: "alerts", // list-for-seller (20261101034159): a test seller's decline never notifies a real Helpr
  declutter_check_sweep_claim: "hides", // LEAD-CHECK-SWEEP (20261101031241): test data is never claimed for a sweep check
  declutter_admin_open_problems: "hides",
  declutter_admin_record_ship_claim: "tags", // train 7 (20261103213005): the claim payout row copies the order's is_seed
  declutter_admin_request_return_label: "tags", // train 7 (20261103212046): the return-label row copies the order's is_seed
  declutter_ship_problem_scan: "alerts", // train 7 (20261103204805): the opened problem copies is_seed; a test order raises no admin alert
  declutter_admin_item: "tags", // DEC-573 (20261210211000): the admin's read of one reported listing returns is_seed so the dialog says "a test listing"; admin-only, gates no money
  declutter_admin_reported_questions: "tags", // B48 (20261101021934): the admin's read returns is_seed so the queue drops test questions and answers
  declutter_admin_reported_reviews: "tags", // A3-75 (20261102040000): the admin's read returns is_seed so the queue drops test reviews
  declutter_admin_reported_wanted: "tags", // posting audit #8 (20261030225143): the admin's read returns is_seed so the queue drops a test post
  declutter_block_wanted_poster: "hides", // posting audit #8: a test post reads as not found to a member
  declutter_wanted_hold_photos: "alerts", // posting audit #8: a test post's held photo files no report for admin
  report_message_party_and_copy: "hides", // posting audit #8: a member can't report a test post they can't see
  report_declutter_item_copy: "hides", // DEC-573 (20261210211000): a member can't report a test listing they can't see (the question branch's rule)
  declutter_admin_reported_items: "tags", // B77 (20261030071816): the admin's reported-listings read returns is_seed so a test listing is labelled; admin-only, it hides nothing and gates no money
  shops_admin_reported_reviews: "tags", // Q1948 (20261112094500): the admin's reported shop reviews return is_seed (review, order or either person) so the queue drops test rows; admin-only, gates no money
  shops_check_sweep_claim: "hides", // S2-001 (20261112223654): the server photo-check sweep never claims a seed item, a test account's item or a hidden shop's; service_role only, gates no money
  shops_admin_reported: "tags", // Shops H2 (20261105182210): the admin's reported shops/items read returns is_seed so the queue drops test shops and items; admin-only, gates no money
  declutter_popular_items: "hides", // the landing's Declutter preview (20261110054539): seed items are never shown, to anyone (NOT i.is_seed), and seed orders never count as sales; display only
  declutter_item_save_counts: "hides", // Vinted browse (20261107232700): a seed item counts no saves for a member while test data is hidden (NOT is_seed / seed_hidden_in_discovery); display only
  declutter_seller_on_time_handovers: "hides", // Vinted item (20261107235110): a seed seller gets no badge while test data is hidden from the caller (seed_hidden_for); display only
  declutter_seller_sold_count: "hides",
  declutter_seller_sold_items: "hides", // owner 12-10 (20261210211744): the profile's Sold grid lists the count's rows; test orders, test buyers, test items and a test seller (seed_hidden_for) never show; display only
  declutter_free_requests_for_item: "hides", // F359d asker half (20261112053500): test orders, test sellers and test askers never count toward pickup_count; display only
  declutter_seller_pickup_count: "hides", // F359d (20261112002528): test orders, test buyers and test sellers never count (is_seed / is_test_member); display only
  declutter_guest_seller_first_name: "hides", // BUY-16 (20261031062900): a seed listing or seed seller gives a guest no name
  // V-213 Q4-17 (20261204054627): a guest's item-page reads answer zero rows for a test listing (NOT i.is_seed, the
  // anon row policy restated); display only.
  declutter_guest_item_pickup_places: "hides",
  declutter_guest_item_pickup_windows: "hides",
  declutter_guest_item_questions: "hides",
  // Q4-64 FTU-0714 (20261204073355): a test listing never sends its giver the no-pickup-times notice
  // (i.is_seed IS NOT TRUE); it only ever leaves a notice out, never lets money move.
  declutter_free_no_times_seen: "hides",
  declutter_guest_seller_card: "hides", // F227/F319 (20261111205821): a seed listing or seed seller gives a guest no seller card; display only
  declutter_apply_seller_fault: "alerts",
  declutter_ask_question: "hides",
  // #36 (20261028214524): a test listing is left out of the answer for a member it is hidden from.
  declutter_bundle_applies: "hides",
  // Q2268 (20261104103528): a bundle ask over test listings is marked is_seed (its tables' cleanup rule); the items
  // themselves pass declutter_lock_buyable_item's seed rule first, so it hides nothing and gates no money.
  declutter_request_bundle: "tags",
  // Declutter trades (20261106163703): a trade over a test listing is marked is_seed (its table's cleanup rule); the
  // items pass declutter_swap_items_ok's seed rule (seed_hidden_for the buyer) first, which hides a test listing as not found.
  declutter_offer_swap: "tags",
  declutter_swap_items_ok: "hides",
  // Trades fixes (20261108195151): a trade between test accounts (declutter_swap_offers.is_seed) is never emailed;
  // the bell notice still goes (kept out of notifications only, fails safe). No money, no ID check.
  // declutter_end_swap / declutter_respond_swap no longer read is_seed: their emails go through trg_email_declutter_notice.
  declutter_swap_sweep: "hides",
  declutter_void_swaps: "hides",
  // The Free change (Q2487): the ask carries the old claim's test-listing rule (declutter_claim_free just calls it).
  declutter_request_free: "hides",
  declutter_delivery_dropoffs_seed: "tags",
  declutter_delivery_on_task_event: "tags",
  declutter_delivery_open_task: "tags",
  declutter_haul_away_job_refunded: "alerts",
  declutter_seller_fault_sweep: "alerts", // 20261102035736: a test refund's sweep defect is logged under a -seed key (as the haul-away sweep); it moves no money
  declutter_delivery_gave_up_check: "tags", // 20261102033730: labels the gave-up ledger row seed=true; the row, its severity and the member notice are the same either way
  declutter_haul_away_sweep: "alerts", // Q2423 haul-away sweep: a test row's defect is logged under a -seed key
  declutter_item_link_visible: "hides", // Q2426 share card: a test item is not shown to the public unless seeds are visible
  declutter_pickup_remind: "hides", // Q2432: a test account never reminds a real member (the seed actor rule, like declutter_notify)
  declutter_donation_job_completed: "alerts",
  declutter_items_seed_from_seller: "tags",
  declutter_lock_buyable_item: "hides",
  declutter_map_pins: "hides", // Browse map pins (20261028151144): test listings hidden from real members, as Browse's list
  declutter_browse_pins: "hides", // DEC-014 (20261213073819): declutter_map_pins for the ids Browse holds, the same seed rule
  declutter_money_rows_seed: "tags",
  declutter_notify_strict: "hides", // 20261028162048: the seed rule moved from declutter_notify into the strict writer it wraps
  declutter_order_rows_seed: "tags",
  declutter_price_drop_alert: "hides",
  declutter_price_drop_sweep: "hides",
  declutter_price_hint: "hides",
  declutter_recent_sold: "hides",
  sweep_job_post_drafts: "alerts", // 20261030223154: a test or seed member never gets the draft reminder
  declutter_move_reminder_sweep: "alerts", // 20261030221156: a test listing or seller never gets the reminder
  // Owner 11-07 (20261107174801): a seed item or a seed account on either side never gets the Buy now hold reminder.
  declutter_buy_now_last_call_sweep: "alerts",
  sweep_jobs_needs_you_reminders: "alerts", // JOB-462 (20261221203040): a test job never gets a deadline reminder
  sweep_needs_you_reminders: "alerts", // A3-85 (20261102002011): a test offer or refund request never gets a deadline reminder
  sweep_shop_talk_reminders: "alerts", // SHO-386 (20261206172129): a seed shop's chat never gets the unread reminder
  declutter_answer_reminders: "hides", // Q5-08 (20261211200100): a seed offer or bundle ask gets no "about 12 hours left" reminder; service_role cron only, moves no money and changes no deadline (fails safe)
  declutter_answer_no_show: "alerts", // 20261031004529: a test sale's answer reaches no admin; the answer itself still works
  declutter_answer_buyer_no_show: "alerts", // 20261215210440 (DEC-175): the same for the buyer's answer to the seller's "missed it again"
  declutter_helpr_answer_no_show: "alerts", // 20261031134217 (soldstates-5): a test sale's or test Helpr's answer reaches no admin; the answer itself still works
  declutter_pickup_reminder_sweep: "alerts", // fix queue 12-03 Q1-06 (20261203175523, DEC-160): a seed order or a test member's order never raises the quiet-porch staff alert
  declutter_handover_sweep: "alerts", // 20261031004529: a test sale gets no nudge and no 60-day problem; 20261117041858: no step reads a seed order, so it logs no defect about one
  helpr_task_sweep: "alerts", // 20261031014011: a test task or member never gets the still-not-delivered nudge
  helpr_task_unfilled_alert_sweep: "alerts", // DEC-197 (20261215090000): a seed task or a test member's task never raises the 12-hour no-Helpr staff alert
  helpr_task_cant_finish: "alerts", // 20261031231150 (BUY-36): a test task's or member's report reaches no admin; the report itself still works
  helpr_task_seller_return_answer: "alerts", // 20261031231150 (BUY-36): a test seller's "it didn't come back" reaches no admin; the problem still opens
  helpr_task_view: "hides", // DEC-207 (20261209170000): the Helpr's "deliveries done" count on the task card leaves out seed tasks and test customers; display only, no money
  declutter_price_nudge_sweep: "alerts", // 20261030141656: a test listing or seller never gets the nudge
  declutter_item_demand: "hides", // 20261120012729 (Declutter top 5 #3): a test listing shows no demand to a member while test data is hidden, and test accounts' offers and views are never counted; display only
  declutter_send_saver_offer: "hides", // 20261120010630 (Declutter top 5 #1): a test listing's or test seller's offer reaches only test savers; no money moves here
  declutter_auto_offer_new_saver: "hides", // 20261126002822 (auto-offer new savers): a test listing's or test seller's auto-offer reaches only test savers; no money moves here
  identity_notify_posters_before_start: "alerts", // 20261031221530 (B49 051341 rebuilt): a seed job or a test poster or Helpr never gets the ID notice
  declutter_refund_cancels_setup_jobs: "alerts",
  declutter_refund_tells_setup_booked: "alerts", // 20261209180500 (Q4-49 DEC-527): a seed refund's failed notice is logged under a '-seed' source that never pages
  declutter_refund_gave_up_check: "alerts",
  declutter_offer_tells_manager: "hides", // 20261209235900 (Q4-49 DEC-533): a test offer never tells the seller's manager
  declutter_question_tells_manager: "hides", // 20261209235900 (Q4-49 DEC-533): a question on a test listing never tells the seller's manager
  // board 141d (20261026155251): a refund request follows its order's is_seed
  declutter_refund_requests_seed: "tags",
  declutter_seller_delivery_seed: "tags",
  declutter_my_cart: "hides", // 20261101175510: buying lists hide seed items from a member seed_hidden_for hides them from
  declutter_my_offers: "hides", // 20261101175510: same filter on the offers list
  declutter_my_reply_listings: "hides",
  declutter_pick_free_request: "hides", // 20261101181129: a seed item hidden from the picked person takes the old 48-hour path
  declutter_funnel_event: "hides", // Declutter buy funnel (20261108203450): a step on a test listing or a test order (is_seed) is never recorded
  declutter_funnel_server_event: "hides", // Declutter buy funnel (20261108203450): a server step on a test order (is_seed) is never recorded
  declutter_record_item_view: "hides", // 20261105163501 (owner request 11-05): a view of a test listing (is_seed) is never recorded
  declutter_seller_moving_sale: "hides",
  // DEC-065 / DEC-311 (12-13): a test listing is hidden from guests always, from members by the discovery rule.
  declutter_item_seller_delivery_terms: "hides",
  declutter_public_moving_sale: "hides",
  declutter_set_watch: "hides",
  declutter_setup_job_fee_debt: "alerts",
  declutter_take_item: "hides",
  declutter_trade_rows_seed: "tags",
  declutter_visible_reviews: "hides",
  declutter_review_reminders: "hides", // Q4-34 DEC-496 (20261209150000): a seed order is never asked for a review; notice only
  declutter_review_notify_reviewee: "hides", // Q4-34 DEC-496 (20261208040000): a seed review or order tells nobody; notice only
  declutter_wanted_browse: "hides",
  declutter_wanted_for_answer: "hides", // 20261206172031 (Q1-26 DEC-414): a test post or a test listing hidden from the other side reads as no post
  declutter_wanted_pairs: "hides",
  declutter_wanted_point_free: "hides", // DEC-430 (20261215211502): a test listing is never told to a real poster (seed_hidden_for), as declutter_wanted_reply
  declutter_wanted_reply: "hides",
  declutter_wanted_seed_from_poster: "tags",
  // deliver_saved_search_alert: JOB-027 (20261217110300) hides a fixture through job_announceable_to (classified above).
  deliver_saved_search_item_alerts: "hides",
  detail_change_address_in_louisiana: "safety-skip",
  detect_stuck_payments: "alerts",
  direct_accept_block_reason: "hides",
  end_series_for_banned_account: "alerts",
  enforce_application_job_state: "hides",
  enforce_jobs_insert_column_lock: "locks",
  enforce_test_account_off_real_jobs: "money-gate", // Q1755 (20261030063902): an enrolled test account (test_accounts) is refused on a job whose is_seed is false
  enforce_poster_jobs_money_lock: "locks",
  enforce_retained_ban: "safety-skip",
  enqueue_instant_job_match: "alerts",
  expire_unanswered_offers: "alerts",
  facilitated_la_sales_cents: "hides",
  find_helprs: "hides",
  flag_possible_ban_evasion_by_phone: "safety-skip",
  flag_suspicious_review: "alerts", // JOB-395 (20261217110630): a review on a seed job never raises an admin fraud flag
  get_category_price_stats: "hides",
  get_fill_rate_stats: "hides",
  get_helper_analytics: "hides",
  get_open_jobs_for_map: "hides",
  get_parish_activity: "hides",
  get_fair_price_hint: "hides", // 20261120205106 (owner 11-20 ease batch): seed jobs, test and seed accounts never set a real range
  get_public_open_jobs: "hides",
  // JFI-26: "this job is for licensed pros" is never said about a test job.
  get_open_job_license_need: "hides",
  get_public_profile_reviews: "hides",
  get_public_profile_stats: "hides",
  helpr_job_after_photos: "hides", // 20261105172514 (share-profile H4): a seed or test job's photos never reach a public page
  profile_page_hidden: "hides", // 20261105172514 (share-profile H4): a seed or test member has no public page, public_profile_by_handle's gate
  handle_for_user: "hides", // 20261105171316 (share-profile H5): a test member has no public /u page, the same rule as public_profile_by_handle
  get_ranked_open_jobs: "hides",
  // Q2480 (20261030031223): the reply bucket skips test jobs and hides test posters by seed_hidden_from_caller
  get_reply_speed: "hides",
  get_safe_profiles: "hides",
  get_user_last_active: "hides",
  guard_profile_phone: "safety-skip",
  // The ID/payout step at accept: an enrolled, fixture-shaped account only (20261020043346).
  helper_accept_missing: "money-gate",
  // The payout-setup gate on awarding a job (Q2244, 20261025161836).
  helper_award_block_reason: "money-gate",
  helpr_task_create: "tags",
  helpr_task_rows_seed: "tags",
  helpr_task_reviews_seed: "tags", // DEC-207 (20261210130000): a review on a seed delivery task is seed at birth
  // Delivery tasks pay only between parties of one Stripe mode.
  helpr_task_same_stripe_mode: "money-gate",
  helpr_vehicles_seed: "tags",
  // The ID check is skipped for an enrolled test account.
  identity_check_exempt: "money-gate",
  is_seed_email: "alerts",
  job_announceable_to: "hides",
  job_not_open_yet: "hides", // 20261221205005 (FTU-1757): a seed job is never described as "not open yet" while seed jobs are hidden
  job_posted_by_seed: "safety-skip",
  jobs_address_in_louisiana: "safety-skip",
  jobs_crew_offer_takes_a_spot: "alerts",
  jobs_seed_from_poster: "tags",
  list_open_quote_requests: "hides",
  // OPS-DEL (20261031205315): a deleted test account is never counted in the daily summary.
  log_account_deletion: "hides",
  log_deleted_job: "tags",
  notification_crosses_seed_boundary: "hides",
  notify_admins_new_member: "hides",
  notify_admins_support_ticket: "hides",
  notify_owner_support_text: "hides",
  owner_report_is_test: "hides", // ADM-05 (20261228093309): a report about a test listing, shop, message, job or account texts nobody; read only
  notify_owner_report_text: "hides", // ADM-05 (20261228093309): a test account's report, or one about a test account or job, texts nobody
  admin_declutter_money: "hides", // ADM-09 (20261228101748): the admin money screens' list of paid Declutter sales and bumps leaves test ones out; read only
  admin_audit_entries: "hides", // ADM-04 (20261228095709): the audit log leaves rows about test jobs out before it pages; read only, no money
  owner_waiting_counts: "hides", // ADM-06 (20261228093310): counts as a real admin, never a test one; read only, no money
  sms_claim_owner_support: "hides",
  send_new_member_daily_summary: "hides",
  notify_helpers_on_job_post: "hides",
  quote_request_announceable_to: "hides", // JOBS-17 (20261226064903): a test request is announced to nobody, a test account hears of none
  notify_helpr_of_booking_clash: "alerts",
  notify_ops_dispute_filed: "alerts",
  notify_ops_dispute_answer_safety: "alerts", // JWO-23 (20261228154153): a danger in an answer on a test job texts nobody
  words_say_danger: "alerts", // Q2919 (20261229040948): a danger in a member's words on a test job or order texts nobody
  helper_abort_job: "alerts", // Q2919 (20261229040948): the same, in the reason for leaving a job; the leaving itself never reads it
  notify_reporter_report_outcome: "alerts", // A3-113 (20261102015348): a test reporter (is_seed / test subject) is never sent the outcome notice
  sweep_declutter_free_asks: "alerts", // A3-57 (20261102011547): a test (is_seed) item's free asks close without a notice
  notify_saved_searches_on_new_job: "hides",
  ops_alert_condition: "alerts",
  payout_held_check: "alerts",
  payout_payee_wait_seen: "alerts",
  prevent_job_field_escalation: "locks",
  prevent_self_escalation: "locks",
  purge_old_seed_data: "cleanup",
  quote_job_funded_hires_quoter: "alerts",
  refuse_short_notice_job: "safety-skip",
  refuse_short_notice_job_move: "safety-skip", // JOB-053 (20261203212205): a job posted by an is_seed test account is not judged on a move, as on insert
  rentals_public_listing_visible: "hides",
  report_continue_day_missed: "alerts", // owner #4 (20261108214605): a seed job or seed/test party never alerts the admins
  report_stale_dispute_settlement_claim: "alerts",
  request_job_visit: "hides", // job visits (20261209235000): a seed job takes no visit from a member seed_hidden_for hides it from (the apply gate's C6 rule)
  // Closes a TEST-mode dispute without Stripe: test accounts only.
  // Takes back the admin join notice when an account is marked a test account (owner 2026-10-27).
  retract_new_member_notice_for_test_account: "hides",
  rpc_close_test_mode_dispute: "money-gate",
  saved_search_new_counts: "hides",
  declutter_dropped_into_budget: "hides", // 20261031224850: a seed listing's price drop counts only where seed listings show (seed_hidden_in_discovery), like saved_search_new_counts
  // LEAD-PROFILE-LINK (20261101041833): no page for a test member; every list on the page drops is_seed rows.
  public_profile_by_handle: "hides",
  search_profiles_by_name: "hides",
  helprs_applied_count: "hides", // 20261228114924: test members and test jobs never count in "people applied near you"; one number, gates no money
  profiles_member_update_columns: "locks", // SEQ security train (2026-12-28): the list of columns a member's own update may name; is_seed is on it because the app sends the whole row back, and its value stays pinned (20261025161836)
  queue_analytics_erasure: "hides", // 20261228064000: a test profile never reached PostHog, so its deletion queues nothing to erase; gates no money
  seed_hidden_for: "hides",
  seed_hidden_from_caller: "hides",
  seed_hidden_in_discovery: "hides",
  seed_review_hidden: "hides",
  shipments_from_order: "tags",
  shipments_guard_update: "locks",
  shop_badges: "hides", // SHO-424 (20261222070301): a test order never counts toward the five buyers of the Verified shop badge; a badge only, no money
  shop_give_strike: "tags",
  shop_money_rows_seed: "tags",
  shop_order_captured: "tags",
  shop_orders_seed_from_parties: "tags",
  shop_order_service_address_seed: "tags", // 20261106164313 (Shops H8): an at-home address row is seed data with its order
  shop_item_variants_seed_from_item: "tags", // 20261106165310 (Shops variants): a combination is seed data with its item
  shop_set_order_delivery: "tags", // 20261106180902 (Shops delivery): the drop-off address is seed data with its order
  // 20261106194913 (Shops Helpr delivery): the drop-off address, the Helpr task and the handover problem copy their
  // order's is_seed; no money moves on it.
  shop_set_order_helpr_delivery: "tags",
  shop_delivery_open_task: "tags",
  shop_delivery_on_task_event: "tags",
  shop_helpr_answer_no_show: "alerts", // 20261106211136 (Shops Helpr delivery): a test order's answer reaches no admin; the problem row copies the order's is_seed
  shops_order_custom_quote: "tags", // 20261106205852 (Shops custom orders): the line is seed data with its order
  shop_custom_requests_seed_from_parties: "tags", // 20261106202917 (Shops custom orders): a request with a test account or test shop is seed data
  shop_permit_expiry_reminders: "hides", // SHO-426 (20261221210903): a test shop's permit gets no expiry reminder (NOT p.is_seed); a notice only, no money
  shop_refund_sweep: "alerts",
  shop_permit_sent_tell_admins: "alerts", // SHO-449 (20261208005306): a test shop's permit never tells the admins (NEW.is_seed / shops.is_seed); a notice only, no money
  shop_sos_number_sent_tell_admins: "alerts", // SHO-449 (20261208005306): a test shop's Secretary of State number never tells the admins (NEW.is_seed); a notice only, no money
  shop_handover_sweep: "alerts", // 20261105182903 (Shops H5): a test order gets no held-money nudge and no 60-day admin alert; no money moves in that loop
  shop_rows_seed_from_owner: "tags",
  shop_state_ok: "hides",
  admin_activity_on_shop_item_held: "alerts", // SHO-443 (20261203155011): a test item or a test shop's item never rings the admin bell; no money moves
  shop_state_ok_for: "hides", // SHO-002 (20261203154420): shop_state_ok for the chat RPCs; a test shop stays hidden unless seed_hidden_for(viewer) is false (an enrolled test account); gates no money
  shops_admin_queue: "tags",
  shops_admin_paperwork: "tags", // 20261110195956 (Q1952): each permit / registration row says is_seed; the admin card drops them
  shops_admin_directory: "hides", // SHO-444 (fix queue 12-03 Q2-05, 20261207121604): the admin shop/order directory leaves out test shops, orders and members, and each row still says is_seed; admin-only, read-only, gates no money
  shops_submit_permit: "tags", // 20261110195956 (Q1952): the permit copies its shop's is_seed
  shops_request_order: "tags",
  shops_request_digital_order: "tags", // 20261108185110 (Shops digital downloads): the order line copies its order's is_seed
  shops_report_not_received: "alerts", // 20261112194629 (Shops audit S048): a test order's pickup problem reaches no admin; no money moves
  shops_report_digital_problem: "alerts", // 20261108185110 (Shops digital downloads): a test order's problem report reaches no admin; no money moves
  shop_item_files_guard: "tags", // 20261108182917 (Shops digital downloads): a file row is seed data with its item
  shops_request_preorder: "tags",
  shops_save_my_shop: "tags",
  sms_claim_confirmation: "hides",
  sms_claim_due: "hides",
  sweep_daily_job_digest: "hides",
  sweep_disputes_closed_without_payment: "alerts", // 20261117041858: a seed job's dispute is never reported (no error_logs row)
  sweep_idv_review_waiting: "alerts",
  sweep_job_match_queue: "alerts",
  sweep_saved_search_alert_queue: "alerts",
  sweep_unanswered_applications: "alerts", // 20261030150630: a seed job never sends the poster nudge
  tag_automated_analytics_event: "tags",
  user_error_screen_is_real: "alerts",
  user_report_is_real: "alerts",
};

/** Every edge-function file that reads is_seed. EXACT both ways. */
// @two-way src/test/isSeedCarveOutsNeedEnrolment.test.ts:toEqual(Object.keys(EDGE_READERS).sort())
const EDGE_READERS: Record<string, Kind> = {
  // A purchase is settled as a test purchase only for an enrolled test account.
  "_shared/appleAppStore.ts": "money-gate",
  "_shared/payDelayNotice.ts": "alerts",
  "_shared/seedBoundary.ts": "hides",
  // Stripe TEST mode: enrolled AND is_seed (classifyParties).
  "_shared/stripeMode.ts": "money-gate",
  // Q1909: a seed row's test-mode id is not reported by money-reconciliation (read only, moves nothing).
  "_shared/stripeTestIdScan.ts": "alerts",
  // Q1918 tax ledger: is_seed is copied onto the adjustment row and routes the not-recorded alert to the seed digest; it gates no money.
  "_shared/salesTaxAdjustment.ts": "alerts",
  // SHO-518: Shops money against Stripe for money-reconciliation (read only, moves nothing).
  "_shared/shopReconcile.ts": "alerts",
  // BDQ-07: the same for Declutter.
  "_shared/declutterReconcile.ts": "alerts",
  "_shared/testRecipient.ts": "hides",
  "arrival-confirm-reminder/index.ts": "hides",
  "auto-release-payment/index.ts": "alerts",
  "auto-resolve-disputes/index.ts": "alerts",
  // Q2399 card hold: is_seed only tags the Slack page (seed: job.is_seed), which pages for seed jobs too.
  "_shared/cardHold.ts": "alerts",
  // BDQ-10: a test job is never looked up for the map (.eq("is_seed", false)); no money, no gate.
  "backfill-job-geocode/index.ts": "hides",
  "card-hold-sweep/index.ts": "alerts",
  "cash-out-credits/index.ts": "alerts", // Q2406 (b157): the cash-out reads the Helpr's is_seed only to route a live-gate defect alert to the seed digest; the hold itself never reads it
  "create-payment/index.ts": "alerts",
  // DEC-284 (fix queue 12-03): payeeSeed reads the payee's profiles.is_seed only for the seed flag on postSlackOpsAlert, so a
  // test payee's payout give-up / daily wait line goes to the digest, never the owner's channel; no payout or check reads it
  "declutter-money/index.ts": "alerts",
  "engagement-automations/index.ts": "hides",
  // welcome emails (owner 11-14): seed items are never shown in the email (and seed jobs are left out by p_include_seed false)
  "welcome-emails/index.ts": "hides",
  // saved-gift price alerts (owner 11-21): is_seed subscriptions are never mailed (.eq("is_seed", false)) outside test mode
  "gift-price-alerts/index.ts": "hides",
  "money-reconciliation/index.ts": "alerts",
  "payment-confirm-reminder/index.ts": "hides",
  "process-scheduled-payouts/index.ts": "alerts",
  "release-payout/index.ts": "alerts",
  // Q2734 (B121): the review nag skips fixture jobs (.eq("is_seed", false)), like arrival-confirm-reminder.
  "review-nag-cron/index.ts": "hides",
  "send-push-notification/index.ts": "hides",
  // S2 ship-rates: a quote follows its cart lines' is_seed (shipping_quotes.is_seed); test-key labels only, no gate.
  "ship-rates/index.ts": "tags",
  "stalled-completion-reminder/index.ts": "alerts",
  "stripe-connect/index.ts": "alerts",
  // SEED-ALERTS: a test job's, order's or gift donor's refund alert goes to the digest; both files only route alerts and an admin notice.
  "stripe-webhook/handlers/_giftCardRefund.ts": "alerts",
  "stripe-webhook/handlers/_giftLeftSpentOnCardFunding.ts": "alerts", // Q1983: a seed job's gift-left-spent page goes to the digest
  "stripe-webhook/handlers/_visitTaxReversal.ts": "alerts", // Q1997 (6166e4e4a8): a zero-line visit tax reversal pages ops unless the job is is_seed or its people are test subjects
  "stripe-webhook/handlers/chargeRefunded.ts": "alerts",
  "stripe-webhook/handlers/checkoutSessionCompleted.ts": "alerts",
  "stripe-webhook/handlers/paymentIntentPaymentFailed.ts": "alerts",
  "stripe-webhook/handlers/paymentIntentSucceeded.ts": "alerts",
  "stripe-webhook/handlers/settleOnboardingFee.ts": "alerts",
  "subscription-reconciliation/index.ts": "alerts",
  "void-cancelled-payments/index.ts": "alerts",
};

const sqlReaders = new Map<string, string>();
for (const [name, d] of defs) {
  const code = blankSqlComments(d.stmt);
  if (/\bis_seed\b/.test(code)) sqlReaders.set(name, code);
}

const FUNCTIONS = join(ROOT, "supabase", "functions");
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return walk(p);
    return p.endsWith(".ts") && !p.endsWith(".test.ts") ? [p] : [];
  });
}
const edgeReaders = new Map<string, string>();
for (const f of walk(FUNCTIONS)) {
  const code = blankComments(readFileSync(f, "utf8"));
  if (/\bis_seed\b/.test(code)) edgeReaders.set(relative(FUNCTIONS, f), code);
}

describe("every is_seed carve-out is classified, and a money gate needs enrolment (Q2244)", () => {
  it("finds the inventory (floor)", () => {
    expect(defs.size).toBeGreaterThan(500);
    expect(sqlReaders.size).toBeGreaterThan(100);
    expect(edgeReaders.size).toBeGreaterThan(18);
  });

  it("SQL: every function that reads is_seed is classified, exactly", () => {
    expect([...sqlReaders.keys()].sort()).toEqual(Object.keys(SQL_CARVE_OUTS).sort());
  });

  it("SQL: every money gate also reads public.test_accounts", () => {
    const bad = Object.entries(SQL_CARVE_OUTS)
      .filter(([name, k]) => k === "money-gate" && !/\bpublic\.test_accounts\b|\btest_accounts\b/.test(sqlReaders.get(name) ?? ""))
      .map(([name]) => `${name} (${defs.get(name)?.file})`);
    expect(bad).toEqual([]);
  });

  it("edge: every function file that reads is_seed is classified, exactly", () => {
    expect([...edgeReaders.keys()].sort()).toEqual(Object.keys(EDGE_READERS).sort());
  });

  it("edge: every money gate also reads test_accounts", () => {
    const bad = Object.entries(EDGE_READERS)
      .filter(([f, k]) => k === "money-gate" && !/\btest_accounts\b/.test(edgeReaders.get(f) ?? ""))
      .map(([f]) => f);
    expect(bad).toEqual([]);
  });

  it("is_seed stays out of a client's reach: prevent_self_escalation pins it on UPDATE", () => {
    expect(sqlReaders.get("prevent_self_escalation") ?? "").toMatch(/NEW\.is_seed\s*:=\s*OLD\.is_seed/);
  });

  it("the sign-up email no longer makes an account seed", () => {
    expect(defs.has("profiles_seed_from_fixture_email")).toBe(false);
  });
});
