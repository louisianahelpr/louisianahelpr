/**
 * Audit 12-03 Shops, lane sho-02 (12-16): the buyer's order sheet.
 * SHO-216: the order section's heading was 13px semibold on a flat card, the smallest heading on the shop page.
 *
 * SHO-164: on the shop page (one shared order) the form listed every item again at 0, a second cart below the cards.
 * @mutate src/components/shops/ShopOrderSheet.tsx |   const listed = sharesOrder ? orderable.filter((i) => chosenIds.has(i.id)) : orderable; |   const listed = orderable;
 * @mutate src/components/shops/ShopOrderSheet.tsx | const SHEET_HEAD = "font-sans text-base font-bold not-italic text-foreground"; | const SHEET_HEAD = "text-ds-13 font-semibold";
 * @mutate src/components/shops/ShopOrderSheet.tsx | bg-card p-4 shadow-sm" aria-labelledby={headId} | bg-card p-4" aria-labelledby={headId}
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
const offer = vi.hoisted(() => ({ helpr: false, ready: undefined as boolean | undefined }));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => ({ delivers: false, fee_cents: 0, radius_miles: 10, helpr_delivery: offer.helpr, helpr_ready: offer.ready }),
}));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: async () => [] }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportItem: () => null }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => undefined) }));

import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import { ShopCartProvider, useShopCart } from "@/components/shops/shopCart";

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
  offer.helpr = false;
  offer.ready = undefined;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("SHO-216: the order section reads as a section", () => {
  it("'Your order' is a 16px bold heading on a raised card, like the shop's other sections", async () => {
    wrap(<ShopOrderSheet shopId="s1" />);
    const head = await screen.findByRole("heading", { name: "Your order" }, { timeout: 5000 });
    await screen.findByRole("button", { name: "One more Fig candle" }, { timeout: 5000 });
    const h = screen.getByRole("heading", { name: "Your order" });
    expect(h.className).toContain("text-base");
    expect(h.className).toContain("font-bold");
    expect(h.className).not.toContain("text-ds-13");
    expect(screen.getByTestId("shop-order-sheet-card").className).toContain("shadow-sm");
    expect(head).toBeTruthy();
  });
});

function AddFig() {
  const { setQty } = useShopCart();
  return <button type="button" onClick={() => setQty((q) => ({ ...q, p1: 1 }))}>card add Fig</button>;
}

describe("SHO-164: the order form lists the chosen lines only", () => {
  it("nothing chosen: one line pointing at the cards, no steppers, date, terms or total", async () => {
    wrap(<ShopCartProvider><AddFig /><ShopOrderSheet shopId="s1" /></ShopCartProvider>);
    expect((await screen.findByTestId("shop-order-empty", {}, { timeout: 5000 })).textContent).toBe("Tap an item above to add it to your order.");
    expect(screen.queryByRole("button", { name: "One more Fig candle" })).toBeNull();
    expect(screen.queryByTestId("shop-order-total")).toBeNull();
    expect(screen.queryByTestId("shop-order-cancel-policy")).toBeNull();
  });

  it("a chosen item shows with its stepper and Remove; the other items stay on the cards", async () => {
    wrap(<ShopCartProvider><AddFig /><ShopOrderSheet shopId="s1" /></ShopCartProvider>);
    await screen.findByTestId("shop-order-empty", {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole("button", { name: "card add Fig" }));
    expect(await screen.findByRole("button", { name: "One more Fig candle" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "One more Party tent" })).toBeNull();
    expect(screen.getByTestId("shop-order-total")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Fig candle from your order" }));
    expect(await screen.findByTestId("shop-order-empty")).toBeTruthy();
  });
});
