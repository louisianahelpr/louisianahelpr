/**
 * Q2419 The Declutter Free section (lead decisions 2026-10-27, for the launch on 2026-10-28).
 *
 * A seller lists an item free ($0 price and floor: no offers, drops or price hint); a buyer claims it
 * with "Get it free" (no card, 48 hours, at most 3 open free claims); an all-free cart never opens a
 * payment page (no buyer's fee, no setup fee, no payout row, no payout-setup prompt) and is picked up
 * only (porch or the giver's door); a mixed cart checks out as usual with the fee on the paid lines.
 * A free claim is never money owed, so it never opens payout setup.
 *
 * Behaviour: src/test/pglite/declutterFreeSection.pglite.mjs (67 PASS with 20261027170717 applied 3x
 * on prod's bodies; the migration absent, it fails at once; with the payout_setup_hire_allowed free line
 * planted out, "the giver may NOT open a payout account" FAILs). This guard pins the newest definitions
 * and the screens that carry it.
 *
 * @mutate supabase/migrations/20261211060150_ftu1761_paid_checkout_leaves_free_claims_out.sql |   IF v_items = 0 THEN\n    RAISE EXCEPTION 'free_order' |   IF false THEN\n    RAISE EXCEPTION 'free_order'
 * @mutate supabase/migrations/20261213071506_dec_notices_clear_reopen_words_nudge_title.sql |   IF v_open >= (public.declutter_free_rules() ->> 'max_open_claims')::integer THEN |   IF false THEN
 * @mutate supabase/migrations/20261211060200_ftu1761_free_card_checkout_and_pricing.sql |   IF p_handover IS NULL OR p_handover NOT IN ('pickup_home', 'porch') THEN |   IF p_handover IS NULL THEN
 * @mutate supabase/migrations/20261211001000_q4_64_payout_notices_say_you_money.sql |   IF o.paid_with = 'free' THEN\n    PERFORM public.declutter_notify(o.seller_id | IF false THEN\n    PERFORM public.declutter_notify(o.seller_id
 * @mutate supabase/migrations/20261107174801_declutter_buy_now_one_page.sql |   IF v_item.o_price_cents = 0 THEN | IF false THEN
 * @mutate supabase/migrations/20261031214749_seller_setup_fee_from_payout_restated.sql |     IF NEW.current_price_cents = 0 THEN | IF false THEN
 * @mutate src/components/declutter/DeclutterItemView.tsx | (free ? <FreeClaimPanel item={it} /> : <OfferPanel item={it} userId={user.id} askSignal={offerAsk} footer={deliveredLine} />) | <OfferPanel item={it} userId={user.id} askSignal={offerAsk} />
 * @mutate src/components/declutter/DeclutterTradeViews.tsx |               {allFree ? ( |               {false ? (
 * @mutate src/lib/declutter/distance.ts |   return cents === 0 ? "Free" : formatPrice(cents); |   return formatPrice(cents);
 * @mutate src/lib/declutter/browseFilters.ts |     if (freeOnly && item.current_price_cents !== 0) return false; |
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { newestFunction } from "./helpers/parityReaders";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { itemPriceLabel } from "@/lib/declutter/distance";
import { NO_FILTERS, applyBrowseFilters, browseStateFromParams } from "@/lib/declutter/browseFilters";

const code = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");
const read = (p: string) => blankComments(readFileSync(p, "utf8")).replace(/\s+/g, " ");
const FILE = "20261027170717";

describe("the Declutter Free section", () => {
  it("reads the newest definitions (floor)", () => {
    // declutter_start_checkout: restated again by Q2425 (20261027204500) with the free_order rule kept (asserted below).
    // declutter_take_item: restated by the notice copy (20261028171944) with the free claim kept (asserted below).
    // DA-12 (20261030063015): then the free claim notice without the strike threat (free claim kept); DB-5
    // (20261030064929): then the Buy now notice without it (free claim kept); BUY-1 (20261101030040): the hold lengths
    // (a free claim keeps its 48 hours, asserted below). B110 (20261101191500): the accepted-offer notice copy only.
    // Q2659 (20261102113853): verbatim plus the notices' subject lines (declutterNoticeRefCallersVerbatim.test.ts).
    // Q2390 p37 (20261103222939): restated verbatim with its not-found as PT404 only.
    // Q2731 (20261104124645): restated verbatim with its notice block skipped while a bundle answer takes the items.
    // 11-07 (20261107185819): restated verbatim with only the free hold notice's last sentence changed (a first-timer
    // is told about the one-time ID check); the free claim is kept (asserted below).
    // 11-08 (20261108202546, Declutter buy audit): restated with the seller told someone is buying; the free claim is kept
    // (asserted below).
    // 11-10 (20261110205345, F508): restated with notice titles that fit a lock screen; the free claim is kept (asserted below).
    // 11-10 (20261110223800, reserved notice): restated with the reserved notice naming its deadline; the free claim is kept (asserted below).
    // 11-11 (20261112004748, F356 follow-up): restated with the buyer named in the seller's notices; the free claim is kept.
    // 11-11 (20261112023602, b1f): restated again so the reserved notice says who accepted; the free claim is kept.
    // 12-03 (20261203173255, fix queue 1203 Q1-05 DEC-124): restated with the buyer told the fee-included price; the free claim is kept.
    // 12-03 (20261204001900, fix queue 1203 Q5-143 FTU-1335): restated so the giver's own fallback pick sends the giver nothing; the free claim is kept.
    // 12-08 (20261208001000, fix queue 1203 Q4-10 DEC-127): restated so a test account never takes a real member's item; the free claim is kept.
    // 12-09 (20261209210000, fix queue 1203 Q4-53 DEC-085): restated so the offers a hold closes say why ('hold'); the free claim is kept.
    // 12-10 (20261210233000, fix queue 1203 Q4-94 DEC-088): restated so the taker's own offer gets no "on hold for another buyer"; the free claim is kept.
    // 12-21 (20261221204002, FTU-1062): restated so a Buy now take sends no notices; the free claim is kept.
    expect(newestFunction("declutter_take_item").file).toContain("20261221204002_ftu1062_seller_told_when_payment_page_opens.sql");
    // declutter_checkout_free: restated by #26 (20261028204431, its notice line), #37 (20261028223036, its seller link)
    // and the ways the giver ticked (20261028235247_declutter_handover_choices.sql: handover_not_offered).
    // Then D-NEW14 porch places (20261030164712: porch_place_needed and the frozen place, insertion only).
    // Then LEAD-PLACE-TIMES (20261031164337: a door pickup reads the place too, one condition).
    // Then LEAD-B49-REBUILD (20261031211922: the free-claim gate, restated from 20261031164337).
    // Then Q2390 p39 (20261103224955): verbatim with its not-found as PT404 only.
    // Then the trades fixes (20261108195151): trade lines skip the fee half and check out apart from priced lines.
    // Then owner 2026-11-20 (20261120184430): no ID check and no setup fee for a free or trade checkout.
    // Then FTU-1761 (20261211060200): a free card checks out beside a priced line and an open paid page; still no ID check, no setup fee.
    expect(newestFunction("declutter_checkout_free").file).toContain("20261211060200_ftu1761_free_card_checkout_and_pricing.sql");
    // declutter_complete_handover: restated by A3-8 (20261028210552) with only its notice lines naming the item
    // and #37 (20261028223036_declutter_notice_links_open_the_right_tab.sql, the seller's link); the free branch's no-payout rule is asserted below.
    // 20261028232338: then the damage path's "Enjoy your item" skip (the free branch is untouched).
    // Then LEAD-B49-REBUILD (20261031214749: the seller's setup-fee notice line, restated from 20261028232338).
    // Then BUY-36 (20261031231150: B49's body plus the buyer-collects case, reconciled in train 6).
    // Then manager mode phase 2 (20261101230509: the manager's share comes off the seller's row; the free branch is untouched).
    // Part 3 F197/F193 (20261109224952) restated it from LIVE, wording only.
    // Then the seller ID check at the first payout (20261112065000, owner 11-12; the free branch is untouched).
    // Then owner 2026-11-20 (20261120184430): no ID and no setup-fee words in the seller's notice.
    // Then fix queue 12-03 Q4-54 (20261209213000, DEC-495): verbatim plus the buyer's "Enjoy your item" link (free and
    // paid) opens the order's review sheet; the free branch's words and no-payout rule are unchanged.
    // Then Q4-34 DEC-496 (20261210130000): Q4-54's body plus the seller's and giver's review asks; the free branch is
    // otherwise untouched.
    // Then the Q4-34 review (20261210200527): the seller-side links open the review sheet; the free words are unchanged.
    // Then Q4-64 DEC-286 (20261211001000): the payout words say You › Money; the free branch is unchanged.
    expect(newestFunction("declutter_complete_handover").file).toContain("20261211001000_q4_64_payout_notices_say_you_money.sql");
    // declutter_claim_free: the Free change (20261030064021, Q2487) made it ask through declutter_request_free (asserted below).
    expect(newestFunction("declutter_claim_free").file).toContain("20261030064021_declutter_free_requests.sql");
    // declutter_close_paid_order: LEAD-ADMIN-HELPR-FAULT (20261101000817) restated its effective body plus the
    // helpr_fault refund (train 6); the free branch below still reads that newest definition.
    // Then Q1935 (20261102040952, the prorated card fee), Shipping S6 2d (20261102051521, the label hold) and Q1928 gap 3
    // (20261102063343: 2d's body + Q1935's fee + an out seller's seller_out); the free branch is untouched in all three.
    // Then the A3 reconcile (20261102084222): 063343 plus A3-72's two delivery_never_booked lines; free branch untouched.
    // Q2259 lost sweep (20261103203204): verbatim plus ship_lost in v_seller_fault (the free-claim branch unchanged).
    // Q2106 S3b step 5 (20261105052751): verbatim plus the gift-share wrap of the buyer's refund notice.
    // Q?giftclose (20261118002340): verbatim plus a gift-only order (no payment intent, gift_cents > 0) counted as paid.
    // Fix queue 12-03 Q1-06 (20261203175522, DEC-381): verbatim plus, in the free branch, the 30-day pause and its notice
    // on a missed free pickup; the strike rules below are unchanged.
    // Then Q4-95 (20261210231722, DEC-185, DEC-241) and OWN-10 live (20261211212901: Q4-95's body whole, a live label
    // goes to the void pass like a test one); the free branch is untouched in both.
    expect(newestFunction("declutter_close_paid_order").file).toContain("20261211212901_declutter_shipping_live_labels.sql"); // the free pause of 20261203175522 is asserted below
    // declutter_buy_now: owner 11-07 (20261107174801, ONE Stripe page) restated it with only its lock call changed (no
    // saved card needed); the free-item refusal below still reads that newest definition.
    expect(newestFunction("declutter_buy_now").file).toContain("20261107174801_declutter_buy_now_one_page.sql");
    const names = ["declutter_free_rules",
      "payout_setup_hire_allowed"];
    // payout_setup_hire_allowed: DEC-273 (20261203154639) restated it verbatim plus a manager's share; its free line
    // (read below) is unchanged.
    for (const n of names) expect(newestFunction(n).file, n).toContain(n === "payout_setup_hire_allowed" ? "20261203154639" : FILE);
    // declutter_update_draft: Q2390 p38 (20261103224137) restated it verbatim with its not-found as PT404 only.
    expect(newestFunction("declutter_update_draft").file).toContain("20261103224137");
    expect(names.length).toBeGreaterThan(1);
    // declutter_setup_fee_before_list: dropped by 20261120184430 (owner 2026-11-20: no setup fee in Declutter).
    // declutter_create_item: LEAD-POST-SLOW (20261031160546) moved its body into declutter_create_item_with_id (the app
    // picks the id so photos upload before Post); the wrapper keeps its gates. The free rule moved with the body.
    expect(newestFunction("declutter_create_item").file).toContain("20261031160546_declutter_create_item_with_id.sql");
    expect(newestFunction("declutter_create_item_with_id").file).toContain("20261031160546_declutter_create_item_with_id.sql");
    expect(code("declutter_create_item")).toContain("RETURN public.declutter_create_item_with_id(");
    expect(code("declutter_create_item_with_id")).toContain("IF p_price_cents = 0 THEN");
    // declutter_orders_fee_rule_f1: restated by shipping S2 (20261030000030_shipping_s2_ship_handover.sql: 'ship' -> 'f1_ship') with the free rule kept.
    expect(newestFunction("declutter_orders_fee_rule_f1").file).toContain("20261030000030_shipping_s2_ship_handover.sql");
    expect(code("declutter_orders_fee_rule_f1")).toContain("NEW.fee_rule := CASE WHEN NEW.paid_with = 'free' THEN 'free'");
  });

  it("listing never charges the one-time setup fee, free or paid (owner 2026-10-27, then 2026-11-20)", () => {
    expect(() => code("declutter_setup_fee_before_list")).toThrow(/no live definition/);
  });

  it("free items are asked for (nothing charged), at most 3 at a time; the picked person gets the 48 hours; a free item is never bought", () => {
    // The Free change (Q2487): the old claim asks; the ask keeps the claim's gates and cap; only the giver's pick reserves.
    expect(code("declutter_claim_free")).toContain("RETURN public.declutter_request_free(p_item_id)");
    const ask = code("declutter_request_free");
    expect(ask).toContain("PERFORM public.require_feature('declutter')");
    expect(ask).toContain("pg_advisory_xact_lock(hashtextextended('declutter_free_claims:' || v_uid::text, 0))");
    expect(ask).toContain("IF v_open >= (public.declutter_free_rules() ->> 'max_open_claims')::integer THEN");
    expect(code("declutter_pick_free_request")).toContain("public.declutter_take_item(v_item.id, v_req.requester_id, 0, 'buy', NULL)");
    expect(code("declutter_free_rules")).toContain("'max_open_claims', 3");
    expect(code("declutter_buy_now")).toContain("IF v_item.o_price_cents = 0 THEN RAISE EXCEPTION 'free_item_claim_it'");
  });

  it("an all-free cart never opens a payment page and is picked up only; no payout for a free order", () => {
    expect(code("declutter_start_checkout")).toContain("IF v_items = 0 THEN RAISE EXCEPTION 'free_order'");
    const free = code("declutter_checkout_free");
    expect(free).toContain("IF p_handover IS NULL OR p_handover NOT IN ('pickup_home', 'porch') THEN");
    expect(free).toMatch(/VALUES \(v_uid, p_seller_id, p_handover, 0, 0, 0, 0, 0, 0, 'free',\s+CASE WHEN .*? THEN 'paid' ELSE 'awaiting_payment' END, 0\)/);
    expect(free).not.toMatch(/SET [^;]*stripe_(checkout_session|payment_intent)_id/);
    const done = code("declutter_complete_handover");
    const freeAt = done.indexOf("IF o.paid_with = 'free' THEN");
    expect(freeAt).toBeGreaterThan(0);
    expect(freeAt).toBeLessThan(done.indexOf("INSERT INTO public.declutter_payouts"));
    expect(code("payout_setup_hire_allowed")).toContain("AND o.paid_with <> 'free'");
  });

  it("the screens: Free on every price, Ask for it instead of Buy or offer, a free cart without a payment page", () => {
    expect(itemPriceLabel(0)).toBe("Free");
    expect(itemPriceLabel(4050)).toBe("$40.50");
    const view = read("src/components/declutter/DeclutterItemView.tsx");
    expect(view).toContain("(free ? <FreeClaimPanel item={it} /> : <OfferPanel item={it} userId={user.id} askSignal={offerAsk} footer={deliveredLine} />)");
    // DEC-057 (Q4-17): the buyer looking at the item they bought sees no price hint either.
    expect(view).toContain("{!free && user && !boughtByMe && <PriceHint");
    const cart = read("src/components/declutter/DeclutterTradeViews.tsx");
    expect(cart).toContain("const allFree = lines.every((l) => l.price_cents === 0);");
    expect(cart).toContain("{allFree ? ( <FreeCheckoutForSeller");
    const freeUi = read("src/components/declutter/DeclutterFreeClaim.tsx");
    expect(freeUi).toContain('(porchOk ? (["porch", "pickup_home"] as FreeHandover[]) : (["pickup_home"] as FreeHandover[])).filter((h) => wayAllowed(ways, h))');
    expect(freeUi).not.toMatch(/delivery"|seller_delivery/);
    // The sell flow's state and server calls (a new listing's one screen and a draft's steps share them).
    const sell = read("src/components/declutter/useSellFlowState.ts");
    expect(sell).toContain("priceCents: form.free ? 0 : dollarsToCents(form.price)!");
  });

  it("Browse's Free chip keeps only free items, and /declutter?free=1 opens with it on", () => {
    const row = (id: string, cents: number) => ({
      item: { id, title: id, status: "live", category: "other", condition_stars: 3, current_price_cents: cents, porch_ok: true,
        live_at: null, created_at: "2026-10-27T00:00:00Z" },
      miles: null,
    });
    const kept = applyBrowseFilters([row("free", 0), row("paid", 2000)], { ...NO_FILTERS, freeOnly: true }, "", undefined);
    expect(kept.map((r) => r.item.id)).toEqual(["free"]);
    expect(browseStateFromParams(new URLSearchParams("free=1")).filters.freeOnly).toBe(true);
  });
});
