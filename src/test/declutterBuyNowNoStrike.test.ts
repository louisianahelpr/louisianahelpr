/**
 * Buy now goes straight to checkout, with no strike for backing out before paying (audit DB-5, 2026-10-30; owner
 * decision the same day). The class: every place a Buy now line (declutter_cart_items.source = 'buy') could still earn
 * or threaten a strike, read from the NEWEST definitions: the deadline sweep's missed-checkout branch and both of its
 * reminders, the take notice, and the cart read that tells the screens which lines are Buy now. An accepted offer
 * (source 'offer') keeps its strike. The behaviour runs in src/test/pglite/declutterBuyNowNoStrike.pglite.mjs
 * (migration applied 3x; red with NEW_MIGRATION=skip); the screens in declutterTradeViews.test.tsx.
 *
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |       ELSIF v_line.source = 'buy' THEN |       ELSIF false THEN
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |     ELSIF r.source = 'buy' THEN\n      -- DB-5: a Buy now line has no strike to threaten either.\n      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed\n      PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', 'Check out within 24 hours', |     ELSIF false THEN\n      -- DB-5: a Buy now line has no strike to threaten either.\n      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed\n      PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', 'Check out within 24 hours',
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |     ELSIF r.source = 'buy' THEN\n      -- DB-5: a Buy now line has no strike to threaten either.\n      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed\n      PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', '2 hours left to check out', |     ELSIF false THEN\n      -- DB-5: a Buy now line has no strike to threaten either.\n      PERFORM public.declutter_notice_ref(r.id); -- CHANGED (DEC-472): the reminder is retired when this line is paid, missed or removed\n      PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', '2 hours left to check out',
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |   ELSIF p_source = 'buy' THEN |   ELSIF false THEN
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |          CASE WHEN c.swap_id IS NOT NULL THEN 'swap' ELSE c.source END,  -- DB-5; | NULL::text,  -- DB-5;
 * @mutate src/lib/i18n/enDeclBuy.ts | "dbuy.heldUntil": "Held for you until {by}. Not ready? Remove it anytime, no strike.", | "dbuy.heldUntil": "Held for you until {by}. If you don't buy it in time, you get a strike.",
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newestFunction } from "./helpers/parityReaders";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";

/** The text from `start` up to the next line that begins a sibling branch (ELSIF / ELSE at the same indent). */
function branchAt(body: string, start: number, indent: string): string {
  const rest = body.slice(start + 1);
  const next = rest.search(new RegExp(`\\n${indent}(?:ELSIF|ELSE)\\b`));
  return body.slice(start, next < 0 ? undefined : start + 1 + next);
}

describe("Buy now gives no strike for not paying (DB-5)", () => {
  const sweep = blankSqlComments(newestFunction("declutter_deadline_sweep").body);

  it("the missed-checkout branch for a Buy now line closes it, puts the item back up, and gives no strike", () => {
    const start = sweep.indexOf("ELSIF v_line.source = 'buy' THEN");
    expect(start).toBeGreaterThan(0);
    const branch = branchAt(sweep, start, "      ");
    expect(branch.length).toBeGreaterThan(300);
    expect(branch).toContain("SET status = 'missed'");
    expect(branch).toContain("SET status = 'live'");
    expect(branch).toMatch(/no strike/);
    expect(branch).not.toContain("declutter_give_strike");
    // It comes before the branch that strikes the buyer, so a Buy now line never reaches it; an offer still does.
    const strike = sweep.indexOf("'missed_checkout', v_line.item_id");
    expect(strike).toBeGreaterThan(start);
  });

  it("both reminders word a Buy now line without a strike, and an accepted offer keeps its warning", () => {
    const buys = [...sweep.matchAll(/ELSIF r\.source = 'buy' THEN([\s\S]*?)\n {4}ELSE\n([\s\S]*?)END IF;/g)];
    expect(buys.length).toBe(2);
    for (const [, buyText, offerText] of buys) {
      expect(buyText.length).toBeGreaterThan(100);
      expect(buyText).not.toMatch(/strike/i);
      expect(buyText).toMatch(/goes back up for sale/);
      expect(offerText).toMatch(/you get a strike/);
    }
    // The reminders read the line's source.
    // (Q2465, 20261102031228: the line's id comes first, for the claim a failed reminder clears.)
    expect(sweep.match(/RETURNING c\.id, c\.buyer_id, c\.price_cents, c\.source,/g)?.length).toBe(2);
  });

  it("a Buy now take sends no notice at all, so no strike word either; an accepted offer's still warns", () => {
    const take = blankSqlComments(newestFunction("declutter_take_item").body);
    const at = take.indexOf("ELSIF p_source = 'buy' THEN");
    expect(at).toBeGreaterThan(0);
    // Q2731 (20261104124645): the notice block sits one level deeper, inside the bundle-take check.
    const buy = branchAt(take, at, "    ");
    // FTU-1062 (20261221204002): the buyer is on the checkout page already, and the seller is told when the pay page opens.
    expect(buy).toMatch(/NULL;/);
    expect(buy).not.toMatch(/declutter_notify|strike/i);
    expect(take.slice(at + buy.length)).toMatch(/counts as a strike/);
  });

  it("the cart read returns each line's source, and the screens word a Buy now hold without a strike", () => {
    const cart = newestFunction("declutter_my_cart");
    expect(cart.body).toMatch(/\bc\.source\b/);
    // Its row type (the body above holds only what sits between the dollar quotes) ends with source, then F372's photo_path.
    const sql = blankSqlComments(readFileSync(`supabase/migrations/${cart.file}`, "utf8"));
    const heads = [...sql.matchAll(/FUNCTION public\.declutter_my_cart\([^)]*\)\s+RETURNS TABLE\s*\(([^)]*)\)/gi)];
    expect(heads.length).toBeGreaterThan(0);
    expect(heads[heads.length - 1][1]).toMatch(/\bsource text, photo_path text, pay_until timestamp with time zone, pickup_booked boolean, book_by timestamp with time zone, pickup_at timestamp with time zone, seller_name text, buyer_state jsonb, seller_state jsonb\s*$/); // + DEC-122's pay_until (20261203181503), then Q4-98 DEC-475's booking state (20261211030100), then FTU-1150's buyer_state (20261221204001)
    // Audit 11-10 F351: the cart hold says it is held and that Remove costs nothing; the item page keeps its line.
    const files: [string, string][] = [
      // Area 05 #1 (11-18): the cart hold's words moved to the dictionary (dbuy.heldUntil) for Spanish.
      ["src/lib/i18n/enDeclBuy.ts", "Not ready? Remove it anytime, no strike.\","],
      // DEC-090: the item page's hold words moved to enDeclOffers (dof.yo.payBy), for Spanish.
      ["src/lib/i18n/enDeclOffers.ts", "If you don't, it goes back up for sale. No strike.\","],
    ];
    expect(files.length).toBeGreaterThan(1);
    for (const [f, words] of files) {
      const src = blankComments(readFileSync(f, "utf8"));
      expect(src, f).toContain(words);
      expect(src, f).not.toMatch(/\bbuy\b[^\n]*you get a strike/);
    }
    expect(blankComments(readFileSync("src/components/declutter/DeclutterYourOffer.tsx", "utf8"))).toContain('holdHasNoStrike([line]) ? "dof.yo.payBy"');
    // Buy now opens the checkout itself: the reserve sheet (with its strike warning) is gone.
    const panel = blankComments(readFileSync("src/components/declutter/DeclutterOfferPanel.tsx", "utf8"));
    expect(panel).not.toMatch(/ReserveSheet|setReserve/);
    expect(panel).toContain("navigate(checkoutLinkFor(item.seller_id))");
  });
});
