/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15): the buyer's order sheet.
 * SHO-072: a porch shop's sheet showed the left-out rule for a rental, which the server hands over in person
 * (20261108200421 moves a porch order with a rental line to in_person). Red before: the @mutate below.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx | inPerson={rental} /> | inPerson={false} />
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ onChange }: { onChange: (v: string) => void }) => <button type="button" data-testid="day" onClick={() => onChange("2026-10-21")}>21</button>,
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchOrderTerms: vi.fn(), requestOrder: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "porch" }));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => ({ delivers: false, fee_cents: 0, radius_miles: null, helpr_delivery: false }),
}));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: async () => [] }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportItem: () => null }));

import ShopOrderSheet from "@/components/shops/ShopOrderSheet";

const TERMS: OrderTerms = {
  cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", paused: false, open_weekdays: [0, 1, 2, 3, 4, 5, 6],
  daily_order_cap: null, today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};
const item = (id: string, title: string, over: Partial<ShopItem> = {}) => ({
  id, kind: "made", subtype: "candles", status: "live", title, description: "", price_cents: 4000, lead_time_days: 0, stock_count: null,
  home_kitchen: false, photos: [], ...over,
}) as unknown as ShopItem;
const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T15:00:00Z"));
  items.fetchShopItems.mockResolvedValue([item("p1", "Fig candle"), item("p4", "Party tent", { kind: "rental", subtype: "party_rentals" } as Partial<ShopItem>)]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("SHO-072: the handover note follows the lines picked", () => {
  it("a porch shop shows the left-out rule for goods, and the in-person rule once a rental is in the order", async () => {
    wrap(<ShopOrderSheet shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
    expect((await screen.findByTestId("shop-order-handover-mode")).textContent).toMatch(/leaves your order out/);
    fireEvent.click(screen.getByRole("button", { name: "One more Party tent" }));
    expect(screen.getByTestId("shop-order-handover-mode").textContent).toMatch(/^Pickup and buyer protection/);
    expect(screen.getByTestId("shop-order-handover-mode").textContent).not.toMatch(/leaves your order out/);
  });
});
