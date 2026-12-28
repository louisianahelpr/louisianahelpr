/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15): the buyer's order sheet.
 * SHO-072: a porch shop's sheet showed the left-out rule for a rental, which the server hands over in person
 * (20261108200421 moves a porch order with a rental line to in_person). Red before: the @mutate below.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx | inPerson={rental} preorderBy | inPerson={false} preorderBy
 * SHO-093: the sheet offered Helpr delivery while the shop's pickup address was not on the map (the order then refused it).
 * @mutate src/components/shops/ShopOrderSheet.tsx | offer.data?.helpr_delivery === true && offer.data.helpr_ready !== false && !noDelivery | offer.data?.helpr_delivery === true && !noDelivery
 * SHO-074: the handover rule the sheet showed goes with the terms (shop-checkout refuses a switch to "left out").
 * @mutate src/components/shops/ShopOrderSheet.tsx | ready_tap_cancel: t.ready_tap_cancel, handover_mode: shownHandover.data }, | ready_tap_cancel: t.ready_tap_cancel },
 * @mutate src/lib/shops/orders.ts |     ...(terms.handover_mode === "porch" \|\| terms.handover_mode === "in_person" ? { handover_mode: terms.handover_mode } : {}), |
 * @mutate supabase/functions/shop-checkout/index.ts |     const handoverChanged = terms.handover_mode === "in_person" && o.handover_mode === "porch"; |     const handoverChanged = false;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

describe("SHO-072: the handover note follows the lines picked", () => {
  it("a porch shop shows the left-out rule for goods, and the in-person rule once a rental is in the order", async () => {
    wrap(<ShopOrderSheet shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }, { timeout: 5000 }));
    expect((await screen.findByTestId("shop-order-handover-mode")).textContent).toMatch(/leaves your order out/);
    fireEvent.click(screen.getByRole("button", { name: "One more Party tent" }));
    expect(screen.getByTestId("shop-order-handover-mode").textContent).toMatch(/^Pickup and buyer protection/);
    expect(screen.getByTestId("shop-order-handover-mode").textContent).not.toMatch(/leaves your order out/);
  });
});

describe("SHO-093: Helpr delivery only when the shop's pickup point is on the map", () => {
  it("not offered while the address is not found; offered once it is", async () => {
    offer.helpr = true;
    offer.ready = false;
    const first = wrap(<ShopOrderSheet shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }, { timeout: 5000 }));
    await screen.findByTestId("shop-order-handover-mode");
    expect(screen.queryByRole("button", { name: /^Helpr delivery · / })).toBeNull();
    first.unmount();
    offer.ready = true;
    wrap(<ShopOrderSheet shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }, { timeout: 5000 }));
    expect(await screen.findByRole("button", { name: /^Helpr delivery · / })).toBeTruthy();
  });
});

describe("SHO-074: a handover switch between reading the sheet and paying is caught", () => {
  it("the sheet sends the handover rule it showed with the terms", async () => {
    orders.requestOrder.mockResolvedValue("https://checkout.stripe.com/c/pay/test");
    wrap(<ShopOrderSheet shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }, { timeout: 5000 }));
    await screen.findByTestId("shop-order-handover-mode");
    fireEvent.click(screen.getByTestId("day"));
    fireEvent.click(screen.getByRole("button", { name: "Send order request" }));
    await waitFor(() => expect(orders.requestOrder).toHaveBeenCalledTimes(1));
    expect(orders.requestOrder.mock.calls[0][0].terms).toEqual({ cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", handover_mode: "porch" });
  });

  it("the lib sends it only when it is a real rule (an unread rule sends none, so the server freezes and goes ahead)", () => {
    const src = readFileSync("src/lib/shops/orders.ts", "utf8");
    expect(src).toContain('...(terms.handover_mode === "porch" || terms.handover_mode === "in_person" ? { handover_mode: terms.handover_mode } : {}),');
  });

  it("shop-checkout closes an order read as in person that froze as left out, and lets the server's own in-person move through", () => {
    const edge = readFileSync("supabase/functions/shop-checkout/index.ts", "utf8");
    expect(edge).toContain('"cancel_policy, ready_tap_cancel, handover_mode, fulfillment, delivery_cents, setup_fee_cents, payment_plan")');
    expect(edge).toContain('const handoverChanged = terms.handover_mode === "in_person" && o.handover_mode === "porch";');
    expect(edge).toContain("o.ready_tap_cancel !== terms.ready_tap_cancel || handoverChanged) {");
    expect(edge).toContain('(terms.handover_mode !== undefined && terms.handover_mode !== "porch" && terms.handover_mode !== "in_person")');
  });
});
