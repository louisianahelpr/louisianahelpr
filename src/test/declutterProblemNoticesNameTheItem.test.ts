/**
 * BUY-30 (buying audit 10-30 #30): the seller's "Refund request" and the other side's "A problem was reported on your
 * sale" named no item and opened a retired ?view= link. Both now name the order's items and open the recipient's own
 * tab (20261031100935). Behaviour: src/test/pglite/declutterProblemNoticesNameTheItem.pglite.mjs (17 PASS, 3x;
 * NEW_MIGRATION=skip 6 FAIL).
 *
 * @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql | format('The buyer asked for a refund on %s. | format('The buyer asked for a refund%s.
 * @mutate supabase/migrations/20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql | format('The %s reported a problem with %s. Add your side | format('The %s reported a problem%s. Add your side
 * @mutate supabase/migrations/20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql |  ELSE 'The money stays held until we decide, usually within 2 days.' END),\n    '/declutter?tab=' \|\| CASE WHEN v_side = 'buyer' THEN 'selling' ELSE 'buying' END, v_uid); |  ELSE 'The money stays held until we decide, usually within 2 days.' END),\n    '/declutter?tab=' \|\| CASE WHEN v_side = 'buyer' THEN 'buying' ELSE 'selling' END, v_uid);
 */
import { describe, expect, it } from "vitest";
import { newestFunction } from "./helpers/parityReaders";
import { blankSqlComments } from "./helpers/blankNonCode";

const flat = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");

describe("BUY-30: problem and refund notices name the item and open the recipient's tab", () => {
  it("reads the newest definitions (this migration)", () => {
    for (const n of ["declutter_ask_refund", "declutter_report_problem"]) {
      // Q2390 p36 (20261103221614) restated declutter_ask_refund, p37 (20261103222939) declutter_report_problem, verbatim
      // with their not-found as PT404 only.
      // Part 3 F197/F193 (20261109224952) restated it from LIVE, wording only. (declutter_ask_refund only)
      // DEC-256 (Q4-46, 20261209171446) restated declutter_report_problem: the notice names the recipient's side.
      // DEC-257 (Q4-55, 20261209205500) restated it again: a safety report's admin notice says SAFETY.
      // DEC-587 (Q5-16, 20261211210100) restated it again: the admin alert opens the Declutter queue (/admin?view=declutter).
      // DBU-15 (20261228061409) restated it again: no "money stays held" on a free item or a trade.
      // DEC-460 (20261213071506) restated declutter_ask_refund: its notice carries the request.
      expect(newestFunction(n).file, n).toContain(n === "declutter_ask_refund" ? "20261213071506" : "20261228061409");
      expect(flat(n).length, n).toBeGreaterThan(1500);
    }
  });

  it("Refund request: names the item, opens Selling", () => {
    expect(flat("declutter_ask_refund")).toContain(
      "PERFORM public.declutter_notify(o.seller_id, 'warning', 'Refund request', format('The buyer asked for a refund on %s. Answer within 24 hours: refund it all, offer part, or say no. If you don''t answer, our team decides. Your payout waits until then.', public.declutter_order_items_named(o.id)), '/declutter?tab=selling', v_uid);");
  });

  it("A problem was reported: names the item, opens the recipient's own tab", () => {
    expect(flat("declutter_report_problem")).toContain(
      "CASE WHEN v_side = 'buyer' THEN 'A problem was reported on your sale' ELSE 'A problem was reported on your purchase' END, format('The %s reported a problem with %s. Add your side, with photos, from your order so we can read both. %s', v_side, public.declutter_order_items_named(o.id), CASE WHEN o.paid_with = 'free' THEN 'We usually decide within 2 days.' ELSE 'The money stays held until we decide, usually within 2 days.' END), '/declutter?tab=' || CASE WHEN v_side = 'buyer' THEN 'selling' ELSE 'buying' END, v_uid);");
  });

  // The retired member links were /declutter?view=...; the admin queue's /admin?view=declutter is current (DEC-587).
  it("no ?view= link left in either", () => {
    expect(flat("declutter_ask_refund")).not.toContain("/declutter?view=");
    expect(flat("declutter_report_problem")).not.toContain("/declutter?view=");
    expect(flat("declutter_report_problem")).toContain("'/admin?view=declutter'");
  });
});
