/**
 * F356 follow-up part 2 (owner 11-11 "everywhere", migration 20261112004748): the seller's bundle-request, offer-expired
 * and take_item ("Someone claimed" / "Someone's buying") notices name the buyer as first name + last initial through
 * member_display_name; the old words without a name; a Wanted thread stays anonymous.
 *
 * Reads the EFFECTIVE definitions. Backend proof: src/test/pglite/declutterSellerNoticesNameTheBuyer.pglite.mjs (3x;
 * 6 FAIL without the migration).
 */
// @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql | CASE WHEN o.wanted_id IS NULL AND NOT public.declutter_names_hidden(o.buyer_id, o.seller_id)\n           THEN (SELECT | CASE WHEN NOT public.declutter_names_hidden(o.buyer_id, o.seller_id)\n           THEN (SELECT
// @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |     IF (p_offer_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.declutter_offers wo WHERE wo.id = p_offer_id AND wo.wanted_id IS NOT NULL))\n | IF true\n
// @mutate supabase/migrations/20261209210000_q4_53_declutter_offers_bundles_recheck.sql |           COALESCE(v_buyer, 'A buyer'), cardinality(v_ids) |           v_buyer, cardinality(v_ids)
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const defs = effectiveDefs(resolve(__dirname, "../../supabase/migrations"));
const flat = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "").replace(/\s+/g, " ");

describe("F356 follow-up part 2: more seller notices name the buyer", () => {
  it("reads the newest definitions (floor)", () => {
    for (const fn of ["declutter_request_bundle", "declutter_deadline_sweep", "declutter_take_item"]) {
      expect(flat(fn).length).toBeGreaterThan(2000);
    }
    // Restated without the ID gate by 20261120184430 (owner 2026-11-20, #4820), the buyer-naming notice verbatim.
    // Restated by Q4-53 (DEC-091): one notice_ref line so the seller's notice retires when the ask closes; the words verbatim.
    expect(defs.get("declutter_request_bundle")?.file).toMatch(/20261209210000_q4_53_declutter_offers_bundles_recheck\.sql$/);
    // Fix queue 1203 Q1-05 (DEC-124) restated it with the buyer price.
    // Fix queue 1203 Q4-10 (DEC-127) restated it verbatim, adding only the test-vs-real refusal.
    // Fix queue 1203 Q4-53 (DEC-085) restated it verbatim, adding only close_reason = 'hold' on the offers a hold closes.
    // Q4-94 (DEC-086/DEC-088) restated it, adding only its CHANGED lines.
    expect(defs.get("declutter_take_item")?.file).toMatch(/20261221204002_ftu1062_seller_told_when_payment_page_opens\.sql$/);
    // Restated with the block/ban rule (20261112010100).
    // Then Q4-34 DEC-501 / DEC-496 (20261209150000), restated with the buyer-blocked branch and the review asks.
    // Then Q4-94 DEC-086 / DEC-500 (20261210233000): the saver-offer expiry and the buyer-out branch.
    expect(defs.get("declutter_deadline_sweep")?.file).toMatch(/20261221204002_ftu1062_seller_told_when_payment_page_opens\.sql$/); // FTU-1062 last; Q4-99 DEC-472 restated it after Q4-94; DEC-482 (20261213071506) after that; DEC-081 (20261215194349) after that
  });

  it("bundle request", () => {
    const b = flat("declutter_request_bundle");
    expect(b).toContain("SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer FROM public.profiles bp WHERE bp.user_id = v_uid;");
    expect(b).toContain("format('%s wants %s of your items ($%s in all). Accept all or pick some within 48 hours.', COALESCE(v_buyer, 'A buyer'),");
  });

  it("offer expired: named, never on a Wanted thread", () => {
    const s = flat("declutter_deadline_sweep");
    expect(s).toContain("CASE WHEN o.wanted_id IS NULL AND NOT public.declutter_names_hidden(o.buyer_id, o.seller_id) THEN (SELECT public.member_display_name(bp.full_name, NULL) FROM public.profiles bp WHERE bp.user_id = o.buyer_id) END AS buyer_name");
    expect(s).toContain(`format('You did not answer %s''s offer on "%s" within 48 hours, so it closed.', r.buyer_name, r.title)`);
    expect(s).toContain(`format('%s did not answer your counteroffer on "%s" within 48 hours, so it closed.', COALESCE(r.buyer_name, 'The buyer'), r.title)`);
  });

  it("take_item: claimed and buying, never on a Wanted thread, titles unchanged", () => {
    const t = flat("declutter_take_item");
    expect(t).toContain("IF (p_offer_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.declutter_offers wo WHERE wo.id = p_offer_id AND wo.wanted_id IS NOT NULL)) AND NOT public.declutter_names_hidden(p_buyer, v_seller) THEN SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer");
    expect(t).toContain(`THEN format('%s claimed "%s". They have 48 hours to choose a pickup.', v_buyer, v_title)`);
    // FTU-1062: a Buy now names the buyer from the pay-page notice, with the same block and ban rule.
    const a = flat("declutter_attach_checkout_session");
    expect(a).toContain("COALESCE(v_buyer, 'Someone')");
    expect(a).toContain("declutter_names_hidden(");
    expect(t).toContain("v_title, COALESCE(v_buyer, 'the buyer'), v_price)");
    expect(t.match(/'Someone''s buying your item'/g)?.length).toBe(1);
    expect(t).toContain("'Someone claimed your free item'");
  });
});
