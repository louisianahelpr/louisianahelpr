/**
 * Q348 — are_users_blocked answers only for one of the pair (or a server).
 *
 * WHAT WAS BROKEN (prod, 2026-09-24/26): the function is SECURITY DEFINER and
 * EXECUTE-granted to authenticated, so any signed-in user could RPC it for two
 * third parties and learn whether one had blocked the other. It cannot be
 * revoked from authenticated: three RLS policies call it as the invoking role.
 *
 * THE FIX (20260926034721): answer only when auth.uid() is one of the pair or
 * is_server_context(); otherwise NULL, the same for every pair.
 *
 * WHY THE CALLER INVENTORY IS PINNED: the fix is safe only because every live
 * caller passes the signed-in user as one of the pair (enumerated from
 * pg_proc/pg_policies, 2026-09-26; see the migration header). A NEW caller
 * that asks about two other people would silently get NULL, so it fails
 * "the caller inventory is exact" until someone checks it passes a party.
 *
 * Behavioural proof, red-before/green-after, 3x replay:
 * scripts/probes/are-users-blocked-party.pglite.mjs.
 */
//
// Registered mutations - each turns this guard RED on its own:
//   Dropping the party rule restores the third-party oracle.
// @mutate supabase/migrations/20260926034721_are_users_blocked_party_only.sql |     WHEN COALESCE(auth.uid() IN (_user_a, _user_b), false) |     WHEN true
//   Dropping the trigger arm lets a system message cross a block (review F1).
// @mutate supabase/migrations/20260926034721_are_users_blocked_party_only.sql |       OR pg_trigger_depth() > 0 | 
//   Re-granting anon.
// @mutate supabase/migrations/20260926034721_are_users_blocked_party_only.sql | FROM PUBLIC, anon; | FROM PUBLIC;
import { describe, it, expect } from "vitest";
import { join, relative } from "node:path";
import { readFileSync } from "node:fs";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";

const MIG_DIR = join(process.cwd(), "supabase/migrations");

// Functions whose effective definition calls are_users_blocked (pg_proc on
// prod matched the first 9, 2026-09-27, incl. the two series RPCs;
// insert_job_status_system_message joins in 20261003183349). The RPC-style ones
// pass auth.uid() as one argument, or pin one to auth.uid() before the call; the
// three triggers (enforce_block_on_message_insert, enforce_application_job_state,
// insert_job_status_system_message) get the real answer through the
// pg_trigger_depth() arm, because insert_job_status_system_message inserts
// messages between two people neither of whom is auth.uid().
const EXPECTED_CALLERS = [
  "accept_application",
  "accept_group_application",
  // Continue another day (20261101231015): the caller (auth.uid()) and the job's other party (poster or Helpr).
  "answer_job_continue_day",
  // Job visits (20261209235000): (the job's poster, the visit's Helpr) only after the caller was proven one of the two
  // (a stranger gets visit_not_found first).
  "answer_job_visit",
  // Quotes on jobs (20261015091114): each sets v_uid := auth.uid() and passes
  // it, or a party it has just pinned to it, as one argument.
  // book_accepted_quote / get_quotes_for_request: v_uid is the poster (checked
  // against the request) vs the quoter. list_open_quote_requests /
  // submit_job_quote: the request's poster vs v_uid. respond_to_job_quote: the
  // poster vs the quoter, after v_uid is checked to be one of the two.
  "book_accepted_quote",
  "can_send_message_to_in_job",
  // Both pass v_uid := auth.uid() (never reassigned) as one argument
  // (20260927012806): the claimer vs the poster, and the poster vs the offeree.
  "claim_series_dates",
  // Q1185 (20261003214350): the direct offer's offeree vs its poster. Through
  // respond_to_direct_offer the offeree IS auth.uid(); through the profiles
  // trigger that completes a pending accept it is a server context at trigger
  // depth, which the party rule answers for (PGlite D6).
  "complete_direct_offer_accept",
  // Declutter slice 1 (20261014193955): v_uid := auth.uid() is one argument,
  // the item's seller the other (a blocked pair cannot watch or ask, B17).
  "declutter_ask_question",
  // Auto-offer new savers (20261126002822): a trigger on the saver's own watchlist insert; the pair (NEW.user_id = the
  // saver, the saved listing's seller), so both are parties to the offer it opens.
  "declutter_auto_offer_new_saver",
  "declutter_checkout_free",
  // Declutter slice 3 (20261014210518): lock_buyable_item gets p_buyer =
  // v_uid := declutter_assert_member() (auth.uid()) from make_offer / buy_now;
  // respond_offer passes the thread's two parties, one of whom is v_uid
  // (the thread is found by buyer_id = v_uid OR seller_id = v_uid);
  // start_checkout passes (p_seller_id, v_uid).
  // Declutter slice 5 (20261017055505): each passes v_uid := auth.uid() (the
  // quoting buyer; the Helpr finding or taking a task) as one argument, the
  // seller / the task's buyer or seller the other.
  "declutter_delivery_quote",
  // A3-8 / A2-18 (20261028210552): the tip line checks the order's buyer against the delivery's own Helpr
  // (helpr_tasks.helpr_id of the order's task), both parties to that delivery, as helpr_task_tip_start does.
  "declutter_delivery_tip_open",
  // Q4-64 FTU-0714 (20261204073355): v_uid := auth.uid() (the asker, NULL returns first) and the free item's seller.
  "declutter_free_no_times_seen",
  // The Free change (Q2487, 20261030064021): the caller (declutter_assert_member() / auth.uid()) and the seller or asker.
  "declutter_free_requests_for_item",
  // F389 (20261112060000): the storage helper's 'talk' write rule requires the caller to be the order's buyer or seller
  // (o.buyer_id = v_uid OR o.seller_id = v_uid) in the same EXISTS, then are_users_blocked(o.buyer_id, o.seller_id).
  "declutter_handover_photo_access",
  "declutter_item_pickup_places",
  // DEC-065 (20261213071635): (v_uid := auth.uid(), v_seller), only for a member caller.
  "declutter_item_seller_delivery_terms",
  // FTUD-139 (20261212020643): the item's seller and the caller ((SELECT auth.uid()), signed out skips the check).
  "declutter_item_sold_visible",
  "declutter_lock_buyable_item",
  // Manager mode (20261101181005): offer passes v_uid := auth.uid() (the seller) and the manager she names;
  // respond passes v_uid (checked to be the grant's manager_id) and the grant's seller.
  "declutter_manager_offer",
  "declutter_manager_respond",
  // The paid-order chat (20261030004216, D2-1): the caller must be the order's buyer or seller (declutter_order_side), and
  // each passes the order's own pair (o.buyer_id, o.seller_id), so the caller is always one party.
  "declutter_my_order_talks",
  // I have this's listing read (20261030221255): v_uid and the Wanted post's owner, as in the browse below.
  "declutter_my_reply_listings",
  // Wanted photos and replies (20261030064727, B82): v_uid := auth.uid() (the poster reading the replies to their own posts) and each reply's seller.
  "declutter_my_wanted",
  // The handover chat (20261028235249, #3730): v_uid := auth.uid() (the caller is one of the pair), then are_users_blocked(buyer, seller).
  "declutter_open_handover_talk",
  // The paid-order chat view: declutter_order_side(o.buyer_id, o.seller_id, auth.uid()) must name a side first.
  "declutter_order_talk_view",
  // The Free change (Q2487, 20261030064021): the caller (declutter_assert_member() / auth.uid()) and the seller or asker.
  "declutter_pick_free_request",
  // Price-drop alerts (20261027204745, Train D): an AFTER UPDATE trigger on declutter_items passes the
  // pair (the watcher, the item's seller); neither is necessarily auth.uid() (the evening sweep lowers
  // prices as service_role) and it gets the real answer through the pg_trigger_depth() > 0 arm.
  "declutter_price_drop_alert",
    "declutter_question_notice",
    "declutter_question_tells_manager",
  // The Free change (Q2487, 20261030064021): the caller (declutter_assert_member() / auth.uid()) and the seller or asker.
  "declutter_request_free",
  "declutter_respond_offer",
  // Moving-out mode (20261016053625): declutter_seller_moving_sale passes
  // (v_uid := auth.uid(), p_seller_id), so the caller is always one party.
  "declutter_seller_delivery_offer",
  "declutter_seller_moving_sale",
  // Porch places (D-NEW14, 20261030164712): both pass (p_seller_id, v_uid := declutter_assert_member(...)).
  "declutter_seller_porch_places",
  // The handover chat: the caller is the talk's buyer or seller (the row is read WHERE buyer_id = v_uid OR seller_id = v_uid).
  "declutter_send_handover_message",
  // The paid-order chat: membership is checked first (buyer_id = v_uid OR seller_id = v_uid), then are_users_blocked(o.buyer_id, o.seller_id).
  "declutter_send_order_message",
  // Declutter top 5 #1 (20261120010630): the pair (each saver, the caller as seller: declutter_assert_member() / auth.uid()).
  "declutter_send_saver_offer",
  "declutter_set_porch_place",
  "declutter_set_watch",
  "declutter_start_checkout",
  // Trades (20261106163703): service role only; its two callers pass (wanted item's seller, p_buyer) where p_buyer is
  // v_uid (declutter_offer_swap) or the trade's buyer while the caller is its seller (declutter_respond_swap accept).
  "declutter_swap_items_ok",
  // Declutter Wanted public replies (20261021031757, board 117): v_uid := declutter_assert_member(true)
  // is one argument, the Wanted post's owner (w.user_id) the other, in both the browse and the reply.
  "declutter_wanted_browse",
  // 20261206172031 (Q1-26 DEC-414): the alert's post read passes v_uid (declutter_assert_member) and w.user_id, both parties.
  "declutter_wanted_for_answer",
  "declutter_wanted_point_free",
  "declutter_wanted_reply",
  "direct_accept_block_reason",
  "enforce_application_job_state",
  "enforce_block_on_message_insert",
  // Q739 (20261004162818): the poster's copy of an application hides a Helpr
  // blocked with them, as the applications policy does. export_my_data is
  // EXECUTE for service_role only (the export edge function, after it resolves
  // the caller), so auth.uid() is NULL there and the server context gets the
  // real answer for (helper, the exporting user).
  "export_my_data",
  // Q2008 (20261104062747): me.user_id is auth.uid() (the caller), each opted-in Helpr the other party.
  "get_helprs_near_me",
  "get_my_saved_helpers",
  "get_quotes_for_request",
  // "On your way" (20261027200024, Train D): v_uid := helpr_task_assert_helpr() (auth.uid()) is one
  // argument, the candidate task's buyer (customer_id) or seller (pickup_contact_id) the other.
  "helpr_route_suggestions",
  "helpr_task_accept",
  // Slice 5 (lh-authz-rls #8): an open task's view repeats open_near's check, (the caller, the buyer / the seller).
  // Go online (20261027203030, Train D): the AFTER INSERT trigger on helpr_tasks passes (an online
  // Helpr, the new task's buyer / seller); neither is necessarily auth.uid()
  // and it gets the real answer through the pg_trigger_depth() > 0 arm.
  // DEC-207 (20261210130000): the buyer's review of the delivery Helpr; v_uid := auth.uid() (the task's customer) is one
  // argument, the task's helpr_id the other.
  "helpr_task_leave_review",
  "helpr_task_offer_online",
  "helpr_task_pickup_windows", // 20261028232930: the Helpr's Accept picker; passes the caller (v_uid) as one side
  "helpr_task_review_open", // DEC-207 (20261210130000): the same pair as helpr_task_leave_review, read before the stars show
  "helpr_task_same_pickup_slot", // 20261030152601: the same filter on the Accept card; passes the caller (v_uid) as one side
  // sorted below: "helpr_task_talk_view" (20261228102835) says a block shut the reader out: v_uid := auth.uid() is one argument,
  // proven a party of the task first (task_not_found), each other person of the task the other; never who blocked whom.
  "helpr_task_send_message", // 20261031231948 (BUY-36, the delivery chat): v_uid := auth.uid() is one argument, a party of the task the other
  // Delivery tips (Q2453, 20261028014848): v_uid := auth.uid() (the delivery's buyer) is one argument,
  // the delivery's Helpr (t.helpr_id) the other.
  "helpr_task_talk_view",
  "helpr_task_tip_start",
  "helpr_task_view",
  "helpr_tasks_open_count", // audit 1c D3-6 (20261030044539): open_near's check, (the caller, the buyer / the seller)
  "helpr_tasks_open_near",
  // Q713 (20261003183349): the AFTER UPDATE OF status trigger skips a thread
  // participant blocked with the poster. Neither is necessarily auth.uid() (the
  // Helpr may be the one moving the status), and it gets the real answer the
  // same way enforce_block_on_message_insert does: pg_trigger_depth() > 0.
  "insert_job_status_system_message",
  // CMP-4 (20261101065105): (the Helpr, the job's poster). Its callers are the
  // poster's own instant_book_candidates and rpc_instant_book (customer_id =
  // auth.uid(), checked first), so one side is always the caller.
  "instant_book_block_reason",
  // Board 66/172 s4 (20261021111723): the BEFORE INSERT OR UPDATE trigger on
  // jobs passes two parties, (a.helper_id, OLD.customer_id): the pending
  // applicant and the job's poster, so it never asks about a third person. It
  // gets the real answer through the pg_trigger_depth() > 0 arm; a NULL would
  // only hold that applicant's edit notice back.
  "jobs_crew_offer_takes_a_spot", // a funding trigger: the poster and the Helpr they offered the spot to
  "jobs_open_edit_tells_applicants",
  "list_open_quote_requests",
  // The application notice (20261021174935) names the applicant only when neither has blocked the other:
  // a trigger, it passes both parties (NEW.helper_id, the job's owner) and reads the pg_trigger_depth() arm.
  "notify_on_application",
  "notify_poster_on_application_withdrawn", // F297: (OLD.helper_id, the job's poster), both parties
  "offer_series_dates",
  // Continue another day (20261101231015): the caller (auth.uid()) and the job's other party (poster or Helpr).
  "propose_job_continue_day",
  // Quote hire on pay (20261018155222): the AFTER UPDATE OF payment_status
  // trigger asks (the quoter, the job's poster) before it sends the quoter an
  // "Accept to start" notice. Neither is auth.uid() (the webhook writes the
  // payment as service_role); it gets the real answer through the
  // pg_trigger_depth() > 0 arm, and a NULL would only hold the notice back.
  "quote_job_funded_hires_quoter",
  // Homes A-H1 (20261106182837): open_talk passes v_uid := auth.uid() vs the listing's owner; talk_view and
  // send_talk_message pass (the talk's member, the listing's owner) only after home_talk_side(talk, auth.uid())
  // refused a caller who is neither, so the caller is always one of the two.
  // A tenancy's chat (20261228141836): (the tenant, the landlord) only after a caller who is neither got tenancy_not_found.
  "rentals_open_home_talk",
  "rentals_open_talk",
  "rentals_send_talk_message",
  "rentals_talk_view",
  // Job visits (20261209235000): (the job's poster, v_uid := auth.uid()).
  "request_job_visit",
  "respond_to_direct_offer",
  "respond_to_job_quote",
  // Shops M1 (20261018164442): each passes v_uid := auth.uid() as one
  // argument: the maker vs the order's buyer (accept), the buyer vs the shop's
  // owner (order terms, request order).
  "rpc_hire_target_by_handle", // B113 Hire me (20261104143437): are_users_blocked(v_me := auth.uid(), v_target)
  // Shops preorders (20261108184654): the checkout webhook's mark_order_held asks about (the order's buyer, its seller);
  // EXECUTE is service_role only (stripe-webhook), so is_server_context() is true and a blocked pair cancels the hold.
  // JOB-500 (20261221202002): pairs the signed-in poster with each person it lists.
  "series_offer_candidates",
  "shop_custom_request_photo_paths", // SHO-327 (20261222070303): (the request's buyer, its shop's owner), two parties, service_role
  "shop_custom_request_sweep", // S045 (20261112091830): the cron; (the request's buyer, its shop's owner), two parties, service_role
  "shop_items_tell_followers", // L92 follow alerts (20261112070000): a trigger; (the follower, the shop's owner), two parties
  "shop_mark_order_held",
  "shop_orders_custom_request_reopen", // S2-020 (20261112224850): a trigger; (the request's buyer, its shop's owner), two parties
  // SHO-241 (20261216120300): the signed-in shop owner's own waiting requests; s.owner_id = auth.uid(), always a party.
  "shop_requests_awaiting_me",
  // SHO-482 (20261221210810): prices sent to the signed-in buyer; r.buyer_id = auth.uid(), always a party.
  "shop_specials_tell_followers", // SHO-502 a followed shop's special (20261221210909): a trigger; (the follower, the shop's owner), two parties
  "shop_steps_awaiting_me",
  "shops_accept_order",
  // SHO-036 (20261207103734, restated 20261207112408): the soft close tells each open request's buyer, skipping a
  // blocked pair with are_users_blocked(r.buyer_id, v_uid); v_uid := auth.uid() is the shop's owner, always a party.
  "shops_close_my_shop",
  // Shops custom orders (20261106202917, 20261106205852): send/quote/order pass v_uid := auth.uid() vs the
  // shop's owner or the request's buyer; decline and my_custom_requests pass (the request's buyer, its shop's
  // owner) only for a caller who is one of the two (decline refuses anyone else; the list filters on the caller).
  "shops_decline_custom_request",
  // Shop reviews (20261206172033, SHO review block): shops_leave_review and shops_my_order_review set
  // v_uid := auth.uid(), require it to be the order's buyer or the shop's owner, and pass it with the other side.
  // SHO-159 (20261216121000): passes v_uid := auth.uid() vs the shop's owner; blocked reads as not found.
  "shops_get_shop",
  "shops_leave_review",
  "shops_my_custom_requests",
  "shops_my_order_buyer_names",
  "shops_my_order_review",
  // Q1947 (20261105225245): open_order_talk passes (the order's buyer, the shop's owner) only after refusing a caller
  // who is neither (order_not_found), so the caller is always one of the two.
  "shops_open_order_talk",
  // S2-018 (20261112223654): open_request_talk passes (the request's buyer, the shop's owner) after refusing a caller who
  // is neither (request_not_found), so the caller is always one of the two.
  "shops_open_request_talk",
  // Shops H1 (20261105185006): open_talk passes v_uid := auth.uid() vs the shop's owner; talk_view and
  // send_talk_message pass (the talk's buyer, the shop's owner) only after shop_talk_side(talk, auth.uid())
  // refused a caller who is neither, so the caller is always one of the two.
  "shops_open_talk",
  "shops_order_custom_quote",
  "shops_order_terms",
  "shops_quote_custom_request",
  // Shops digital downloads (20261108185110): request_digital_order passes v_uid := auth.uid() vs the shop's owner, as
  // request_order.
  "shops_request_digital_order",
  "shops_request_order",
  // Shops preorders (20261108184654): request_preorder passes v_uid := auth.uid() vs the shop's owner, as request_order.
  "shops_request_preorder",
  "shops_send_custom_request",
  "shops_send_talk_message",
  // SHO-335 b (20261217022201): switching custom orders off tells each open request's buyer, skipping a blocked pair with
  // are_users_blocked(r.buyer_id, v_uid); v_uid is the shop's owner (shops_assert_owner_eligible), always a party.
  "shops_set_custom_orders",
  // SHO-159 (20261216121000): passes v_uid := auth.uid() vs the shop's owner; blocked reads as not found.
  "shops_set_follow",
  // SHO-159 (20261216121000): passes v_uid := auth.uid() vs the shop's owner; blocked reads as not found.
  "shops_shop_items",
  // SHO-159 (20261216121000): passes v_uid := auth.uid() vs the shop's owner; blocked reads as not found.
  "shops_shop_reviews",
  "shops_talk_view",
  "submit_job_quote",
  // Unread-message reminders (20261101200929): asks about the sender vs the
  // recipient, neither of whom is auth.uid(). EXECUTE is service_role only and
  // it runs from pg_cron, so is_server_context() is true and it gets the real
  // answer; a NULL would only skip the reminder (COALESCE(..., false) keeps it).
  "sweep_declutter_talk_reminders",
  // Homes chat unread reminders (20261228141836): the same shape (the chat's member vs its owner, neither is auth.uid());
  // service_role only, run from the same cron, so is_server_context() answers.
  "sweep_home_talk_reminders",
  // Shop chat unread reminders (20261206172129): the same shape as the Declutter sweep (buyer vs shop owner, neither is
  // auth.uid()); service_role only, run from the sweep-unread-message-reminders cron, so is_server_context() answers.
  "sweep_shop_talk_reminders",
];

describe("Q348: are_users_blocked refuses a third-party pair", () => {
  const defs = effectiveDefs(MIG_DIR);
  const def = defs.get("are_users_blocked");
  const body = blankSqlComments(def?.stmt ?? "");

  it("the inventory is real", () => {
    expect(defs.size).toBeGreaterThan(100);
    expect(def, "are_users_blocked has no definition in the migrations").toBeTruthy();
  });

  it("the newest definition answers only for a party or a server context, before it reads user_blocks", () => {
    const rule = body.search(
      /when\s+coalesce\(\s*auth\.uid\(\)\s+in\s*\(\s*_user_a\s*,\s*_user_b\s*\)\s*,\s*false\s*\)\s+or\s+public\.is_server_context\(\)\s+or\s+pg_trigger_depth\(\)\s*>\s*0\s+then/i,
    );
    const read = body.search(/from\s+public\.user_blocks/i);
    expect(rule, `newest definition (${def?.file}) has no party rule`).toBeGreaterThan(-1);
    expect(read).toBeGreaterThan(rule);
    // No ELSE branch that could answer: a non-party gets NULL.
    expect(body.slice(rule, body.search(/\bend\s*;/i))).not.toMatch(/\belse\b/i);
  });

  it("the newest migration touching its grants revokes PUBLIC and anon", () => {
    const grantFiles = migrationFiles(MIG_DIR).filter((f) =>
      /on\s+function\s+public\.are_users_blocked/i.test(blankSqlComments(readFileSync(join(MIG_DIR, f), "utf8"))),
    );
    const newest = blankSqlComments(readFileSync(join(MIG_DIR, grantFiles[grantFiles.length - 1]), "utf8"));
    expect(newest).toMatch(/revoke\s+all\s+on\s+function\s+public\.are_users_blocked\(uuid,\s*uuid\)\s+from\s+public,\s*anon/i);
  });

  it("every policy that calls it pins one argument to auth.uid() in the same statement", () => {
    // A policy asking about two OTHER users would get NULL, which a USING or
    // WITH CHECK reads as not-true: it would silently hide rows / refuse writes.
    let policies = 0;
    for (const f of migrationFiles(MIG_DIR)) {
      const sql = blankSqlComments(readFileSync(join(MIG_DIR, f), "utf8"));
      for (const m of sql.matchAll(/create\s+policy[\s\S]*?;/gi)) {
        if (!/are_users_blocked\s*\(/i.test(m[0])) continue;
        policies++;
        expect(m[0], `${f}: policy calls are_users_blocked without auth.uid()`).toMatch(/auth\.uid\(\)/i);
      }
    }
    expect(policies).toBeGreaterThan(2);
  });

  it("RPC callers outside SQL are exact (server-role edge functions and the dead client wrapper)", () => {
    const hits: string[] = [];
    for (const file of walkSource([join(process.cwd(), "src"), join(process.cwd(), "supabase/functions")])) {
      if (/\.test\.|\/test\//.test(file)) continue;
      if (/rpc\(\s*["'`]are_users_blocked["'`]/.test(readFileSync(file, "utf8"))) hits.push(relative(process.cwd(), file));
    }
    // charge-recurring-visits calls it with the service key (a server context,
    // real answer). userBlocks.ts has 0 callers (Q348 note); a signed-in call
    // about someone else gets NULL there, never the answer.
    expect(hits.sort()).toEqual(["src/lib/userBlocks.ts", "supabase/functions/charge-recurring-visits/index.ts"]);
  });

  it("the caller inventory is exact (a new caller must be checked to pass a party)", () => {
    const callers = [...defs.entries()]
      .filter(([name, d]) => name !== "are_users_blocked" && /are_users_blocked\s*\(/i.test(blankSqlComments(d.stmt)))
      .map(([name]) => name)
      .sort();
    expect(callers.length).toBeGreaterThan(5);
    expect(callers).toEqual(EXPECTED_CALLERS);
  });
});
