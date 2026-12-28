/**
 * Q345 — no hire across a block, on EVERY hire RPC.
 *
 * WHAT WAS BROKEN (prod, 2026-09-24): Q341 refused new applications across a
 * block and hid blocked applicants from the poster, but an application filed
 * BEFORE the block stayed pending, and accept_application /
 * accept_group_application (SECURITY DEFINER, take the application id) never
 * looked at user_blocks — so it was still hireable by id.
 *
 * THE INVENTORY is derived from the migrations, not listed by hand: every
 * function whose EFFECTIVE definition hires someone — sets an application or
 * job to 'accepted', or inserts a group_job_helpers seat. On prod (pg_proc,
 * 2026-09-24) that same pattern matched exactly these three. Each must refuse
 * with applicant_blocked BEFORE its first hiring write, and each code must have
 * role-neutral copy that does not say who blocked whom.
 *
 * A new hire RPC fails "the hire-RPC inventory is exact" until it is added here
 * AND carries the check. Behavioural proof, red-before/green-after, 3x replay:
 * scripts/probes/hire-across-block.pglite.mjs.
 */
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { effectiveDefs, migrationFiles } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";

const MIG_DIR = join(process.cwd(), "supabase/migrations");

const HIRE_WRITE =
  /update\s+(public\.)?applications\s+set\s+status\s*=\s*'accepted'|insert\s+into\s+(public\.)?applications[^;]*'accepted'|insert\s+into\s+(public\.)?group_job_helpers|set\s+status\s*=\s*'accepted'/i;

// claim_series_dates (20260927012806, Q407 5): taking over a VACATED series
// visit stamps it accepted and inserts an accepted application, so it hires.
// complete_direct_offer_accept (20261003214350, Q1185) holds the direct
// offer's hiring writes that respond_to_direct_offer used to make itself.
// respond_to_job_quote (20261015091114, quotes on jobs): an accept agrees the
// quote at its price, which is the hire (book_accepted_quote then offers the
// job to that quoter and refuses across a block too).
// shops_accept_order (20261018164442, Shops M1): a maker accepting a held
// order (status 'accepted') hires the maker for the buyer's order; a block
// between them since the order was sent is refused before any write.
const EXPECTED = ["accept_application", "accept_group_application", "claim_series_dates", "complete_direct_offer_accept", "respond_to_job_quote", "shops_accept_order"];

/**
 * Hire RPCs a client reaches only through an EDGE function, whose refusal comes
 * back to the screen as the bare code: their words live in that section's code
 * table, not RPC_ERROR_COPY (rpcErrorCopyCoverage would call a shared-table
 * entry stale: no client .rpc() calls them).
 */
const EDGE_COPY: Record<string, Record<string, string>> = {
  // shop-checkout { action: "accept" } runs it as the maker and answers
  // { error: code }; shopsErrorMessage words it from SHOPS_ERROR_COPY.
  shops_accept_order: SHOPS_ERROR_COPY,
};

/**
 * Hire functions no client can call (EXECUTE revoked from authenticated): the
 * client reaches each only through its door RPCs, and each door must refuse
 * across a block BEFORE calling it and carry the copy. Two-way with EXPECTED.
 */
const INTERNAL_HIRES: Record<string, string[]> = {
  // Q1185: shared by respond_to_direct_offer's ready path and the profiles
  // trigger that completes a pending accept (which skips blocked pairs).
  complete_direct_offer_accept: ["respond_to_direct_offer"],
};

/**
 * Hire functions the Stripe WEBHOOK runs, never a member: a RAISE there would leave the card hold neither used nor
 * released, so each refuses a blocked pair by returning 'cancel_hold' (the webhook releases the hold, nothing is
 * charged) BEFORE its first hiring write. Two-way with the inventory, like EXPECTED.
 */
const CANCEL_HOLD_HIRES: Record<string, string> = {
  // 20261108184654 (Shops preorders): a paid preorder is accepted at the hold (the shop said yes when it opened the
  // preorder); a block made while the buyer was paying sends the hold back instead (service_role only).
  shop_mark_order_held: "accepts a preorder at the hold; a blocked pair gets cancel_hold",
};

/**
 * Offers made by a TRIGGER on the money write, where a RAISE would undo the payment: a blocked pair is skipped (no
 * application, no seat) BEFORE the first hiring write, never refused with an error. Two-way with the inventory.
 */
// @two-way src/test/hireRefusedAcrossBlock.test.ts:a SKIPS_BLOCKED_PAIR entry no longer matches HIRE_WRITE
const SKIPS_BLOCKED_PAIR: Record<string, string> = {
  // 20261228081332 (JPO-16): a paid crew job's direct offer becomes one unanswered seat; a blocked pair gets no seat and
  // the poster is told, in the same words as any other reason, that the Helpr can't take it. Behaviour:
  // src/test/pglite/crewDirectOffer.pglite.mjs.
  jobs_crew_offer_takes_a_spot: "an offered crew seat; a blocked pair is skipped",
};

/**
 * Functions whose body matches HIRE_WRITE but hire nobody, with why. Two-way:
 * each must still match (else it is stale here).
 */
const NOT_HIRES: Record<string, string> = {
  // 20261108185110 (Shops digital downloads): sets a paid download's shop_orders.status = 'accepted' (nobody accepts a
  // file). It hires no one and writes no application or roster row; a block between buyer and shop already refuses
  // the order at shops_request_digital_order (are_users_blocked -> shop_not_found).
  shop_digital_mark_paid: "a paid Shops download's order row, not a hire",
  // 20261222200302 (SHO-263): the buyer's problem report in the 24 hours after a handover puts the shop order back to
  // 'accepted' so its unsent pay waits for an admin. The order was accepted, and block-checked, long before; a buyer
  // must be able to report a problem on what they paid for even after a block.
  shops_report_problem_after_handover: "reopens a handed-over Shops order to report a problem; hires no one",
  // 20261007113957 (Q1254): sets job_detail_change_requests.status =
  // 'accepted' (the outcome of an agreed change to a booked job's details);
  // it hires no one and writes no application or roster row.
  // 20261014210518 (Declutter slice 3): marks a Declutter OFFER accepted (a
  // sale of a used item, not a job hire); its callers refuse a blocked pair
  // first (declutter_lock_buyable_item / declutter_respond_offer:
  // are_users_blocked -> item_not_found).
  declutter_take_item: "accepts a Declutter offer (an item sale); hires no one",
  // 20261017055505 (Declutter slice 5): a Helpr TAKES an open delivery task
  // (status 'accepted'); no application or roster row, and nobody hires them.
  // It refuses a blocked pair before the write (are_users_blocked with the
  // task's buyer or seller -> task_not_found, which says nothing of a block).
  // 20261106163703 (Declutter trades): accepts a TRADE offer (an item-for-item swap, not a job hire); the
  // block is checked first, in declutter_swap_items_ok (are_users_blocked(seller, buyer) -> item_not_found).
  declutter_respond_swap: "accepts a Declutter trade offer (an item swap); hires no one",
  // 20261106205852 (Shops custom orders 1b): an AFTER UPDATE trigger on shop_orders marks the custom request
  // accepted when its order's hold is placed; no application or roster row. The order itself was refused across a
  // block by shops_order_custom_quote (are_users_blocked(v_uid, s.owner_id) -> shop_hidden) before it existed.
  shop_orders_custom_request_accepted: "marks a Shops custom request accepted when its order is held; hires no one",
  helpr_task_accept: "a Helpr takes a delivery task; no application, the block is checked first (task_not_found)",
  // 20261209235000 (job visits): sets job_visits.status = 'accepted' (the poster or Helpr agrees a time for the Helpr to
  // come SEE the job before applying or quoting); no application or roster row, the job stays open and nobody is
  // hired. The pair's block is checked first (are_users_blocked(poster, helper) -> users_blocked), and a block closes
  // the pair's live visits (trg_close_job_visits_on_block).
  answer_job_visit: "agrees a time to come see an open job before applying; hires no one, the block is checked first",
  settle_job_detail_change: "applies an agreed detail-change REQUEST (Q1500); hires no one",
  // 20260925154606 (Q407): an under-filled crew whose every HIRED member is
  // done is closed for staffing (open -> accepted) before the roll-up stamps
  // it done. It adds no one; every member on it was hired (and block-checked)
  // by accept_group_application.
  rpc_group_member_mark_done: "closes an under-filled crew's staffing; hires nobody",
  // 20261101031804 (JOBS-3): the crew no-show report runs rpc_group_member_mark_done's roll-up when the rest are
  // done (open -> accepted on an under-filled crew); it removes the no-show and adds no one.
  rpc_poster_report_member_no_show: "removes a no-show member and runs the crew roll-up; hires nobody",
  // 20261006225402 (Q1460): books a crew whose hiring has closed with the
  // members it already has (open -> accepted). It adds no one; every member on
  // it was hired (and block-checked) by accept_group_application.
  start_underfilled_crews: "books an under-filled crew with its already-hired members; hires nobody",
};

describe("Q345: every hire RPC refuses across a block", () => {
  const defs = effectiveDefs(MIG_DIR);
  // effectiveDefs does not model DROP FUNCTION; a function dropped in a file
  // after its last definition is not in the database (instant_book_claim,
  // dropped by 20260904034410, is the case that proves this matters).
  const droppedAfter = new Map<string, string>();
  for (const f of migrationFiles(MIG_DIR)) {
    const sql = blankSqlComments(readFileSync(join(MIG_DIR, f), "utf8"));
    for (const m of sql.matchAll(/drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?"?(\w+)"?/gi)) droppedAfter.set(m[1], f);
  }
  const hireFns = new Map<string, string>();
  const notHiresSeen = new Set<string>();
  const cancelHoldSeen = new Map<string, string>();
  const skipsSeen = new Map<string, string>();
  for (const [name, def] of defs) {
    const dropped = droppedAfter.get(name);
    if (dropped && dropped > def.file) continue;
    const body = blankSqlComments(def.stmt);
    if (HIRE_WRITE.test(body)) {
      if (NOT_HIRES[name]) notHiresSeen.add(name);
      else if (CANCEL_HOLD_HIRES[name]) cancelHoldSeen.set(name, body);
      else if (SKIPS_BLOCKED_PAIR[name]) skipsSeen.set(name, body);
      else hireFns.set(name, body);
    }
  }

  it("the inventory is real", () => {
    expect(defs.size).toBeGreaterThan(100);
    expect(hireFns.size).toBeGreaterThan(2);
    expect(droppedAfter.get("instant_book_claim"), "DROP FUNCTION parsing is blind").toBeTruthy();
  });

  it("the hire-RPC inventory is exact", () => {
    expect([...notHiresSeen].sort(), "a NOT_HIRES entry no longer matches HIRE_WRITE").toEqual(Object.keys(NOT_HIRES).sort());
    expect([...hireFns.keys()].sort()).toEqual(EXPECTED);
    expect([...cancelHoldSeen.keys()].sort(), "a CANCEL_HOLD_HIRES entry no longer matches HIRE_WRITE").toEqual(Object.keys(CANCEL_HOLD_HIRES).sort());
  });

  // @mutate supabase/migrations/20261228081332_crew_direct_offer_takes_a_spot.sql |        AND NOT public.are_users_blocked(v_helper, NEW.customer_id)\n |
  it("a trigger-made offer skips a blocked pair before its first hiring write, and no member can call it", () => {
    expect([...skipsSeen.keys()].sort(), "a SKIPS_BLOCKED_PAIR entry no longer matches HIRE_WRITE").toEqual(Object.keys(SKIPS_BLOCKED_PAIR).sort());
    for (const [name, body] of skipsSeen) {
      const check = body.search(/\bIF\b[^;]*?AND\s+NOT\s+public\.are_users_blocked\s*\(v_helper, NEW\.customer_id\)[^;]*?\bTHEN\b/i);
      expect(check, `${name} has no block check`).toBeGreaterThan(-1);
      expect(check).toBeLessThan(body.search(HIRE_WRITE));
      const sql = blankSqlComments(readFileSync(join(MIG_DIR, defs.get(name)?.file ?? ""), "utf8"));
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`));
    }
  });

  for (const name of Object.keys(CANCEL_HOLD_HIRES)) {
    it(`${name} returns cancel_hold on are_users_blocked before its first hiring write, and only service_role runs it`, () => {
      const body = cancelHoldSeen.get(name) ?? "";
      const check = body.search(/if\s+(public\.)?are_users_blocked\s*\([^;]*\)\s+then\s+update\s+public\.shop_orders\s+set\s+status\s*=\s*'expired'[\s\S]{0,600}?return\s+jsonb_build_object\('result',\s*'cancel_hold'/i);
      const write = body.search(HIRE_WRITE);
      expect(check, `${name} has no block check`).toBeGreaterThan(-1);
      expect(check).toBeLessThan(write);
      const file = defs.get(name)?.file ?? "";
      const sql = blankSqlComments(readFileSync(join(MIG_DIR, file), "utf8"));
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`));
    });
  }

  for (const name of [...hireFns.keys()].sort()) {
    it(`${name} raises applicant_blocked on are_users_blocked before its first hiring write`, () => {
      const body = hireFns.get(name) ?? "";
      const check = body.search(
        /if\s+(public\.)?are_users_blocked\s*\([^;]*\)\s+then\s+raise\s+exception\s+'applicant_blocked'/i,
      );
      const write = body.search(HIRE_WRITE);
      expect(check, `${name} has no block check`).toBeGreaterThan(-1);
      expect(check).toBeLessThan(write);
    });

    for (const door of INTERNAL_HIRES[name] ?? [name]) {
      it(`${door} has copy for applicant_blocked that does not say who blocked`, () => {
        const copy = EDGE_COPY[door]?.applicant_blocked ?? (RPC_ERROR_COPY as Record<string, Record<string, string>>)[door]?.applicant_blocked;
        expect(copy).toBeTruthy();
        expect(copy).not.toMatch(/block/i);
        expect(copy).not.toMatch(/\bhelpr\b|\bposter\b/i);
      });
    }
  }

  for (const [internal, doors] of Object.entries(INTERNAL_HIRES)) {
    for (const door of doors) {
      it(`${door} refuses across a block before it reaches ${internal}`, () => {
        const body = blankSqlComments(defs.get(door)?.stmt ?? "");
        const check = body.search(/if\s+(public\.)?are_users_blocked\s*\([^;]*\)\s+then\s+raise\s+exception\s+'applicant_blocked'/i);
        const call = body.indexOf(`public.${internal}(`);
        expect(check, `${door} has no block check`).toBeGreaterThan(-1);
        expect(call, `${door} no longer calls ${internal}`).toBeGreaterThan(-1);
        expect(check).toBeLessThan(call);
      });
    }
  }

  // book_accepted_quote offers the job to the quoter an accept already chose
  // (no HIRE_WRITE of its own), so it is pinned by name: a block made between
  // the accept and the booking is refused before the job is inserted.
  it("book_accepted_quote raises applicant_blocked on are_users_blocked before it inserts the job", () => {
    const body = blankSqlComments(defs.get("book_accepted_quote")?.stmt ?? "");
    const check = body.search(/if\s+(public\.)?are_users_blocked\s*\([^;]*\)\s+then\s+raise\s+exception\s+'applicant_blocked'/i);
    const insert = body.indexOf("public.quote_insert_job(");
    expect(check, "book_accepted_quote has no block check").toBeGreaterThan(-1);
    expect(insert, "book_accepted_quote no longer calls quote_insert_job").toBeGreaterThan(-1);
    expect(check).toBeLessThan(insert);
    expect((RPC_ERROR_COPY as Record<string, Record<string, string>>).book_accepted_quote?.applicant_blocked).toBeTruthy();
  });

  it("every internal hire function is in the inventory (two-way)", () => {
    for (const name of Object.keys(INTERNAL_HIRES)) expect(EXPECTED).toContain(name);
  });
});

// Each hire RPC's check removed, one at a time.
// @mutate supabase/migrations/20261222200306_sho070_home_food_waits_for_the_year.sql |     IF public.are_users_blocked(o.buyer_id, o.seller_id) THEN\n      UPDATE public.shop_orders SET status = 'expired' |     IF false THEN\n      UPDATE public.shop_orders SET status = 'expired'
// @mutate supabase/migrations/20261103032330_series_claim_takes_helpr_schedule_lock.sql |   IF public.are_users_blocked(v_job.customer_id, v_uid) THEN\n    RAISE EXCEPTION 'applicant_blocked'; |   IF false THEN\n    RAISE EXCEPTION 'applicant_blocked';
// @mutate supabase/migrations/20261103032329_solo_hire_takes_helpr_schedule_lock.sql | IF public.are_users_blocked(v_helper_id, v_job_customer) THEN | IF false THEN
// @mutate supabase/migrations/20261103025348_crew_seat_takes_helpr_schedule_lock.sql | IF public.are_users_blocked(v_job_customer, v_helper_id) THEN | IF false THEN
// @mutate supabase/migrations/20261209203135_unhireable_paid_booking_refunds_and_tells_poster.sql | IF public.are_users_blocked(auth.uid(), v_customer) THEN | IF false THEN
// @mutate supabase/migrations/20261228084542_hire_any_day_of_the_window_and_edit_notices.sql |   IF public.are_users_blocked(p_helper, v_customer) THEN |   IF false THEN
// @mutate supabase/migrations/20261226064903_quote_requests_reach_helprs_and_keep_their_terms.sql | IF public.are_users_blocked(v_req.poster_id, v_q.quoter_id) THEN | IF false THEN
// @mutate supabase/migrations/20261103042402_booking_continue_day_nudge_not_found_is_404.sql | IF public.are_users_blocked(v_uid, v_q.quoter_id) THEN | IF false THEN
// @mutate supabase/migrations/20261203155133_shops_ready_date_bounds_the_answer.sql |   IF public.are_users_blocked(v_uid, o.buyer_id) THEN\n    RAISE EXCEPTION 'applicant_blocked' |   IF false THEN\n    RAISE EXCEPTION 'applicant_blocked'
// @mutate src/lib/shops/errors.ts |   applicant_blocked: "This order can't be accepted any more. Decline it so the buyer's card hold is released.",\n |
// The accept copy removed.
// @mutate src/lib/lifecycleErrorCopy.ts | applicant_blocked: "This person can no longer be hired for this job.", | x_unused: "x",
