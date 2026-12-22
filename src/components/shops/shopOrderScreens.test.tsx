/**
 * The Shops M1 order screens, rendered through the route pages the router
 * mounts (the vacuity gate's "tested only in isolation" class):
 *
 *  1. /shops/:id (ShopPage -> ShopView) shows the order sheet to a buyer of a
 *     selling, open shop, and never to its owner or while it is paused.
 *  2. The order sheet: sold-out items are not offered; the calendar greys out
 *     closed weekdays, full days and days before the longest lead time (the
 *     rules shops_request_order applies); the total is items + the F1 fee;
 *     the shop's cancel rule is on screen BEFORE paying; sending asks
 *     shop-checkout for the chosen lines and date and opens the Stripe page.
 *  3. /shops/orders (ShopOrdersPage -> ShopMyOrdersView): the buyer's orders,
 *     ?sent=1 says the order went out, Withdraw only while 'held'.
 *  4. /shops/dashboard (ShopDashboardPage -> ShopDashboardView): orders
 *     waiting for an answer with the time left, Accept charges through
 *     acceptOrder, Decline sends the reason; no shop says so.
 *  4b. The cancel rule (owner 2026-10-19: "LET THE SHOPS DECIDE THIS."): under
 *     "until your order is ready" the dashboard shows the shop's 3 ready-tap
 *     choices in plain words and saves the one tapped; the order sheet words
 *     the shop's choice before the buyer pays.
 *  5. The entries: Shops home and the Profile row link the dashboard once the
 *     member has a shop.
 *
 * @mutate src/components/shops/ShopView.tsx |   const canOrder = !s.mine && !s.paused && !ordersOff; |   const canOrder = !s.paused && !ordersOff;
 * H8 (b) (lead 11-05): an at-home carpet or furniture cleaning asks where, is ordered on its own, and the shop sees the
 * address only once it accepted:
 * @mutate src/components/shops/ShopOrderSheet.tsx |     && (!atHome \|\| (svcOk && !atHomeMixed)) && (!helpring |     && (!helpring
 * @mutate src/components/shops/ShopOrderSheet.tsx |         ...(atHome ? { serviceAddress: | ...(false ? { serviceAddress:
 * @mutate src/components/shops/ShopOrderCard.tsx | const SERVICE_VISIBLE_TO_SHOP = new Set(["accepted"]); | const SERVICE_VISIBLE_TO_SHOP = new Set(["accepted", "held"]);
 * @mutate src/components/shops/ShopView.tsx |   const canOrder = !s.mine && !s.paused && !ordersOff; |   const canOrder = !s.mine && !ordersOff;
 * @mutate src/components/shops/shopCart.tsx | i.kind !== "digital" && (i.stock_count == null \|\| i.stock_count > 0) | i.kind !== "digital"
 * @mutate src/components/shops/ShopOrderSheet.tsx |   const leadDays = chosen.reduce((m, l) => Math.max(m, l.item.lead_time_days), 0); |   const leadDays = 0;
 * @mutate src/components/shops/ShopOrderSheet.tsx |   const feeCents = itemsCents > 0 ? buyerFeeCents(itemsCents) : 0; |   const feeCents = 0;
 * @mutate src/components/shops/ShopOrderSheet.tsx |         <p className="text-ds-13 font-semibold">{policy.label}</p> |         <p className="text-ds-13 font-semibold"></p>
 * @mutate src/components/shops/ShopOrderSheet.tsx |   const policy = cancelPolicyText(t.cancel_policy, t.ready_tap_cancel); |   const policy = cancelPolicyText(t.cancel_policy, undefined);
 * @mutate src/components/shops/ShopCancelPolicyPicker.tsx |       {policy.data === "until_handover" && <ReadyTapCancelPicker shopId={shopId} />} |       {false && <ReadyTapCancelPicker shopId={shopId} />}
 * @mutate src/components/shops/ShopCancelPolicyPicker.tsx |       {policy.data === "until_handover" && <ReadyTapCancelPicker shopId={shopId} />} |       <ReadyTapCancelPicker shopId={shopId} />
 * @mutate src/components/shops/ShopReadyTapCancelPicker.tsx |             onChange={(c) => { if (c !== pick.shown && !save.isPending) { pick.pick(c as ReadyTapCancel); save.mutate(c as ReadyTapCancel); } }} |           onChange={() => undefined}
 * @mutate src/components/shops/ShopReadyTapCancelPicker.tsx |             value={pick.shown} |           value="from_day_before"
 * @mutate src/components/shops/ShopOrderSheet.tsx |       await openExternalUrl(url, () => { |       await (async (..._a: unknown[]) => undefined)(url, () => {
 * @mutate src/lib/shops/orders.ts |   if (!terms.open_weekdays.includes(new Date(isoToUtc(iso)).getUTCDay())) return "closed"; |   if (false) return "closed";
 * @mutate src/lib/shops/orders.ts |   if (terms.full_days.includes(iso)) return "full"; |   if (false) return "full";
 * @mutate src/components/shops/ShopMyOrdersView.tsx |               {o.status === "held" && ( |               {o.status !== "declined" && (
 * @mutate src/components/shops/ShopMyOrdersView.tsx |   if (sent === "1") return | if (sent === "never") return
 * @mutate src/components/shops/ShopHandoverActions.tsx | onClick={() => ready.mutate(null)} data-testid="shop-mark-ready"> | onClick={() => finish.mutate()} data-testid="shop-mark-ready">
 * @mutate src/components/shops/ShopHandoverActions.tsx |       ) : side === "shop" ? ( |       ) : side === "shop" && false ? (
 * @mutate src/components/shops/ShopDashboardView.tsx |           if (declining) decline.mutate({ id: declining.id, why: reason }); |           if (declining) decline.mutate({ id: declining.id, why: "" });
 * @mutate src/components/shops/ShopDashboardView.tsx |           if (accepting) accept.mutate(accepting.id); |           void accepting;
 * @mutate src/pages/shops/ShopOrdersPage.tsx |         <ShopMyOrdersView embedded />\n | \n
 * @mutate src/components/shops/ShopDashboardView.tsx |   return name ? tr("shb.dash.title", { name, item }) : item; |   return item;
 * @mutate src/components/shops/ShopDashboardView.tsx |   const item = rest.length > 0 ? tr("shb.dash.more", { item: one, n: rest.length }) : one; |   const item = one;
 * @mutate src/components/shops/ShopDashboardView.tsx |   const from = (o: ShopOrder) => orderTitle(o, buyerNames.data?.[o.id]); |   const from = (_o: ShopOrder) => "New order";
 * @mutate src/pages/shops/ShopDashboardPage.tsx |           <ShopDashboardView embedded header={(id) => <MyShopActions shopId={id} />} footer={<ShopSettings />} />\n | \n
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import type { ShopItem } from "@/lib/shops/items";
import type { OrderTerms, ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
// SHO-278: the views follow new Shops notices on the realtime bus; these screens test the cards, not the bus.
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children, titleActions }: { title: string; children: ReactNode; titleActions?: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {titleActions}
      {children}
    </main>
  ),
}));
// The tester-only "early preview" read (useSectionTabs) stubbed as not loaded (src/test/previewMark.test.tsx owns it).
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/components/sections/SectionScreen", () => ({
  // The section's tabs are the Explore header's second row (SectionScreen `tabs`, owner 2026-10-22).
  // A phone (the Vinted header, owner 11-08) also hands it "My …" under the photo: drawn as plain links here.
  SectionScreen: ({ title, children, tabs, mine }: { title: string; children: ReactNode; tabs?: ReactNode; mine?: { title: string; items: { key: string; label: string; to: string }[] } }) => (
    <main>
      <h1>{title}</h1>
      {mine && <nav aria-label={mine.title}>{mine.items.map((i) => <a key={i.key} href={i.to}>{i.label}</a>)}</nav>}
      {tabs}
      {children}
    </main>
  ),
}));
// The section tabs row shows on the desktop and (V-438) on a phone; a phone also has "My …" (owner 11-08). Phone by default.
const desktop = vi.hoisted(() => ({ on: false }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desktop.on }));
// SHO-164 (12-16): the cards stand in as one "Add to order" button per item (the real list is tested on its own), so
// items go into the page's one order the way a buyer adds them; the order form lists the chosen lines only.
vi.mock("./ShopItemsList", async () => {
  const { useShopCart } = await import("./shopCart");
  const { useQuery } = await import("@tanstack/react-query");
  const { fetchShopItems } = await import("@/lib/shops/items");
  function CardsStandIn({ shopId }: { shopId: string }) {
      const { setQty } = useShopCart();
      const list = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId) });
      return (
        <div>
          <p>Items list</p>
          {(list.data ?? []).map((i) => (
            <button key={i.id} type="button" data-testid={`card-${i.id}`} onClick={() => setQty((q) => ({ ...q, [i.id]: 1 }))}>{`card ${i.title}`}</button>
          ))}
        </div>
      );
  }
  return { default: CardsStandIn };
});
vi.mock("./ShopFaqs", () => ({ default: () => null }));
vi.mock("./ShopPolicies", () => ({ default: () => null }));
// The calendar: a button per day of one week, disabled exactly as the sheet asks.
const WEEK = ["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"];
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ onChange, min, isDateDisabled }: { onChange: (v: string) => void; min?: string; isDateDisabled?: (iso: string) => boolean }) => (
    <div>
      {WEEK.map((d) => (
        <button key={d} type="button" disabled={(min ? d < min : false) || (isDateDisabled ? isDateDisabled(d) : false)} onClick={() => onChange(d)}>
          {`day ${d}`}
        </button>
      ))}
    </div>
  ),
}));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, primaryLabel, onPrimary, children }: {
    open: boolean; title: string; primaryLabel: string; onPrimary: (e: { preventDefault: () => void }) => void; children?: ReactNode;
  }) => (open ? (
    <div role="dialog" aria-label={title}>
      {children}
      <button type="button" onClick={() => onPrimary({ preventDefault: () => undefined })}>{`confirm ${primaryLabel}`}</button>
    </div>
  ) : null),
}));
const ext = vi.hoisted(() => ({ openExternalUrl: vi.fn(async (_url: string, _onReturn?: () => void) => undefined) }));
vi.mock("@/lib/openExternalUrl", () => ext);

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), fetchMyShopId: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  browseShops: async () => [],
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_slug: "food", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({
  fetchOrderTerms: vi.fn(), requestOrder: vi.fn(), fetchMyOrders: vi.fn(), fetchShopOrders: vi.fn(),
  cancelOrderRequest: vi.fn(), acceptOrder: vi.fn(), declineOrder: vi.fn(), fetchCancelPolicy: vi.fn(), setCancelPolicy: vi.fn(),
  fetchReadyTapCancel: vi.fn(), setReadyTapCancel: vi.fn(),
  // Q2104: who ordered (first names); none unless a case answers.
  fetchShopOrderBuyerNames: vi.fn(async () => ({}) as Record<string, string>),
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
// Variants (20261106165310): no item here has option lists (shopVariantsScreens.test.tsx covers those).
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
// Preorders (20261108184654): none unless a case answers.
const pre = vi.hoisted(() => ({ fetchItemPreorders: vi.fn(async () => new Map()), requestPreorder: vi.fn() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), ...pre }));
// Shops M2: the handover parts load on their own; answered here so the order screens stay offline.
const handover = vi.hoisted(() => ({
  fetchHandoverMode: vi.fn(async () => "in_person"), setHandoverMode: vi.fn(), fetchHandovers: vi.fn(async () => new Map()),
  fetchMyShopPayouts: vi.fn(async () => []), markReady: vi.fn(), confirmPickup: vi.fn(), reportNotReceived: vi.fn(),
}));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
const where = vi.hoisted(() => ({ fetchOrderServiceAddress: vi.fn() }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...where }));
// SHO-246: the held order's town for the shop (answered here; null = not shown).
const heldWhere = vi.hoisted(() => ({ fetchHeldOrderWhere: vi.fn(async (_id: string) => null as null | { kind: "delivery" | "service"; city: string; miles: number | null }) }));
vi.mock("@/lib/shops/delivery", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/delivery")>()), ...heldWhere }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));

import ShopPage from "@/pages/shops/ShopPage";
import "@/components/shops/ShopView"; // ShopPage loads it on demand (SHO-156): warm, so the first case is not timing its import
import ShopOrdersPage from "@/pages/shops/ShopOrdersPage";
import ShopDashboardPage from "@/pages/shops/ShopDashboardPage";
import ShopsPage from "@/pages/shops/ShopsPage";
import { readyDateProblem } from "@/lib/shops/orders";
import { __resetLangForTests, setLang } from "@/lib/i18n/language";

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u2", name: "Bayou Bakes", about: "", category: "bakery", parishes_served: [],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: false, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-15", ...over,
});
const item = (over: Partial<ShopItem>): ShopItem => ({
  id: "i1", kind: "made", subtype: "candles", status: "live", title: "Candle", description: "", price_cents: 1000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [], ...over,
});
// Monday 2026-10-19; open Tuesday to Saturday; Thursday 10-22 is full.
const TERMS: OrderTerms = {
  cancel_policy: "until_accept", paused: false, open_weekdays: [2, 3, 4, 5, 6], daily_order_cap: 3,
  today: "2026-10-19", last_day: "2027-01-17", full_days: ["2026-10-22"],
};
const order = (over: Partial<ShopOrder>): ShopOrder => ({
  id: "o1", buyer_id: "u1", seller_id: "u2", shop_id: "s1", status: "held", close_reason: null, ready_date: "2026-10-23",
  cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000, premium_cents: 170, tax_cents: 0,
  total_cents: 2170, created_at: "2026-10-19T10:00:00Z", held_at: "2026-10-19T10:00:00Z",
  accept_by: new Date(Date.now() + 5 * 3_600_000 + 90_000).toISOString(), accepted_at: null, captured_at: null, closed_at: null, handover_mode: "in_person", handed_over_at: null,
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Candle", kind: "made", unit_cents: 1000, quantity: 2, line_cents: 2000 }],
  shops: { name: "Bayou Bakes" }, ...over,
});

function renderAt(path: string, route: string, el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={el} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // SHO-212: the page keeps its order in sessionStorage; each case starts with none.
  window.sessionStorage.clear();
  desktop.on = false;
  vi.clearAllMocks();
  api.fetchShop.mockResolvedValue(page());
  api.fetchMyShopId.mockResolvedValue(null);
  items.fetchShopItems.mockResolvedValue([
    item({ id: "a", title: "Candle", price_cents: 1000, lead_time_days: 0 }),
    item({ id: "b", title: "Cake", price_cents: 500, lead_time_days: 2 }),
    item({ id: "c", title: "Sold out jam", stock_count: 0 }),
  ]);
  orders.fetchOrderTerms.mockResolvedValue(TERMS);
  orders.requestOrder.mockResolvedValue("https://checkout.stripe.com/c/pay/test");
});

describe("the shop page mounts the order sheet for buyers only", () => {
  it("a buyer of a selling, open shop sees it", async () => {
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    expect(await screen.findByRole("heading", { name: "Your order" })).toBeTruthy();
  });
  it("the owner never does", async () => {
    api.fetchShop.mockResolvedValue(page({ mine: true, owner_id: "u1" }));
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    expect(await screen.findByText("Items list")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your order" })).toBeNull();
  });
  it("nor anyone while the shop is paused", async () => {
    api.fetchShop.mockResolvedValue(page({ paused: true }));
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    expect(await screen.findByText("Items list")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your order" })).toBeNull();
  });
});

/**
 * SHO-164 (12-16): on the shop page the order form lists only the chosen lines; items go in from their cards (the item
 * sheet opens at 1, "Add to order"). The form's own steppers then change what was chosen.
 */
async function addFromCard(title: string) {
  fireEvent.click(await screen.findByRole("button", { name: `card ${title}` }));
  await screen.findByRole("button", { name: `One more ${title}` });
}

describe("the order sheet", () => {
  it("offers only items in stock, greys out closed, full and too-soon days, totals items + fee, shows the cancel rule, and sends", async () => {
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    expect(await screen.findByTestId("shop-order-empty")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "One more Sold out jam" })).toBeNull();

    await addFromCard("Candle");
    expect(await screen.findByText("Free to cancel until the shop accepts")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "One more Candle" }));
    // 2 x $10 = $20.00; fee 5% ($1.00) + $0.70.
    expect(screen.getByTestId("shop-order-total").textContent).toBe("$21.70");
    const send = screen.getByRole("button", { name: "Send order request" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);

    const day = (d: string) => screen.getByRole("button", { name: `day ${d}` }) as HTMLButtonElement;
    expect(day("2026-10-19").disabled).toBe(true); // Monday: closed
    expect(day("2026-10-20").disabled).toBe(false);
    expect(day("2026-10-22").disabled).toBe(true); // full
    expect(day("2026-10-25").disabled).toBe(true); // Sunday: closed

    // The cake needs 2 days: Tuesday is now too soon.
    await addFromCard("Cake");
    expect(day("2026-10-20").disabled).toBe(true);
    expect(day("2026-10-21").disabled).toBe(false);

    fireEvent.click(day("2026-10-21"));
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(ext.openExternalUrl).toHaveBeenCalled());
    expect(orders.requestOrder).toHaveBeenCalledWith({
      shopId: "s1", lines: [{ item_id: "a", quantity: 2 }, { item_id: "b", quantity: 1 }], readyDate: "2026-10-21", note: "",
      // M3: the cancel terms the buyer read go with the order (shop-checkout refuses terms_changed); SHO-074: with the
      // handover rule the sheet showed.
      terms: { cancel_policy: "until_accept", ready_tap_cancel: undefined, handover_mode: "in_person" },
      // SHO-198 (12-03): the sheet is told the order's id, to read it after the payment page.
      onOrderId: expect.any(Function),
    });
    expect(ext.openExternalUrl.mock.calls[0][0]).toBe("https://checkout.stripe.com/c/pay/test");
  });

  it("a preorder: ordered on its own, no day to pick, the charge and refund words, and sent as a preorder", async () => {
    items.fetchShopItems.mockResolvedValue([
      item({ id: "a", title: "Candle", price_cents: 1000, lead_time_days: 0 }),
      item({ id: "p", title: "King cake", price_cents: 2000, lead_time_days: 0 }),
    ]);
    pre.fetchItemPreorders.mockResolvedValue(new Map([["p", {
      item_id: "p", ready_by: "2026-12-15", goal: 20, goal_by: "2026-12-01", cap: 30, ordered: 12,
      goal_met: false, goal_missed: false, moved: false, open: true,
    }]]));
    pre.requestPreorder.mockResolvedValue("https://checkout.stripe.com/c/pay/pre");
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    await addFromCard("King cake");
    expect(await screen.findByText("$20 each · Preorder · ready by Dec 15")).toBeTruthy();
    // No day picker; the plain words before paying.
    expect(screen.queryByRole("button", { name: "day 2026-10-21" })).toBeNull();
    const terms = screen.getByTestId("shop-order-preorder-terms").textContent ?? "";
    expect(terms).toContain("You're charged now, in full.");
    expect(terms).toContain("If it doesn't reach 20 by Dec 1, you get a full refund automatically.");
    expect(terms).toContain("If the shop doesn't have it ready by Dec 22, you get a full refund automatically.");
    expect(screen.queryByTestId("shop-order-cancel-policy")).toBeNull();
    // Ordered on its own: the other item is not in this order (SHO-164: the form lists the chosen preorder only).
    expect(screen.queryByRole("button", { name: "One more Candle" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pay now and preorder" }));
    await waitFor(() => expect(ext.openExternalUrl).toHaveBeenCalled());
    expect(pre.requestPreorder).toHaveBeenCalledWith({
      shopId: "s1", itemId: "p", quantity: 1, readyBy: "2026-12-15", note: "",
      terms: { cancel_policy: "until_accept", ready_tap_cancel: undefined },
      onOrderId: expect.any(Function),
    });
    expect(orders.requestOrder).not.toHaveBeenCalled();
  });

  it("H8 (b): an at-home cleaning asks where the work is done, alone, and sends that address", async () => {
    items.fetchShopItems.mockResolvedValue([
      item({ id: "a", title: "Candle", price_cents: 1000, lead_time_days: 0 }),
      item({ id: "h", title: "Couch cleaning", kind: "service", subtype: "fabric_cleaning", price_cents: 12000, at_buyer: true }),
    ]);
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    expect(await screen.findByTestId("shop-order-empty")).toBeTruthy();
    expect(screen.queryByTestId("shop-order-service-address")).toBeNull();
    await addFromCard("Couch cleaning");
    expect(screen.getByTestId("shop-order-service-address")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "day 2026-10-21" }));
    const send = screen.getByRole("button", { name: "Send order request" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "12 Oak St" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Lafayette" } });
    fireEvent.change(screen.getByLabelText("ZIP code"), { target: { value: "77002" } });
    expect(send.disabled).toBe(true); // not a Louisiana ZIP
    fireEvent.change(screen.getByLabelText("ZIP code"), { target: { value: "70501" } });
    expect(send.disabled).toBe(false);
    await addFromCard("Candle");
    expect(screen.getByText("Work done at your place is ordered on its own. Order the other items separately.")).toBeTruthy();
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "One less Candle" }));
    fireEvent.click(send);
    await waitFor(() => expect(orders.requestOrder).toHaveBeenCalledTimes(1));
    expect(orders.requestOrder.mock.calls[0][0].serviceAddress).toEqual({ line1: "12 Oak St", city: "Lafayette", postal_code: "70501" });
  });

  it("words the shop's ready-tap choice before the buyer pays (owner 2026-10-19)", async () => {
    orders.fetchOrderTerms.mockResolvedValue({ ...TERMS, cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap" });
    const { unmount } = renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    await addFromCard("Candle");
    expect(await screen.findByText("Cancel for a refund until the shop marks it ready")).toBeTruthy();
    expect(screen.getByText(/If the shop marks your order ready sooner, the refund ends then\./)).toBeTruthy();
    unmount();
    orders.fetchOrderTerms.mockResolvedValue({ ...TERMS, cancel_policy: "until_handover", ready_tap_cancel: "never_shortens" });
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    await addFromCard("Candle");
    expect(await screen.findByText("Cancel for a refund until your ready date")).toBeTruthy();
    expect(screen.getByText(/until your ready date begins, even if the shop marks your order ready sooner\./)).toBeTruthy();
    expect(screen.queryByText(/never before the day before/)).toBeNull();
  });

  it("readyDateProblem names the server's reasons in its order", () => {
    expect(readyDateProblem("2026-10-20", TERMS, 2)).toBe("too_soon");
    expect(readyDateProblem("2027-01-19", TERMS, 0)).toBe("too_far");
    expect(readyDateProblem("2026-10-25", TERMS, 0)).toBe("closed");
    expect(readyDateProblem("2026-10-22", TERMS, 0)).toBe("full");
    expect(readyDateProblem("2026-10-23", TERMS, 0)).toBeNull();
  });
});

describe("/shops/orders", () => {
  it("lists the buyer's orders, says a sent order went out, and offers Withdraw only while held", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({ id: "o1" }), order({ id: "o2", status: "accepted", captured_at: "2026-10-19T12:00:00Z" })]);
    orders.cancelOrderRequest.mockResolvedValue(undefined);
    renderAt("/shops/orders?sent=1", "/shops/orders", <ShopOrdersPage />);
    expect(await screen.findAllByTestId("shop-order-card")).toHaveLength(2);
    // SHO-326: the bare toast (rendered), not the suppressed toast.success.
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Order sent. The shop has 24 hours to answer, or until your ready date ends if that's sooner. Your card is held, not charged."));
    const withdraw = screen.getAllByRole("button", { name: "Withdraw order" });
    expect(withdraw).toHaveLength(1);
    fireEvent.click(withdraw[0]);
    fireEvent.click(screen.getByRole("button", { name: "confirm Withdraw order" }));
    await waitFor(() => expect(orders.cancelOrderRequest).toHaveBeenCalledWith("o1"));
  });
});

describe("/shops/orders: what each Stripe return says (launch pass 1)", () => {
  // @mutate src/components/shops/ShopMyOrdersView.tsx |   if (params.get("bought") === "1") return | if (params.get("bought") === "never") return
  // @mutate src/components/shops/ShopMyOrdersView.tsx |   if (sent === "preorder") return | if (sent === "never") return
  for (const [url, words] of [
    ["/shops/orders?bought=1", "Thanks for your order. Your download shows on the order below once the payment goes through."],
    ["/shops/orders?paid=1", "The rest of your custom order is paid."],
    ["/shops/orders?sent=preorder", "Preorder placed and paid in full. Your order below shows the date it will be ready."],
  ] as const) {
    it(`${url} gets its own words, never the held-card line`, async () => {
      orders.fetchMyOrders.mockResolvedValue([order({ id: "o1", status: "accepted", captured_at: "2026-10-19T12:00:00Z" })]);
      renderAt(url, "/shops/orders", <ShopOrdersPage />);
      expect(await screen.findAllByTestId("shop-order-card")).toHaveLength(1);
      await waitFor(() => expect(toast).toHaveBeenCalledWith(words));
      expect(toast).not.toHaveBeenCalledWith(expect.stringContaining("held, not charged"));
    });
  }
});

describe("/shops/orders: the Stripe return toast in Spanish (polish 12-02)", () => {
  // @mutate src/components/shops/ShopMyOrdersView.tsx | void ensureLangLoaded().then(() => toast(t(said.words))); | void ensureLangLoaded().then(() => toast(said.words));
  // @mutate src/lib/i18n/esShopsBrowse.ts |   "shb.ord.paidToast": "El resto de su pedido personalizado está pagado.", |   "shb.ord.paidToast": "The rest of your custom order is paid.",
  afterEach(() => __resetLangForTests());
  for (const [url, words] of [
    ["/shops/orders?sent=1", "Pedido enviado. La tienda tiene 24 horas para responder, o hasta que termine su fecha de entrega si eso llega antes. Su tarjeta queda retenida, no cobrada."],
    ["/shops/orders?paid=1", "El resto de su pedido personalizado está pagado."],
  ] as const) {
    it(`${url} speaks Spanish to a Spanish-speaking buyer`, async () => {
      setLang("es");
      orders.fetchMyOrders.mockResolvedValue([order({ id: "o1", status: "accepted", captured_at: "2026-10-19T12:00:00Z" })]);
      renderAt(url, "/shops/orders", <ShopOrdersPage />);
      expect(await screen.findAllByTestId("shop-order-card")).toHaveLength(1);
      // Under CI load the language load can take longer than waitFor's 1 s default, and a late toast from the
      // previous case can land here: count only this page's own Spanish toast, once.
      await waitFor(() => expect(toast).toHaveBeenCalledWith(words), { timeout: 5000 });
      expect(toast.mock.calls.filter((c) => c[0] === words)).toHaveLength(1);
    });
  }
});

describe("/shops/dashboard", () => {
  it("H8 (b): the shop sees an at-home cleaning's address once it accepted, never while the order is only held", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    where.fetchOrderServiceAddress.mockResolvedValue({ line1: "12 Oak St", city: "Lafayette", state: "LA", postal_code: "70501" });
    const line = { id: "l9", item_id: "h", title: "Couch cleaning", kind: "service", unit_cents: 12000, quantity: 1, line_cents: 12000, at_buyer: true };
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "held1", shop_order_lines: [line] }),
      order({ id: "acc1", status: "accepted", accepted_at: "2026-10-19T11:00:00Z", shop_order_lines: [line] }),
    ]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    const shown = await screen.findByTestId("shop-order-service-address");
    expect(shown.textContent).toContain("12 Oak St");
    expect(screen.getAllByTestId("shop-order-service-address")).toHaveLength(1);
    expect(where.fetchOrderServiceAddress.mock.calls.map((c) => c[0])).toEqual(["acc1"]);
  });

  it("shows orders waiting with the time left; Accept charges, Decline sends the reason", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1" }), order({ id: "o2" })]);
    orders.acceptOrder.mockResolvedValue({ charged: true });
    orders.declineOrder.mockResolvedValue(undefined);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findAllByTestId("shop-order-card")).toHaveLength(2);
    expect(screen.getAllByTestId("shop-order-time-left")[0].textContent).toMatch(/^Answer by \S+ \d{1,2}:\d{2}\s?[AP]M · 5h 1m left$/);

    fireEvent.click(screen.getAllByRole("button", { name: "Accept" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "confirm Accept and charge" }));
    await waitFor(() => expect(orders.acceptOrder).toHaveBeenCalledWith("o1"));

    fireEvent.click(screen.getAllByRole("button", { name: "Decline" })[1]);
    fireEvent.change(screen.getByLabelText("Reason for the buyer (optional)"), { target: { value: "Booked up" } });
    fireEvent.click(screen.getByRole("button", { name: "confirm Decline order" }));
    await waitFor(() => expect(orders.declineOrder).toHaveBeenCalledWith("o2", "Booked up"));
    expect(await screen.findByRole("radio", { name: /Free cancel until you accept/ })).toBeTruthy();
  });

  it("says who ordered and what: the buyer's first name and the first item, just the item when the server gives no name (Q2104, Area 07 M3)", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    const extra = { id: "l2", item_id: "i2", title: "Soap", kind: "made", unit_cents: 500, quantity: 1, line_cents: 500 };
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "o1" }), order({ id: "o2" }),
      order({ id: "o3", status: "accepted", shop_order_lines: [order({}).shop_order_lines[0], extra] }),
    ]);
    orders.fetchShopOrderBuyerNames.mockResolvedValue({ o1: "Ana", o3: "Bob" });
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("Ana · 2 × Candle")).toBeTruthy();
    expect(screen.getByText("Bob · 2 × Candle + 1 more")).toBeTruthy();
    // o2: a blocked pair or a deleted buyer has no name; the card still shows, titled by its item.
    expect(screen.getAllByText("2 × Candle")).toHaveLength(1);
    // The stage words stay out of the title (the group and the card's status say it).
    expect(screen.queryByText(/New order from|Accepted order for/)).toBeNull();
    expect(orders.fetchShopOrderBuyerNames).toHaveBeenCalledWith(["o1", "o2", "o3"]);
  });

  it("under 'until your order is ready' the shop picks what an early ready tap does, in plain words (owner 2026-10-19)", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_handover");
    orders.fetchReadyTapCancel.mockResolvedValue("never_shortens");
    orders.setReadyTapCancel.mockResolvedValue("ends_at_tap");
    orders.fetchShopOrders.mockResolvedValue([]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    const group = await screen.findByRole("radiogroup", { name: "If you mark an order ready early" });
    const choices = within(group).getAllByRole("radio");
    // SHO-080: "ends at the tap" ends the refund at the same moment as "from the day before" (Mark ready is offered
    // only from the day before), so only the two that differ are offered.
    expect(choices.map((b) => b.textContent?.split("Buyers")[0].split("If you")[0])).toEqual([
      "Marking it ready counts from the day before (default)",
      "Marking it ready never ends the refund time early",
    ]);
    expect(choices.map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    expect(group.textContent).toContain("Buyers can cancel for a refund until the ready date begins, however early you mark the order ready.");
    fireEvent.click(choices[0]);
    await waitFor(() => expect(orders.setReadyTapCancel).toHaveBeenCalledWith("from_day_before"));
    expect(orders.setReadyTapCancel).toHaveBeenCalledTimes(1);
  });

  it("under any other cancel rule the ready-tap choice is not shown (a ready tap changes nothing there)", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    orders.fetchShopOrders.mockResolvedValue([]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByRole("radio", { name: /Free cancel until you accept/ })).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "If you mark an order ready early" })).toBeNull();
    expect(orders.fetchReadyTapCancel).not.toHaveBeenCalled();
  });

  // Shops audit 11-10 F12: before the first order the handover and delivery choices sit behind one closed row.
  // @mutate src/components/shops/ShopDashboardView.tsx |         {all.length > 0 ? ( |         {all.length >= 0 ? (
  it("no order yet: one closed Pickup and delivery row; opening it shows the handover choice", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    orders.fetchShopOrders.mockResolvedValue([]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    const toggle = await screen.findByTestId("shop-handover-settings-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("How you hand orders over")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByText("How you hand orders over")).toBeTruthy();
  });
  it("with an order: the handover choice shows open, with no extra row", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1" })]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("How you hand orders over")).toBeTruthy();
    expect(screen.queryByTestId("shop-handover-settings-toggle")).toBeNull();
  });
  // One name (F12), V-462: the page is "My shop" (as "My orders"); never "Shop dashboard".
  // @mutate src/pages/shops/ShopDashboardPage.tsx |       <AppPage title={t("shb.dash.pageTitle")} backTo="/shops"> |       <AppPage title="Shop dashboard" backTo="/shops">
  it("the page is titled My shop", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    orders.fetchShopOrders.mockResolvedValue([]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    await screen.findByTestId("shop-handover-settings-toggle");
    expect(screen.queryByText("Shop dashboard")).toBeNull();
    expect(screen.getAllByText("My shop").length).toBeGreaterThan(0);
  });

  it("a member with no shop is told so", async () => {
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("Sell what you make to neighbors near you")).toBeTruthy();
    // SHO-249: the orders read runs alongside the shop id read (RLS limits it to the member's own), so it may run here.
    expect(screen.queryByTestId("shop-order-card")).toBeNull();
  });
});

// Owner 2026-10-18 ~21:00Z: the BUYER must confirm. The shop's own tap never
// finishes an order (no "Picked up"); only "I got it" or the 24-hour clock does.
describe("the handover: the buyer confirms, the shop never finishes its own order", () => {
  const due = order({ id: "o9", status: "accepted", captured_at: "2026-10-19T12:00:00Z", ready_date: "2026-10-01" });
  it("the shop, on an in-person order past its ready date: Mark ready only, no Picked up, and it is told who finishes it", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    orders.fetchShopOrders.mockResolvedValue([due]);
    handover.markReady.mockResolvedValue(undefined);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByTestId("shop-handover-wait")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /picked up/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /got it/i })).toBeNull();
    // H5: nothing pays on its own; the shop's "Handed over" starts the buyer's 48 hours.
    expect(screen.getByTestId("shop-handover-wait").textContent).toContain("the money stays held");
    expect(screen.getByRole("button", { name: "Handed over" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mark ready" }));
    await waitFor(() => expect(handover.markReady).toHaveBeenCalledWith("o9", null));
    expect(handover.confirmPickup).not.toHaveBeenCalled();
  });
  it("the buyer taps I got it, and only then is the order finished", async () => {
    orders.fetchMyOrders.mockResolvedValue([due]);
    handover.confirmPickup.mockResolvedValue(undefined);
    renderAt("/shops/orders", "/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: "I got it" }));
    fireEvent.click(screen.getByRole("button", { name: "confirm I got it" }));
    await waitFor(() => expect(handover.confirmPickup).toHaveBeenCalledWith("o9"));
  });
});

describe("the dashboard entries", () => {
  // @mutate src/components/sections/SectionTabs.tsx | { value: BROWSE as string, label: tr("tabs.browse") }, ...tabs.map | ...tabs.map
  // V-438 (fix queue 12-03): the phone shows the tabs row too, as Jobs and Declutter do (F152/F153, owner 11-09).
  it("phone: Shops opens on Browse with its tabs row; Orders and Shop are also in My Shops", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    renderAt("/shops", "/shops", <ShopsPage />);
    const mine = await screen.findByRole("navigation", { name: "My Shops" });
    expect(within(mine).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Orders", "/shops?tab=orders"], ["Shop", "/shops?tab=shop"]]);
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Browse", "Orders", "Shop"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(document.querySelector("[data-section-list-back]")).toBeNull();
    cleanup();
    renderAt("/shops?tab=orders", "/shops", <ShopsPage />);
    expect((await screen.findByRole("tab", { name: "Orders" })).getAttribute("aria-selected")).toBe("true");
  });
  it("desktop: Shops opens on Browse, leftmost, with one-word tabs (owner, 2026-10-19)", async () => {
    desktop.on = true;
    api.fetchMyShopId.mockResolvedValue("s1");
    renderAt("/shops", "/shops", <ShopsPage />);
    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Browse", "Orders", "Shop"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs.length).toBeGreaterThan(2);
  });
  // @mutate src/components/shops/ShopsHomeView.tsx | header={(id) => <MyShopActions shopId={id} />} | header={undefined}
  it("the Shop tab: See my shop links the shop, Share my shop shares it, Licensed & Insured sits in its settings", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchShopOrders.mockResolvedValue([]);
    renderAt("/shops?tab=shop", "/shops", <ShopsPage />);
    expect((await screen.findByRole("link", { name: /See my shop/ })).getAttribute("href")).toBe("/shops/s1");
    expect(screen.getByRole("button", { name: /Share my shop/ })).toBeTruthy();
    expect(screen.getByTestId("shop-licensed-insured").getAttribute("href")).toBe("/profile?tab=credentials");
  });
  // Shops audit 11-10 F1 (lead): one message on an empty Browse, never "Coming soon" beside "open a free shop".
  // Q2-03 (SHO-003, fix queue 12-03): the message says what Shops is, with its own Open a free shop button.
  // @mutate src/components/shops/ShopsBrowseParts.tsx |       title={t("shb.emptyTitle")} |       title="Coming soon"
  it("Browse with no shops says one thing: No shops open yet, what Shops is, and Open a free shop.", async () => {
    desktop.on = true;
    renderAt("/shops", "/shops", <ShopsPage />);
    expect(await screen.findByText("No shops open yet")).toBeTruthy();
    expect(screen.getByText(/Open your free shop and be the first one people find\./)).toBeTruthy();
    expect(screen.queryByText("Coming soon")).toBeNull();
  });
  // Shops audit 11-10 F16: the buyer's empty Orders leads on with a Browse shops BUTTON, not an underlined link.
  // @mutate src/components/shops/ShopMyOrdersView.tsx |       <Button asChild size="sm" className="btn-grad-primary mt-3 rounded-full">\n        <Link to="/shops">{t("shb.ord.browse")}</Link>\n      </Button> |       <Link to="/shops" className="underline">{t("shb.ord.browse")}</Link>
  it("Orders with none yet: No orders yet, and Browse shops is a button", async () => {
    orders.fetchMyOrders.mockResolvedValue([]);
    renderAt("/shops/orders", "/shops/orders", <ShopOrdersPage />);
    const browse = await screen.findByRole("link", { name: "Browse shops" });
    expect(screen.getByText("No orders yet.")).toBeTruthy();
    expect(browse.getAttribute("href")).toBe("/shops");
    expect(browse.className).toContain("rounded-full");
    expect(browse.className).not.toMatch(/(^|\s)underline(\s|$)/);
  });
  it("the Shop tab without a shop: Open a shop", async () => {
    api.fetchMyShopId.mockResolvedValue(null);
    renderAt("/shops?tab=shop", "/shops", <ShopsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Open a shop" }));
    expect(await screen.findByText("elsewhere")).toBeTruthy();
  });
  // @mutate src/components/shops/ShopMyOrdersView.tsx | {BUYER_GROUPS.filter((g) => status === null \|\| status === g) | {BUYER_GROUPS.filter(() => true)
  it("Orders: a status box shows only its group; a second tap shows every group", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({ id: "o9", status: "accepted", captured_at: "2026-10-19T12:00:00Z", ready_date: "2026-10-01" })]);
    renderAt("/shops?tab=orders", "/shops", <ShopsPage />);
    expect(await screen.findByRole("region", { name: "Accepted" })).toBeTruthy();
    const waiting = document.querySelector('[data-status-box="waiting"]') as HTMLButtonElement;
    fireEvent.click(waiting);
    expect(waiting.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("region", { name: "Accepted" })).toBeNull();
    fireEvent.click(waiting);
    expect(screen.getByRole("region", { name: "Accepted" })).toBeTruthy();
  });
  it("App.tsx routes both screens to their pages", () => {
    const app = readFileSync(join(process.cwd(), "src/App.tsx"), "utf8");
    expect(app).toMatch(/path="\/shops\/orders" element=\{[^\n]*<ShopOrdersPage \/>/);
    expect(app).toMatch(/path="\/shops\/dashboard" element=\{[^\n]*<ShopDashboardPage \/>/);
  });
});

/**
 * Shops deep audit 12-03, Medium/Low lane 06 (SHO-220 .. SHO-265): the order sheet, the review bar, the shop's
 * dashboard and the handover, each through the route page.
 * @mutate src/components/shops/ShopOrderSheet.tsx |       {itemsCents > 0 ? ( |       {true ? (
 * @mutate src/components/shops/ShopReviewOrderBar.tsx | <span>{t("sho.bar.plusTax", { price: formatCents(cents) })}</span> | <span>{formatCents(cents)}</span>
 * @mutate src/components/shops/ShopFulfillmentFields.tsx | choiceButton("helpr", tr("sho.sheet.helprBtn", shopHelprDeliveryWords())) | choiceButton("helpr", tr("sho.sheet.helpr"))
 * @mutate src/components/shops/ShopOrderOptions.tsx | <Button type="button" size="iconMd" variant="outline" aria-label={t("sho.opt.more" | <Button type="button" size="icon" variant="outline" aria-label={t("sho.opt.more"
 * @mutate src/components/shops/ShopDashboardView.tsx |   const waiting = all.filter((o) => o.status === "held").sort(byAnswerDeadline); |   const waiting = all.filter((o) => o.status === "held");
 * @mutate src/components/shops/ShopDashboardView.tsx |   const accepted = all.filter(toMake).sort(byReadyDate); |   const accepted = all.filter(toMake);
 * @mutate src/components/shops/ShopOrderCard.tsx |       {deadline}\n | \n
 * @mutate src/components/shops/ShopDashboardView.tsx |             ) : all.length === 0 && newRequests === 0 ? ( |             ) : false ? (
 * @mutate src/components/shops/ShopOrderCard.tsx | {t(side === "shop" ? "sho.yourReason" : "sho.shopReason", | {t("sho.shopReason",
 * @mutate src/components/shops/ShopDashboardView.tsx |             emptyLine={false} |             emptyLine
 * @mutate src/components/shops/ShopDashboardView.tsx |       if (orderMovedOn(err)) { |       if (false) {
 * @mutate src/components/shops/ShopDashboardView.tsx |       if (status === "answer" && !othersWaiting) toggleStatus("answer"); |       void othersWaiting;
 * @mutate src/components/shops/ShopDashboardView.tsx | \|\| (orderIds.length > 0 && buyerNames.isLoading) | \|\| false
 * @mutate src/components/shops/ShopHandoverActions.tsx |           {porch && restNotYet && !h?.ready_at ? ( |           {false ? (
 * @mutate src/components/shops/ShopMyOrdersView.tsx |       if (orderMovedOn(err)) setWithdrawing(null); |       void orderMovedOn;
 */
describe("Shops deep audit 12-03 lane 06: the order sheet and the review bar", () => {
  it("SHO-220: nothing picked shows no $0.00 totals or fee words, only what to do; SHO-221: the bar says + tax; SHO-225: 48px steppers", async () => {
    renderAt("/shops/s1", "/shops/:id", <ShopPage />);
    // SHO-164 (fix/audit-ml-1216-sho-02): nothing picked, the shared order form says only to tap an item.
    expect((await screen.findByTestId("shop-order-empty")).textContent).toBe("Tap an item above to add it to your order.");
    expect(screen.queryByTestId("shop-order-totals")).toBeNull();
    expect(screen.queryByTestId("shop-order-fee-words")).toBeNull();
    expect(screen.queryByText("$0.00")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "card Candle" }));
    expect(await screen.findByText("Free to cancel until the shop accepts")).toBeTruthy();
    const more = screen.getByRole("button", { name: "One more Candle" });
    expect(more.className).toContain("h-12");
    expect(more.className).not.toContain("h-14");
    expect(screen.getByTestId("shop-order-total").textContent).toBe("$11.20");
    expect(screen.getByTestId("shop-order-fee-words")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Review order \(1\)/ }).textContent).toContain("$11.20 + tax");
  });

  it("SHO-224: each way to get it names its cost on the button; the totals keep Shop delivery / Helpr delivery", async () => {
    const words = (await import("@/lib/i18n/enShopOrders")).enShopOrders;
    expect(words["sho.sheet.pickupBtn"]).toBe("Pickup · free");
    expect(words["sho.sheet.shopDeliversFor"]).toBe("Shop delivers · {price}");
    expect(words["sho.sheet.shopDeliversFree"]).toBe("Shop delivers · free");
    expect(words["sho.sheet.helprBtn"]).toBe("Helpr delivery · {base} + {perMile}/mile");
    const sheet = readFileSync(join(process.cwd(), "src/components/shops/ShopOrderSheet.tsx"), "utf8");
    // SHO-329: the choice is one component, shared with a custom order.
    expect(sheet).toContain("<ShopDeliveryChoice");
    const choice = readFileSync(join(process.cwd(), "src/components/shops/ShopFulfillmentFields.tsx"), "utf8");
    expect(choice).toContain('tr("sho.sheet.pickupBtn")');
    expect(choice).toContain('tr("sho.sheet.helprBtn", shopHelprDeliveryWords())');
    expect(sheet).toContain('<dt>{tr("sho.sheet.shopDelivery")}</dt>');
    expect(sheet).toContain('<dt>{tr("sho.sheet.helpr")}</dt>');
  });
});

describe("Shops deep audit 12-03 lane 06: the shop's dashboard", () => {
  const soon = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  beforeEach(() => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
  });

  it("SHO-237 + SHO-233: the least time left comes first; the answer-by line sits under the status pill, in the alert ink in the last 2 hours", async () => {
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "late", accept_by: soon(20 * 60), created_at: "2026-10-19T12:00:00Z" }),
      order({ id: "urgent", accept_by: soon(50), created_at: "2026-10-19T09:00:00Z" }),
    ]);
    orders.fetchShopOrderBuyerNames.mockResolvedValue({ late: "Ann", urgent: "Bo" });
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    await screen.findByText("Ann · 2 × Candle");
    const cards = screen.getAllByTestId("shop-order-card");
    expect(cards.map((c) => c.querySelector("p")?.textContent)).toEqual(["Bo · 2 × Candle", "Ann · 2 × Candle"]);
    const first = within(cards[0]).getByTestId("shop-order-time-left");
    expect(first.textContent).toMatch(/^Answer by .+ · (49|50)m left, or it drops$/);
    expect(first.hasAttribute("data-urgent")).toBe(true);
    expect(first.className).toContain("text-ds-13");
    expect(within(cards[0]).getByTestId("shop-order-status").nextElementSibling).toBe(first);
    const second = within(cards[1]).getByTestId("shop-order-time-left");
    // 20 hours out reads "19h 59m" or, when the render lands inside the same minute, "20h 0m".
    expect(second.textContent).toMatch(/^Answer by .+ · (19h \d+m|20h 0m) left$/);
    expect(second.hasAttribute("data-urgent")).toBe(false);
    // Decline / Accept sit before the price line's follow-ups (Message), right after the price line.
    const accept = within(cards[0]).getByRole("button", { name: "Accept" });
    expect(within(cards[0]).getByTestId("shop-order-your-price").compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("SHO-237: To do lists the soonest ready date first", async () => {
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "a2", status: "accepted", ready_date: "2026-10-30", created_at: "2026-10-19T12:00:00Z" }),
      order({ id: "a1", status: "accepted", ready_date: "2026-10-24", created_at: "2026-10-19T09:00:00Z" }),
    ]);
    orders.fetchShopOrderBuyerNames.mockResolvedValue({ a1: "First", a2: "Second" });
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    await screen.findByText("First · 2 × Candle");
    const cards = screen.getAllByTestId("shop-order-card");
    expect(cards.map((c) => c.querySelector("p")?.textContent)).toEqual(["First · 2 × Candle", "Second · 2 × Candle"]);
  });

  it("SHO-234: a shop with no orders yet is told how orders work, and no head reads ' · 0'", async () => {
    orders.fetchShopOrders.mockResolvedValue([]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    const notice = await screen.findByTestId("shop-no-orders-yet");
    expect(notice.textContent).toContain("No orders yet");
    expect(notice.textContent).toContain("nothing is charged if you say no");
    expect(screen.queryByText("No new orders right now.")).toBeNull();
    expect(screen.queryByText(/· 0$/)).toBeNull();
  });

  it("SHO-238: the shop reads its own decline reason as 'Your reason'", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "d1", status: "declined", close_reason: "declined", decline_reason: "Booked up", closed_at: "2026-10-19T12:00:00Z" })]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("Your reason: Booked up")).toBeTruthy();
    expect(screen.queryByText(/Shop's reason/)).toBeNull();
  });

  it("SHO-245: an order closed because the card couldn't be charged tells the shop not to make it", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "h1", status: "cancelled", close_reason: "hold_lost", closed_at: "2026-10-19T12:00:00Z" })]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-order-status")).textContent).toBe("Cancelled: the buyer's card couldn't be charged. Don't make it.");
  });

  it("SHO-242: a lit empty group says so once, in its own words (no 'Nothing in ... right now')", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1" })]);
    renderAt("/shops?tab=shop&status=make", "/shops", <ShopsPage />);
    expect((await screen.findByTestId("shop-group-empty")).textContent).toBe("No orders to make right now.");
    expect(screen.queryByText(/Nothing in/)).toBeNull();
  });

  it("SHO-247: Decline on an order that moved on closes the dialog", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1" })]);
    orders.declineOrder.mockRejectedValue(Object.assign(new Error("order_not_open"), { code: "P0001" }));
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    fireEvent.click(screen.getByRole("button", { name: "confirm Decline order" }));
    // (train) fix/audit-ml-1216-sho-04 reworded order_not_open.
    // One wait: the refusal's toast has landed AND the dialog is gone (a lone "is gone" wait passes on its first poll).
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("This order is already closed or answered. Refresh to see where it stands.");
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("SHO-247: a refusal the shop can fix (contact details in the reason) keeps the dialog open", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1" })]);
    orders.declineOrder.mockRejectedValue(Object.assign(new Error("The reason does not allow contact details in Shops."), { code: "23514" }));
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    fireEvent.click(screen.getByRole("button", { name: "confirm Decline order" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("SHO-248 + SHO-229: Accept says where the order went and clears a lit Needs you; a refusal reads in the shop's words", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1", ready_date: "2026-10-23" })]);
    orders.fetchShopOrderBuyerNames.mockResolvedValue({ o1: "Ana" });
    orders.acceptOrder.mockResolvedValue({ charged: true });
    renderAt("/shops?tab=shop&status=answer", "/shops", <ShopsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect((document.querySelector('[data-status-box="answer"]') as HTMLElement).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "confirm Accept and charge" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success.mock.calls[0][0]).toMatch(/^Accepted\. Ana's card is charged\. It's under To do now, for Fri, Oct 23\.$/);
    await waitFor(() => expect((document.querySelector('[data-status-box="answer"]') as HTMLElement).getAttribute("aria-pressed")).toBe("false"));
  });

  it("SHO-229: Accept's out-of-stock refusal tells the shop what it can do", async () => {
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1" })]);
    orders.acceptOrder.mockRejectedValue(Object.assign(new Error("out_of_stock"), { code: "P0001" }));
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    fireEvent.click(screen.getByRole("button", { name: "confirm Accept and charge" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You don't have enough left for this order. Decline it so the buyer's hold is released, or add stock and accept."));
  });

  it("SHO-249: the orders read starts beside the shop id read, and the cards wait for the names", async () => {
    let shopId: (v: string) => void = () => undefined;
    api.fetchMyShopId.mockReturnValue(new Promise<string>((r) => { shopId = r; }));
    orders.fetchShopOrders.mockResolvedValue([order({ id: "o1" })]);
    let names: (v: Record<string, string>) => void = () => undefined;
    orders.fetchShopOrderBuyerNames.mockReturnValue(new Promise<Record<string, string>>((r) => { names = r; }));
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    await waitFor(() => expect(orders.fetchShopOrders).toHaveBeenCalledWith("u1"));
    shopId("s1");
    await waitFor(() => expect(orders.fetchShopOrderBuyerNames).toHaveBeenCalled());
    expect(screen.queryByTestId("shop-order-card")).toBeNull();
    names({ o1: "Ana" });
    expect(await screen.findByText("Ana · 2 × Candle")).toBeTruthy();
  });
});

describe("Shops deep audit 12-03 lane 06: the buyer's withdraw and the deposit order's ready photo", () => {
  it("SHO-247: Withdraw on an order the shop already answered closes the dialog", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({ id: "o1" })]);
    orders.cancelOrderRequest.mockRejectedValue(new Error("order_accepted"));
    renderAt("/shops/orders", "/shops/orders", <ShopOrdersPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Withdraw order" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^confirm / }));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("SHO-265: a left-out deposit order before the rest is charged offers no photo button, and says when it can", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    handover.fetchHandoverMode.mockResolvedValue("porch");
    const d = order({
      id: "dep", status: "accepted", captured_at: "2026-10-19T12:00:00Z", ready_date: "2026-10-01", handover_mode: "porch", fulfillment: "pickup",
      payment_plan: "deposit_50", balance_cents: 1000, balance_captured_at: null, balance_failed_at: null,
    } as Partial<ShopOrder>);
    orders.fetchShopOrders.mockResolvedValue([d]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect((await screen.findByTestId("shop-photo-after-rest")).textContent).toMatch(/^You can take the ready photo once the rest is charged on /);
    expect(screen.queryByRole("button", { name: "Take photo and mark ready" })).toBeNull();
  });
});

describe("Shops deep audit 12-03 lane 06: the buyer's held order", () => {
  // @mutate src/components/shops/ShopOrderCard.tsx |       {side === "buyer" && order.status === "held" && shopAnswerByWhen(order.accept_by) && ( |       {false && (
  it("SHO-244: says by when the shop must answer", async () => {
    orders.fetchMyOrders.mockResolvedValue([order({ id: "o1" })]);
    renderAt("/shops/orders", "/shops/orders", <ShopOrdersPage />);
    expect((await screen.findByTestId("shop-order-answer-by")).textContent).toMatch(/^The shop has until \S+ \d{1,2}:\d{2}\s?[AP]M to answer\.$/);
  });
});

describe("Shops deep audit 12-03 lane 06: where a held order goes (SHO-246)", () => {
  // @mutate src/components/shops/ShopOrderCard.tsx |       {side === "shop" && order.status === "held" && (delivered \|\| atBuyer) && <HeldOrderWhereLine orderId={order.id} />} |
  it("the shop sees the town and miles of a held delivery, and the work town of a held at-home service; never the street", async () => {
    api.fetchMyShopId.mockResolvedValue("s1");
    orders.fetchCancelPolicy.mockResolvedValue("until_accept");
    heldWhere.fetchHeldOrderWhere.mockImplementation(async (id: string) =>
      id === "d1" ? { kind: "delivery", city: "Lafayette", miles: 7 } : id === "sv1" ? { kind: "service", city: "Scott", miles: null } : null);
    const svc = { id: "l9", item_id: "h", title: "Couch cleaning", kind: "service", unit_cents: 12000, quantity: 1, line_cents: 12000, at_buyer: true };
    orders.fetchShopOrders.mockResolvedValue([
      order({ id: "d1", fulfillment: "shop_delivers", delivery_cents: 500 } as Partial<ShopOrder>),
      order({ id: "sv1", shop_order_lines: [svc] }),
      order({ id: "p1" }),
    ]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    await waitFor(() => expect(screen.getAllByTestId("shop-order-held-where")).toHaveLength(2));
    const lines = screen.getAllByTestId("shop-order-held-where").map((e) => e.textContent);
    expect(lines).toContain("Delivers to Lafayette, about 7 mi away. You see the street after you accept.");
    expect(lines).toContain("The work is in Scott. You see the street after you accept.");
    // A pickup never asks.
    expect(heldWhere.fetchHeldOrderWhere.mock.calls.map((c) => c[0]).sort()).toEqual(["d1", "sv1"]);
  });
});
