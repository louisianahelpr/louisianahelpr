/**
 * BUY-2 and soldstates-5 (owner 10-31 morning), the server rules, read from the newest definitions.
 *   BUY-2: when no Helpr took a delivery, the buyer may cancel for a refund and the BUYER bears the card fee
 *     (20261031133938). Behaviour: src/test/pglite/declutterNoHelprBuyerRefund.pglite.mjs (3x; NEW_MIGRATION=skip red).
 *   soldstates-5: the seller's "The Helpr didn't come" holds the money, tells the Helpr at once, 24 hours to answer,
 *     no answer = a strike (20261031134217). Behaviour: src/test/pglite/helprDeliverySellerReportsNoShow.pglite.mjs.
 *
 * @mutate supabase/migrations/20261103130123_money_card_rent_seller_delivery_setup_fee_not_found_is_404.sql | RETURN public.declutter_close_paid_order(o.id, 'buyer_cancelled', NULL, NULL, NULL); | RETURN public.declutter_close_paid_order(o.id, 'admin_no_fault', NULL, NULL, NULL);
 * @mutate supabase/migrations/20261031133938_declutter_no_helpr_buyer_refund.sql |   v_fee := least(v_fee, v_paid - 1); |   v_fee := 0;
 * @mutate supabase/migrations/20261103215645_q2390_landlord_id_handover_talk_delivery_time_no_show_delivered_not_found_is_404.sql | SET seller_no_show_reported_at = now(), seller_no_show_answer_by = now() + interval '24 hours', updated_at = now() | SET seller_no_show_reported_at = now(), seller_no_show_answer_by = now() + interval '72 hours', updated_at = now()
 * @mutate supabase/migrations/20261221210904_shops_notices_name_and_open_the_order.sql |           PERFORM public.helpr_task_give_job_strike(t.helpr_id, 'delivery_no_show', t.id,\n            'The seller said | PERFORM public.helpr_task_log(t.id, 'helpr_no_show', t.helpr_id,\n            'The seller said
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql | VALUES (o.id, v_uid, 'helpr', 'no_show', btrim(p_note), | VALUES (o.id, v_uid, 'seller', 'no_show', btrim(p_note),
 * LEAD-BUY44 (20261031140431): the seller is told Delivered. Behaviour: src/test/pglite/helprDeliverySellerToldDelivered.pglite.mjs.
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql |     PERFORM public.declutter_notify(o.seller_id, 'payment', 'Delivered', |     PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivered',
 * LEAD-NOHELPR-NOTICE (20261031170803): the two no-Helpr notices name BUY-2's cancel. Behaviour:
 *   src/test/pglite/declutterNoHelprNoticeOffersRefund.pglite.mjs (3x; NEW_MIGRATION=skip red, 2 mutants red). No fee is
 *   named anywhere (membersSeeNoFeeWords): the Buying card shows the amount that comes back.
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql |  or cancel the sale for a refund. Buying shows how much comes back before you choose.', | .',
 * AUD31-24 part: the Terms and the checkout's delivery line say the same.
 * @mutate src/pages/info/legal/TermsSection.tsx | , or cancel the sale for a refund. Buying shows how much comes back before you choose.</p> | .</p>
 * FTUD-110: checkout's line is one short sentence; the cancel choice is said on the no-Helpr card (dnh.body), where it applies.
 * @mutate src/lib/i18n/enDeclBuy.ts | "If no Helpr takes it in 2 days, what you paid for delivery comes back.", | "If no Helpr takes it, nothing comes back.",
 * @mutate src/lib/i18n/enDeclDeliver.ts | by {date}, or cancel the sale. Once you book a time | by {date}. Once you book a time
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql | The buyer can book a pickup at your home or cancel the sale. If they cancel, your item goes back on sale.' | The buyer will book a pickup at your home.'
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newestFunction } from "./helpers/parityReaders";
import { blankSqlComments } from "./helpers/blankNonCode";

const flat = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");

describe("BUY-2: the buyer's cancel after no Helpr", () => {
  it("reads the newest definitions", () => {
    // declutter_cancel_after_no_helpr is read from whichever file restates it last (Q2390 p28 restated it ERRCODE-only),
    // so only the two helpers still pin BUY-2's file; the cancel's body is asserted below.
    for (const n of ["declutter_no_helpr_refusal", "declutter_no_helpr_choice", "declutter_cancel_after_no_helpr"]) {
      // Q?giftclose (20261118002340) restated declutter_no_helpr_refusal verbatim plus the gift-only order; DEC-195
      // (20261211170000) restated that verbatim but the meetup fallback, which the buyer can cancel from too.
      if (n === "declutter_no_helpr_refusal") expect(newestFunction(n).file, n).toContain("20261211170000");
      else if (n !== "declutter_cancel_after_no_helpr") expect(newestFunction(n).file, n).toContain("20261031133938");
      expect(flat(n).length, n).toBeGreaterThan(600);
    }
  });

  it("closes with the reason whose policy keeps the card fee (the buyer bears it), no strike", () => {
    expect(flat("declutter_cancel_after_no_helpr")).toContain("RETURN public.declutter_close_paid_order(o.id, 'buyer_cancelled', NULL, NULL, NULL);");
    // The policy that reason gets: keep_card_fee (declutter_record_refund).
    expect(flat("declutter_record_refund")).toMatch(/WHEN p_reason IN \('buyer_cancelled'[^)]*\) THEN 'keep_card_fee'/);
  });

  it("the screen's sums are the refund's: card fee kept, at least 1 cent back", () => {
    const c = flat("declutter_no_helpr_choice");
    expect(c).toContain("v_paid := o.total_cents - public.declutter_delivery_reserved_cents(o.id);");
    expect(c).toContain("v_fee := least(v_fee, v_paid - 1);");
    expect(c).toContain("'refund_cents', v_paid - v_fee");
  });
});

describe("soldstates-5: the seller's 'The Helpr didn't come'", () => {
  it("24 hours to answer; held while it waits; no answer is a strike", () => {
    expect(flat("declutter_report_helpr_no_show")).toContain("seller_no_show_answer_by = now() + interval '24 hours'");
    expect(flat("helpr_task_source_held")).toContain("x.seller_no_show_reported_at IS NOT NULL AND x.seller_no_show_answered_at IS NULL AND x.seller_no_show_settled_at IS NULL");
    const sweep = flat("helpr_task_sweep");
    // BUY-36 (20261031231150) restated the sweep with its can't-finish steps; the no-show strike below is kept.
    // Shops (20261106211136) restated it byte-for-byte plus one line: it also steps aside while a shop handover problem is open.
    // Part 3 F197/F193 (20261109224952) restated it from LIVE, wording only; audit 11-10 F508 (20261110205345)
    // restated it again with the shorter admin-look title only; fix queue Q1-18 (20261206151858) restated it with the
    // handed-over branch (DEC-196: no strike once the seller handed it over) and the pickup reminders (DEC-203).
    // Q5-16 (b196ba5ba1, 20261211210100) restated it again.
    // 20261221210904 restated it again (checked 2026-12-22 by diffing both bodies: one line differs, the shop's
    // "no Helpr" notice now links to its order, /shops/dashboard?order=<id>; every earlier branch is kept).
    expect(newestFunction("helpr_task_sweep").file).toContain("20261221210904");
    expect(sweep).toContain("AND NOT (t.source_kind = 'shop_delivery' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = t.source_id AND h.problem_at IS NOT NULL)) THEN");
    expect(sweep).toContain("PERFORM public.helpr_task_give_job_strike(t.helpr_id, 'delivery_no_show', t.id, 'The seller said");
  });

  it("the Helpr's answer is the Helpr's problem, so the admin can't 'Pay the seller' for an item that never left", () => {
    expect(flat("declutter_helpr_answer_no_show")).toContain("VALUES (o.id, v_uid, 'helpr', 'no_show', btrim(p_note),");
    expect(flat("declutter_admin_decide_problem")).toContain("IF p_decision = 'pay_seller' AND p.reporter_side = 'helpr' THEN");
  });
});

describe("LEAD-BUY44: the seller hears a Helpr delivery was delivered", () => {
  it("the 'delivered' step tells the seller, naming the item, opening Selling", () => {
    // DEC-212 (20261203215320) restated it verbatim but the seller's 'Picked up' payout words; FTU-1164 (fix queue Q4-02,
    // 20261205150000) restated that verbatim but the fell-through notice, which names its amounts; DEC-195
    // (20261211170000) restated that verbatim but the meetup a no-Helpr order becomes when the seller only meets up.
    expect(newestFunction("declutter_delivery_on_task_event").file).toContain("20261211170000");
    expect(flat("declutter_delivery_on_task_event")).toContain(
      "PERFORM public.declutter_notify(o.seller_id, 'payment', 'Delivered', format('The Helpr left %s at the buyer''s address.");
  });
});

describe("LEAD-NOHELPR-NOTICE: the no-Helpr notices offer BUY-2's cancel", () => {
  it("the buyer is offered the cancel and pointed to the amount; the seller is told the buyer may cancel", () => {
    const body = flat("declutter_delivery_on_task_event");
    expect(body).toContain(
      "Book a time to pick up at the seller''s home before your 7-day deadline, or cancel the sale for a refund. Buying shows how much comes back before you choose.'");
    expect(body).toContain(
      "The buyer can book a pickup at your home or cancel the sale. If they cancel, your item goes back on sale.'");
    // The cancel the words promise exists, with the card fee kept (BUY-2 above).
    expect(flat("declutter_cancel_after_no_helpr")).toContain("RETURN public.declutter_close_paid_order(o.id, 'buyer_cancelled', NULL, NULL, NULL);");
  });
});

describe("AUD31-24 part: the Terms and checkout say the buyer may cancel after no Helpr", () => {
  const src = (p: string) => readFileSync(p, "utf8");
  it("the Terms' Declutter line", () => {
    expect(src("src/pages/info/legal/TermsSection.tsx")).toContain(
      "everything you paid for delivery comes back to you. Then you pick it up at the seller’s door, or cancel the sale for a refund. Buying shows how much comes back before you choose.</p>");
  });
  it("the checkout's Helpr delivery line", () => {
    // Audit 12-1 #6: the line reads the dictionary now (dbuy.co.noHelprRefund), the same English words.
    expect([src("src/components/declutter/DeclutterTradeViews.tsx"), src("src/components/declutter/DeclutterPayForSeller.tsx")].join("\n")).toContain('{t("dbuy.co.noHelprRefund")}</p>');
    expect(src("src/lib/i18n/enDeclBuy.ts")).toContain(
      "\"dbuy.co.noHelprRefund\": \"If no Helpr takes it in 2 days, what you paid for delivery comes back.\",");
    expect(src("src/lib/i18n/enDeclDeliver.ts")).toContain("by {date}, or cancel the sale. Once you book a time");
  });
});
