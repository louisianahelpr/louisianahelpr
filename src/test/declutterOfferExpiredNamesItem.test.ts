/**
 * Both "Offer expired" notices name the item (notifications audit E2-7; migration 20261030152217).
 *
 * The bug: declutter_deadline_sweep wrote "The seller did not answer your offer" with no hint which offer, for a member
 * who can have several open. Reads the EFFECTIVE sweep; the backend proof on a real database is
 * src/test/pglite/declutterOfferExpiredNamesItem.pglite.mjs (3x; red without the migration and on its planted defects).
 */
// @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql | (o.saver_offer_id IS NOT NULL OR coalesce(o.auto_liker, false)) AS seller_sent,\n      (SELECT i.title FROM public.declutter_items i WHERE i.id = o.item_id) AS title | (o.saver_offer_id IS NOT NULL OR coalesce(o.auto_liker, false)) AS seller_sent,\n      NULL::text AS title
// @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql | format('The seller did not answer your offer on "%s" within 48 hours, so it closed. Nothing was charged.', r.title) | 'The seller did not answer your offer within 48 hours, so it closed. Nothing was charged.'
// @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql | format('You did not answer the counteroffer on "%s" within 48 hours, so it closed.', r.title) | 'You did not answer the counteroffer within 48 hours, so it closed.'
// @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql | format('You did not answer an offer on "%s" within 48 hours, so it closed.', r.title) | 'You did not answer an offer within 48 hours, so it closed.'
// @mutate supabase/migrations/20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql | format('%s did not answer your counteroffer on "%s" within 48 hours, so it closed.', COALESCE(r.buyer_name, 'The buyer'), r.title) | 'The buyer did not answer your counteroffer within 48 hours, so it closed.'
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";

const sweep = blankSqlComments(effectiveDefs(resolve(__dirname, "../../supabase/migrations")).get("declutter_deadline_sweep")?.stmt ?? "");
const offerLoop = sweep.slice(sweep.indexOf("UPDATE public.declutter_offers o"), sweep.indexOf("UPDATE public.declutter_cart_items c"));

describe("Offer expired notices name the item", () => {
  it("reads the sweep's offer loop", () => {
    expect(offerLoop.length).toBeGreaterThan(400);
    expect(offerLoop.match(/'Offer expired'/g)?.length).toBe(2);
  });
  it("the offer loop returns the item's title", () => {
    expect(offerLoop).toContain("SELECT i.title FROM public.declutter_items i WHERE i.id = o.item_id");
  });
  it.each([
    "The seller did not answer your offer on \"%s\" within 48 hours",
    "You did not answer the counteroffer on \"%s\" within 48 hours",
    "You did not answer an offer on \"%s\" within 48 hours",
    // F356 follow-up part 2 (20261112004748): "Ann S. did not answer ...", "The buyer" with no name or on a Wanted thread.
    "%s did not answer your counteroffer on \"%s\" within 48 hours",
  ])("formats the title into: %s", (words) => {
    expect(offerLoop).toContain(`format('${words}`);
  });
  it("an offer whose item row is gone never reads as a blank", () => {
    // DEC-086 (Q4-94): the saver's "The seller's offer ended" notice has the same no-title fallback (3 in all).
    expect(offerLoop.match(/CASE WHEN r\.title IS NULL THEN/g)?.length).toBe(3);
  });
});
