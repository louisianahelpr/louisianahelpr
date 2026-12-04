/**
 * Shops audit 11-08 #8: the order sheet's total matched the card charge only for members who had paid the one-time
 * account setup fee. shop-checkout adds that fee as its own line (20261105181603 B), so the sheet now shows it when it
 * is owed and calls the sum "Total before tax" (tax is added at checkout). Declutter's BuyerTotal rule, same hook.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx |   const setupFeeCents = itemsCents > 0 ? setupFeeOwed : 0; |   const setupFeeCents = 0;
 * @mutate src/components/shops/ShopOrderSheet.tsx | <dt>Total before tax</dt> | <dt>Total</dt>
 *
 * Review of P1 (owner 12-03, "5 per package delivery", 20261203192728): a Helpr order's buyer fee is 5% of items +
 * delivery + 70c (shop_set_order_helpr_delivery freezes it and Stripe charges it), so the sheet's total uses the same
 * fee; pickup and the shop's own delivery keep 5% of items + 70c.
 * @mutate src/components/shops/ShopOrderSheet.tsx | shopHelprBuyerFeeCents(itemsCents, helprCents) | buyerFeeCents(itemsCents)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ onChange }: { onChange: (v: string) => void }) => (
    <button type="button" onClick={() => onChange("2026-10-21")}>day 2026-10-21</button>
  ),
}));
const fee = vi.hoisted(() => ({ cents: 200, known: true }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => fee.cents, useFirstPayoutFeeKnown: () => fee.known }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchOrderTerms: vi.fn(), requestOrder: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "in_person" }));
const offer = vi.hoisted(() => ({
  now: { delivers: false, fee_cents: 0, radius_miles: 0, helpr_delivery: false } as { delivers: boolean; fee_cents: number; radius_miles: number; helpr_delivery: boolean },
  quote: { delivery_cents: 500, delivery_miles: 3 },
}));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => offer.now,
  fetchHelprDeliveryQuote: async () => offer.quote,
}));

import ShopOrderSheet from "./ShopOrderSheet";

const ITEM = {
  id: "p1", kind: "made", subtype: "candles", status: "live", title: "Fig candle", description: "", price_cents: 2000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [],
} as unknown as ShopItem;
const TERMS: OrderTerms = {
  cancel_policy: "until_accept", paused: false, open_weekdays: [2, 3, 4, 5, 6], daily_order_cap: null,
  today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};

async function pick() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><ShopOrderSheet shopId="s1" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
  fireEvent.click(screen.getByText("day 2026-10-21"));
}

beforeEach(() => {
  offer.now = { delivers: false, fee_cents: 0, radius_miles: 0, helpr_delivery: false };
  offer.quote = { delivery_cents: 500, delivery_miles: 3 };
  fee.cents = 200;
  fee.known = true;
  items.fetchShopItems.mockResolvedValue([ITEM]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
});

describe("the order sheet's total", () => {
  it("a first-time buyer sees the setup fee and a total that matches the card before tax", async () => {
    await pick();
    expect(screen.getByTestId("shop-order-setup-fee").textContent).toBe("$2.00");
    // $20 + fee $1.70 + setup $2 = $23.70.
    expect(screen.getByTestId("shop-order-total").textContent).toBe("$23.70");
    expect(screen.getByText("Total before tax")).toBeTruthy();
  });

  it("a buyer who already paid it sees no fee line", async () => {
    fee.cents = 0;
    await pick();
    expect(screen.queryByTestId("shop-order-setup-fee")).toBeNull();
    expect(screen.getByTestId("shop-order-total").textContent).toBe("$21.70");
  });

  it("while the answer loads, the sheet says the fee may be added", async () => {
    fee.cents = 0;
    fee.known = false;
    await pick();
    expect(screen.getByTestId("shop-order-fee-words").textContent).toBe("Includes a small Louisiana Helpr service fee. Sales tax and any one-time setup fee are added at checkout.");
  });
});

async function typeAddress() {
  fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "100 Main St" } });
  fireEvent.change(screen.getByLabelText("City"), { target: { value: "Lafayette" } });
  fireEvent.change(screen.getByLabelText("ZIP"), { target: { value: "70501" } });
}

describe("the order sheet's total with a delivery (review of P1, 12-03)", () => {
  it("a $5 Helpr delivery: the fee is on items + delivery, so $20 + $5 shows $26.95, what Stripe charges", async () => {
    fee.cents = 0;
    offer.now = { delivers: false, fee_cents: 0, radius_miles: 0, helpr_delivery: true };
    await pick();
    fireEvent.click(await screen.findByRole("button", { name: "Helpr delivery" }));
    expect(screen.getByText(/It's \$5 within 5 miles of the shop\. Farther out it's \$6 plus \$1\.50 for every mile of the trip, up to 50 miles\./)).toBeTruthy();
    await typeAddress();
    fireEvent.click(screen.getByRole("button", { name: "See the price" }));
    expect(await screen.findByText("Helpr delivery: $5.00 for 3 miles")).toBeTruthy();
    // 2000 + (round(2500 x 5%) + 70 = 195) + 500 = 2695.
    expect(screen.getByTestId("shop-order-total").textContent).toBe("$26.95");
  });

  it("a per-mile Helpr delivery past 5 miles (50 mi = $81): the fee grows with it", async () => {
    fee.cents = 0;
    offer.now = { delivers: false, fee_cents: 0, radius_miles: 0, helpr_delivery: true };
    offer.quote = { delivery_cents: 8100, delivery_miles: 50 };
    await pick();
    fireEvent.click(await screen.findByRole("button", { name: "Helpr delivery" }));
    await typeAddress();
    fireEvent.click(screen.getByRole("button", { name: "See the price" }));
    expect(await screen.findByText("Helpr delivery: $81.00 for 50 miles")).toBeTruthy();
    // 2000 + (round(10100 x 5%) + 70 = 575) + 8100 = 10675.
    expect(screen.getByTestId("shop-order-total").textContent).toBe("$106.75");
  });

  it("the shop's own delivery keeps the items-only fee", async () => {
    fee.cents = 0;
    offer.now = { delivers: true, fee_cents: 500, radius_miles: 10, helpr_delivery: true };
    await pick();
    fireEvent.click(await screen.findByRole("button", { name: "Delivery, $5.00" }));
    // 2000 + 170 + 500.
    expect(screen.getByTestId("shop-order-total").textContent).toBe("$26.70");
  });
});
