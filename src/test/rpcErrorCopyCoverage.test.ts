// @mutate src/test/helpers/rpcErrorInventory.ts |         if (fires) fired.add(t.fn); |         if (false) fired.add(t.fn);
// @mutate src/test/helpers/rpcErrorInventory.ts |         const fires = w.op === "insert" ? t.insert : t.update && (t.columns === null \|\| t.columns.some((c) => w.columns.includes(c))); |         const fires = w.op === "insert" ? t.insert : t.update;
// @mutate src/test/helpers/rpcErrorInventory.ts |         if (/^BEFORE$/i.test(m[2]) && (insert \|\| update) && rowLevel) | if (false)
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { ADMIN_RPC_ERROR_COPY } from "@/components/admin/adminRpcErrorCopy";
import { HELPR_TASK_RPC_ERROR_COPY } from "@/lib/helprTasks/errorCopy";
import { SHOPS_RPC_ERROR_COPY } from "@/lib/shops/rpcErrorCopy";
import { HAUL_AWAY_RPC_ERROR_COPY } from "@/lib/declutter/haulAwayErrors";
import { REFUND_RPC_ERROR_COPY } from "@/lib/refundRequests/errorCopy";
import { SELLER_DELIVERY_RPC_ERROR_COPY } from "@/lib/declutter/sellerDeliveryErrors";
import { GUARANTEE_RPC_ERROR_COPY } from "@/lib/guarantee/errorCopy";
import { MEETUP_RPC_ERROR_COPY } from "@/lib/declutter/meetupErrors";
import { DONATE_RPC_ERROR_COPY } from "@/lib/declutter/donateErrors";
import { BUNDLE_RPC_ERROR_COPY } from "@/lib/declutter/bundleErrors";
import { TRADE_RPC_ERROR_COPY } from "@/lib/declutter/tradeErrors";
import { PROFILE_RPC_ERROR_COPY } from "@/lib/declutter/profileErrors";
import { PROFILE_LINK_RPC_ERROR_COPY } from "@/lib/profileLink/errorCopy";
import { HIRE_ME_RPC_ERROR_COPY } from "@/lib/hireMe";
import { HOME_TALK_RPC_ERROR_COPY } from "@/lib/rentals/talkRpcErrorCopy";
import { GIFT_WISH_RPC_ERROR_COPY } from "@/lib/giftWishListApi";
import { GIFT_WISH_OWN_RPC_ERROR_COPY } from "@/lib/giftWishListOwnApi";
import { SANTA_RPC_ERROR_COPY } from "@/lib/giftGuideFunApi";
import { PRICE_ALERT_RPC_ERROR_COPY } from "@/lib/giftPriceAlertsApi";
import { JOB_VISIT_RPC_ERROR_COPY } from "@/lib/jobVisits";
import {
  anonExecuteRevoked,
  clientRpcCalls,
  codesReachableFrom,
  bodyWrites,
  findUnmapped,
  findUnwired,
  latestFunctionDefs,
  latestBeforeWriteTriggers,
  raisedCodes,
  type Allowlist,
  type CopyTable,
} from "./helpers/rpcErrorInventory";

// The inventory scans every migration and client file; under a loaded CI shard
// it has taken 33 s against the 20 s default. Give every test here 90 s.
vi.setConfig({ testTimeout: 90_000 });

/**
 * EVERY CODE A CLIENT-CALLED RPC CAN RAISE HAS WORDS AT THE PLACE IT IS CALLED.
 *
 * The bug this was built on (docs/OPEN.md, "Done is final", 2026-09-14): once
 * `open_dispute_as` started refusing completed jobs, a Helpr's Cancel job
 * (`helper_abort_job` → `rpc_open_dispute` → `open_dispute_as`) could come back
 * `job_already_completed`. ActiveJobSection only knew `not_abortable`, so the
 * person saw "We couldn't send that — check your connection and try again"
 * about a job that had just been marked complete. Nothing was broken; nothing
 * said so. The same shape sat at a dozen other call sites: an RPC grew a
 * guard, and the screen that calls it kept its generic toast.
 *
 * THE CHECK. Inventory from the world, minus what is covered, must be empty:
 *   - every `.rpc("X")` in non-test src/ (TypeScript AST),
 *   - X's latest migration definition and every function it calls,
 *   - each snake_case code those bodies RAISE,
 * must have copy in RPC_ERROR_COPY (src/lib/lifecycleErrors.ts) — or, for an
 * RPC only admins may call, in ADMIN_RPC_ERROR_COPY
 * (src/components/admin/adminRpcErrorCopy.ts) — or an entry below saying why no
 * client can reach it; every call site must read that copy through
 * rpcErrorMessage/rpcErrorCode; and nothing in any table may name a code the
 * RPC no longer raises.
 *
 * WHICH TABLE. An RPC whose latest definition checks `has_role(..., 'admin')`
 * keeps its copy in the admin table and never the shared one, and the admin
 * table holds nothing else: the shared table rides in a chunk every signed-in
 * first screen downloads (the /posts bundle budget,
 * scripts/perf/critical-path-budget.json), the admin one only in admin chunks.
 */

const ROOT = resolve(__dirname, "../..");
const MIGRATIONS = resolve(ROOT, "supabase/migrations");

const DIGITAL_NO_HELPR = "a download never has a Helpr delivery (shops_request_digital_order writes none), so these refusals of shop_complete_handover never answer a Helpr task";
const SHOP_TASK_NOT_DECLUTTER = "raised only on the Declutter branches (declutter_delivery_refund, helpr_task_source_event's declutter_delivery dispatch); a shop_delivery task never takes them";
const DIGITAL_ADMIN = "shops_admin_pay_shop finishes as admin and locks with p_allow_problem = true, so the download refusals (buyer finish, early auto finish, member cancel) never answer it";
const ANON_REVOKED = "EXECUTE is revoked from anon, so a signed-out caller gets 42501 before the body runs; auth.uid() is never null inside it.";
const LADDER_AFTER_CANCEL =
  "raised by apply_cancellation_violation_consequence, which this RPC calls only after its own UPDATE set status = 'cancelled' on the row it holds FOR UPDATE, as the job's customer.";
const RENTALS_READ = "no message exists at this site: a failed Rentals read shows the screen's load-error state, not a code's words, and RentalsGate shows the 404 while the switch is off.";
const RENTALS_LINK = "no code's words at this site: useJobSubmit links the posted job best effort, reports any failure (useJobSubmit.linkMaintenance) and tells the landlord one fixed sentence, that the job posted but is not linked to the request (linkMaintenanceJobOrTell).";
const SILENT_PET_READ = "no message exists at this site: JobPetCareSheet's query error reports and hides the pet-care sheet, it shows no copy.";

/** Codes a client cannot reach from the place it calls the RPC. Each says why. */
const UNREACHABLE: Allowlist = {
  // DBU-09 (20261230002531): the buyer's own "I have it" gets these words from declutter_confirm_handover.
  declutter_manage: {
    not_put_out_reported: { reason: "declutter_manage runs declutter_confirm_handover as the seller, on the seller's own sale (an order's buyer is never its seller, declutter_orders_not_own), so it stops at wrong_side before this check" },
  },
  // DBU-04 review (20261228061307): "It wasn't put out" after the seller moved a pickup that was out opens the problem itself.
  declutter_report_no_show: Object.fromEntries(["invalid_reason", "note_required", "photo_not_uploaded", "too_many_photos", "problem_already_open", "problem_already_reported", "sale_final"]
    .map((code) => [code, { reason: "declutter_report_no_show calls declutter_report_problem with its own fixed reason and note and no photos, on a paid order it has locked and found no open problem on" }])),
  // JOB-582 (20261221201001): the admin rail's Jobs badge. A failed read shows no number and no words (adminRailBadges).
  admin_flagged_job_count: { admin_only: { reason: "the admin rail's Jobs badge shows a number or nothing; no code's words at that site, and the rail draws only for admins" } },
  // JOB-500 (20261221202002): a read. The visit list shows no words for it: a failed read just leaves the offer list out.
  series_offer_candidates: Object.fromEntries(["not_authenticated", "not_authorized"]
    .map((code) => [code, { reason: "SeriesDatesPanel leaves the offer list out when this read fails; no code's words at that site" }])),
  // JOB-583 (20261221203050): the admin nav's counts. fetchAdminQueueCounts shows no error words: a failed read leaves
  // the badge unknown.
  admin_queue_counts: Object.fromEntries(["account_restricted", "admin_only", "feature_disabled", "not_admin", "problem_not_found"]
    .map((code) => [code, { reason: "no code's words at this site: the admin nav (adminRailBadges.ts) shows an unknown badge for any failed read" }])),
  // ADM-03 / ADM-04 (20261228095709): the two admin logs, on a page only an admin can open.
  admin_list_safety_disputes: { admin_only: { reason: "no code's words at this site: fetchSafetyDisputes shows its one \"Couldn’t check which disputes are about safety\" toast for any failed read, on a page only an admin can open" } },
  admin_notification_log: { admin_only: { reason: "no code's words at this site: AdminNotificationLogs shows its one \"We couldn't load notification logs.\" state for any failed read" } },
  admin_declutter_money: { admin_only: { reason: "no code's words at this site: the home, Analytics and the export each show their one \"couldn't load\" state for any failed read" } },
  admin_audit_entries: { admin_only: { reason: "no code's words at this site: AdminAuditLog shows its one \"We couldn't load the audit log.\" state for any failed read" } },
  // JOB-414 (20261221203030): what a block would do. BlockUserDialog shows one fixed "could not check your jobs" state
  // for any failed read (readBlockQuote returns "failed"); block_quote_rollback is caught inside the function itself.
  block_quote: Object.fromEntries(["block_quote_rollback", "invalid_target", "job_not_cancelled", "job_not_found", "not_authenticated", "not_authorized"]
    .map((code) => [code, { reason: "no code's words at this site: readBlockQuote turns any refusal into \"failed\" and BlockUserDialog shows its one fixed lookup-failed state" }])),
  // JOB-503 (20261222200207): what removing a crew member costs, read before the confirm step.
  poster_remove_crew_member_quote: Object.fromEntries(["crew_already_booked", "crew_spot_already_settled", "job_not_found", "not_authenticated", "not_on_this_crew", "not_the_poster", "quote_changed", "quote_only"]
    .map((code) => [code, { reason: "no code's words at this site: readCrewRemoveQuote turns any refusal into \"failed\" and the confirm step says it does not know the amount; quote_only is caught inside the function itself" }])),
  // DEC-604 (20261213073124): the admin problems list calls declutter_admin_problem_case(p.id) for each row it is
  // already returning, after its own admin check, so that read's problem_not_found has no row to miss.
  declutter_admin_open_problems: { problem_not_found: { reason: "declutter_admin_problem_case is called only with the id of a problem row the list is returning, after the list's own admin check" } },
  // DEC-014 (20261213073819): the map's pins for Browse's ids. DeclutterMap shows one fixed "map failed" line with a
  // Retry for any pin read error (pinsError), so no code's words exist at that site.
  declutter_browse_pins: Object.fromEntries(["declutter_pin_secret_missing", "feature_disabled", "not_authenticated", "too_many_items"]
    .map((code) => [code, { reason: "DeclutterMap shows one fixed map-failed line with a Retry for any pin read error; no code's words at that site" }])),
  // Job visits (20261209235000): EXECUTE on all four is revoked from anon. get_job_visits' read shows no words at all
  // (a failed read hides the visit panel; JobVisitPanel).
  get_job_visits: { not_authenticated: { reason: ANON_REVOKED } },
  my_signed_in_devices: { not_authenticated: { reason: ANON_REVOKED } },
  request_job_visit: { not_authenticated: { reason: ANON_REVOKED } },
  answer_job_visit: { not_authenticated: { reason: ANON_REVOKED } },
  cancel_job_visit: { not_authenticated: { reason: ANON_REVOKED } },
  // Declutter order cards in one read (20261115185143, builder4b-1115 1b): sendBatch (src/lib/declutter/orderCards.ts)
  // never shows a batch error; any refusal falls back to the per-order read, whose own code and copy stand.
  declutter_my_order_cards: Object.fromEntries(["feature_disabled", "item_not_found", "not_authenticated", "problem_not_found", "too_many_orders"]
    .map((code) => [code, { reason: "orderCards never shows a batch error: it asks the per-order read instead, whose own code and copy stand (and sends at most 200 ids a call)" }])),
  // DEC-573 (20261210211000): the reported listing's read. AdminListingDialog shows one fixed load-error line with a
  // Retry, inside the admin console, so no code's words exist at that site.
  declutter_admin_item: Object.fromEntries(["feature_disabled", "item_not_found", "not_admin"]
    .map((code) => [code, { reason: "no code's words at this site: AdminListingDialog (admin console only) shows one fixed load-error line and a Retry" }])),
  // MNO-16 (20261228102835): who wrote a reported Declutter message, read only by the admin reports queue.
  declutter_admin_reported_talk_messages: {
    not_admin: { reason: "admin console only: hydrateReportedTalkMessages reports the error and the row reads 'Declutter message unavailable'" },
  },
  // DEC-586 (20261215194754): which ids are test accounts, asked only from the admin console (seedRows.ts
  // fetchSeedUserIds), which throws so the admin list shows its own fixed load-error line, or (Reports) reports it and
  // keeps the list; fetchSeedUserIds dedupes the ids of one admin list, far under 5000.
  admin_test_user_ids: Object.fromEntries(["not_admin", "too_many_ids"]
    .map((code) => [code, { reason: "admin console only: fetchSeedUserIds throws into the admin list's own fixed load-error line (Reports reports it and keeps the list), and sends one list's deduped ids, far under 5000" }])),
  // Q4-34 DEC-501 (20261210200527) and Q4-80 FTU-1763 (20261211005000): both reads are revoked from anon.
  declutter_block_preview: { not_authenticated: { reason: ANON_REVOKED } },
  // VD2 (20261212054844): both reads are signed-in only (EXECUTE revoked from anon) and show no words on a failed read:
  // the seller card drops its checks row (DeclutterSellerCard), the order chat drops the buyer's town (OrderTalkBuyerTown).
  declutter_seller_checks: { not_authenticated: { reason: ANON_REVOKED } },
  declutter_order_buyer_town: { not_authenticated: { reason: ANON_REVOKED } },
  declutter_free_picked_for_item: { not_authenticated: { reason: ANON_REVOKED } },
  // Q4-33 DEC-319 (20261208031747): attachStagedPhotos (src/lib/declutter/api.ts) never shows a refusal of the one-call
  // attach: any refusal falls back to the one-photo path (addPhotoSteadily -> declutter_add_item_photo), whose own codes
  // and copy stand; only a dropped connection is said, in the screen's photo-trouble panel.
  declutter_add_item_photos: Object.fromEntries(["account_restricted", "declutter_strikes_blocked", "feature_disabled", "item_not_editable", "item_not_found", "not_authenticated", "photo_not_uploaded", "too_many_photos", "under_18"]
    .map((code) => [code, { reason: "attachStagedPhotos never shows the one-call attach's refusal: it attaches each photo with declutter_add_item_photo instead, whose own code and copy stand" }])),
  // Sponsor giveaway page view counter (20261109162829, 2026-11-09): the page calls it only after sponsor_public_state said on=true for the
  // same visitor, it shows nothing, and a failure is dropped (src/pages/sponsor/SponsorPage.tsx): no words to show.
  sponsor_log_visit: { feature_disabled: { reason: "a page-view counter with no screen; called only after the page read on=true, and a refusal is dropped silently" } },
  // Q4-64 FTU-0714 (20261204073355): noteFreeNoTimes (src/lib/declutter/api.ts) tells the giver in the background from
  // FreeAskSheet, inside Declutter (its switch already on); the asker's Save it / Ask a question never depend on it.
  declutter_free_no_times_seen: { feature_disabled: { reason: "a background notice to the giver with no screen of its own: noteFreeNoTimes only logs a refusal to the console, and the asker's choices do not depend on it" } },
  // Digital downloads (20261108185110): shop_complete_handover refuses a download's buyer finish and an early auto finish.
  // A download never has a Helpr delivery (shops_request_digital_order writes none), so no Helpr task reaches them.
  helpr_task_accept: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  helpr_task_buyer_choose: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  helpr_task_customer_confirm: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  helpr_task_delivered: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  helpr_task_picked_up: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  helpr_task_pickup_no_show: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  helpr_task_release: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  helpr_task_seller_return_answer: { digital_no_pickup: { reason: DIGITAL_NO_HELPR }, too_soon: { reason: DIGITAL_NO_HELPR } },
  shops_admin_pay_shop: { digital_no_pickup: { reason: DIGITAL_ADMIN }, digital_not_cancellable: { reason: DIGITAL_ADMIN }, too_soon: { reason: DIGITAL_ADMIN } },
  // SHO-251 (20261203155644): a Helpr delivery's "I got it" goes through helpr_task_customer_confirm, which shares its
  // dispatch with Declutter. shops_confirm_pickup passes only the task it found by source_kind = 'shop_delivery'.
  shops_confirm_pickup: {
    ...Object.fromEntries(["already_paid_out", "item_not_found", "order_not_paid", "refund_amount_unknown", "refund_payment_unknown"]
      .map((code) => [code, { reason: SHOP_TASK_NOT_DECLUTTER }])),
    unknown_task_source: { reason: "the task was found by source_kind = 'shop_delivery', which helpr_task_source_event dispatches, so it never falls through to unknown_task_source" },
    delivery_made: { reason: "only the collecting path calls shop_delivery_refund, right after it set the task to 'failed', so shop_delivery_reserved_cents is 0 (no refund row yet, no task picked_up/delivered/confirmed) and delivery_made cannot fire" },
  },
  // SHO-255 (20261209061500): the buyer's take-back runs shops_confirm_pickup itself, so the same unreachable codes.
  shops_withdraw_problem: {
    ...Object.fromEntries(["already_paid_out", "item_not_found", "order_not_paid", "refund_amount_unknown", "refund_payment_unknown"]
      .map((code) => [code, { reason: SHOP_TASK_NOT_DECLUTTER }])),
    unknown_task_source: { reason: "shops_confirm_pickup finds the task by source_kind = 'shop_delivery', which helpr_task_source_event dispatches, so it never falls through to unknown_task_source" },
    delivery_made: { reason: "only the collecting path calls shop_delivery_refund, right after it set the task to 'failed', so shop_delivery_reserved_cents is 0 and delivery_made cannot fire" },
  },
  // Owner 11-07 (20261107232700): fetchSaveCounts (src/lib/declutter/saveCounts.ts) sends at most PER_READ = 200 ids a
  // call (it chunks), which is exactly the RPC's limit, so its 'invalid_request' (more than 200) cannot come from there.
  declutter_item_save_counts: {
    invalid_request: { reason: "fetchSaveCounts chunks the ids at PER_READ = 200, the RPC's own limit, so no call sends more" },
  },
  // Declutter top 5 #3 (20261120012729): fetchSaveCounts sends PER_READ = 200 ids a call and fetchItemDemand one.
  declutter_item_demand: {
    invalid_request: { reason: "fetchSaveCounts chunks the ids at PER_READ = 200 (the RPC's own limit) and fetchItemDemand sends one id, so no call sends more" },
  },
  // Owner 11-07 (20261107235110): fetchOnTimeHandovers feeds one seller-card badge; a failed read shows no badge
  // (SellerTrustBadges: a missing badge is never a claim), so no code's words exist at that site.
  // 20261108001932 (lead 11-07): get_user_last_active answers a coarse "Active today" band; every caller (profile,
  // Messages list, seller card) shows no line on a failed read, so no code's words exist at those sites.
  get_user_last_active: {
    not_authenticated: { reason: ANON_REVOKED },
    too_many_ids: { reason: "unreachable: fetchActiveBands asks in pages of 200 (ACTIVE_BAND_MAX_IDS); the profile and seller card ask for one id" },
  },
  declutter_seller_on_time_handovers: {
    feature_disabled: { reason: "no code's words at this site: a failed read shows no badge on the seller card" },
    not_authenticated: { reason: ANON_REVOKED },
  },
  // DEC-172 (20261208010200): the order card's other-party first name; EXECUTE is revoked from anon by role name.
  declutter_order_other_first_name: {
    not_authenticated: { reason: ANON_REVOKED },
  },
  // FTU-1147 (20261207163629): useOrderTalkHelper asks only while declutter_manager is on for the viewer, and the order
  // chat reads `.data ?? null`: a failed read (a mid-session switch-off included) leaves the chat's own rule line without
  // the "{name} helps the seller" line, so no code's words exist at that site.
  declutter_order_talk_helper: {
    feature_disabled: { reason: "no code's words at this site: a failed read leaves the order chat's rule line without the manager line (DeclutterOrderTalk reads .data ?? null)" },
  },
  // Q2104 (20261106170629): fetchShopOrderBuyerNames feeds the Shop dashboard's card headings ("New order from Ana");
  // a failed read leaves the plain heading ("New order") and the orders still show, so no code's words exist there.
  // Q2110 (20261111011855): fetchMyShopStrikes feeds ShopMyStrikes, which renders nothing on an empty or failed read,
  // so no code's words exist there.
  shops_my_strikes: {
    feature_disabled: { reason: "no code's words at this site: a failed strikes read hides the strikes card" },
    not_authenticated: { reason: ANON_REVOKED },
  },
  shops_my_order_shops: {
    not_authenticated: { reason: ANON_REVOKED },
  },
  shops_my_order_buyer_names: {
    account_restricted: { reason: "no code's words at this site: a failed name read leaves the dashboard's plain headings" },
    feature_disabled: { reason: "no code's words at this site: a failed name read leaves the dashboard's plain headings" },
    not_authenticated: { reason: ANON_REVOKED },
    too_many_orders: { reason: "fetchShopOrderBuyerNames sends at most 100 ids (slice(0, 100)); the dashboard reads its newest 100 orders" },
  },
  // Shops H8 (b) (20261106164313): fetchOrderServiceAddress (src/lib/shops/pickupAddress.ts) feeds the order card's
  // "Work done at" line; any error shows that card's fixed "We couldn't load the work address. Try again", no code's words.
  shops_order_service_address: {
    account_restricted: { reason: "no code's words at this site: the order card shows one fixed load-error line and a Try again" },
    feature_disabled: { reason: "no code's words at this site: the order card shows one fixed load-error line and a Try again" },
    not_authenticated: { reason: ANON_REVOKED },
    order_not_found: { reason: "no code's words at this site: the card only asks for an order the member already holds (their own order list)" },
  },
  // B112 (20261101200929): markTalkRead (src/lib/declutter/talkRead.ts) runs in the background when a Declutter chat
  // opens; any error is console.warn()ed and no message exists at that site.
  // Q2209 (20261106182837): markHomeTalkRead (src/lib/rentals/talk.ts) runs in the background when a Homes chat
  // loads; a failure only leaves the thread bold in Messages and the next poll tries again (HomeTalk.tsx).
  rentals_mark_talk_read: {
    feature_disabled: { reason: "no message exists at this site: markHomeTalkRead runs in the background and a failure only re-arms the next try" },
    talk_not_found: { reason: "no message exists at this site: markHomeTalkRead runs in the background and a failure only re-arms the next try" },
  },
  declutter_mark_talk_read: {
    invalid_kind: { reason: "no message exists at this site: markTalkRead sends a fixed kind ('order' or 'handover') and only warns on error" },
    item_not_found: { reason: "no message exists at this site: markTalkRead only warns on error (a chat the caller is not party to)" },
    not_authenticated: { reason: "no message exists at this site: the chat that calls markTalkRead is open only signed in, and it only warns" },
  },
  // Owner 11-01 (20261101181129): declutter_pick_free_request raises free_pick_time_unusable inside its own
  // BEGIN ... EXCEPTION WHEN SQLSTATE 'LHFP1' block, which undoes the confirmed-time order and runs the old path.
  declutter_pick_free_request: {
    free_pick_time_unusable: { reason: "caught in the same function (EXCEPTION WHEN SQLSTATE 'LHFP1'): the asked time is dropped and the old pick path runs; it never reaches a client" },
  },
  // Q104 (20261101181403): fetchActivityCores (src/lib/activityCores.ts) runs only for a signed-in member's activity
  // cores and sends the client's own fixed column lists; any error returns null and the old reads run. No message exists.
  get_my_activity_cores: {
    not_signed_in: { reason: "no message exists at this site: fetchActivityCores only runs signed in, and any error falls back to the old reads" },
    bad_columns: { reason: "fetchActivityCores sends the fixed JOB_READABLE_COLUMN_LIST and APPLICATION_READABLE_COLUMN_LIST, never caller input; any error falls back to the old reads" },
    bad_parts: { reason: "the entry prefetch and fetchActivityCores send only the fixed parts ['posted'] / ['applied'] / ['posted_lean']; a refused part falls back to the whole cores read or the old reads, and no message exists" },
  },
  // OPS-5 (20261031220447): reportSignupSource (src/lib/signupSource.ts) runs in the background only once a member is
  // signed in (SessionManager, user id set); any error is report()ed and no message exists.
  record_my_signup_source: {
    not_signed_in: { reason: "no message exists at this site: reportSignupSource only runs signed in and only reports errors" },
  },
  // App sign-ins (20261120150247, owner 2026-11-20): recordAppOpen (src/lib/appSignIns.ts) runs in the background only
  // in the native app with a member signed in (SessionManager); any error is report()ed and no message exists.
  record_app_open: {
    not_authenticated: { reason: "no message exists at this site: useRecordAppOpen only calls it with a signed-in member and only reports errors" },
    invalid_platform: { reason: "nativeAppPlatform() sends only 'ios' or 'android' and skips the call otherwise; no message exists" },
    invalid_app_version: { reason: "appVersion() sends the version only when it matches the server's pattern, else none; no message exists" },
  },
  // LEAD-POST-SLOW (a), 20261031160546: these make their item through declutter_create_item_with_id with a fresh
  // gen_random_uuid(), never an id from the caller, so its item_id_taken (an id already used) can't happen.
  declutter_create_item: {
    item_id_taken: { reason: "declutter_create_item passes gen_random_uuid() to declutter_create_item_with_id; a fresh v4 id never collides." },
  },
  declutter_create_move_drafts: {
    item_id_taken: { reason: "each draft is made by declutter_create_item, which passes gen_random_uuid(); a fresh v4 id never collides." },
  },
  // OPS-3 job drafts (20261030223154): saveDraftToAccount and clearDraftOnAccount (src/lib/jobPostDraftAccount.ts)
  // run in the background while typing and after posting. Any error goes to the console and the device keeps its copy; no message exists.
  save_my_job_post_draft: {
    not_authenticated: { reason: ANON_REVOKED },
    account_restricted: { reason: "no message exists at this site: saveDraftToAccount only logs; the device keeps the draft" },
    draft_too_large: { reason: "no message exists at this site: saveDraftToAccount only logs; the device keeps the draft" },
    invalid_draft: { reason: "no message exists at this site: saveDraftToAccount only logs; the device keeps the draft" },
  },
  clear_my_job_post_draft: {
    not_authenticated: { reason: ANON_REVOKED },
  },
  // B65 web push (20261030022344): saveWebPushSubscription and removeWebPushSubscription
  // (src/lib/webPush.ts) run in the background after sign-in and during sign-out. Any error is
  // reported (area push) and the caller goes on; neither ever shows a message.
  register_push_subscription: {
    not_signed_in: { reason: ANON_REVOKED },
    invalid_subscription: { reason: "no message exists at this site: saveWebPushSubscription reports any error (webPushRegister) and returns 'failed'; the browser's own PushSubscription supplies the endpoint and keys, and no copy is shown." },
  },
  unregister_push_subscription: {
    not_signed_in: { reason: ANON_REVOKED },
  },
  // JOB-608 (Q4-61, 20261209214120): revokePushDevices (src/lib/nativePush.ts) runs during "Log out everywhere" and
  // the password reset, while the session still exists. Any error is reported (area push) and sign-out goes on.
  revoke_push_devices: {
    not_signed_in: { reason: ANON_REVOKED },
  },
  // B59 Book me (20261030013347): recordBookingSourceFor (src/lib/bookMe.ts) is best effort on
  // Post a job. A failure is reported and the post goes on; it never shows a message.
  record_booking_source: {
    not_signed_in: { reason: ANON_REVOKED },
    account_restricted: { reason: "no message exists at this site: recordBookingSourceFor reports any error and posting goes on; a restricted account is refused again, with words, by the post itself." },
  },
  // Boards 66/172 slice 2 (20261021130723): poster_cancel_job raises quote_changed only for a non-NULL
  // p_expected_fee_cents; rentals_cancel_request_job calls it with two arguments, so the check never runs there.
  rentals_cancel_request_job: {
    quote_changed: { reason: "unreachable: rentals_cancel_request_job calls poster_cancel_job(v_job, '...') with no p_expected_fee_cents, so the quote check is skipped (NULL)" },
  },
  // Board 191 (shell 1j): the admin funnel. The admin console is behind
  // AdminRoute, and the client only ever sends jobs/declutter and 7/30/90; any
  // error shows the card's own "Couldn't load the funnel" with Try again.
  declutter_funnel_counts: {
    not_allowed: { reason: "unreachable from the client: DeclutterFunnelCard mounts only inside the admin console's settings (FeatureSwitchesCard, AdminRoute); any error shows the card's own failure state" },
  },
  admin_section_funnel: {
    not_authorized: { reason: "unreachable from the client: SectionFunnel mounts only inside the admin console (AdminRoute); any error shows the card's own failure state" },
    invalid_window: { reason: "unreachable from the client: SectionFunnel sends only 7, 30 or 90 days" },
    invalid_section: { reason: "unreachable from the client: SectionFunnel sends only 'jobs' or 'declutter'" },
  },
  // Boards 184 / 188 (Builder 2f s6): both hooks call only while their switch
  // reads on (useFeature gates `enabled`), and a refusal shows no words: the
  // reach line / proof line is simply left out (useJobReach drops 42501 quietly;
  // useApplicantCategoryCounts reports and returns null).
  get_job_match_reach: {
    feature_disabled: { reason: "no message exists at this site: useJobReach runs only while job_reach is on, and any error leaves the reach line out (a mid-session switch-off is expected and silent)." },
  },
  get_job_match_reach_near: {
    feature_disabled: { reason: "no message exists at this site: useJobReachNear asks only once get_job_match_reach answered above 0, and any error leaves the within-30-miles words out." },
  },
  get_applicant_category_counts: {
    feature_disabled: { reason: "no message exists at this site: useApplicantCategoryCounts runs only while applicant_proof is on, and any error leaves the proof line out." },
  },
  // JOB-454 (20261209043205): a display read behind the chip; it runs only inside the refunds switch provider's on
  // branch, and any error leaves the chip hidden with no words (never a form the server may then refuse).
  refund_request_part_limit: {
    feature_disabled: { reason: "no message exists at this site: the refund sheet opens only while refund_requests is on, and with no limit read the server's own check answers." },
  },
  refund_request_helpr_can_receive: {
    feature_disabled: { reason: "no message exists at this site: RefundAskChip renders only while refund_requests is on for the poster, and any error leaves the chip hidden." },
  },
  // Dispute settlement RPCs (20260915034822). These codes ARE user-reachable,
  // but their copy is rendered by each caller's own dispute-copy path, not the
  // central RPC_ERROR_COPY / rpcErrorMessage: DisputedSection + PostedJobActions
  // route through isExpectedLifecycleRefusal + helperDisputeCopy/posterDisputeControls,
  // and AdminDisputes renders in the admin console. dispute_settlement_in_progress
  // is an EXPECTED_REFUSAL. See lifecycleErrors.ts.
  rpc_withdraw_dispute: {
    dispute_settlement_in_progress: {
      reason: "Expected refusal rendered by DisputedSection/PostedJobActions via isExpectedLifecycleRefusal + their dispute-copy files, not central RPC_ERROR_COPY.",
    },
  },
  feature_switches_for_me: {
    too_many_keys: {
      reason: "nightly-red #2601: useFeature (its only caller) always sends FEATURE_SWITCH_KEYS, the registry of 14 keys, under the 64-key cap; and a failed read is not shown to the member, it reads every switch as off (fail closed).",
    },
  },
  rpc_admin_end_recurring_series: {
    end_series_unknown_kind: {
      reason: "Q417 (c): rpc_admin_end_recurring_series always passes the kind 'admin' to end_recurring_series_by_platform, so its unknown-kind refusal cannot be reached from this call site.",
    },
  },
  rpc_decide_dispute: {
    dispute_settlement_in_progress: {
      reason: "Admin console (AdminDisputes) renders the settlement-in-progress refusal in its own dispute UI, not via rpcErrorMessage.",
    },
    admin_is_party: {
      reason: "Admin-only guard: AdminDisputes gates the decide controls for an admin who is a party, and renders any raised code in its own admin dispute UI.",
    },
    dispute_job_charged_back: {
      reason: "Admin console: AdminDisputes' decide handler toasts lifecycleErrorMessage(err), whose table carries this code's sentence (Q342 review M1), not rpcErrorMessage.",
    },
    group_dispute_needs_crew_decision: {
      reason: "Admin-only (20260927012240, Q728): a crew is decided per member with rpc_decide_crew_dispute; AdminDisputes throws the raised error (message + hint) into its own admin dispute UI. The card draws CrewDecision for a crew (JWO-23, 20261228154153), so this call is never made for one.",
    },
  },
  rpc_helper_mark_done: {
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // The nav badge's one read (20261103111254); useNeedsYouTodos asks it only signed in (enabled: !!uid), and any error
  // falls back to the old single calls without words (src/lib/badgeReads.ts).
  my_badge_reads: {
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  helper_abort_job: {
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
    reason_required: {
      reason: "ActiveJobSection disables Cancel job until abortReason.trim().length >= 5 and sends the trimmed text, so btrim(p_reason) is never empty.",
    },
  },
  block_user_and_settle: {
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
    job_not_found: { reason: LADDER_AFTER_CANCEL },
    not_authorized: { reason: `${LADDER_AFTER_CANCEL} The loop calls it only when customer_id = auth.uid().` },
    job_not_cancelled: { reason: `${LADDER_AFTER_CANCEL} It skips a row the UPDATE did not change.` },
  },
  // Calls block_user_and_settle, so it inherits these. Any settlement raises wanted_block_shared_job and rolls back.
  declutter_block_wanted_poster: {
    invalid_target: { reason: "the poster is never the caller (wanted_not_found first) and always a real id" },
    job_not_found: { reason: LADDER_AFTER_CANCEL },
    not_authorized: { reason: `${LADDER_AFTER_CANCEL} The loop calls it only when customer_id = auth.uid().` },
    job_not_cancelled: { reason: `${LADDER_AFTER_CANCEL} It skips a row the UPDATE did not change.` },
  },
  // MNO-16 (20261228102835): calls block_user_and_settle the same way, on the writer the server finds from the message.
  declutter_block_talk_writer: {
    invalid_target: { reason: "the writer is resolved on the server, never the caller (talk_not_found first) and never null" },
    job_not_found: { reason: LADDER_AFTER_CANCEL },
    not_authorized: { reason: `${LADDER_AFTER_CANCEL} The loop calls it only when customer_id = auth.uid().` },
    job_not_cancelled: { reason: `${LADDER_AFTER_CANCEL} It skips a row the UPDATE did not change.` },
  },
  // SHO-386 (20261206172128): calls block_user_and_settle the same way. Any settlement raises talk_block_shared_job and
  // rolls back.
  shops_block_talk_other: {
    invalid_target: { reason: "the other side is resolved on the server, never the caller (talk_not_found first) and never null" },
    job_not_found: { reason: LADDER_AFTER_CANCEL },
    not_authorized: { reason: `${LADDER_AFTER_CANCEL} The loop calls it only when customer_id = auth.uid().` },
    job_not_cancelled: { reason: `${LADDER_AFTER_CANCEL} It skips a row the UPDATE did not change.` },
  },
  poster_cancel_job: {
    job_not_cancelled: { reason: LADDER_AFTER_CANCEL },
  },
  admin_reverse_violation: {
    reason_required: {
      reason: "UserAuditLog refuses to submit unless reason.trim() is non-empty and sends the trimmed text.",
    },
  },
  apply_message_violation_consequence: {
    not_authenticated: { reason: `${ANON_REVOKED} logViolation returns before calling without a user id.`, anonRevoked: true },
  },
  subscription_purchase_eligibility: {
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
    invalid_platform: { reason: "the only call (iap.ts assertMayPurchase) passes the literal p_platform: \"apple\"." },
  },
  get_job_pets: {
    job_not_found: { reason: SILENT_PET_READ },
    not_authorized: { reason: SILENT_PET_READ },
  },
  // Rentals S1 reads: a failed read shows the screen's own load-error state
  // (RentalsHomeView's error row, MaintenanceRequestView's <ErrorState>), never
  // a code's words; and RentalsGate renders the 404 while the switch is off, so
  // the queries only run for a caller the switch reaches.
  rentals_my_homes: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  rentals_my_people: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  rentals_invite: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Homes -> Rent listings (20261019043000): the browse list and the listing
  // page are reads; a failed read shows the load-error state, and the listing
  // page shows "This listing isn't available." for a listing the caller may not see.
  rentals_browse_listings: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Homes -> Buy (20261019061241): the same read shape as the Rent browse.
  rentals_browse_sale_listings: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Homes -> Saved (20261019185722): a read; a failed read shows the Saved list's load-error state.
  rentals_saved_listings: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  rentals_listing: {
    feature_disabled: { reason: RENTALS_READ },
    listing_not_found: { reason: "no code's words at this site: fetchListing reads PT404 as null and ListingPage shows its own fixed 'This listing isn't available.' state (a paused, expired or removed listing, or one the caller may not see)." },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Homes admin card list (20261019062540): HomesListingsCard renders inside Admin -> Settings only, which
  // the admin route gate keeps from non-admins; a failed load shows the card's own error state.
  rentals_admin_listings: {
    not_authorized: { reason: "no code's words at this site: the card lives on the admin-only Settings page; any failed load shows its fixed \"Couldn't load the listings.\" state." },
    bad_query: { reason: "no code's words at this site: the card's search box caps its input at 100 characters (maxLength), and any failed load shows the fixed \"Couldn't load the listings.\" state." },
  },
  // The ownership reviewer's take-down address flag (20261019062540, round 4 #2): read by RentalsOwnershipCard on the
  // admin-only Settings page, for at most the queue's properties; a failed read fails the queue's own load state.
  rentals_admin_takedown_matches: {
    not_authorized: { reason: "no code's words at this site: admin-only Settings page; a failed read shows the ownership queue's fixed load-error state." },
    too_many: { reason: "no code's words at this site: the client asks in chunks of at most 200 properties (fetchTakedownMatches), so the server cap is never reached." },
  },
  // Q2211: the owner's editor photo list (refs, no paths). A failed read leaves the Photos card on its
  // skeleton/load state; the editor itself is only reachable for the caller's own listing.
  rentals_my_listing_photos: {
    feature_disabled: { reason: RENTALS_READ },
    listing_not_found: { reason: "no code's words at this site: the Photos card sits inside the owner's own editor (fetchMyListing already found the listing), so a not-found here is a listing removed mid-edit; the card shows its load state, never the code." },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  rentals_request_job_state: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Q2058 (20261106215556): the Helpr's photos on the request screen (RequestJobPhotos).
  rentals_request_job_photos: {
    feature_disabled: { reason: "no code's words at this site: RequestJobPhotos shows its own load-error line with a retry, and RentalsGate shows the 404 while the switch is off." },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  rentals_visit_for_job: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Homes rent and deposit records (20261019073106, 20261019082216): reads; a failed read shows the panel's own
  // fixed load-error line ("Couldn't load the rent record." / "...the deposit record."), never a code's words.
  rentals_rent_ledger: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
    tenancy_not_found: { reason: "no code's words at this site: the panel only renders for a tenancy the caller's own list returned; a not-found (ended or revoked meanwhile) shows the panel's fixed load-error line." },
  },
  rentals_deposit: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
    tenancy_not_found: { reason: "no code's words at this site: the panel only renders for a tenancy the caller's own list returned; a not-found (ended or revoked meanwhile) shows the panel's fixed load-error line." },
  },
  rentals_my_ended_deposits: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Homes lease reads (20261019110137): a failed read shows the panel's fixed "Couldn't load the lease." line,
  // or nothing for the Past leases list; PGRST202 (not deployed yet) reads as no lease.
  rentals_lease: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
    tenancy_not_found: { reason: "no code's words at this site: the panel only renders for a tenancy the caller's own list returned; a not-found shows the panel's fixed load-error line." },
  },
  rentals_my_leases: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  rentals_my_identity: {
    feature_disabled: { reason: RENTALS_READ },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
  // Best effort after the job is posted (useJobSubmit): a refused link is
  // reported to the ops ledger and told as one fixed sentence; the job is posted either way.
  link_maintenance_request_job: {
    account_restricted: { reason: RENTALS_LINK },
    feature_disabled: { reason: RENTALS_LINK },
    not_authenticated: { reason: ANON_REVOKED, anonRevoked: true },
  },
};

const { calls, dynamic } = clientRpcCalls(ROOT);
const defs = latestFunctionDefs(MIGRATIONS);
const triggers = latestBeforeWriteTriggers(MIGRATIONS);
const inventory = new Map<string, Map<string, string>>();
// The codes a client can MEET through BEFORE INSERT / UPDATE triggers on the tables an RPC's call graph writes
// (2026-11-08: refuse_continue_day_while_refund_live raises propose_job_continue_day's 'continue_day_refund_open').
// Used by the STALE check only: copy for a trigger-raised code is not stale. The "every code has copy" direction stays
// on the call graph alone: with triggers it names 1,050 (rpc, code) pairs (measured 2026-11-08), nearly all guards on
// columns those RPCs never write wrongly; a trigger code that matters gets its copy and is then held by this check.
const reachable = new Map<string, Map<string, string>>();
for (const rpc of calls.keys()) {
  const codes = codesReachableFrom(rpc, defs);
  if (codes.size) inventory.set(rpc, codes);
  const withTriggers = codesReachableFrom(rpc, defs, triggers);
  if (withTriggers.size) reachable.set(rpc, withTriggers);
}
const SHARED = RPC_ERROR_COPY as CopyTable;
const ADMIN = ADMIN_RPC_ERROR_COPY as CopyTable;
/** Both tables: every rule below holds for an admin RPC's copy exactly as for a member's. */
// The helpr_* RPCs keep their words beside the delivery screens (src/lib/helprTasks/errorCopy.ts).
const HELPR = HELPR_TASK_RPC_ERROR_COPY as CopyTable;
const SHOPS = SHOPS_RPC_ERROR_COPY as CopyTable;
// Declutter haul-away's RPCs keep theirs in their own lazily loaded module (src/lib/declutter/haulAwayErrors.ts, Q178).
const HAUL = HAUL_AWAY_RPC_ERROR_COPY as CopyTable;
// Board 141's two refund-request RPCs keep theirs beside the refund dialogs (src/lib/refundRequests/errorCopy.ts, Q178).
const REFUND = REFUND_RPC_ERROR_COPY as CopyTable;
// Declutter seller delivery's, likewise (src/lib/declutter/sellerDeliveryErrors.ts, 20261027153244).
const SELLER_DELIVERY = SELLER_DELIVERY_RPC_ERROR_COPY as CopyTable;
// The Helpr Guarantee's four RPCs keep theirs beside the guarantee panel (src/lib/guarantee/errorCopy.ts, Q178).
const GUARANTEE = GUARANTEE_RPC_ERROR_COPY as CopyTable;
// Q2425 safe meetup spots, likewise (src/lib/declutter/meetupErrors.ts, 20261027204500).
const MEETUP = MEETUP_RPC_ERROR_COPY as CopyTable;
// Q2428 donate what doesn't sell, likewise (src/lib/declutter/donateErrors.ts, 20261027222743).
const DONATE = DONATE_RPC_ERROR_COPY as CopyTable;
// Q2427 bundle discounts, likewise (src/lib/declutter/bundleErrors.ts, 20261027211754).
const BUNDLE = BUNDLE_RPC_ERROR_COPY as CopyTable;
// The profile's Declutter "N sold" read, likewise (src/lib/declutter/profileErrors.ts, 20261028202132).
const PROFILE = PROFILE_RPC_ERROR_COPY as CopyTable;
// LEAD-PROFILE-LINK's handle RPCs, likewise (src/lib/profileLink/errorCopy.ts, 20261101034834).
const PROFILE_LINK = PROFILE_LINK_RPC_ERROR_COPY as CopyTable;
// "Hire me" on a Helpr's public page, likewise (src/lib/hireMe.ts, 20261104143437).
const HIRE_ME = HIRE_ME_RPC_ERROR_COPY as CopyTable;
// Declutter trades, likewise (src/lib/declutter/tradeErrors.ts, 20261106163703).
const TRADE = TRADE_RPC_ERROR_COPY as CopyTable;
// Homes messages (Q2209), likewise (src/lib/rentals/talkRpcErrorCopy.ts, 20261106182837).
const HOME_TALK = HOME_TALK_RPC_ERROR_COPY as CopyTable;
// The gift guides wish list (src/lib/giftWishListApi.ts, 20261120062130): the Share button and Make a new link show these.
const GIFT_WISH = GIFT_WISH_RPC_ERROR_COPY as CopyTable;
// The wish list's owner calls (delete, claim, stop sharing; 20261122024017), loaded only by the screens that offer them.
const GIFT_WISH_OWN = GIFT_WISH_OWN_RPC_ERROR_COPY as CopyTable;
// The Secret Santa drawer (src/lib/giftGuideFunApi.ts, 20261120062334): the drawer and the reveal page show these.
const SANTA = SANTA_RPC_ERROR_COPY as CopyTable;
// Saved-gift price alerts (src/lib/giftPriceAlertsApi.ts, *_gift_price_alerts.sql): the opt-in card shows these.
const PRICE_ALERT = PRICE_ALERT_RPC_ERROR_COPY as CopyTable;
// Job visits (src/lib/jobVisits.ts, 20261209235000): the job page's visit panel and its sheet show these.
const JOB_VISIT = JOB_VISIT_RPC_ERROR_COPY as CopyTable;
const COPY: CopyTable = { ...SHARED, ...ADMIN, ...HELPR, ...SHOPS, ...HAUL, ...REFUND, ...SELLER_DELIVERY, ...GUARANTEE, ...MEETUP, ...DONATE, ...BUNDLE, ...PROFILE, ...PROFILE_LINK, ...HIRE_ME, ...TRADE, ...HOME_TALK, ...GIFT_WISH, ...GIFT_WISH_OWN, ...SANTA, ...PRICE_ALERT, ...JOB_VISIT };
/** An RPC that checks the admin role, read from its latest definition. */
const ADMIN_GATE = /\bhas_role\s*\([^;]*?'admin'/i;
/**
 * Q1884: an owner-or-admin allowance, `... OR has_role(.., 'admin')` (no NOT): a party OR an admin may call it, so
 * members see its refusals and its copy must not be forced into the admin-only table. `OR NOT has_role(...)` (as in
 * `v_uid IS NULL OR NOT has_role(...)`) is still an admin-only gate. Replaces the hand list that named
 * declutter_order_problem (B81, 20261030044444), which this rule now finds by itself.
 */
const OWNER_OR_ADMIN = /\bOR\s+(?:\(\s*SELECT\s+)?(?:public\.)?has_role\s*\([^;]*?'admin'/i;
/** Admin-only: an admin check that is not an owner-or-admin allowance. */
const isAdminOnlyBody = (body: string): boolean =>
  ADMIN_GATE.test(body) && !OWNER_OR_ADMIN.test(body);
const adminGated = new Set([...calls.keys()].filter((rpc) => isAdminOnlyBody(defs.get(rpc)?.body ?? "")));
const source = (file: string) => readFileSync(resolve(ROOT, file), "utf8");

// Q1884: the gate tells admin-only bodies from owner-or-admin ones.
// @mutate src/test/rpcErrorCopyCoverage.test.ts | boolean =>\n  ADMIN_GATE.test(body) && !OWNER_OR_ADMIN.test(body); | boolean =>\n  ADMIN_GATE.test(body);
describe("the admin gate tells admin-only from owner-or-admin (Q1884)", () => {
  it("an admin-only body is admin-only; an owner-or-admin allowance is not", () => {
    expect(isAdminOnlyBody("IF NOT public.has_role((SELECT auth.uid()), 'admin') THEN RAISE EXCEPTION 'admin_only'; END IF;")).toBe(true);
    expect(isAdminOnlyBody("IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN RAISE EXCEPTION 'admin_only'; END IF;")).toBe(true);
    expect(isAdminOnlyBody("IF NOT (o.seller_id = v_uid OR public.has_role(v_uid, 'admin')) THEN RAISE EXCEPTION 'not_party'; END IF;")).toBe(false);
    expect(isAdminOnlyBody("IF NOT (v_owner = auth.uid() OR (SELECT public.has_role(auth.uid(), 'admin'::app_role))) THEN RAISE EXCEPTION 'not_yours'; END IF;")).toBe(false);
    expect(isAdminOnlyBody("IF NOT v_is_party THEN RAISE EXCEPTION 'not_party'; END IF;")).toBe(false);
    // The live corpus: the order-problem read is a party-or-admin read.
    expect(adminGated.has("declutter_order_problem")).toBe(false);
    expect(adminGated.size).toBeGreaterThan(20);
  });
});

describe("the inventory still sees the world", () => {
  it("finds client RPC calls and their codes, including codes raised by a nested function", () => {
    // If a parser change blinds the inventory, every other test here passes
    // on an empty set. These are floors, not snapshots.
    expect(calls.size).toBeGreaterThan(50);
    expect(inventory.size).toBeGreaterThan(15);
    expect(inventory.get("helper_abort_job")?.get("not_abortable")).toBe("helper_abort_job");
    expect(inventory.get("helper_abort_job")?.get("job_already_completed")).toBe("open_dispute_as");
  });

  it("the haul-away table adds only declutter_*haul_away* RPCs, none also in RPC_ERROR_COPY", () => {
    const names = Object.keys(HAUL_AWAY_RPC_ERROR_COPY);
    expect(names.length).toBeGreaterThan(2);
    expect(names.filter((n) => !/^declutter_.*haul_away/.test(n) || n in RPC_ERROR_COPY)).toEqual([]);
  });

  it("the refund table adds only the refund-request RPCs, none also in RPC_ERROR_COPY, each read by the inventory", () => {
    const names = Object.keys(REFUND_RPC_ERROR_COPY);
    expect(names.sort()).toEqual(["rpc_answer_refund_request", "rpc_open_refund_request", "rpc_withdraw_refund_request"]);
    expect(names.filter((n) => n in RPC_ERROR_COPY)).toEqual([]);
    // Both are called from src, and raise codes from the functions they call too.
    expect(calls.has("rpc_open_refund_request") && calls.has("rpc_answer_refund_request")).toBe(true);
    expect(inventory.get("rpc_open_refund_request")?.get("refund_request_crew_job")).toBe("refund_request_assert_job_open");
    expect(inventory.get("rpc_answer_refund_request")?.get("schedule_change_clash")).toBe("request_job_schedule_change");
  });

  it("the seller-delivery table adds only its own RPCs, none also in RPC_ERROR_COPY", () => {
    const names = Object.keys(SELLER_DELIVERY_RPC_ERROR_COPY);
    expect(names.length).toBeGreaterThan(8);
    expect(names.filter((n) => !/^declutter_/.test(n) || n in RPC_ERROR_COPY || n in HAUL_AWAY_RPC_ERROR_COPY)).toEqual([]);
  });

  it("the guarantee table adds only the four guarantee RPCs, none also in RPC_ERROR_COPY, each read by the inventory", () => {
    const names = Object.keys(GUARANTEE_RPC_ERROR_COPY);
    expect(names.sort()).toEqual(["rpc_guarantee_helpr_answer", "rpc_guarantee_mark_fixed", "rpc_guarantee_open", "rpc_guarantee_poster_answer"]);
    expect(names.filter((n) => n in RPC_ERROR_COPY)).toEqual([]);
    expect(names.filter((n) => !calls.has(n))).toEqual([]);
    expect(inventory.get("rpc_guarantee_open")?.get("guarantee_window_closed")).toBe("rpc_guarantee_open");
  });

  it("no RPC is called with a name the inventory cannot read", () => {
    expect(dynamic, "a non-literal .rpc(name) hides that RPC's codes from this guard").toEqual([]);
  });

  it("follows BEFORE INSERT / UPDATE triggers on the tables an RPC writes (2026-11-08)", () => {
    // Inventory floor: the triggers map is read from the migrations.
    expect([...triggers.values()].reduce((n, l) => n + l.length, 0)).toBeGreaterThan(100);
    // The case it was added for: a BEFORE INSERT trigger on job_continue_days.
    expect(reachable.get("propose_job_continue_day")?.get("continue_day_refund_open")).toBe("refuse_continue_day_while_refund_live");
    expect(inventory.get("propose_job_continue_day")?.has("continue_day_refund_open")).toBe(false);
    // UPDATE OF fires only on its columns.
    const defsX = new Map([
      ["rpc_a", { file: "x", body: "BEGIN UPDATE public.t SET a = 1 WHERE id = 1; END" }],
      ["rpc_b", { file: "x", body: "BEGIN UPDATE public.t SET b = 1 WHERE id = 1; END" }],
      ["trg_a", { file: "x", body: "BEGIN RAISE EXCEPTION 'only_a_raised'; END" }],
    ]);
    const trig = new Map([["t", [{ insert: false, update: true, columns: ["a"], fn: "trg_a" }]]]);
    expect(codesReachableFrom("rpc_a", defsX, trig).get("only_a_raised")).toBe("trg_a");
    expect(codesReachableFrom("rpc_b", defsX, trig).has("only_a_raised")).toBe(false);
    expect(bodyWrites("UPDATE public.jobs j SET status = 'x', helper_id = NULL WHERE j.id = 1;")).toEqual([{ table: "jobs", op: "update", columns: ["status", "helper_id"] }]);
  });

  it("a call quoted in a comment is not a call", () => {
    // Signup.tsx explains, in a comment, why it no longer calls process_referral.
    expect(calls.has("process_referral")).toBe(false);
  });
});

describe("every code a client-called RPC raises has copy at its call site", () => {
  it("every (rpc, code) is mapped in RPC_ERROR_COPY or allowlisted with a reason", () => {
    const unmapped = findUnmapped(inventory, COPY, UNREACHABLE);
    expect(
      unmapped,
      "Add plain, specific copy to RPC_ERROR_COPY in src/lib/lifecycleErrors.ts (never role-based; done is final), " +
        "or, only if no client can reach it from that call site, an UNREACHABLE entry here saying why.",
    ).toEqual([]);
  });

  it("every call site of an RPC with copy reads it through rpcErrorMessage / rpcErrorCode", () => {
    expect(findUnwired(calls, COPY, source)).toEqual([]);
  });

  it("no copy or allowlist entry names a code the RPC does not raise, or an RPC no client calls", () => {
    const stale: string[] = [];
    for (const [table, entries] of [["RPC_ERROR_COPY", SHARED], ["ADMIN_RPC_ERROR_COPY", ADMIN], ["SELLER_DELIVERY_RPC_ERROR_COPY", SELLER_DELIVERY], ["MEETUP_RPC_ERROR_COPY", MEETUP], ["DONATE_RPC_ERROR_COPY", DONATE], ["BUNDLE_RPC_ERROR_COPY", BUNDLE], ["PROFILE_RPC_ERROR_COPY", PROFILE], ["PROFILE_LINK_RPC_ERROR_COPY", PROFILE_LINK], ["HIRE_ME_RPC_ERROR_COPY", HIRE_ME], ["TRADE_RPC_ERROR_COPY", TRADE], ["GIFT_WISH_RPC_ERROR_COPY", GIFT_WISH], ["GIFT_WISH_OWN_RPC_ERROR_COPY", GIFT_WISH_OWN], ["SANTA_RPC_ERROR_COPY", SANTA], ["PRICE_ALERT_RPC_ERROR_COPY", PRICE_ALERT], ["JOB_VISIT_RPC_ERROR_COPY", JOB_VISIT], ["UNREACHABLE", UNREACHABLE]] as const) {
      for (const [rpc, codes] of Object.entries(entries)) {
        if (!calls.has(rpc)) stale.push(`${table}.${rpc}: no client calls this RPC`);
        for (const code of Object.keys(codes)) {
          if (!reachable.get(rpc)?.has(code)) stale.push(`${table}.${rpc}.${code}: not raised by ${rpc}'s latest definition or a BEFORE trigger on a table it writes`);
        }
      }
    }
    for (const [rpc, codes] of Object.entries(UNREACHABLE)) {
      for (const code of Object.keys(codes)) if (COPY[rpc]?.[code]) stale.push(`${rpc}.${code}: both mapped and allowlisted`);
    }
    expect(stale).toEqual([]);
  });

  it("every 'EXECUTE revoked from anon' reason is true of the migrations", () => {
    const wrong: string[] = [];
    for (const [rpc, codes] of Object.entries(UNREACHABLE)) {
      for (const [code, entry] of Object.entries(codes)) {
        if (entry.anonRevoked && !anonExecuteRevoked(rpc, MIGRATIONS)) wrong.push(`${rpc}.${code}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("done is final: no copy about a completed job sends anyone to support", () => {
    const offenders = Object.entries(COPY).flatMap(([rpc, codes]) =>
      Object.entries(codes)
        .filter(([code, text]) => /completed/.test(code) && /support/i.test(text))
        .map(([code]) => `${rpc}.${code}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe("admin-only RPC copy stays out of the shared table", () => {
  it("reads the admin-gated inventory (floor)", () => {
    // 2026-10-17 (main 37d9eaeb5): 34 client-called RPCs are admin-gated; the 17
    // that raise codes a screen words are in ADMIN_RPC_ERROR_COPY (payout holds,
    // bans, disputes, feature switches, Declutter review, category review, the
    // team thread).
    expect(adminGated.size).toBeGreaterThan(30);
    expect(Object.keys(ADMIN).length).toBeGreaterThan(15);
    expect(adminGated.has("rpc_settle_dispute_without_payment")).toBe(true);
    expect(adminGated.has("send_team_reply")).toBe(false);
  });

  it("every admin-gated RPC's copy is in ADMIN_RPC_ERROR_COPY, not RPC_ERROR_COPY", () => {
    const misplaced = [...adminGated].filter((rpc) => SHARED[rpc]).map((rpc) => `${rpc}: admin-gated, mapped in the shared RPC_ERROR_COPY`);
    expect(misplaced, "Move it to src/components/admin/adminRpcErrorCopy.ts: the shared table is on every signed-in first screen.").toEqual([]);
  });

  it("ADMIN_RPC_ERROR_COPY holds only admin-gated RPCs, and no RPC is in both tables", () => {
    const wrong = Object.keys(ADMIN).filter((rpc) => !adminGated.has(rpc)).map((rpc) => `${rpc}: in the admin table but its definition has no admin gate`);
    const both = Object.keys(ADMIN).filter((rpc) => SHARED[rpc]).map((rpc) => `${rpc}: in both tables`);
    expect([...wrong, ...both]).toEqual([]);
  });
});

describe("the checks can fail (the original bug, pinned)", () => {
  // The Cancel job handler as it stood before this guard: its own regex for
  // the one code it knew, no shared copy.
  const ORIGINAL_ACTIVE_JOB_SECTION = `
    const handleAbort = async () => {
      const { data, error } = await supabase.rpc("helper_abort_job", { p_job_id: id, p_reason: r });
      if (error) {
        toast.error(
          /not_abortable/.test(error.message)
            ? "This job has already moved on. Refresh the page and take another look."
            : "We couldn’t send that. Check your connection and try again.",
        );
      }
    };`;

  it("an RPC code with no copy and no allowlist entry is reported", () => {
    const withoutCompleted: CopyTable = {
      ...COPY,
      helper_abort_job: { not_abortable: "This job has already moved on. Refresh the page and take another look." },
    };
    const onlyAbort = new Map([["helper_abort_job", inventory.get("helper_abort_job")!]]);
    expect(findUnmapped(onlyAbort, withoutCompleted, UNREACHABLE)).toContain(
      "helper_abort_job: 'job_already_completed' (raised by open_dispute_as)",
    );
  });

  it("a call site that matches codes inline instead of reading the shared copy is reported", () => {
    const file = "src/pages/jobs/appliedJobCard/ActiveJobSection.tsx";
    const sites = new Map([["helper_abort_job", [{ file, line: 3 }]]]);
    expect(findUnwired(sites, COPY, () => ORIGINAL_ACTIVE_JOB_SECTION)).toEqual([
      `${file}:3 calls helper_abort_job 1x but reads its copy 0x`,
    ]);
  });

  it("a second call added beside a wired one is reported", () => {
    const text = `
      const a = await supabase.rpc("mark_helper_arrival", {});
      toast.error(rpcErrorMessage("mark_helper_arrival", a.error) ?? "x");
      const b = await supabase.rpc("mark_helper_arrival", {});
      toast.error("Couldn’t mark you arrived. Try again.");`;
    const sites = new Map([["mark_helper_arrival", [{ file: "f.tsx", line: 2 }, { file: "f.tsx", line: 4 }]]]);
    const copy: CopyTable = { mark_helper_arrival: { job_not_found: "This job no longer exists." } };
    expect(findUnwired(sites, copy, () => text)).toEqual(["f.tsx:2,4 calls mark_helper_arrival 2x but reads its copy 1x"]);
  });

  it("a RAISE quoted in a SQL comment is not a code, a real one is", () => {
    expect(raisedCodes("-- RAISE EXCEPTION 'quoted_in_a_comment';\nRAISE EXCEPTION 'real_code' USING HINT = 'x';")).toEqual([
      "real_code",
    ]);
    expect(raisedCodes("RAISE EXCEPTION 'job not found';")).toEqual([]);
  });
});

// Deleting the copy for a code a client-called RPC really raises must be seen.
// Both sides are DERIVED — call sites from the TypeScript AST of src/, codes
// from the newest migration definition of each RPC and everything it calls —
// and both are floored above (calls > 50, inventory > 15), so an inventory that
// went blind fails loudly instead of passing on an empty set.
// SOURCE-TEXT ONLY: the migrations are the oracle, never prod's pg_get_functiondef.
// @mutate src/lib/lifecycleErrorCopy.ts | job_already_completed: "This job was just marked complete, so it can't be cancelled.",\n | 
// An admin RPC's copy is held to the same rule: deleting one admin code's words fails the unmapped check.
// @mutate src/components/admin/adminRpcErrorCopy.ts |     dispute_has_payment: "This job has a payment on file, so the split has to move it. Use Retry settlement.",\n |
// Putting an admin RPC's copy back in the shared table fails the which-table check.
// @mutate src/lib/lifecycleErrorCopy.ts |   send_team_reply: {\n |   admin_list_signup_leads: { admin_only: "Only admins can see sign-up leads." },\n  send_team_reply: {\n
