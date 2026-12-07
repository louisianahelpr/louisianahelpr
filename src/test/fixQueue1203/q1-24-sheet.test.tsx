/**
 * Fix queue 12-03, packet Q1-24, SHO-355: a haircut, a lesson or lawn care could be ordered with "Delivery" or
 * "Helpr delivery", so the buyer paid a delivery fee for nothing and a Helpr was booked to pick "it" up at the shop.
 * The order sheet now offers no delivery when any chosen line is a service that hands nothing back (or work at the
 * buyer's place). Repairs, laundry, alterations and rug cleaning hand a thing back, so they keep delivery. Rendered,
 * not read from the source. The server's own refusal is in q1-24.edge.test.ts.
 *
 * @mutate src/components/shops/ShopOrderSheet.tsx |   const noDelivery = chosen.some((l) => hasNothingToDeliver(l.item)); |   const noDelivery = chosen.some((l) => l.item.at_buyer === true);
 * @mutate src/lib/shops/items.ts |   return item.at_buyer === true \|\| (item.kind === "service" && !SHOP_HAND_BACK_SERVICE_TYPES.includes(item.subtype)); |   return item.at_buyer === true;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ onChange }: { onChange: (v: string) => void }) => (
    <button type="button" onClick={() => onChange("2026-10-21")}>day 2026-10-21</button>
  ),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchOrderTerms: vi.fn(), requestOrder: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "in_person" }));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  // The shop delivers itself AND offers Helpr delivery: both choices are on the table unless the order can't be delivered.
  fetchDeliveryOffer: async () => ({ delivers: true, fee_cents: 500, radius_miles: 10, helpr_delivery: true }),
}));
vi.mock("@/components/shops/ShopMyStrikes", () => ({ default: () => null }));

import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import { hasNothingToDeliver, SHOP_HAND_BACK_SERVICE_TYPES } from "@/lib/shops/items";

const TERMS: OrderTerms = {
  cancel_policy: "until_accept", paused: false, open_weekdays: [0, 1, 2, 3, 4, 5, 6], daily_order_cap: null,
  today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};
const item = (id: string, title: string, kind: string, subtype: string) => ({
  id, kind, subtype, status: "live", title, description: "", price_cents: 4000, lead_time_days: 0, stock_count: null,
  home_kitchen: false, photos: [],
}) as unknown as ShopItem;
const candle = item("p1", "Fig candle", "made", "candles");
const lawn = item("p2", "Front yard mowing", "service", "outdoor_work");
const haircut = item("p3", "Kids haircut", "service", "beauty_service");
const repair = item("p4", "Chair repair", "service", "item_repair");

const howYouGetIt = () => screen.queryByRole("group", { name: "How you'll get it" });
/**
 * Render, and first prove the shop's delivery offer has loaded (a candle shows the three choices), then swap the candle
 * for `title`. So an absent choice below is the item's doing, never an offer that had not loaded yet.
 */
async function pick(title: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><ShopOrderSheet shopId="s1" /></MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "One more Fig candle" }));
  const group = await screen.findByRole("group", { name: "How you'll get it" });
  expect(within(group).getAllByRole("button").length).toBe(3);
  if (title === "Fig candle") return;
  fireEvent.click(screen.getByRole("button", { name: "One less Fig candle" }));
  fireEvent.click(screen.getByRole("button", { name: `One more ${title}` }));
}

beforeEach(() => {
  vi.clearAllMocks();
  items.fetchShopItems.mockResolvedValue([candle, lawn, haircut, repair]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
});
afterEach(cleanup);

describe("SHO-355: a service that hands nothing back is never offered delivery", () => {
  it("SHO-355: a candle still shows pickup, shop delivery and Helpr delivery (the choices are on for this shop)", async () => {
    await pick("Fig candle");
    const group = howYouGetIt();
    expect(group).toBeTruthy();
    expect(within(group as HTMLElement).getAllByRole("button").length).toBe(3);
  });

  it("SHO-355: lawn care shows no delivery choice at all", async () => {
    await pick("Front yard mowing");
    expect(howYouGetIt()).toBeNull();
  });

  it("SHO-355: a haircut shows no delivery choice", async () => {
    await pick("Kids haircut");
    expect(howYouGetIt()).toBeNull();
  });

  it("SHO-355: a candle plus lawn care in one order shows no delivery choice", async () => {
    await pick("Front yard mowing");
    fireEvent.click(screen.getByRole("button", { name: "One more Fig candle" }));
    expect(howYouGetIt()).toBeNull();
  });

  it("SHO-355: a repair hands the item back, so delivery stays", async () => {
    await pick("Chair repair");
    expect(howYouGetIt()).toBeTruthy();
  });

  it("SHO-355: hasNothingToDeliver covers every service type, at-home work and goods", () => {
    expect(SHOP_HAND_BACK_SERVICE_TYPES).toEqual(["item_repair", "clothes_cleaning", "clothing_alterations", "fabric_cleaning"]);
    for (const t of ["home_service", "trade_work", "beauty_service", "fitness_service", "pet_care", "lessons", "pro_service", "outdoor_work", "event_service"]) {
      expect(hasNothingToDeliver({ kind: "service", subtype: t }), t).toBe(true);
    }
    for (const t of SHOP_HAND_BACK_SERVICE_TYPES) expect(hasNothingToDeliver({ kind: "service", subtype: t }), t).toBe(false);
    expect(hasNothingToDeliver({ kind: "service", subtype: "fabric_cleaning", at_buyer: true })).toBe(true);
    expect(hasNothingToDeliver({ kind: "made", subtype: "candles" })).toBe(false);
    expect(hasNothingToDeliver({ kind: "home_food", subtype: "baked_goods" })).toBe(false);
  });
});
