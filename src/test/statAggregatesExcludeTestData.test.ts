/**
 * Test data never counts in any number (owner rule via lead 2026-10-29, builder 62).
 *
 * Inventory: every SECURITY DEFINER function the migrations leave in the database (effectiveDefs:
 * the newest definition after rewrites, any dollar-quote tag, comments blanked) that is not a
 * trigger and computes a count(), sum() or avg(). Each one must either reference the test-data
 * exclusion (`is_seed` or `public.is_test_member(`) or be listed below with the reason its
 * aggregate is logic rather than a number a person reads (a rate limit, fee or refund arithmetic,
 * crew spot arithmetic, a strike ladder, an ops monitor, input validation). The list is exact both
 * ways: a function that gains the exclusion, or disappears, must leave it.
 *
 * Granularity: the check is per FUNCTION, not per aggregate expression. A function that excludes
 * test data in one aggregate and not in another passes; REQUIRED_HELPER pins the functions restated
 * by 20261030015205 to the helper itself, so get_public_profile_stats (which already said is_seed
 * in its visibility gate) cannot pass on that alone.
 *
 * PGlite proof of the behaviour: src/test/pglite/testDataNeverCounts.pglite.mjs (26 checks; 25 go
 * red with the exclusion mutated away).
 *
 * @mutate supabase/migrations/20261030015205_test_data_never_counts.sql | AND NOT public.is_test_member(jv.viewer_id) | AND true
 * @mutate supabase/migrations/20261030015205_test_data_never_counts.sql |              AND NOT public.is_test_member(q.user_id)); |              );
 * @mutate src/hooks/useProfileTabData.ts | .eq("customer_id", id).eq("is_seed", false), | .eq("customer_id", id),
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

const MIGRATIONS = resolve(__dirname, "../../supabase/migrations");

const LIMIT = "logic: a rate limit or cap on the caller's own actions, not a number anyone reads";
const MONEY = "logic: fee, refund or payout arithmetic, which must count every real row it settles";
const SPOTS = "logic: crew roster / spot arithmetic on one job";
const LADDER = "logic: a strike or violation ladder for one member";
const OPS = "ops: an internal health monitor or sweep, never shown to a member";
const VALID = "logic: validates the caller's input (photo count, ownership, size)";
const PURGE = "logic: counts the rows a purge or expiry just touched";

/**
 * Not yet decided: these return a number a person may read and do not exclude test data. Exact
 * ratchet; each one is cleared by adding the exclusion (and removing it here). Tracked by the
 * OPEN item filed with this guard (b62 phase 2).
 */
const REVIEW = "REVIEW: a displayed number that still counts test data (b62 phase 2)";

// @two-way src/test/statAggregatesExcludeTestData.test.ts:Object.keys(ALLOWED).filter((n) => !inventory.has(n)
const ALLOWED: Record<string, string> = {
  new_job_push_past_day_cap: "JOB-549 (20261230001213): counts ONE member's own \"New job posted\" notices since midnight for jobs outside their parish, only to hold that member's third push of the day; it returns yes or no to the push trigger, never a number anyone reads",
  notify_ops_case_safety: "Q2919 (20261229040948): counts the safety texts ONE writer caused in the last hour, for the 3-an-hour limit; the text says nothing about a number, never a cross-member stat",
  my_card_extras: "MOQ-11 (20261230150343): the caller's own bumps, delivery raises, tips, job boosts and gift parts (seller_id, buyer_id, tipper_id or payer_id = auth.uid()); it adds up one own order's gift give-backs, never a cross-member stat",
  shop_ready_day_sweep: "SMA-19 (20261228134635): gathers ONE shop's own orders due tomorrow or today into that shop's one reminder; a test order only ever reaches a test shop, never a cross-member stat",
  // SHO-301 (20261223110909): the admin's part refund of one shop order.
  shops_admin_refund_part: "SHO-301: adds up the earlier refunds of the ONE order being refunded, so a repeat or too much is refused, never a cross-member stat",
  shops_admin_refund_part_preview: "SHO-301: adds up the earlier refunds of the ONE order the admin has open, never a cross-member stat",
  // JOB-503 (20261222200207): taking a crew member off late.
  rpc_poster_remove_crew_member: "JOB-503: the roster, spots and shares of the ONE crew job the caller posted, for that removal's fee, never a cross-member stat",
  // JOB-035 (20261222070101): the hourly saved-search alert.
  deliver_saved_search_alert: "JOB-035: counts the queued matches rolled into ONE member's own alert (p_user_id), for that alert's wording, never a cross-member stat",
  // SHO-327 (20261222070303): photos on a custom order request.
  shops_my_custom_requests: "SHO-327: counts the photos on each custom request the caller sent or their own shop received, shown on that request, never a cross-member stat",
  shops_custom_request_photo_slot: "SHO-327: counts the photos on ONE request the caller sent (r.buyer_id = auth.uid()) against its 3-photo cap, never a cross-member stat",
  // JOB-156 (20261217110400): the applicant roundup email recounts the pending applicants on ONE poster's own open jobs.
  send_application_roundups: "JOB-156: recounts the pending applications on one poster's own open jobs (j.customer_id = r.user_id), the same applicants that poster sees on their job, emailed only to that poster; never a cross-member stat",
  // Rough pickup spots (20261211171158): a seller's own remembered map points, capped at 200 per seller.
  declutter_bundle_coverage: "DEC-080: counts the caller's own live listings (seller_id = auth.uid()) and how many the bundle discount can lower, never a cross-member stat",
  declutter_mark_rough_pickup_point: "counts the caller's own remembered rough pickup points (seller_id = auth.uid()) against a 200-point cap, never a cross-member stat",
  declutter_mark_seller_set_point: "counts the caller's own remembered seller-set points (seller_id = auth.uid()) against a 200-point cap, never a cross-member stat",
  // DEC-522 (20261203154627): the seller's "Waiting for your approval" rows count each listing's own photos.
  // DEC-518 review (20261203171627): put back an ended listing counts that one listing's own photos (1-12 or none).
  // DEC-361 (20261211004000): one saved address near this listing, or it says so.
  declutter_set_listing_price: "counts the different pickup addresses on the caller's own other listings at this listing's spot (seller_id = auth.uid()) to know which one to copy, never a cross-member stat",
  declutter_relist_listing: "counts the photos on the caller's own listing (seller_id = auth.uid()) to pick live or draft, never a cross-member stat",
  declutter_my_ended_put_back: "counts the photos on each of the caller's own ended listings (seller_id = auth.uid()), never a cross-member stat",
  declutter_listed_for_me: "counts the photos on the caller's own waiting listings (seller_id = auth.uid()): a photo count per item, never a cross-member stat",
  // Declutter top 5 #2 (20261120012050): the Selling home counts ONLY the caller's own sales, views and saves on their own
  // listings (seller_id = auth.uid()); a test seller sees their own test numbers, never anyone else's, and no one else sees them.
  declutter_selling_home: "counts only the caller's own selling (seller_id = auth.uid()): a seller's own week, never a cross-member stat",
  // FTUD-16 (20261212030000): the sale sheet's "This lowers 3 of your 5 listings", over the caller's own live listings.
  declutter_shop_sale_preview: "counts only the caller's own live listings (seller_id = auth.uid()) a sale would lower, never a cross-member stat",
  shop_cottage_would_reach: "Shops S033 follow-up (20261112*): sums ONE shop's own home-food sales toward its legal yearly limit (La. R.S. 40:4.9); a test shop's orders are its own, never another member's, and nothing is shown to anyone else",
  // 25 Days sponsor admin (20261109162829): counts the visits to each invite link for the owner's admin page. Visits carry
  // no account, and sponsor_log_visit never records a signed-in test account's visit (is_test_member), so no test row is in it.
  sponsor_admin_overview: "counts visits per invite link on the admin page; a visit holds no account, and sponsor_log_visit never records a test account's visit, so the count holds no test data",
  // Holiday audit C (20261121011706): counts how many of the caller's given reveal tokens match ONE Secret Santa group.
  secret_santa_cancel: "logic: counts the tokens the caller holds that match ONE draw's links, to require every one before the group is deleted; not a stat",
  shops_remove_item_photo: "logic: counts ONE live item's own photos so it keeps at least 3 (photos_required, S009 20261112204756); not a stat",
  shop_digital_file_remove: "logic: counts ONE item's own checked files so a live download keeps its last file (20261108182917); not a stat",
  // Preorders (20261108184654): the units one preorder item holds (its cap and its goal); a cap on one item, not a stat.
  shop_preorder_units: "logic: the units ordered of ONE preorder item, read for its own cap and goal; every order of that item counts, as every order takes a place",
  shop_mark_order_held: "logic: sums ONE order's own line quantities against its preorder item's cap; a cap check, not a stat",
  // 20261105172514 (share-profile H4): counts which of ONE job's own people allow photo sharing (all must); a consent check, not a stat.
  job_photos_withheld: "logic: a consent check on one job: counts that job's own poster and Helprs who allow photo sharing, never a total shown to anyone",
  // Q2247 (20261102230059): the caller's own future holds on one series, capped at 1 while their setup is unfinished; a cap, not a stat.
  claim_series_dates: LIMIT,
  // Q1805 (20261102082018): the caller's own phone-save attempts in the last day/hour, the rate limit itself.
  save_my_phone: LIMIT,
  // 20261101194608 (owner 11-01): a seller's own active meet spots, capped at 10, not a stat.
  declutter_save_my_meetup_spot: LIMIT,
  accept_group_application: SPOTS,
  admin_reverse_violation: LADDER,
  apply_cancellation_violation_consequence: LADDER,
  apply_job_denial_consequence: LADDER,
  apply_low_rating_flag: LADDER,
  apply_to_job: LIMIT,
  // LEAD-LIST-FOR-SELLER: counts one listing's own photos for the Helpr writing it (a draft's photo count), not a stat.
  declutter_helpr_job_listings: "counts one listing's own photos for the Helpr writing it, not a stat over members",
  // 20261101230519 (A3-18/A3-50): count(*) - 1 over ONE order's own cart lines, for "<item> and N more" in that
  // order's own book-by reminder; a service_role cron sweep, not a number over members.
  declutter_book_by_reminder_sweep: "counts one order's own cart lines for the words of that order's own reminder, not a stat over members",
  // Q4-53 DEC-091 (20261209210000): the expiry notice names one bundle ask's first item and counts its others ("and 2 more").
  declutter_bundle_sweep: "counts one bundle ask's own items for the words of that ask's own expiry notice, not a stat over members",
  // 20261102002217 (A3-81): count(*) over ONE order's own cart lines (item_count on the caller's own refund step);
  // every row is an order where the caller is the buyer or the seller (lh-authz-rls, lead verdict b124).
  // A3-112 follow-up (20261102033426): sums the refunds on the CALLER's own orders (buyer_id = auth.uid()) for Money >
  // Spent and Receipts; a member's own money, not a stat over members.
  declutter_my_refunded_cents: MONEY,
  // Q1-07 (20261203193644): the caller's own delivery strikes (user_id = auth.uid()), the same rows the strike step counts.
  helpr_my_delivery_strikes: "counts only the caller's own delivery strikes (user_id = auth.uid()) to show their own strike count, never a cross-member stat",
  declutter_my_refund_todos: "counts one order's own cart lines for the caller's own refund step, not a stat over members",
  rpc_set_instant_book_floor: LIMIT, // CMP-4: at most 3 floors per Helpr
  block_user_and_settle: SPOTS,
  can_send_message_to_in_job: LIMIT,
  check_db_saturation: OPS,
  check_dispute_velocity: LIMIT,
  check_error_log_throttle: OPS,
  check_ops_alert_pending: OPS,
  check_ops_digest_delivery: OPS,
  check_seed_boundary_failures: OPS,
  check_user_reports_reach_ledger: OPS,
  crew_closed_spot_count: SPOTS,
  crew_finish_after_hold: SPOTS,
  crew_spots_open: SPOTS,
  cron_dispatch_health: OPS,
  cron_silent_still_failing: OPS,
  declutter_active_strike_count: LADDER,
  declutter_bundle_preview: MONEY,
  declutter_bundle_targets: MONEY,
  declutter_cancel_haul_away: VALID,
  declutter_checkout_free: MONEY,
  declutter_consume_fee_debt: MONEY,
  declutter_create_move_drafts: LIMIT,
  declutter_create_wanted: LIMIT,
  // DC-8 (20261030061927): the last photo of a listing on sale stays (counts the item's own photos).
  declutter_remove_item_photo: VALID,
  // DEC-330 (20261213071322): counts the item's own photos to check the new order names each once.
  declutter_set_photo_order: VALID,
  declutter_delivery_slot_used: LIMIT,
  declutter_donation_own_items: VALID,
  declutter_donation_partner_miles: VALID,
  declutter_hand_refund_failed: MONEY,
  declutter_link_haul_away: VALID,
  declutter_make_offer: LIMIT,
  declutter_mark_order_paid: MONEY,
  declutter_notice_names_item: "logic: names the first item of one order in its notice (\"and N more\")",
  declutter_order_refunds_recorded_cents: MONEY,
  // SHO-307 (20261221210907): one order's gift share its refunds already gave back; refund arithmetic.
  shop_order_gift_refunded_cents: MONEY,
  // SHO-120 (20261221210902): the shop owner's own orders still open on one item (seller_id = auth.uid()).
  shops_item_open_orders: "counts only the calling shop's own open orders for one item, for the words of its own take-down step, not a stat over members",
  // SHO-488 (20261221210904): the item named in one order's own notice.
  shop_order_item_words: "logic: names the first item of one order in its notice (\"and N more\")",
  // SHO-405 (20261221210906): the caller's own shop chats waiting on them, for their own Messages badge.
  shop_talks_unread_count: "counts only the caller's own unread shop chats for their own badge, never a cross-member stat",
  // SHO-263 (20261222200302): sums what ONE order's own payout took back per debt, to put that debt back; payout arithmetic.
  shops_report_problem_after_handover: MONEY,
  shop_order_refunds_recorded_cents: MONEY, // Helpr delivery (20261106194913): one order's own recorded refunds
  // Q2106 S3b (20261105030604): one order's gift paid less what was already restored to the gift balance; refund arithmetic.
  declutter_order_gift_net_cents: MONEY,
  declutter_reopen_wanted: "logic: counts the caller's own open wanted posts for the limit of 10, the same whether or not they are a test account",
  declutter_publish_item: VALID,
  declutter_record_hand_refund: MONEY,
  // Q2338 (20261102032514): counts the strikes it just moved back onto a re-verified identity; stripe-idv-webhook
  // discards the number, and an is_seed filter would change whose strikes come back, not any displayed total.
  declutter_restore_retained_strikes: LADDER,
  declutter_restore_retained_strikes_by_keys: LADDER, // DEC-502 (20261215213036): counts the strikes it just carried back to one member
  declutter_deadline_sweep: "DEC-081 (20261215194349): counts one buyer's other missed lines of the same checkout to word that buyer's one strike, not a stat over members",
  declutter_go_away: "DEC-157 (20261215205013): counts the caller's own paid sales still to hand over (seller_id = auth.uid()) to refuse away mode, never a cross-member stat",
  declutter_seller_delivery_check: MONEY,
  declutter_seller_hidden_sweep: OPS,
  declutter_send_handover_message: LIMIT,
  declutter_send_order_message: LIMIT,
  declutter_set_pickup_windows: VALID,
  declutter_start_checkout: MONEY,
  declutter_wanted_record_match: LIMIT,
  deliver_job_match: LIMIT,
  deliver_parish_match_alert: LIMIT,
  deliver_quote_request_alert: LIMIT,
  detect_suspicious_user_patterns: REVIEW,
  end_recurring_series: "logic: visits still booked on the one series being ended",
  expire_pending_direct_offers: PURGE,
  export_my_data: "logic: the review-visibility rule inside the caller's own data export",
  get_helper_earnings_export: REVIEW,
  get_other_earnings_export: "logic: counts the items on one of the member's own orders, to name it on their own statement",
  get_my_quote_requests: REVIEW,
  get_my_reply_latency: REVIEW,
  get_my_saved_helpers: REVIEW,
  get_parish_for_city: VALID,
  get_payout_batches: REVIEW,
  helper_cancel_booking: SPOTS,
  helpr_route_suggestions: LIMIT,
  helpr_task_accept: LIMIT,
  helpr_task_give_job_strike: LADDER,
  helpr_task_send_message: LIMIT, // BUY-36 delivery chat (20261031231948): 30 of the sender's own messages an hour
  // B-delivery (20261030044539): open-task counts by area for a Helpr; helpr_task_same_stripe_mode keeps a seeded test
  // account's tasks and a real member's apart, so a real Helpr never counts test data.
  helpr_tasks_open_count: "excludes test data: helpr_task_same_stripe_mode (seeded test accounts and real members never see one another's tasks)",
  log_cron_defect: OPS,
  marketing_published_today: REVIEW,
  message_violation_ladder: LADDER,
  notification_admin_full_names: VALID,
  offer_series_dates: LIMIT,
  open_dispute_as: LIMIT,
  ops_alert_record_user_error_screen: OPS,
  ops_alert_record_user_report: OPS,
  ops_alert_verify: OPS,
  poster_cancel_job: MONEY,
  poster_crew_block_fee_cents: MONEY,
  prune_cron_http_requests: PURGE,
  purge_user_data: PURGE,
  rate_limit_hit: LIMIT,
  rentals_add_rent_payment: MONEY,
  rentals_add_unit: LIMIT,
  rentals_create_property: LIMIT,
  rentals_file_request: LIMIT,
  rentals_invite_tenant: LIMIT,
  rentals_adults_here: VALID, // HOM-10 (20261230171104): tenants of one home against the adults its lease names
  rentals_lease_save: VALID,
  rentals_lease_sign: VALID, // HOM-10 (20261230171104): signatures on one lease against the adults it names
  rentals_remove_listing_photo: VALID,
  rentals_report_emergency: LIMIT, // HOM-03 (20261228140254): the tenant's own requests in a day
  sweep_home_talk_reminders: LIMIT, // HOM-22 (20261228141836): one member's own reminders about one chat today
  rentals_rent_ledger_of: MONEY,
  rentals_rent_sweep: MONEY,
  rentals_send_talk_message: LIMIT,
  rentals_set_listing_status: VALID,
  rentals_set_saved_home: LIMIT,
  report_helper_no_show: LADDER,
  respond_job_detail_change: "logic: pending changes on the one job being answered",
  restore_gift_card_for_job: MONEY,
  revoke_gift_card_for_refund: MONEY,
  rpc_add_dispute_evidence: VALID,
  rpc_check_application_rate: LIMIT,
  rpc_decide_crew_dispute: MONEY,
  rpc_group_member_mark_done: SPOTS,
  rpc_open_dispute: LIMIT,
  rpc_poster_report_member_no_show: "logic: the no-show ladder for one member and the crew roster on one job",
  rpc_open_refund_request: LIMIT,
  run_missed_cron_catch_up: OPS,
  send_ops_daily_digest: OPS,
  settle_job_detail_change: "logic: pending changes on the one job being settled",
  shop_active_strike_count: LADDER,
  shop_cottage_sales_cents: "logic: Louisiana cottage-food yearly sales cap for one shop",
  // Shops H9 (20261105230819): counts only reviews shop_review_public lets through, and that rule drops a test review
  // while test data is hidden (r.is_seed AND seed_jobs_hidden_publicly()), so the exclusion is one call down.
  shop_review_rating: "excluded in shop_review_public (is_seed AND seed_jobs_hidden_publicly())",
  shop_day_count: LIMIT,
  // 20261101200929 (owner 11-01): counts one member's own reminder sends in one Declutter chat today (2 a day), not a stat.
  sweep_declutter_talk_reminders: LIMIT,
  // 20261101183017 (owner 11-01): counts one member's own reminder sends in one conversation today (the 2-a-day cap), not a stat.
  sweep_unread_message_reminders: LIMIT,
  shop_record_hand_refund: MONEY,
  shops_accept_order: MONEY,
  shops_create_item: LIMIT,
  shops_set_item_variants: LIMIT, // 20261106165310: counts one item's own option choices (at most 10 a list)
  shops_send_custom_request: LIMIT, // 20261106202917: 3 open custom requests per shop and 10 a day per buyer
  shops_get_shop: REVIEW,
  shops_order_terms: LIMIT,
  shops_publish_item: VALID,
  shops_send_talk_message: LIMIT,
  shop_talk_about: "the caller's own order or request: its item titles and count (SHO-390)",
  shops_my_talks_summary: "the caller's own chats and unread count, as shops_my_talks lists them (SHO-400)",
  sms_dispatch_due: OPS,
  owner_alert_text: "ops: counts the owner's own texts in the last hour (its cap); a test report or dispute is stopped before it (owner_report_is_test, is_test_subject)",
  owner_texts_flush: "ops: counts the owner's own texts that waited for 8 AM; a test report or message never gets that far",
  admin_notification_log: "admin only: its total counts the rows it lists, and it leaves every test account's rows out first (is_test_subject over the distinct people, 20261228095709)",
  sms_inbound_keyword: LIMIT,
  sms_phone_prompt_due: "logic: asks for a phone only after the caller's own first job",
  start_underfilled_crews: SPOTS,
  submit_job_quote: LIMIT,
  suggest_category: LIMIT,
  declutter_on_my_way: "logic: the \"and N more\" count of one order's own lines in one notice",
  sweep_cron_startup_failures: OPS,
  sweep_dead_crons: OPS,
  sweep_server_restart: OPS, // BDQ-01 (20261228121439): when the database last ran a job, and how many restarts today
  sweep_no_show_alerts: SPOTS,
  sweep_quote_alerts: OPS,
  sweep_silent_cron_failures: OPS,
  sweep_unfilled_series_visit_reminders: PURGE,
  take_helpr_fault_fee: MONEY,
  // 20261102080407: sums what ONE payout (payout_ref job_payout_<job>) already withheld for ONE Helpr, to give back
  // anything over the payout; money arithmetic on one ledger, not a stat.
  clamp_helpr_fault_fee: MONEY,
  // Manager mode (20261101181005): counts ONE seller-and-manager pair's own waiting submissions for the words of the
  // seller's "Waiting for your OK" notice ("2 items"), not a stat over members.
  declutter_manage: "counts one seller-and-manager pair's own waiting submissions for the words of that seller's notice, not a stat over members",
  // Manager mode (20261101230509): counts ONE order's own paid cart lines to price a flat per-item manager share;
  // money arithmetic on one order, not a stat.
  declutter_manager_share_cents: MONEY,
  // Q2297 (20261102061755): counts whether ONE job's pending schedule change was the other person's, for the words
  // of the notice ("your earlier request"), not a stat over members.
  request_job_schedule_change: "counts one job's own pending schedule-change request by the other side, for the words of that job's notice, not a stat over members",
  // DEC-569 (fix queue 12-03 Q1-05, 20261207102543): admin "Looks fine" counts ONE seller's other flagged sales still
  // waiting, to decide whether the check's payout hold on that seller may lift; a gate on one payout hold, not a stat.
  // DEC-586 (20261212190030): the admin pending queue counts ONE seller's own approved listings (a "first listing?"
  // badge on that seller's card); the queue itself leaves test sellers out unless the admin asks (is_test_subject).
  declutter_admin_pending_items: "counts one seller's own approved listings (a.seller_id = i.seller_id) for that card's badge, not a stat over members; the queue hides test sellers by is_test_subject unless p_include_test",
  declutter_admin_flagged_sale_looks_fine: "counts one seller's own other flagged sales still waiting (i.seller_id = the item's seller) to decide whether that seller's check hold lifts; payout-hold logic for one member, never a number anyone reads",
  // DEC-554 (20261211230500): caps ONE job's waiting drafts (100) and ONE Helpr's listings in the last hour (30);
  // a rate limit on the caller's own rows, not a stat. Leaving test rows out would only let a test account past the cap.
  declutter_helpr_create_listing: "rate limits one job's waiting drafts and the calling Helpr's own listings in the last hour; a cap on the caller's own rows, never a number anyone reads",
  // DEC-557 (20261211230500): for each of the caller's OWN manager-share orders, how many items that one order held and
  // its first title, for the words of that share line; one order's own lines, not a stat over members.
  declutter_manager_share_sales: "counts the cart lines of each of the caller's own manager-share orders for the words of that share line (\"3 items: Brass lamp\"), one order at a time, not a stat over members",
  // FTUD-280/281 (20261212001030): counts ONE order's reviews (are both sides in?) to decide whether a reply may show;
  // a gate on one order, not a stat.
  declutter_reply_to_review: "counts one order's own reviews (both sides in, or not) to decide whether a reply may be posted; a gate on one order, never a number anyone reads",
};

/** Restated by 20261030015205: must call the helper itself (is_seed alone is not enough). */
const REQUIRED_HELPER = [
  "get_helper_completed_counts", "get_helper_on_time_percents", "get_helper_repeat_hire_percents",
  "get_user_repeat_hire_percent", "get_helper_tiers", "get_job_view_counts", "get_neighbor_hire_count",
  "get_applicant_category_counts", "get_job_match_reach", "admin_sms_status", "admin_list_category_suggestions",
  "rentals_admin_listings", "get_public_profile_stats",
];
/** Restated by the b62 migration (20261030015205): a table-specific test marker instead of the helper. */
const REQUIRED_SEED = { admin_list_signup_leads: /is_seed_email\s*\(/i, shops_admin_pending_items: /\bis_seed\s+IS\s+NOT\s+TRUE/i };

const AGG = /\b(count|sum|avg)\s*\(/i;
const EXCLUDES = /\bis_seed\b|is_seed_email\s*\(|\bis_test_member\s*\(/i;

const defs = effectiveDefs(MIGRATIONS);
const inventory = new Map<string, string>();
for (const [name, d] of defs) {
  const code = blankSqlComments(d.stmt);
  if (!/security\s+definer/i.test(code) || /returns\s+trigger/i.test(code) || !AGG.test(code)) continue;
  inventory.set(name, code);
}

describe("every aggregate in a definer function excludes test data or says why not", () => {
  it("inventory is real (floor)", () => {
    expect(inventory.size).toBeGreaterThan(150);
  });

  it("each aggregating function excludes test data or carries an allowlisted reason", () => {
    const bare = [...inventory].filter(([n, code]) => !EXCLUDES.test(code) && !(n in ALLOWED)).map(([n]) => n);
    expect(bare, "add the is_seed / is_test_member exclusion, or a reason in ALLOWED").toEqual([]);
  });

  it("the allowlist is exact: no function that excludes test data, or no longer exists, stays listed", () => {
    const stale = Object.keys(ALLOWED).filter((n) => !inventory.has(n) || EXCLUDES.test(inventory.get(n)!));
    expect(stale).toEqual([]);
  });

  it("the not-yet-decided list is an exact ratchet (b62 phase 2)", () => {
    expect(Object.values(ALLOWED).filter((r) => r === REVIEW).length).toBe(8);
  });

  it("the functions restated by 20261030015205 call is_test_member", () => {
    const missing = REQUIRED_HELPER.filter((n) => !/\bis_test_member\s*\(/i.test(inventory.get(n) ?? ""));
    expect(missing).toEqual([]);
    for (const [n, re] of Object.entries(REQUIRED_SEED)) expect(re.test(inventory.get(n) ?? ""), n).toBe(true);
  });

  it("is_test_member reads both test markers (profiles.is_seed and test_accounts)", () => {
    const sql = blankSqlComments(defs.get("is_test_member")?.stmt ?? "");
    expect(sql).toMatch(/is_seed IS TRUE/);
    expect(sql).toMatch(/test_accounts/);
  });
});

describe("client-side job totals a member reads drop test jobs", () => {
  // Own-profile tiles (useProfileStats): completed-as-Helpr and posted totals. Signed-in only, so
  // the jobs.is_seed column filter is allowed (authenticated has SELECT on it; anon does not).
  it("useProfileTabData's two jobs totals filter is_seed", () => {
    const code = blankComments(readFileSync(resolve(__dirname, "../hooks/useProfileTabData.ts"), "utf8"));
    const counts = code.split("\n").filter((l) => /from\("jobs"\)/.test(l) && /count: "exact"/.test(l));
    expect(counts.length).toBe(2);
    for (const l of counts) expect(l).toContain('.eq("is_seed", false)');
  });
});
