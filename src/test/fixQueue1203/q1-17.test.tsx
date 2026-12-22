/**
 * Fix queue 12-03, packet Q1-17 (Declutter: notices, emails, push, Messages and badges).
 *
 * DEC-083: the buyer's Home to-dos named the seller's counteroffer / offer-to-savers at the bare item price ("Answer
 *   the seller's $30 counteroffer") while the Buying card shows $32.20 (owner 11-27, "One price, fee included"). The
 *   buyer-recipient SQL notices were already fixed on the train (20261203181503 FTU-0767, 20261203173255 DEC-124);
 *   this file holds them there too.
 * DEC-455: Home's "Check out" to-do printed the bare item price as "{amount} order total"; Pay charges price + fee.
 * DEC-002: a saved-search alert said "($0)" for a free item (Q4-43 already made paid items fee-included). Backend
 *   proof: src/test/pglite/q117SavedSearchAlertFree.pglite.mjs (3x; red with NEW_MIGRATION=skip and on 3 mutants).
 * DEC-005: confirmed fixed on the train (review 12-03): the web guest's loading frame draws no "Jobs | Declutter" row.
 *
 * @mutate src/lib/declutter/declutterTodos.ts | const buyerDollars = (cents: number) => formatCents(buyNowTotalCents(cents)); | const buyerDollars = (cents: number) => dollars(cents);
 * @mutate src/lib/declutter/declutterTodos.ts |         money: priced.length === 1 ? formatCents(checkoutAmounts(priced).totalCents) : undefined, |         money: dollars(lines.reduce((s, l) => s + l.price_cents, 0)),
 * @mutate src/lib/declutter/declutterTodos.ts |         money: priced.length === 1 ? formatCents(checkoutAmounts(priced).totalCents) : undefined, |         money: priced.length >= 1 ? formatCents(checkoutAmounts(priced).totalCents) : undefined,
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql |   v_price := CASE WHEN v_total <= 0 THEN 'Free' |   v_price := CASE WHEN v_total < 0 THEN 'Free'
 * @mutate supabase/migrations/20261210230500_declutter_alerts_wait_for_photo_check.sql | ELSE '$' \|\| to_char(v_total / 100.0, 'FM999999990.00') END; | ELSE '$' \|\| CASE WHEN v_total % 100 = 0 THEN (v_total / 100)::text ELSE to_char(v_total / 100.0, 'FM999999990.00') END END;
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | guest && <DeclutterGuestSwitchBones /> | <DeclutterGuestSwitchBones />
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { declutterTodos } from "@/lib/declutter/declutterTodos";
import { checkoutAmounts } from "@/lib/declutter/money";
import { oneItemTotalDollars } from "@/components/declutter/BuyerPrice";
import type { CartLine, MyOffer } from "@/lib/declutter/api";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useGuestPublicFrame", () => ({ useGuestPublicFrame: () => true }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ search, tabs, children }: { search?: ReactNode; tabs: ReactNode; children: ReactNode }) => (
    <div>
      <div data-slot="search">{search}</div>
      <div data-slot="tabs">{tabs}</div>
      <div data-slot="body">{children}</div>
    </div>
  ),
}));
import { DeclutterHomeSkeleton } from "@/components/declutter/DeclutterSkeletons";

const REPO = resolve(__dirname, "../../..");
const NOW = Date.parse("2026-12-06T16:00:00Z");
const inHours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();

const offer = (over: Partial<MyOffer>): MyOffer => ({
  offer_id: "o1", item_id: "i1", item_title: "Oak rocking chair", my_side: "buyer", amount_cents: 3000, awaiting: "buyer", status: "open",
  respond_by: inHours(20), counter_count: 1, current_price_cents: 4000, floor_price_cents: null, updated_at: inHours(-1), ...over,
});
const line = (over: Partial<CartLine>): CartLine => ({
  line_id: "l1", item_id: "i2", item_title: "Candle set", my_side: "buyer", seller_id: "s1", price_cents: 1000, status: "in_cart",
  checkout_by: inHours(20), order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true, ...over,
});

describe("Q1-17: Declutter to-dos and notices say the price the buyer pays", () => {
  it("DEC-083: the buyer's counteroffer and offer-to-savers rows name the fee-included price, the Buying card's figure", () => {
    const rows = declutterTodos([], [
      offer({ offer_id: "c1" }),
      offer({ offer_id: "v1", counter_count: 0, item_title: "Brass lamp", amount_cents: 2250 }),
      offer({ offer_id: "s1", my_side: "seller", awaiting: "seller", item_title: "Rug" }),
    ], NOW).map((r) => r.item);
    const title = (id: string) => rows.find((r) => r.id === id)?.title;
    // $30.00 + 5% + 70c = $32.20; $22.50 + $1.13 + 70c = $24.33.
    expect(oneItemTotalDollars(3000)).toBe("$32.20");
    expect(title("do-c1")).toBe(`Answer the seller's ${oneItemTotalDollars(3000)} counteroffer`);
    expect(title("do-v1")).toBe(`Answer the seller's ${oneItemTotalDollars(2250)} offer`);
    expect(title("do-v1")).toBe("Answer the seller's $24.33 offer");
    // The seller's row keeps the item price (what the seller is paid).
    expect(title("do-s1")).toBe("Answer a $30 offer");
  });

  it("DEC-083: every buyer-recipient offer notice in SQL adds the buyer fee (already fixed on the train, held here)", () => {
    const defs = effectiveDefs(resolve(REPO, "supabase/migrations"));
    const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "");
    // The counter TO the buyer (v_side = 'seller').
    expect(body("declutter_respond_offer")).toContain("CASE WHEN v_side = 'seller' THEN p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents)");
    // The automatic counter at the lowest price.
    expect(body("declutter_make_offer")).toContain("(v_rules.floor_price_cents + public.declutter_buyer_fee_cents(v_rules.floor_price_cents)) / 100.0");
    // Both offer-to-saver notices, the offer and the "was".
    for (const fn of ["declutter_send_saver_offer", "declutter_auto_offer_new_saver"]) {
      const b = body(fn);
      expect(b).toContain("(v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0");
      expect(b).toContain("(v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0");
    }
    // take_item: the buyer's accepted / held / reserved notices say v_buyer_price, built on the one fee rule.
    const take = body("declutter_take_item");
    expect(take).toContain("v_buyer_price text := public.declutter_price_text(p_price + public.declutter_buyer_fee_cents(p_price));");
    expect(take.match(/v_buyer_price\b/g)?.length ?? 0).toBeGreaterThan(4);
  });

  it("DEC-455: a one-item checkout's 'order total' is what Pay charges (price + buyer fee)", () => {
    const [row] = declutterTodos([line({})], [], NOW).map((r) => r.item);
    // Prod 11-29: a $10 candle set was charged $11.20; Home said "$10 order total".
    expect(checkoutAmounts([1000]).totalCents).toBe(1120);
    expect(row.money).toBe("$11.20");
    expect(row.money).toBe(oneItemTotalDollars(1000));
  });

  it("DEC-455: no 'order total' when the server decides it (2+ priced lines: bundle discount) or nothing is charged", () => {
    const two = declutterTodos([line({}), line({ line_id: "l2", item_title: "Lamp", price_cents: 2000 })], [], NOW).map((r) => r.item);
    expect(two).toHaveLength(1);
    expect(two[0].title).toBe("Check out 2 items");
    expect(two[0].money).toBeUndefined();
    const free = declutterTodos([line({ price_cents: 0, item_title: "Kids bike" })], [], NOW).map((r) => r.item);
    expect(free[0].money).toBeUndefined();
  });

  it("DEC-002: the saved-search alert prints the card's label, 'Free' at $0 and two decimals otherwise", () => {
    const defs = effectiveDefs(resolve(REPO, "supabase/migrations"));
    const def = defs.get("deliver_saved_search_item_alerts");
    expect(def?.file).toBe("20261210230500_declutter_alerts_wait_for_photo_check.sql"); // Q4-79 DEC-307 restated it verbatim plus the check gate
    const fn = blankSqlComments(def?.stmt ?? "");
    const set = fn.slice(fn.indexOf("v_price :="), fn.indexOf(";", fn.indexOf("v_price :=")) + 1).replace(/\s+/g, " ");
    expect(set).toBe("v_price := CASE WHEN v_total <= 0 THEN 'Free' ELSE '$' || to_char(v_total / 100.0, 'FM999999990.00') END;");
    expect(fn).toContain("v_total := public.declutter_buyer_total_cents(v_item.current_price_cents);");
    expect(fn).toContain("|| ': ' || v_item.title || ' (' || v_price || ')'");
    const proof = resolve(REPO, "src/test/pglite/q117SavedSearchAlertFree.pglite.mjs");
    expect(existsSync(proof)).toBe(true);
    expect(readFileSync(proof, "utf8")).toContain('"20261206150101_declutter_saved_search_alert_free_word.sql"');
  });

  it("DEC-005: a web guest's phone loading frame draws the 'Jobs | Declutter' row only where the page does (owner 12-21: every phone)", () => {
    const r = render(<MemoryRouter><DeclutterHomeSkeleton /></MemoryRouter>);
    expect(r.container.querySelectorAll("[data-declutter-switch-bones]")).toHaveLength(1);
    expect(r.container.querySelector("[data-lh-member-tabs]")).toBeNull();
    // index.html's copy keeps that row for a phone guest and hides only the member's bar and tabs.
    const css = readFileSync(resolve(REPO, "src/index.css"), "utf8");
    expect(css).not.toMatch(/#lh-declutter-shell \[data-declutter-switch-bones\]/);
    expect(css).toMatch(/\[data-lh-declutter-guest\] #lh-declutter-shell \.app-top-bar \{\s*display: none !important;/);
    expect(readFileSync(resolve(REPO, "scripts/inline-shell-css.mjs"), "utf8")).toContain("[data-lh-declutter-guest] #lh-declutter-shell .app-top-bar{display:none!important}");
  });
});
