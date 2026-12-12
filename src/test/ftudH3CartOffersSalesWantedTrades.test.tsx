/**
 * FTUD-13 / 14 / 15 / 16 / 17 / 44 / 46 (Declutter first-time-user findings 12-11, ~/.lh-shots/ftu-declutter-1211).
 *
 *   FTUD-13  each paid cart card names its seller (a "From Marie L." heading); 2+ paid checkouts say they are 2+ payments.
 *   FTUD-14  after paying one seller, the What next sheet names the other checkout still waiting and offers Pay for it now.
 *   FTUD-15  "Send them an offer" only where 10% fits above a lowest price the seller chose; else "Change price".
 *   FTUD-16  the sale sheet says how many listings it lowers before Start, and Start is off when it lowers none.
 *   FTUD-17  the Wanted poster's budget is shown fee-included, like the replies and matches under it.
 *   FTUD-44  trades only on porch or home pickup listings: the sell switch, the trade sheet and the server.
 *   FTUD-46  the trade sheet and the seller's accept say what protects each side.
 * Server: src/test/pglite/ftudH3SellerTools.pglite.mjs (2026-12-11: 24 PASS applied 3x; NEW_MIGRATION=skip 20 FAIL).
 *
 * @mutate src/components/declutter/DeclutterCartWords.tsx |   if (sellerName) { |   if (false) {
 * @mutate src/components/declutter/DeclutterCartWords.tsx |   return paidCheckouts >= 2 ? | return paidCheckouts >= 99 ?
 * @mutate src/components/declutter/BoughtWhatNext.tsx |     if (paidSellerId && l.seller_id === paidSellerId) continue; |
 * @mutate src/lib/declutter/sellerTools.ts |   return SAVER_OFFER_PERCENTS.some((p) => saverOfferAllowed(priceCents, p, floorCents)); |   return true;
 * @mutate src/components/declutter/ShopSaleCard.tsx |   if (preview.lowered === 0) return t("dt5.sale.previewNone"); |
 * @mutate src/components/declutter/DeclutterWantedViews.tsx |   return t("dsl.wv.upToWithFee", { price: oneItemTotalDollars(maxCents), miles }); |   return t("dsl.wv.upToWithFee", { price: formatPrice(maxCents), miles });
 * @mutate src/lib/declutter/trades.ts |   return ways.includes("pickup_home") \|\| (ways.includes("porch") && it.porch_ok !== false); |   return true;
 * @mutate src/components/declutter/SellTradesRow.tsx |   return ways !== undefined && !ways.includes("porch") && !ways.includes("pickup_home"); |   return false;
 * @mutate supabase/migrations/20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql |               WHEN COALESCE(p_drop_pct, 0) = 0 AND p_floor >= p_current THEN NULL | WHEN false THEN NULL
 * @mutate supabase/migrations/20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql |   IF p_accepts_trades AND NOT public.declutter_item_free_pickup_ok(v_item.handovers, v_item.porch_ok) THEN |   IF false THEN
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { setLang, t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enBoughtWhatNext";
import "@/lib/i18n/enDeclTop5";
import "@/lib/i18n/enOfferTrade";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enSellForm";
import { CheckoutCardHead, multiSellerNote } from "@/components/declutter/DeclutterCartWords";
import { otherCheckoutsWaiting, waitingCheckoutWords } from "@/components/declutter/BoughtWhatNext";
import { SaverOfferLine } from "@/components/declutter/SaverOffer";
import { shopSalePreviewWords, shopSaleOnWords } from "@/components/declutter/ShopSaleCard";
import { wantedBudgetLine } from "@/components/declutter/DeclutterWantedViews";
import { SellTradesRow, tradesNeedPickup } from "@/components/declutter/SellTradesRow";
import { saverOfferHasRoom } from "@/lib/declutter/sellerTools";
import { tradePickupReady } from "@/lib/declutter/trades";
import { newestFunction } from "@/test/helpers/parityReaders";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import type { CartLine, DeclutterItem } from "@/lib/declutter/api";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { esSellForm } from "@/lib/i18n/esSellForm";

const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const line = (over: Partial<CartLine>): CartLine => ({
  line_id: "l", item_id: "i", item_title: "Lamp", my_side: "buyer", seller_id: "s1", price_cents: 2000, status: "in_cart",
  checkout_by: "2030-01-01T21:45:00Z", order_id: null, order_status: null, handover: null, premium_cents: null, total_cents: null,
  porch_ok: true, source: "buy", seller_name: "Marie L.", ...over,
}) as CartLine;

describe("FTUD-13: the cart names each seller and says 2 sellers = 2 payments", () => {
  it("a paid card is headed by its seller", () => {
    setLang("en");
    const { container } = render(<CheckoutCardHead allFree={false} count={2} sellerName="Marie L." />);
    expect(container.textContent).toContain("From Marie L.: 2 items");
    const one = render(<CheckoutCardHead allFree={false} count={1} sellerName="Ann S." />);
    expect(one.container.textContent).toContain("From Ann S.: 1 item");
    // No name (an older server, a block): the old heading.
    expect(render(<CheckoutCardHead allFree={false} count={1} />).container.textContent).toContain(t("dbuy.card.paidOne"));
  });
  it("2+ paid checkouts say each is its own payment with its own fee", () => {
    expect(multiSellerNote(1)).toBeNull();
    expect(multiSellerNote(2)).toBe("2 sellers = 2 payments, each with its own small fee. Pay each one before its time runs out.");
  });
});

describe("FTUD-14: after paying one seller, the other checkout still waiting", () => {
  it("names the other seller's waiting item and its hold, and not the one just paid", () => {
    const lines = [
      line({ seller_id: "paid", item_title: "Chair", status: "paid", order_id: "o1", order_status: "paid" }),
      line({ seller_id: "paid", item_title: "Stool" }),
      line({ seller_id: "s2", item_title: "Lamp", seller_name: "Marie L.", pay_until: "2030-01-01T21:45:00Z" }),
      line({ seller_id: "s3", item_title: "Free rug", price_cents: 0 }),
      // A trade line: declutter_my_cart reads it from declutter_swaps ("swap"), never a declutter_cart_items row.
      Object.assign(line({ seller_id: "s4", item_title: "Traded", price_cents: 0 }), { source: "swap" as const }),
    ];
    const waiting = otherCheckoutsWaiting(lines, "paid");
    expect(waiting.map((w) => w.sellerId)).toEqual(["s2"]);
    setLang("en");
    expect(waitingCheckoutWords(waiting)).toBe("1 more checkout waiting: Lamp from Marie L., held until 3:45 PM. It's a separate payment.");
    expect(waitingCheckoutWords([])).toBeNull();
    expect(otherCheckoutsWaiting(lines, null).length).toBe(2);
  });
});

describe("FTUD-15: Send them an offer only where 10% or more fits", () => {
  it("the room rule", () => {
    expect(saverOfferHasRoom(4000, null)).toBe(true);
    expect(saverOfferHasRoom(4000, 3500)).toBe(true);
    expect(saverOfferHasRoom(3000, 3000)).toBe(false);
  });
  it("no room: the row offers Change price, never Send", () => {
    setLang("en");
    const item = { id: "it1", status: "live", current_price_cents: 3000, title: "Rug" } as DeclutterItem;
    const { container } = wrap(<SaverOfferLine item={item} saves={3} lastSend={undefined} floors={new Map([["it1", 3000]])} onChangePrice={() => {}} />);
    expect(container.querySelector("[data-saver-offer-open]")).toBeNull();
    expect(screen.getByRole("button", { name: "Change price" })).toBeTruthy();
    const roomy = wrap(<SaverOfferLine item={{ ...item, id: "it2" }} saves={3} lastSend={undefined} floors={new Map([["it2", null]])} />);
    expect(roomy.container.querySelector("[data-saver-offer-open]")).not.toBeNull();
  });
  it("server: the send, auto-offer and to-do count all use the saver floor", () => {
    const fl = flat(newestFunction("declutter_saver_floor").body);
    expect(fl).toContain("WHEN COALESCE(p_drop_pct, 0) = 0 AND p_floor >= p_current THEN NULL");
    const uses = ["declutter_send_saver_offer", "declutter_set_auto_liker_offer", "declutter_auto_offer_new_saver", "declutter_shop_sale_apply", "declutter_shop_sale_preview", "declutter_saver_offer_floors"]
      .filter((n) => flat(newestFunction(n).body).includes("public.declutter_saver_floor("));
    expect(uses.length).toBeGreaterThan(5);
    const home = flat(newestFunction("declutter_selling_home").body);
    expect(home).toContain("AND round(i.current_price_cents * 90 / 100.0)::integer >= COALESCE(public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct), 0)");
  });
});

describe("FTUD-16: the sale says what it lowers before Start", () => {
  it("preview and running words", () => {
    setLang("en");
    expect(shopSalePreviewWords({ lowered: 3, total: 5 })).toBe("This lowers 3 of your 5 listings. The rest are already at their lowest price.");
    expect(shopSalePreviewWords({ lowered: 0, total: 5 })).toContain("wouldn't lower any");
    expect(shopSalePreviewWords({ lowered: 5, total: 5 })).toBe("This lowers all 5 of your listings for sale.");
    expect(shopSalePreviewWords(null)).toBeNull();
    expect(shopSaleOnWords(20, "Sun, Dec 13", { lowered: 3, total: 5 })).toBe("20% off 3 listings until Sun, Dec 13.");
  });
});

describe("FTUD-17: the Wanted budget is fee-included", () => {
  it("$30 reads as $32.20 with fee (5% + 70c)", () => {
    setLang("en");
    expect(wantedBudgetLine(3000, 10)).toBe("up to $32.20 with fee · within 10 mi");
  });
});

describe("FTUD-44: trades only with porch or home pickup", () => {
  it("the client rule matches declutter_item_free_pickup_ok", () => {
    expect(tradePickupReady({ handovers: null })).toBe(true);
    expect(tradePickupReady({ handovers: ["porch"], porch_ok: true })).toBe(true);
    expect(tradePickupReady({ handovers: ["porch"], porch_ok: false })).toBe(false);
    expect(tradePickupReady({ handovers: ["ship"] })).toBe(false);
    expect(tradePickupReady({ handovers: ["delivery", "pickup_home"] })).toBe(true);
    expect(tradesNeedPickup(["meetup"])).toBe(true);
    expect(tradesNeedPickup(["porch"])).toBe(false);
    expect(tradesNeedPickup(undefined)).toBe(false);
  });
  it("the sell switch is off and says why with no porch pickup", () => {
    setLang("en");
    const form = { free: false } as Parameters<typeof SellTradesRow>[0]["s"]["form"];
    const { container } = render(<ul><SellTradesRow s={{ form, tradesWanted: true, setTradesWanted: () => {}, ways: ["seller_delivery"] }} /></ul>);
    expect(container.querySelector("[data-sell-trades]")?.getAttribute("data-sell-trades")).toBe("needs-pickup");
    expect(container.textContent).toContain(t("sf.tradesNeedPickup"));
  });
  it("server: setting trades on an item with no pickup is refused, and turn-on-for-all skips it", () => {
    expect(flat(newestFunction("declutter_set_trade_rules").body)).toContain("IF p_accepts_trades AND NOT public.declutter_item_free_pickup_ok(v_item.handovers, v_item.porch_ok) THEN RAISE EXCEPTION 'trade_needs_pickup'");
    expect(flat(newestFunction("declutter_trades_prompt_answer").body)).toContain("AND public.declutter_item_free_pickup_ok(i.handovers, i.porch_ok);");
  });
});

describe("FTUD-46 and the new words in Spanish", () => {
  it("both sides read what protects them", () => {
    setLang("en");
    expect(t("dp.tradeSafety")).toContain("the trade ends and your item goes back on sale");
    expect(t("dsl.tr.acceptBody")).toContain("A handover can't be undone");
  });
  it("every new key has Spanish, with no em dash", () => {
    const es: Record<string, string> = { ...esDeclPanels, ...esDeclTop5, ...esDeclSell, ...esSellForm };
    const keys = ["dbuy.card.fromOne", "dbuy.card.fromMany", "dbuy.cart.multiSeller", "dbuy.wn.waitOne", "dbuy.wn.waitMany", "dbuy.wn.payNext",
      "dt5.so.lowerAsk", "dt5.so.changePrice", "dt5.sale.previewSome", "dt5.sale.previewNone", "dt5.sale.onSome", "dsl.wv.upToWithFee",
      "dp.tradeSafety", "dp.tradeNotReadyWhy", "dp.tradeNeedsPickup", "sf.tradesNeedPickup", "dsl.tr.acceptBody"];
    for (const k of keys) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], k).not.toMatch(/—/);
    }
    expect(keys.length).toBeGreaterThan(15);
  });
});
