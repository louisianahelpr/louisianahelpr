/**
 * FTUD-M3 (Declutter first-time-user audit 12-11), part 2.
 * 78: a Buy now hold that just ran out says "Time ran out ... It's back on sale" in the cart for a few minutes, instead
 *     of the line silently vanishing. (The "last call" notice ~10 minutes before a Buy now hold ends already exists:
 *     declutter_buy_now_last_call_sweep, 20261107174801, run by the 10-minute declutter-book-by-reminders job.)
 * 135: the seller's counter card shows what the buyer offered first ("You offered $26.95" for a $25 offer).
 *
 * @mutate src/components/declutter/payWindow.ts |     return endedAt <= now && now - endedAt < RAN_OUT_SHOWN_MS; |     return false;
 * @mutate src/components/declutter/DeclutterOffersSection.tsx |   const theirCounter = o.my_side === "buyer" && o.awaiting === "buyer" && !wantedReply && !saverOffer; |   const theirCounter = false;
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CartLine, MyOffer } from "@/lib/declutter/api";

const state = vi.hoisted(() => ({ offers: [] as unknown[], cart: [] as unknown[], last: null as number | null, lastAsked: [] as string[] }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyOffers: async () => state.offers,
  fetchMyCart: async () => state.cart,
  fetchPhotos: async () => [],
  fetchItemHandovers: async () => null,
  fetchMyLastOfferCents: async (id: string) => { state.lastAsked.push(id); return state.last; },
}));
vi.mock("./DeclutterHandoverViews", () => ({ PaidOrdersSection: () => null }));
vi.mock("./BuyerTotal", () => ({ BuyerTotal: () => null }));

import { CartView, OffersSection } from "./DeclutterTradeViews";
import { RAN_OUT_SHOWN_MS, ranOutLines } from "./payWindow";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enOfferCards } from "@/lib/i18n/enOfferCards";
import { esOfferCards } from "@/lib/i18n/esOfferCards";

const show = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

const line = (over: Partial<CartLine>): CartLine => ({
  line_id: "l1", item_id: "i1", item_title: "Oak chair", my_side: "buyer", seller_id: "s1", price_cents: 2500, status: "in_cart",
  checkout_by: new Date(Date.now() - 60_000).toISOString(), order_id: null, order_status: null, handover: null, premium_cents: null,
  total_cents: null, porch_ok: true, source: "buy", ...over,
} as CartLine);

describe("FTUD-78: a Buy now hold that ran out says so", () => {
  beforeEach(() => { state.cart = []; });

  it("FTUD-78 picks only paid Buy now lines that ended in the last few minutes", () => {
    const now = Date.now();
    const ago = (ms: number) => new Date(now - ms).toISOString();
    expect(ranOutLines([line({ checkout_by: ago(60_000) })], now)).toHaveLength(1);
    expect(ranOutLines([line({ checkout_by: ago(60_000), status: "missed" })], now)).toHaveLength(1);
    expect(ranOutLines([line({ checkout_by: ago(RAN_OUT_SHOWN_MS + 1000) })], now)).toHaveLength(0);
    expect(ranOutLines([line({ checkout_by: ago(-60_000) })], now)).toHaveLength(0); // still held
    expect(ranOutLines([line({ checkout_by: ago(60_000), source: "offer" })], now)).toHaveLength(0); // a strike line has its own notice
    expect(ranOutLines([line({ checkout_by: ago(60_000), price_cents: 0 })], now)).toHaveLength(0); // a free claim
    expect(ranOutLines([line({ checkout_by: ago(60_000), status: "paid" })], now)).toHaveLength(0);
    expect(ranOutLines([line({ checkout_by: ago(60_000), my_side: "seller" })], now)).toHaveLength(0);
  });

  it("FTUD-78 the cart shows 'Time ran out ... back on sale' (en and es), also when nothing else is in it", async () => {
    state.cart = [line({ status: "missed" })];
    show(<CartView hideEmpty />);
    await waitFor(() => expect(document.querySelector("[data-cart-ran-out]")?.textContent).toBe("Time ran out on \"Oak chair\". It's back on sale."));
    expect(esDeclPanels["dbuy.co.ranOutOne"]).toContain("Volvió a estar a la venta");
    expect(enDeclBuy["dbuy.co.ranOutMany"]).toBe("Time ran out on {n} items. They're back on sale.");
  });
});

describe("FTUD-135: the counter card shows the buyer's first offer", () => {
  const COUNTER: MyOffer = {
    offer_id: "o1", item_id: "i1", item_title: "Oak chair", my_side: "buyer", amount_cents: 3200, awaiting: "buyer", status: "open",
    respond_by: new Date(Date.now() + 40 * 3_600_000).toISOString(), counter_count: 1, current_price_cents: 4000, floor_price_cents: null,
    updated_at: "2026-12-11",
  };
  beforeEach(() => { state.offers = [COUNTER]; state.cart = []; state.last = 2500; state.lastAsked = []; });

  it("FTUD-135 'You offered $26.95' (a $25 offer, fee included) under their counter", async () => {
    show(<OffersSection side="buyer" />);
    await waitFor(() => expect(document.querySelector("[data-offer-you-offered]")?.textContent).toBe("You offered $26.95"));
    expect(state.lastAsked).toEqual(["o1"]);
    expect(esOfferCards["dof.youOffered"]).toBe("Usted ofreció {amount}");
    expect(enOfferCards["dof.youOffered"]).toBe("You offered {amount}");
  });

  it("FTUD-135 says nothing on the buyer's own offer, on a seller's row, or with no earlier price", async () => {
    state.offers = [{ ...COUNTER, awaiting: "seller" }, { ...COUNTER, offer_id: "o2", item_id: "i2", my_side: "seller" }];
    show(<OffersSection side="buyer" />);
    await waitFor(() => expect(document.querySelectorAll("[data-offer-row]").length).toBeGreaterThan(0));
    expect(state.lastAsked).toEqual([]);
    expect(document.querySelector("[data-offer-you-offered]")).toBeNull();
  });
});
