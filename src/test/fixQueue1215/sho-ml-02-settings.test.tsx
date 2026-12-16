/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15): the shop's settings words and the daily limit. One case per finding.
 * Red before: each @mutate below puts that line back as it was on origin/main 8f25f17911, measured by running this file.
 *
 * SHO-073: the porch choice and the porch order card never said what a missing ready photo costs.
 * @mutate src/components/shops/ShopHandoverActions.tsx | <p className="text-ds-11 text-muted-foreground" data-testid="shop-porch-photo-rule">{tr("sho.ho.porchNoPhotoRule")}</p> | {null}
 * SHO-079: the shop's cancel words left out what the shop is paid, the default and the real cutoff.
 * @mutate src/lib/shops/orders.ts |       label: "Refund until the day before the ready date (default)", |       label: "Refund until 24 hours before the ready date",
 * SHO-081 / SHO-083: "Pickup only" next to Helpr delivery; the handover choice spoke as the buyer and said nothing of deliveries.
 * @mutate src/components/shops/ShopHandoverModePicker.tsx | label: shopWords(HANDOVER_MODE_TEXT[m].shop.label), sub: shopWords(HANDOVER_MODE_TEXT[m].shop.detail) | label: HANDOVER_MODE_TEXT[m].label, sub: HANDOVER_MODE_TEXT[m].detail
 * SHO-096: the daily limit's range only came back as a server error; success was a toast; Try again was under 44px.
 * @mutate src/components/shops/ShopDailyCap.tsx |       <ShopSettingSaved show={savedWords !== null} words={savedWords ?? undefined} />\n |
 * @mutate src/components/shops/ShopDailyCap.tsx |       {outOfRange && <p id="shop-daily-cap-range" | {false && <p id="shop-daily-cap-range"
 * @mutate src/components/shops/ShopDailyCap.tsx | <InlineTextButton className="underline tap-44" onClick | <InlineTextButton className="underline" onClick
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
const handover = vi.hoisted(() => ({ mode: "in_person" }));
vi.mock("@/lib/shops/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/handover")>()),
  fetchHandoverMode: async () => handover.mode, fetchHandovers: async () => new Map(), fetchMyShopPayouts: async () => [],
}));
const cap = vi.hoisted(() => ({ fetchDailyOrderCap: vi.fn(), setDailyOrderCap: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...cap }));
const orders = vi.hoisted(() => ({ fetchCancelPolicy: vi.fn(async () => "until_24h_before_ready") }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));

import HandoverModePicker from "@/components/shops/ShopHandoverModePicker";
import CancelPolicyPicker from "@/components/shops/ShopCancelPolicyPicker";
import ShopDailyCap from "@/components/shops/ShopDailyCap";
import { ShopHandoverActions } from "@/components/shops/ShopHandoverActions";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";

const wrap = (n: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{n}</MemoryRouter></QueryClientProvider>,
);
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });

beforeEach(() => {
  vi.clearAllMocks();
  handover.mode = "in_person";
  cap.fetchDailyOrderCap.mockResolvedValue(5);
  cap.setDailyOrderCap.mockResolvedValue(undefined);
});
afterEach(() => { __resetLangForTests(); setLang("en"); });

describe("SHO-079: the shop's cancel rule words", () => {
  it("names the default, the real cutoff and what the shop is paid, in English and Spanish", async () => {
    wrap(<CancelPolicyPicker shopId="s1" />);
    const def = await screen.findByRole("radio", { name: /Refund until the day before the ready date \(default\)/ });
    expect(def.textContent).toMatch(/12:00 AM the day before their ready date\. You aren't paid for an order cancelled in time\. After that, a cancel gets no refund and you're still paid\./);
    expect(screen.getByRole("radio", { name: /Free cancel until you accept/ }).textContent).toContain("After you accept, a cancel gets no refund and you're still paid.");
    expect(screen.getByRole("radio", { name: /Refund until the ready date/ }).textContent).toContain("Next, choose whether marking it ready ends refunds sooner.");
    expect(document.body.textContent).not.toMatch(/Below, choose/);
    expect(enShopsBrowse["shb.set.cancelSub"]).toBe("How long buyers can cancel and get their money back. Buyers see it before they pay. A change applies to new orders only.");
    await spanish();
    expect((await screen.findByRole("radio", { name: /Devolución hasta el día antes de la fecha de entrega \(lo normal\)/ })).textContent).toMatch(/A usted no se le paga un pedido cancelado a tiempo/);
  });
});

describe("SHO-081 / SHO-083 / SHO-073: handover and delivery words", () => {
  it("the handover choice speaks to the shop, says deliveries are in person, and names the missing-photo cost", async () => {
    wrap(<HandoverModePicker shopId="s1" />);
    expect(await screen.findByRole("radio", { name: /Hand it over in person \(default\)/ })).toBeTruthy();
    const porch = screen.getByRole("radio", { name: /Leave it out with a photo/ });
    expect(porch.textContent).toContain("No ready photo within 3 days after the ready date: the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.");
    expect(screen.getByRole("heading", { name: "How you hand orders over" })).toBeTruthy();
    expect(document.body.textContent).toContain("Deliveries, rentals and services are always in person.");
    expect(enShopsBrowse["shb.set.pickupOnly"]).toBe("I don't deliver");
    expect(enShopsBrowse["shb.set.deliveryTitle"]).toBe("Delivery by you");
    await spanish();
    expect(await screen.findByRole("radio", { name: /Dejarlo afuera con una foto/ })).toBeTruthy();
  });

  it("SHO-073: a porch order waiting for its photo says what happens without one", async () => {
    const o = {
      id: "o1", buyer_id: "u1", seller_id: "u2", shop_id: "s1", status: "accepted", ready_date: "2026-01-01", captured_at: "2025-12-30T10:00:00Z",
      cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", items_cents: 6000, handover_mode: "porch", fulfillment: "pickup",
      handed_over_at: null, closed_at: null,
      shop_order_lines: [{ id: "l1", item_id: "i1", title: "Candle", kind: "made", unit_cents: 6000, quantity: 1, line_cents: 6000 }],
    } as unknown as ShopOrder;
    wrap(<ShopHandoverActions order={o} side="shop" userId="u2" />);
    expect((await screen.findByTestId("shop-porch-photo-rule")).textContent).toMatch(/^No ready photo within 3 days after the ready date/);
  });
});

describe("SHO-096: the daily order limit", () => {
  it("counts orders by ready date, says the range before sending, saves inline, and Try again is a 44px target", async () => {
    wrap(<ShopDailyCap shopId="s1" />);
    const box = await screen.findByLabelText("Most orders due on one day (optional)");
    expect(document.body.textContent).toContain("Counts orders, not items, by their ready date.");
    await waitFor(() => expect((box as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(box, { target: { value: "250" } });
    expect(screen.getByTestId("shop-daily-cap-range").textContent).toBe("Use 1 to 200, or leave it blank.");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "12" } });
    expect(screen.queryByTestId("shop-daily-cap-range")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(cap.setDailyOrderCap).toHaveBeenCalledWith(12));
    expect(await screen.findByText("Saved. New orders use it.")).toBeTruthy();
  });

  it("a failed read's Try again has the 44px tap class", async () => {
    cap.fetchDailyOrderCap.mockRejectedValue(new Error("boom"));
    wrap(<ShopDailyCap shopId="s1" />);
    const again = await screen.findByRole("button", { name: "Try again" });
    expect(again.className).toContain("tap-44");
  });
});
