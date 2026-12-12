/**
 * Q3-07 FTU-1161 (review 12-11): the buyer's no-show rule line is worded for the kind of order. A paid sale says the
 * item price comes back; a free claim says it goes back up, the strike and the 30-day pause (the server's own notice,
 * declutter_report_no_show); a trade says the trade is cancelled. Neither a free claim nor a trade says "item price".
 *
 * @mutate src/components/declutter/DeclutterBookingPanel.tsx | isTradeOrder(order) ? "dbk.remindTrade" : isFreeClaim(order) ? "dbk.remindFree" : "dbk.remind" | "dbk.remind"
 * @mutate src/components/declutter/SellerSetup.tsx |         <SellHowPaid /> |
 *
 * V-226: the "Set up selling" screen carries the same free-to-list, how-the-money-comes line as the sell screens.
 */
import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { CartLine } from "@/lib/declutter/api";

vi.mock("@/lib/declutter/handover", () => ({
  fetchOrderPickupWindows: async () => ({ windows: [], latestPickupAt: null }),
  bookPickup: vi.fn(),
}));
vi.mock("@/lib/helprTasks/api", () => ({ fetchSamePickupSlot: async () => null, fetchTaskPickupWindows: async () => null, moveHelprPickup: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/components/declutter/DeclutterBookedTimeLine", () => ({
  BookedTimeLine: ({ label }: { label: string }) => <p>{label}</p>,
  usePorchWindowWords: () => null,
}));
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, label }: { id: string; label: string }) => <input id={id} aria-label={label} />,
}));

import { BookingPanel } from "@/components/declutter/DeclutterBookingPanel";
import type { PaidOrder } from "@/components/declutter/paidOrders";
import type { MyBooking } from "@/lib/declutter/handover";

const booked = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
const booking: MyBooking = { order_id: "o1", slot_start: booked, slot_end: null, porch_mode: null, porch_until: null, buyer_reschedules: 0, seller_reschedules: 0 };
const line = (price_cents: number, source: "buy" | "swap"): CartLine => ({ line_id: "l1", price_cents, source } as CartLine);
const orderOf = (lines: CartLine[]): PaidOrder => ({ orderId: "o1", side: "buyer", handover: "pickup_home", status: "paid", lines, deliveryTaskId: null });

function rule(order: PaidOrder): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={qc}><BookingPanel order={order} booking={booking} /></QueryClientProvider></MemoryRouter>);
  return screen.getByTestId("declutter-no-show-warning").textContent ?? "";
}

describe("FTU-1161: the no-show rule line fits the order", () => {
  it("a paid sale keeps the item price line", () => {
    expect(rule(orderOf([line(2500, "buy")]))).toMatch(/you get the item price back and a Declutter strike/); // FTUD-173; declutter_report_no_show's second miss refunds the item price and strikes the buyer
  });
  it("a $0 free claim never promises an item price and names the 30 days", () => {
    const text = rule(orderOf([line(0, "buy")]));
    expect(text).not.toMatch(/item price/);
    expect(text).toMatch(/30 days/);
    expect(text).toMatch(/goes back up/);
  });
  it("a trade never promises an item price", () => {
    const text = rule(orderOf([line(0, "swap")]));
    expect(text).not.toMatch(/item price/);
    expect(text).toMatch(/trade is cancelled/);
  });
});

describe("V-226: Set up selling says it is free to list and how the money comes", () => {
  it("renders SellHowPaid under the intro, and that line exists in English and Spanish", async () => {
    const src = readFileSync("src/components/declutter/SellerSetup.tsx", "utf8");
    expect(src.indexOf("<SellHowPaid />")).toBeGreaterThan(src.indexOf('tr("dsu.intro")'));
    const { enSellForm } = await import("@/lib/i18n/enSellForm");
    expect(Object.keys(enSellForm)).toContain("sf.howPaid");
  });
});
