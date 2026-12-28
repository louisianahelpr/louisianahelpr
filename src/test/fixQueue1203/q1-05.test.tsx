/**
 * Fix queue 1203, packet Q1-05 (Declutter: Buy now, cart and checkout). One test per finding, named by its id.
 * The edge half (DEC-122, DEC-123: Pay again after Back from Stripe) is src/test/fixQueue1203/q1-05.edge.test.ts.
 * Review 12-03 (20261203181503): DEC-122's SQL window and pay_until, FTU-0767 and FTU-1760 below; the cart half of
 * DEC-122 is in src/components/declutter/declutterTradeViews.test.tsx.
 * The SQL behaviour (DEC-124, DEC-078, DEC-517) runs verbatim in src/test/pglite/fixQueueQ105.pglite.mjs:
 * ALL PASS on the new migrations, 8 FAILED with NEW_MIGRATION=skip (the previous definitions).
 *
 * Red before (origin/train/ftux-1203 61f104da82), each measured by running this file against that tree:
 *   DEC-517  the manager invite linked /declutter?tab=managing (no such tab: Browse opened), and the app read it as nothing.
 *   DEC-124  declutter_take_item's buyer notices formatted v_price, the bare item price ($25.00 for a $26.95 item).
 *   DEC-078  "Answer offers for me" could be switched on with lowest = price, and declutter_set_offer_rules saved it.
 *   DEC-082  the sheet after an offer always said "Offer sent ... The seller has 48 hours", even when it was accepted.
 *
 * @mutate src/lib/declutter/tabs.ts |   return tab === "managing" ? "selling" : null; |   return null;
 * @mutate src/components/declutter/DeclutterHomeView.tsx | asked === "buying" \|\| asked === "selling" ? asked : tabFromOldTabLink(params.get("tab")); | asked === "buying" \|\| asked === "selling" ? asked : null;
 * @mutate supabase/migrations/20261211210050_q5_29_manager_withdrawn_notice_and_bundle_member_out.sql | -- 'managing' tab, so the old link fell back to Browse.\n    '/declutter?tab=selling', v_uid); | -- 'managing' tab, so the old link fell back to Browse.\n    '/declutter?tab=managing', v_uid);
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |              v_title, v_buyer_price, v_by_words) END, |              v_title, v_price, v_by_words) END,
 * @mutate supabase/migrations/20261203173255_declutter_checkout_offer_fixes.sql |     IF v_floor IS NULL OR v_price IS NULL OR v_floor >= v_price THEN |     IF false THEN
 * @mutate src/components/declutter/DeclutterOfferRules.tsx | disabled={busy \|\| !priv.isSuccess \|\| (!auto && !floorUsable)} | disabled={busy \|\| !priv.isSuccess}
 * @mutate src/components/declutter/DeclutterOfferRules.tsx |   const floorUsable = floorCents != null && floorCents < priceCents; |   const floorUsable = floorCents != null;
 * @mutate src/lib/declutter/offerOutcome.ts |     if (mine?.status === "accepted") { |     if (false) {
 * @mutate src/lib/declutter/offerOutcome.ts |     if (mine?.status === "open" && mine.awaiting === "buyer") { |     if (false) {
 * @mutate src/components/declutter/OfferSentWhatNext.tsx |   if (outcome.kind === "sent" \|\| cents === null) { |   if (true) {
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx |       setSentOutcome(outcome); |
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import "@/lib/i18n/enOffer";
import "@/lib/i18n/enListingParts";
import { tabFromOldTabLink, type DeclutterTab } from "@/lib/declutter/tabs";
import { readOfferOutcome } from "@/lib/declutter/offerOutcome";
import { OfferSentWhatNext } from "@/components/declutter/OfferSentWhatNext";
import { DeclutterOfferRules } from "@/components/declutter/DeclutterOfferRules";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";
import type { CartLine, MyOffer } from "@/lib/declutter/api";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
const fee = { cents: 0, known: true };
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => fee.cents, useFirstPayoutFeeKnown: () => fee.known }));
const priv = { auto_offers: false, reads: 0 };
const calls: unknown[][] = [];
vi.mock("@/lib/declutter/api", () => ({
  fetchMyItemPrivate: async () => { priv.reads++; return { auto_offers: priv.auto_offers }; },
  setOfferRules: async (...a: unknown[]) => { calls.push(["rules", ...a]); },
  setListingPrice: async (...a: unknown[]) => { calls.push(["price", ...a]); },
}));
vi.mock("@/lib/declutter/aiReply", () => ({
  requestSuggestedFloor: async () => ({ floorCents: 3000, reason: "" }),
  suggestedReplyErrorMessage: () => "error",
}));

const code = (f: string) => blankComments(readFileSync(f, "utf8"));
const sql = (f: string) => blankSqlComments(readFileSync(f, "utf8"));
// The one-time link move (never restated): the migration that holds it. The function itself is read newest-first (defs).
const MOVE = "UPDATE public.notifications SET link = '/declutter?tab=selling' WHERE link = '/declutter?tab=managing';";
const MANAGER = `supabase/migrations/${readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()
  .find((f) => readFileSync(`supabase/migrations/${f}`, "utf8").includes(MOVE)) ?? "missing.sql"}`;
const defs = effectiveDefs("supabase/migrations");
const def = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");

beforeEach(() => { calls.length = 0; priv.auto_offers = false; priv.reads = 0; });
/** The switch is also greyed while the seller's own rules load: wait for that read to land before judging it. */
async function rulesLoaded() {
  await waitFor(() => expect(priv.reads).toBeGreaterThan(0));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

// ── DEC-517 ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe("DEC-517: the manager invite opens the Accept / Decline card", () => {
  const TABS: DeclutterTab[] = ["browse", "buying", "selling", "deliver", "wanted", "free"];

  it("DEC-517: the invite links Selling, old ?tab=managing notices move to it, and the app reads an old link as Selling", () => {
    const fn = def("declutter_manager_offer");
    expect(fn.length).toBeGreaterThan(1000);
    expect(defs.get("declutter_manager_offer")?.file).toContain("20261211210050"); // Q5-29 restated it
    expect(fn).toContain("'/declutter?tab=selling', v_uid);");
    expect(fn).not.toContain("tab=managing");
    expect(sql(MANAGER)).toContain(MOVE);
    // The app: an older push still lands right.
    expect(tabFromOldTabLink("managing")).toBe("selling");
    expect(tabFromOldTabLink("selling")).toBeNull();
    expect(tabFromOldTabLink(null)).toBeNull();
    expect(code("src/components/declutter/DeclutterHomeView.tsx"))
      .toContain('asked === "buying" || asked === "selling" ? asked : tabFromOldTabLink(params.get("tab"));');
  });

  it("DEC-517: every '/declutter?tab=' a live SQL function writes is a real tab (the class)", () => {
    const bad: string[] = [];
    let n = 0;
    for (const [name, d] of defs) {
      for (const m of blankSqlComments(d.stmt).matchAll(/'\/declutter\?tab=([a-z_]+)/g)) {
        n++;
        if (!TABS.includes(m[1] as DeclutterTab)) bad.push(`${name}: ?tab=${m[1]}`);
      }
    }
    expect(n).toBeGreaterThan(5);
    expect(bad).toEqual([]);
  });
});

// ── DEC-124 ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe("DEC-124: buyer notices say the one price the app shows", () => {
  it("DEC-124: every buyer notice in declutter_take_item formats price + buyer fee; the seller's keep the item price", () => {
    const fn = def("declutter_take_item");
    // Q4-94 (DEC-086/DEC-088) restated it, adding only its CHANGED lines.
    expect(defs.get("declutter_take_item")?.file).toContain("20261221204002"); // FTU-1062 last; Q4-10 DEC-127 restated it verbatim plus one refusal; Q4-53 DEC-085 plus close_reason 'hold'
    expect(fn).toContain("v_buyer_price text := public.declutter_price_text(p_price + public.declutter_buyer_fee_cents(p_price));");
    // The three buyer branches with a price, cut at their declutter_notify(p_buyer, ...) calls.
    const buyerCalls = [...fn.matchAll(/declutter_notify\(p_buyer, 'declutter_sales',[\s\S]*?'\/declutter\?view=cart', v_seller\);/g)].map((m) => m[0]);
    expect(buyerCalls.length).toBe(1); // FTU-1062: a Buy now take sends nothing
    for (const c of buyerCalls) {
      expect(c).toContain("v_buyer_price");
      expect(c).not.toMatch(/\bv_price\b/);
    }
    expect(buyerCalls.join("\n").match(/v_buyer_price/g)?.length).toBe(3);
    const sellerCalls = [...fn.matchAll(/declutter_notify\(v_seller, 'declutter_sales',[\s\S]*?p_buyer\);/g)].map((m) => m[0]);
    expect(sellerCalls.length).toBe(1);
    for (const c of sellerCalls) {
      expect(c).toMatch(/\bv_price\b/);
      expect(c).not.toContain("v_buyer_price");
    }
  });
});

// ── FTU-0767 / FTU-1760 / DEC-122 SQL (review 12-03: 20261203181503) ─────────────────────────────────────────────────
// Behaviour runs verbatim in src/test/pglite/fixQueueQ105Review.pglite.mjs (ALL PASS; 16 FAILED with NEW_MIGRATION=skip).
// @mutate supabase/migrations/20261212190000_ftu0875_offer_notices_match_the_buttons.sql |                     to_char(CASE WHEN v_side = 'seller' THEN p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents) |                     to_char(CASE WHEN v_side = 'seller' THEN p_amount_cents
// @mutate supabase/migrations/20261212190000_ftu0875_offer_notices_match_the_buttons.sql |              to_char((v_rules.floor_price_cents + public.declutter_buyer_fee_cents(v_rules.floor_price_cents)) / 100.0, 'FM999990.00'), |              to_char(v_rules.floor_price_cents / 100.0, 'FM999990.00'),
// @mutate supabase/migrations/20261212100000_ftud_free_notices_no_strike_cap_porch.sql |                                 public.declutter_price_text(NEW.current_price_cents + public.declutter_buyer_fee_cents(NEW.current_price_cents))) END; |                                 public.declutter_price_text(NEW.current_price_cents)) END;
// @mutate supabase/migrations/20261211060150_ftu1761_paid_checkout_leaves_free_claims_out.sql |                   OR (c2.order_id = v_existing.id AND v_existing.stripe_checkout_session_id IS NOT NULL)) |                   OR false)
describe("FTU-0767 / FTU-1760: offer, saver and watch notices to a buyer say the buyer's price", () => {
  // FIX (20261203181503) was the buyer-fee packet; later restatements are pinned by file below.
  const fee = (x: string) => `${x} + public.declutter_buyer_fee_cents(${x})`;

  it("FTU-0767: the counter to the buyer, the automatic counter and both saver offers add the buyer fee; seller notices do not", () => {
    expect(defs.get("declutter_auto_offer_new_saver")?.file).toContain("20261212030000"); // FTUD-15 restated it (saver floor); FIX's buyer-fee words kept verbatim
    expect(defs.get("declutter_make_offer")?.file).toContain("20261212190000"); // FTU-0875 restated it with the buttons' words; // Q5-10 DEC-099 restated it with one seller notice
    // Restated by Q4-53 (20261209210000: DEC-093 item_in_review, DEC-087 one saver bell); the buyer-fee words verbatim.
    expect(defs.get("declutter_send_saver_offer")?.file).toContain("20261212030000"); // FTUD-15 restated it
    expect(defs.get("declutter_respond_offer")?.file).toContain("20261212190000"); // FTU-0875 restated it with the buttons' words; // Q4-112 restated it after Q4-53, adding the seller's take-back
    const respond = def("declutter_respond_offer");
    const counter = respond.slice(respond.indexOf("'New counteroffer'"), respond.indexOf("RETURN 'countered';"));
    expect(counter).toContain(`CASE WHEN v_side = 'seller' THEN ${fee("p_amount_cents")}`);
    // The named branch goes only to the seller (v_side = 'buyer'): the item price.
    expect(counter).toContain("v_buyer, to_char(p_amount_cents / 100.0, 'FM999990.00'), v_item.title)");
    const make = def("declutter_make_offer");
    const autoCounter = make.slice(make.indexOf("declutter_notify(v_uid, 'new_offers', 'New counteroffer'"), make.indexOf("'Offer answered automatically'"));
    expect(autoCounter).toContain(`(${fee("v_rules.floor_price_cents")}) / 100.0`);
    const sellerAnswer = make.slice(make.indexOf("'Offer answered automatically'"), make.indexOf("RETURN v_id;", make.indexOf("'Offer answered automatically'")));
    expect(sellerAnswer).not.toContain("declutter_buyer_fee_cents");
    for (const n of ["declutter_send_saver_offer", "declutter_auto_offer_new_saver"]) {
      const f = def(n);
      const notice = f.slice(f.indexOf("'Offer on an item you saved'"), f.indexOf("'/declutter?tab=buying'"));
      expect(notice.match(new RegExp(`\\(${fee("v_amount").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\) / 100\\.0`, "g"))?.length, n).toBe(2);
      expect(notice.match(/declutter_buyer_fee_cents\(v_item\.current_price_cents\)/g)?.length, n).toBe(2);
      expect(notice, n).not.toContain("to_char(v_amount / 100.0");
    }
  });

  it("FTU-1760: the price-drop notice to a watcher says the price plus the buyer fee; the ledger keeps the item price", () => {
    expect(defs.get("declutter_price_drop_alert")?.file).toContain("20261212100000"); // Q5-32 restated it (20261211210250); FTUD-168..175 (b1d5a4f1a4) again
    const f = def("declutter_price_drop_alert");
    expect(f).toContain(`public.declutter_price_text(${fee("NEW.current_price_cents")})`);
    expect(f).toContain("VALUES (NEW.id, w.user_id, NEW.current_price_cents)");
  });

  it("FTU-0767 / FTU-1760 (the class): every live notice that quotes a price to a buyer or saver in these words adds the fee", () => {
    const BUYER_WORDS = /'You got a \$%s counteroffer|offered you "%s" for \$%s|dropped to %s/;
    const seen: string[] = [];
    for (const [name, d] of defs) {
      const body = blankSqlComments(d.stmt);
      if (!BUYER_WORDS.test(body)) continue;
      seen.push(name);
      expect(body, name).toContain("declutter_buyer_fee_cents(");
    }
    expect(seen.length).toBeGreaterThan(4);
  });

  it("DEC-122: start_checkout lets a line on the open order with a page reach its idempotent return; my_cart says pay_until", () => {
    expect(defs.get("declutter_start_checkout")?.file).toContain("20261211060150"); // FTU-1761 restated it after DEC-122 (FIX), leaving free claims out of the paid checkout
    const start = def("declutter_start_checkout");
    expect(start.match(/OR \(c2?\.order_id = v_existing\.id AND v_existing\.stripe_checkout_session_id IS NOT NULL\)/g)?.length).toBe(2);
    // The BUY-1 window itself is kept for every other line.
    expect(start.match(/now\(\) <= c2?\.created_at \+ public\.declutter_hold_length\(c2?\.price_cents, c2?\.source\) \+ interval '10 minutes'/g)?.length).toBe(2);
    expect(defs.get("declutter_my_cart")?.file).toContain("20261228061307"); // DBU-01 last, after SELL-01 last, after FTU-1150; FTUD-13 added seller_name; Q4-98 DEC-475 restated it after DEC-122 (FIX), adding the booking state
    const cart = def("declutter_my_cart");
    expect(cart).toContain("pay_until timestamp with time zone, pickup_booked boolean");
    expect(cart).toContain("WHEN o.status = 'awaiting_payment' AND o.stripe_checkout_session_id IS NOT NULL THEN c.checkout_by");
    expect(DECLUTTER_ERROR_COPY.new_page_too_late).toMatch(/^There isn't time left/);
  });
});

// ── DEC-078 ──────────────────────────────────────────────────────────────────────────────────────────────────────
function renderRules(priceCents: number, floorCents: number | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ul><DeclutterOfferRules itemId="item-1" priceCents={priceCents} acceptsOffers floorCents={floorCents} rowClassName="row" /></ul>
    </QueryClientProvider>,
  );
}
const autoSwitch = () => screen.getByRole("switch", { name: "Answer offers for me" });

describe("DEC-078: 'Answer offers for me' needs a lowest price below the price", () => {
  it("DEC-078: lowest = price greys the switch, says what to do, and a typed lowest price is saved; the server refuses too", async () => {
    renderRules(4000, 4000);
    await rulesLoaded();
    expect(autoSwitch().hasAttribute("disabled")).toBe(true);
    expect(document.querySelector("[data-offer-auto-needs-floor]")?.textContent).toBe("Set a lowest price below $40 first.");
    // The lowest-price row shows (it used to hide whenever any lowest price was saved), with a field and Suggest one.
    expect(document.querySelector("[data-offer-floor]")).not.toBeNull();
    const field = screen.getByLabelText("Lowest price in dollars");
    fireEvent.change(field, { target: { value: "40" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls).toContainEqual(["price", "item-1", 4000, 3000]));
    // Server: the newest set_offer_rules refuses, with words in both languages.
    const fn = def("declutter_set_offer_rules");
    expect(defs.get("declutter_set_offer_rules")?.file).toContain("20261203173255");
    expect(fn).toMatch(/IF p_accepts_offers AND p_auto_offers THEN[\s\S]*IF v_floor IS NULL OR v_price IS NULL OR v_floor >= v_price THEN\s+RAISE EXCEPTION 'floor_required'/);
    expect(DECLUTTER_ERROR_COPY.floor_required).toBe("Set a lowest price below your price first. Then we can answer offers for you.");
    expect(readFileSync("src/lib/i18n/esDeclErrors.ts", "utf8")).toContain('"de.floor_required":');
    expect(readFileSync("src/lib/i18n/esListingParts.ts", "utf8")).toContain('"lp.or.floorFirst":');
  });

  it("DEC-078: a lowest price below the price leaves the switch usable, and an auto answer already on can always be turned off", async () => {
    const { unmount } = renderRules(4000, 3000);
    await waitFor(() => expect(autoSwitch().hasAttribute("disabled")).toBe(false));
    expect(document.querySelector("[data-offer-auto-needs-floor]")).toBeNull();
    expect(document.querySelector("[data-offer-floor]")).toBeNull();
    fireEvent.click(autoSwitch());
    await waitFor(() => expect(calls).toContainEqual(["rules", "item-1", true, true]));
    unmount();
    priv.auto_offers = true;
    renderRules(4000, 4000);
    await waitFor(() => expect(autoSwitch().getAttribute("aria-checked")).toBe("true"));
    expect(autoSwitch().hasAttribute("disabled")).toBe(false);
    fireEvent.click(autoSwitch());
    await waitFor(() => expect(calls).toContainEqual(["rules", "item-1", true, false]));
  });
});

// ── DEC-082 ──────────────────────────────────────────────────────────────────────────────────────────────────────
const offer = (over: Partial<MyOffer>): MyOffer => ({
  offer_id: "o1", item_id: "item-1", item_title: "Lamp", my_side: "buyer", amount_cents: 3500, awaiting: "seller", status: "open",
  respond_by: "2026-12-05T18:00:00Z", counter_count: 0, current_price_cents: 4000, floor_price_cents: null, updated_at: "2026-12-03T18:00:00Z", ...over,
});
const line = (over: Partial<CartLine>): CartLine => ({
  line_id: "l1", item_id: "item-1", item_title: "Lamp", my_side: "buyer", seller_id: "s1", price_cents: 3500, status: "in_cart",
  checkout_by: "2026-12-04T20:00:00Z", order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null, porch_ok: true, ...over,
});

describe("DEC-082: an automatic answer is said as it happened", () => {
  it("DEC-082: accepted at once -> 'Accepted right away' with Go to checkout; countered -> the seller's price with Answer it", async () => {
    // What the buyer's own reads say after Send.
    expect(await readOfferOutcome("o1", "item-1", async () => [offer({ status: "accepted" })], async () => [line({})]))
      .toEqual({ kind: "accepted", checkoutBy: "2026-12-04T20:00:00Z" });
    expect(await readOfferOutcome("o1", "item-1", async () => [offer({ awaiting: "buyer", amount_cents: 3000 })], async () => []))
      .toEqual({ kind: "countered", offerId: "o1", amountCents: 3000 });
    expect(await readOfferOutcome("o1", "item-1", async () => [offer({})], async () => [])).toEqual({ kind: "sent" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await readOfferOutcome("o1", "item-1", async () => { throw new Error("offline"); }, async () => [])).toEqual({ kind: "sent" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();

    const onCheckout = vi.fn();
    const { unmount } = render(<MemoryRouter><OfferSentWhatNext cents={3500} outcome={{ kind: "accepted", checkoutBy: "2026-12-04T20:00:00Z" }}
      onClose={() => {}} onBrowse={() => {}} onCheckout={onCheckout} /></MemoryRouter>);
    const sheet = screen.getByTestId("what-next-sheet");
    expect(sheet.textContent).toContain("Accepted right away");
    expect(sheet.textContent).toContain("Check out by Fri, Dec 4, 2:00 PM or it goes back up and you get a strike.");
    expect(sheet.textContent).not.toContain("48 hours");
    fireEvent.click(screen.getByRole("button", { name: "Go to checkout" }));
    expect(onCheckout).toHaveBeenCalled();
    unmount();

    const onAnswer = vi.fn();
    render(<MemoryRouter><OfferSentWhatNext cents={2900} outcome={{ kind: "countered", offerId: "o9", amountCents: 3000 }}
      onClose={() => {}} onBrowse={() => {}} onAnswer={onAnswer} /></MemoryRouter>);
    const counter = screen.getByTestId("what-next-sheet");
    expect(counter.textContent).toContain("The seller answered");
    // One price, fee included: $30 + 5% + 70c.
    expect(counter.textContent).toContain("They'll take $32.20");
    expect(counter.textContent).not.toContain("The seller has 48 hours to answer");
    fireEvent.click(screen.getByRole("button", { name: "Answer it" }));
    expect(onAnswer).toHaveBeenCalledWith("o9");

    // The panel waits for the answer before it opens the sheet, and links each action to its place in Buying.
    const panel = code("src/components/declutter/DeclutterOfferPanel.tsx");
    const success = panel.slice(panel.indexOf("onSuccess: async (offerId) => {"), panel.indexOf("onError: (err) => { if (!askCardIfRefused(err))"));
    expect(success.length).toBeGreaterThan(200);
    expect(success.indexOf("await readOfferOutcome(")).toBeGreaterThan(-1);
    expect(success.indexOf("setSentOutcome(outcome);")).toBeGreaterThan(success.indexOf("await readOfferOutcome("));
    expect(success.indexOf("setSentCents(offered);")).toBeGreaterThan(success.indexOf("setSentOutcome(outcome);"));
    expect(panel).toContain('queryKey: ["declutter", "my-offers"], queryFn: fetchMyOffers, staleTime: 0');
    expect(panel).toContain('queryKey: ["declutter", "my-cart"], queryFn: fetchMyCart, staleTime: 0');
    expect(panel).toContain("onAnswer={(offerId) => { setSentCents(null); navigate(`/declutter?tab=buying&offer=${offerId}`); }}");
  });
});

// ── DEC-568 ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Red before (origin/train/ftux-1203 bfbc69668f): no trigger, notice, close rule or badge count existed for a held
// listing. The behaviour runs verbatim in src/test/pglite/fixQueueQ105Held.pglite.mjs (ALL PASS; 11 FAILED with
// NEW_MIGRATION=skip).
// @mutate supabase/migrations/20261203191654_declutter_held_listings_reach_the_admin.sql |   AFTER INSERT OR UPDATE OF status ON public.declutter_items |   AFTER INSERT ON public.declutter_items
// @mutate supabase/migrations/20261203191654_declutter_held_listings_reach_the_admin.sql |   AFTER UPDATE OF ai_flag_reason, ai_check_attempts ON public.declutter_item_private |   AFTER UPDATE OF ai_checked_at ON public.declutter_item_private
// @mutate supabase/migrations/20261203191654_declutter_held_listings_reach_the_admin.sql |                         AND n.read = false); |                         AND true);
// @mutate supabase/migrations/20261209233500_q4_67_review_followup.sql |       ('declutter listings waiting for you',        'declutter-held-listings') |       ('declutter listings waiting',                'declutter-held-listing')
// @mutate src/components/admin/adminRailBadges.ts | + (declutterOn ? (held.data ?? 0) : 0) + (flagged.data ?? 0); | + (flagged.data ?? 0);
describe("DEC-568: a listing held for an admin reaches the admin", () => {
  const HELD_FILE = "20261203191654_declutter_held_listings_reach_the_admin.sql";
  const HELD = `supabase/migrations/${HELD_FILE}`;
  const TITLE = "'Declutter listings waiting for you'";

  it("DEC-568: every path that holds a listing (the class) is caught by a trigger that tells the admins", () => {
    // Inventory: every live function that moves a declutter listing to pending_review.
    const holders = [...defs].filter(([, d]) => /UPDATE public\.declutter_items[\s\S]{0,200}?SET status = 'pending_review'/.test(blankSqlComments(d.stmt)))
      .map(([n]) => n);
    expect(holders.length).toBeGreaterThan(4);
    // They are all covered by one trigger on the status column (any path, today's or later), plus one on the check
    // columns for a listing already held for its re-check.
    const m = sql(HELD).replace(/\s+/g, " ");
    expect(m).toContain("CREATE TRIGGER trg_declutter_held_listing_alert AFTER INSERT OR UPDATE OF status ON public.declutter_items FOR EACH ROW EXECUTE FUNCTION public.declutter_held_listing_alert_on_item();");
    expect(m).toContain("CREATE TRIGGER trg_declutter_held_listing_alert_on_check AFTER UPDATE OF ai_flag_reason, ai_check_attempts ON public.declutter_item_private FOR EACH ROW EXECUTE FUNCTION public.declutter_held_listing_alert_on_check();");
    expect(def("declutter_held_listing_alert_on_item")).toContain("PERFORM public.declutter_alert_held_listing(NEW.id);");
    expect(def("declutter_held_listing_alert_on_check")).toContain("PERFORM public.declutter_alert_held_listing(NEW.item_id);");
    const n = def("declutter_alert_held_listing").replace(/\s+/g, " ");
    expect(n).toContain(TITLE);
    expect(n).toContain("'admin_alert', '/admin?view=declutter' FROM public.user_roles ur WHERE ur.role = 'admin'");
    expect(n).toContain(`AND n.title = ${TITLE} AND n.read = false`);
    expect(n).toContain("(pv.ai_flag_reason IS NOT NULL OR (pv.ai_checked_at IS NULL AND pv.ai_check_attempts >= 3))");
    expect(n).toContain("AND NOT public.is_test_subject(i.seller_id)");
    expect(n).toContain("Photo checks are failing:");
  });

  it("DEC-568: the alert closes itself once no real listing is held, and the Declutter badge counts held listings", () => {
    // Both restated verbatim plus one line by 20261209233500 (Q4-67 JOB-288); the Declutter lines are unchanged.
    expect(defs.get("admin_alert_close_rule")?.file).toMatch(new RegExp(`${HELD_FILE}|20261209233500_q4_67_review_followup\\.sql`));
    expect(def("admin_alert_close_rule")).toMatch(/\('declutter listings waiting for you',\s+'declutter-held-listings'\)/);
    expect(defs.get("admin_queue_still_pending")?.file).toMatch(new RegExp(`${HELD_FILE}|20261209233500_q4_67_review_followup\\.sql`));
    expect(def("admin_queue_still_pending")).toMatch(/ELSIF p_rule = 'declutter-held-listings' THEN\s+RETURN EXISTS \(/);
    const rail = code("src/components/admin/adminRailBadges.ts");
    const hook = rail.slice(rail.indexOf("function useDeclutterQueueCount("), rail.indexOf("export function useAdminPendingCounts("));
    expect(hook).toContain('queryKey: ["declutter", "admin-pending", "rail-count"]');
    expect(hook).toContain("(await m.fetchPendingForAdmin(false)).length");
    expect(hook).toContain("+ (declutterOn ? (held.data ?? 0) : 0)");
  });
});
