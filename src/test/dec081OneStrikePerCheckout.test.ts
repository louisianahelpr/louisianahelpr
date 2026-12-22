/**
 * DEC-081 (deep audit 12-03, Declutter; owner 2026-12-15 Q3 "A"): missing a checkout is ONE strike, never one per item.
 * A bundle the seller accepted puts each item in the cart as its own accepted-offer line, all with one deadline, and the
 * deadline sweep struck every line: a missed 3-item bundle was 3 strikes and a year locked out. The sweep now treats one
 * buyer's lines from one seller with one deadline as one checkout, and the "Bundle accepted" notice and the bundle card
 * say missing it is a strike. Behaviour: src/test/pglite/dec081OneStrikePerCheckout.pglite.mjs (3x; red with
 * NEW_MIGRATION=skip: 3 strikes for the bundle).
 *
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |              AND (v_checkout = ANY (v_struck) |              AND (false
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |             v_struck := v_struck \|\| v_checkout; |             NULL;
 * @mutate supabase/migrations/20261215194349_dec081_one_strike_per_missed_checkout.sql | or they go back on sale and you get a strike (one for the whole checkout).' | or they go back on sale.'
 * @mutate src/lib/i18n/enDeclOffers.ts | pay within 24 hours. If you don't, it counts as a strike (one for the whole checkout)." | pay within 24 hours."
 */
import { describe, expect, it } from "vitest";
import { newestFunction } from "./helpers/parityReaders";
import { blankSqlComments } from "./helpers/blankNonCode";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { esDeclOffers } from "@/lib/i18n/esDeclOffers";

describe("DEC-081: one strike per missed checkout", () => {
  const sweep = blankSqlComments(newestFunction("declutter_deadline_sweep").body);

  it("the sweep keys a checkout on buyer, seller and deadline, and strikes it once", () => {
    expect(sweep).toContain("v_checkout := v_line.buyer_id::text || ':' || v_line.seller_id::text || ':' || v_line.checkout_by::text;");
    const strikes = [...sweep.matchAll(/declutter_give_strike\(v_line\.buyer_id, 'buyer', 'missed_checkout'/g)];
    expect(strikes.length).toBe(1);
    const at = strikes[0].index ?? 0;
    const before = sweep.slice(Math.max(0, at - 2500), at);
    // The same checkout, in this run or struck earlier (a retried line), gives no second strike.
    expect(before).toMatch(/AND \(v_checkout = ANY \(v_struck\)\s+OR EXISTS \(SELECT 1 FROM public\.declutter_strikes s/);
    expect(before).toContain("c2.seller_id = v_line.seller_id AND c2.checkout_by = v_line.checkout_by");
    expect(before).toContain("v_struck := v_struck || v_checkout;");
    expect(before).toMatch(/adds no other strike/);
    expect(sweep).toContain("'same_checkout_without_strike', v_one_checkout");
  });

  it("the Bundle accepted notice and the bundle card say missing it is a strike", () => {
    const bundle = newestFunction("declutter_answer_bundle").body;
    expect(bundle).toContain("pay within 24 hours or they go back on sale and you get a strike (one for the whole checkout).");
    const keys = ["dof.br.payWithin", "dof.br.payBy"] as const;
    expect(keys.length).toBeGreaterThan(1);
    for (const k of keys) {
      expect(enDeclOffers[k], k).toMatch(/If you don't, it counts as a strike \(one for the whole checkout\)\.$/);
      expect(esDeclOffers[k], k).toMatch(/cuenta como una falta/);
    }
  });
});
