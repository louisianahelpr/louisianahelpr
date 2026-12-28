/**
 * Shops audit 2026-12-27, the shopper's side, one test per finding (the server half is
 * src/test/pglite/shopsAudit1227.pglite.mjs).
 *
 * @mutate src/components/shops/ShopHandoverActions.tsx |       {dayMissed ? ( |       {false ? (
 * @mutate src/components/shops/ShopHandoverActions.tsx |   if (side === "buyer" && afterGotIt && !order.is_digital && h?.confirmed_how === "auto") { |   if (false) {
 * @mutate src/components/shops/ShopOrderSheet.tsx |   usePageRestored(() => setOpening(false)); |
 * @mutate src/components/shops/ShopOrderSheet.tsx |     if (sharesOrder) writeStoredDetails( |     if (false) writeStoredDetails(
 * @mutate src/components/shops/shopCart.tsx |     if (shopId) window.sessionStorage.removeItem(DETAILS_KEY(shopId)); |
 * @mutate src/components/shops/ShopOrderSheet.tsx |           if (opts && sharesOrder) { |           if (false) {
 * @mutate src/components/shops/ShopOrderOptions.tsx | useState<string[]>(() => chosenPick(options, item.id, qty) ?? firstPick(options)); | useState<string[]>(() => firstPick(options));
 * @mutate src/components/shops/ShopMyOrdersView.tsx |       {finishingAbove ? finishing : null}\n |
 * @mutate src/components/shops/ShopOrderSheet.tsx | {delivering \|\| helpring ? <DeliveryHowNote by={helpring ? "helpr" : "shop"} /> : | {delivering \|\| helpring ? null :
 * @mutate src/components/shops/ShopOrderSheet.tsx |         {sharesOrder && chosen.length === 0 ? null\n |         {false ? null\n
 * @mutate src/components/shops/ShopItemSheet.tsx |   const locked = homeMix \|\| ( |   const locked = (
 * @mutate src/components/shops/ShopItemsList.tsx |   const canOrder = blocked ? [] : | const canOrder = false ? [] :
 * @mutate src/components/shops/ShopHandoverModePicker.tsx |         {preorderBy ? t(mode.data |         {false ? t(mode.data
 * @mutate src/components/shops/ShopFulfillmentFields.tsx | className={`grid grid-cols-1 gap-2 | className={`grid grid-cols-3 gap-2
 * @mutate src/components/shops/ShopOrderHeading.tsx |   if (order.status !== "declined" && | if (true \|\| order.status !== "declined" &&
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms, ShopOrder } from "@/lib/shops/orders";
import type { ShopItemOptions } from "@/lib/shops/variants";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })), functions: { invoke: vi.fn() } } }));
vi.mock("@/components/shops/useShopsFollowNotices", () => ({ useShopsFollowNotices: () => undefined }));
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "b1" }, profile: {} }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportItem: () => null, ShopReportRequest: () => null }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <button type="button" data-testid="day" onClick={() => onChange("2026-10-21")}>{value || "no day"}</button>
  ),
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: vi.fn(async () => undefined) }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchOrderTerms: vi.fn(), requestOrder: vi.fn(), fetchMyOrders: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
const opts = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => opts.map }));
const pre = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => pre.map }));
const hand = vi.hoisted(() => ({ fetchHandovers: vi.fn(async () => new Map<string, unknown>()) }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => "in_person", ...hand }));
vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: async () => ({ delivers: true, fee_cents: 500, radius_miles: 10, helpr_delivery: true }),
}));
const strikes = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: async () => strikes.rows }));
vi.mock("@/lib/shops/customRequests", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/customRequests")>()), fetchMyCustomRequests: async () => [] }));

import ShopItemsList from "@/components/shops/ShopItemsList";
import ShopMyOrdersView from "@/components/shops/ShopMyOrdersView";
import ShopOrderSheet from "@/components/shops/ShopOrderSheet";
import { PickAnotherDay } from "@/components/shops/ShopOrderHeading";
import { ShopHandoverActions } from "@/components/shops/ShopHandoverActions";
import { clearSentShopCart, markShopCartSent, ShopCartProvider } from "@/components/shops/shopCart";

const item = (id: string, title: string, over: Partial<ShopItem> = {}) => ({
  id, kind: "made", subtype: "candles", status: "live", title, description: "", price_cents: 1400, lead_time_days: 0, stock_count: null,
  home_kitchen: false, photos: [], ...over,
}) as unknown as ShopItem;
const TERMS: OrderTerms = {
  cancel_policy: "until_accept", paused: false, open_weekdays: [2, 3, 4, 5, 6], daily_order_cap: null, today: "2026-10-19", last_day: "2027-01-17", full_days: [],
};
const CANDLE: ShopItemOptions = {
  item_id: "c1", option_names: ["Scent", "Size"],
  variants: [
    { id: "ml", values: ["Magnolia", "Large"], price_cents: 2200, stock_count: null, active: true },
    { id: "ss", values: ["Satsuma", "Small"], price_cents: 1400, stock_count: null, active: true },
  ],
};
const wrap = (ui: ReactNode, at = "/shops/s1") => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
  </QueryClientProvider>,
);
const page = () => wrap(<ShopCartProvider shopId="s1"><ShopItemsList shopId="s1" orderable /><ShopOrderSheet shopId="s1" areaLabel="Lafayette" /></ShopCartProvider>);
const addFrom = async (title: string) => {
  fireEvent.click(await screen.findByRole("button", { name: `Add ${title} to your order` }));
  return screen.findByTestId("shop-item-sheet");
};
const add = () => fireEvent.click(screen.getByRole("button", { name: "Add to order" }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T15:00:00Z"));
  window.sessionStorage.clear();
  opts.map = new Map();
  pre.map = new Map();
  strikes.rows = [];
  items.fetchShopItems.mockResolvedValue([item("p1", "Fig candle")]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
  orders.requestOrder.mockResolvedValue("https://checkout.stripe.com/c/pay/test");
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const order = (o: Partial<ShopOrder> = {}) => ({
  id: "o1", buyer_id: "b1", seller_id: "s9", shop_id: "s1", status: "accepted", close_reason: null, ready_date: "2026-10-16", cancel_policy: "until_accept",
  ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000, premium_cents: 170, tax_cents: 0, total_cents: 2170, created_at: "2026-10-01T00:00:00Z",
  held_at: "2026-10-01T00:00:00Z", accept_by: null, accepted_at: "2026-10-02T00:00:00Z", captured_at: "2026-10-02T00:00:00Z", closed_at: null, handover_mode: "in_person",
  handed_over_at: null, shop_order_lines: [], preorder_item_id: null, shops: { name: "Bayou Bakes" }, ...o,
}) as unknown as ShopOrder;
const card = (o: Partial<ShopOrder>, h: Record<string, unknown> = {}) => {
  hand.fetchHandovers.mockResolvedValue(new Map([["o1", { order_id: "o1", ready_at: null, confirmed_at: null, confirmed_how: null, problem_at: null, shop_confirmed_at: null, no_show_at: null, ...h }]]));
  return wrap(<ShopHandoverActions order={order(o)} side="buyer" userId="b1" />);
};

describe("an order that is not going well", () => {
  it("SSH-01: the ready day passed and nothing was marked ready: the card says so, and the report comes first", async () => {
    card({});
    expect((await screen.findByTestId("shop-day-missed")).textContent).toMatch(/has passed and the shop hasn't marked this ready\. If you don't have it, tap "I didn't get it": your money stays held/);
    expect(screen.getByRole("button", { name: "I didn't get it" }).className).toContain("btn-grad-primary");
    expect(screen.getByRole("button", { name: "I got it" }).className).toContain("order-last");
  });

  it("SSH-02: with the order in hand but wrong, there is a way to say so", async () => {
    card({ ready_date: "2026-10-19" }, { ready_at: "2026-10-19T13:00:00Z", shop_confirmed_at: "2026-10-19T14:00:00Z" });
    expect((await screen.findByTestId("shop-buyer-something-wrong")).textContent).toBe("Something's wrong");
  });

  it("SSH-02 / SMA-18: an order that finished by itself keeps a way to Support", async () => {
    card({ status: "handed_over", handed_over_at: "2026-10-18T13:00:00Z" }, { confirmed_at: "2026-10-18T13:00:00Z", confirmed_how: "auto" });
    expect(within(await screen.findByTestId("shop-finished-on-its-own")).getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe("/support");
  });

  it("SSH-22: a declined order offers another day at the same shop; a finished one does not", () => {
    const { unmount } = wrap(<PickAnotherDay order={order({ status: "declined" })} />);
    expect(screen.getByRole("link", { name: "Pick another day" }).getAttribute("href")).toBe("/shops/s1");
    unmount();
    wrap(<PickAnotherDay order={order({ status: "handed_over" })} />);
    expect(screen.queryByRole("link", { name: "Pick another day" })).toBeNull();
  });
});

describe("the order form", () => {
  it("SSH-24: an empty order says only to tap an item, nothing about a held card", async () => {
    page();
    expect((await screen.findByTestId("shop-order-empty")).textContent).toBe("Tap an item above to add it to your order.");
    expect(screen.queryByTestId("shop-order-hold-text")).toBeNull();
  });

  it("SSH-04: the day, the delivery choice, the address and the note come back, and go when the order was sent", async () => {
    const first = page();
    await addFrom("Fig candle");
    add();
    fireEvent.click(screen.getByRole("button", { name: /^Shop delivers/ }));
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "100 Main St" } });
    fireEvent.change(screen.getByLabelText(/^Note for the shop/), { target: { value: "Blue ribbon" } });
    fireEvent.click(screen.getByTestId("day"));
    first.unmount();
    const second = page();
    expect((await screen.findByTestId("day")).textContent).toBe("2026-10-21");
    expect((screen.getByLabelText("Street address") as HTMLInputElement).value).toBe("100 Main St");
    expect((screen.getByLabelText(/^Note for the shop/) as HTMLTextAreaElement).value).toBe("Blue ribbon");
    second.unmount();
    markShopCartSent("s1");
    clearSentShopCart();
    page();
    await screen.findByTestId("shop-order-empty");
    await addFrom("Fig candle");
    add();
    expect(screen.getByTestId("day").textContent).toBe("no day");
  });

  it("SSH-03: Back from the payment page frees the button that said Opening", async () => {
    page();
    await addFrom("Fig candle");
    add();
    fireEvent.click(screen.getByTestId("day"));
    fireEvent.click(screen.getByRole("button", { name: "Send order request" }));
    expect(await screen.findByRole("button", { name: "Opening…" })).toBeTruthy();
    act(() => { window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); });
    expect(screen.getByRole("button", { name: "Send order request" })).toBeTruthy();
  });

  it("SSH-05: a chosen combination is its own line with its price, number and Remove, and the sheet reopens on it", async () => {
    items.fetchShopItems.mockResolvedValue([item("c1", "Soy candle")]);
    opts.map = new Map([["c1", CANDLE]]);
    page();
    let sheet = await addFrom("Soy candle");
    fireEvent.change(within(sheet).getByRole("combobox", { name: "Scent for Soy candle" }), { target: { value: "Satsuma" } });
    fireEvent.change(within(sheet).getByRole("combobox", { name: "Size for Soy candle" }), { target: { value: "Small" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "One more Soy candle (Satsuma / Small)" }));
    add();
    const line = screen.getByTestId("shop-order-option-line");
    expect(line.textContent).toContain("Satsuma / Small");
    expect(line.textContent).toContain("$14 each");
    expect(within(line).getByRole("group").textContent).toContain("1");
    expect(line.textContent).not.toContain("Magnolia");
    sheet = await addFrom("Soy candle");
    expect((within(sheet).getByRole("combobox", { name: "Scent for Soy candle" }) as HTMLSelectElement).value).toBe("Satsuma");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(within(screen.getByTestId("shop-order-option-line")).getByRole("button", { name: "Remove Soy candle (Satsuma / Small) from your order" }));
    expect(screen.getByTestId("shop-order-empty")).toBeTruthy();
  });

  it("SSH-20 and SSH-17: a delivery says what to do if it never comes, and the choices are rows on a phone", async () => {
    page();
    await addFrom("Fig candle");
    add();
    fireEvent.click(screen.getByRole("button", { name: /^Shop delivers/ }));
    expect(screen.getByTestId("shop-order-delivery-how").textContent).toMatch(/Tell us within 48 hours of the shop marking it delivered/);
    fireEvent.click(screen.getByRole("button", { name: /^Helpr delivery/ }));
    expect(screen.getByTestId("shop-order-delivery-how").textContent).toMatch(/leave it at the door and take a photo.*within 24 hours of the drop-off/);
    const group = screen.getByRole("group", { name: "How you'll get it" });
    expect(group.className).toContain("grid-cols-1");
    expect(group.className).toContain("sm:grid-cols-3");
  });

  it("SSH-26: a preorder's box talks about paying and the ready-by date, not a day you chose or an accept", async () => {
    pre.map = new Map([["p1", { item_id: "p1", ready_by: "2026-12-20", open: true, cap: null, ordered: 0, goal: null, goal_by: null, goal_met: false }]]);
    page();
    await addFrom("Fig candle");
    add();
    const box = screen.getByTestId("shop-order-handover-mode").textContent ?? "";
    expect(box).toContain("You'll see the exact address on your order after you pay.");
    expect(box).toContain("by Dec 20");
    expect(box).not.toMatch(/the day you chose|once the shop accepts/);
  });

  it("SSH-25: work at your place can't be mixed in from its sheet, and a member who can't order is not invited to", async () => {
    items.fetchShopItems.mockResolvedValue([item("p1", "Fig candle"), item("h1", "Carpet cleaning", { kind: "service", subtype: "cleaning", at_buyer: true } as Partial<ShopItem>)]);
    const { unmount } = page();
    await addFrom("Fig candle");
    add();
    const sheet = await addFrom("Carpet cleaning");
    expect(within(sheet).getByTestId("shop-item-sheet-locked").textContent).toBe("This is work done at your place, so it's ordered on its own.");
    unmount();
    window.sessionStorage.clear();
    strikes.rows = [1, 2, 3].map((n) => ({ id: `k${n}`, reason: "buyer_no_show", expires_at: "2027-06-01T00:00:00Z", member_note: null }));
    page();
    await screen.findByText("Fig candle");
    await screen.findByTestId("shop-my-strikes"); // the same read that closes the button
    expect(screen.queryByRole("button", { name: "Add Fig candle to your order" })).toBeNull();
  });

  it("SSH-25: a shop with no open day has no Add to order either", async () => {
    orders.fetchOrderTerms.mockResolvedValue({ ...TERMS, open_weekdays: [] });
    page();
    await screen.findByText("This shop hasn't set its open days yet.");
    expect(screen.queryByRole("button", { name: "Add Fig candle to your order" })).toBeNull();
  });
});

describe("back from paying", () => {
  it("SSH-06: a buyer with older orders is told the new one is on its way, above the list", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({ status: "handed_over", handed_over_at: "2026-10-03T00:00:00Z" })]);
    wrap(<ShopMyOrdersView />, "/shops/orders?sent=1");
    expect((await screen.findByTestId("shop-orders-finishing")).textContent).toMatch(/Finishing your order/);
    expect(screen.getAllByTestId("shop-order-card").length).toBe(1);
  });
});
