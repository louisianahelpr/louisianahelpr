/**
 * FTU-1062: tapping Buy now by mistake used to ping the seller and the buyer at once, and backing out pinged them again.
 * The seller now hears about a Buy now when its payment page opens, once, and hears how it ended only if they were told.
 * Behaviour: src/test/pglite/ftu1062SellerToldAtPayPage.pglite.mjs.
 *
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |     CONTINUE WHEN public.declutter_seller_told_of_checkout(l.id, l.seller_id); |     -- told every time
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |        AND (l.source <> 'buy' OR l.price_cents = 0 OR public.declutter_seller_told_of_checkout(l.id, l.seller_id)) THEN |        AND true THEN
 */
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const defs = effectiveDefs(join(process.cwd(), "supabase", "migrations"));
const body = (n: string) => defs.get(n)?.stmt ?? "";

describe("FTU-1062: a Buy now is told to the seller when the payment page opens", () => {
  it("the payment page tells the seller once per line", () => {
    const attach = body("declutter_attach_checkout_session");
    expect(attach).toContain("CONTINUE WHEN public.declutter_seller_told_of_checkout(l.id, l.seller_id);");
    expect(attach).toContain("'Someone''s buying your item'");
  });
  it("backing out or running out is told only to a seller who was told it started", () => {
    expect(body("declutter_remove_cart_item")).toMatch(/l\.source <> 'buy' OR l\.price_cents = 0 OR public\.declutter_seller_told_of_checkout\(l\.id, l\.seller_id\)/);
    expect(body("declutter_deadline_sweep")).toContain("public.declutter_seller_told_of_checkout(");
  });
});
