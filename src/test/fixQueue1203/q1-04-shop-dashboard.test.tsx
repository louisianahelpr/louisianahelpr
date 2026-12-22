/**
 * Fix queue 12-03, packet Q1-04, SHO-004 (the shop's side): with Shops switched off, a shop with an open (accepted)
 * order still opens its dashboard (/shops/dashboard and /shops?tab=shop) under "Shops is paused for now", and can
 * press Mark ready; with no open order it still says Coming soon, and Browse always does. The buyer's side (My orders,
 * /shops?tab=orders) and the open-order read itself are in q1-04.test.tsx.
 *
 * shops_my_shop_id refuses while the switch is off (require_feature), so the paused dashboard reads its own shops row
 * (fetchOwnShopIdWhilePaused) and never asks the RPC; products, settings and custom requests (all need Shops on) are
 * not drawn.
 *
 * @mutate src/pages/shops/ShopDashboardPage.tsx |     <ShopsGate title={t("shb.dash.pageTitle")} backTo="/shops" allowOpenOrders> |     <ShopsGate title={t("shb.dash.pageTitle")} backTo="/shops">
 * @mutate src/pages/shops/ShopsPage.tsx | const OPEN_ORDER_TABS = ["orders", "shop"]; | const OPEN_ORDER_TABS = ["orders"];
 * @mutate src/components/shops/ShopDashboardView.tsx |         <ShopsPausedNotice />\n        {/* SHO-038 | {/* SHO-038
 * @mutate src/components/shops/ShopDashboardView.tsx |     queryFn: paused ? () => fetchOwnShopIdWhilePaused(user!.id) : fetchMyShopId, |     queryFn: fetchMyShopId,
 * @mutate src/components/shops/ShopDashboardView.tsx |       {!paused && <div className="min-w-0 space-y-6"> |       {<div className="min-w-0 space-y-6">
 * @mutate src/components/shops/ShopDashboardView.tsx |                       {!paused && !strikeBlocked && (\n                        <Button | {true && (\n                        <Button
 * @mutate src/components/shops/ShopDashboardView.tsx |                     {paused && (\n                      <p | {false && (\n                      <p
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
// SHO-278: the Shops views follow new notices on the realtime bus; these screens test the cards, not the bus.
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
// Shops switched off for this member, and that answer has settled.
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/lib/featureSwitchQuery", async (orig) => ({ ...(await orig<Record<string, unknown>>()), featureSwitchSettled: () => true }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u2" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u2" }, profile: {}, isLoading: false }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (<main><h1>{title}</h1>{children}</main>),
}));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ title, children, tabs }: { title: string; children: ReactNode; tabs?: ReactNode }) => (<main><h1>{title}</h1>{tabs}{children}</main>),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));

const api = vi.hoisted(() => ({ fetchMyShopId: vi.fn(), fetchOwnShopIdWhilePaused: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  browseShops: async () => [],
  fetchShopCategories: async () => [],
}));
const orders = vi.hoisted(() => ({
  fetchHasOpenShopOrder: vi.fn(), fetchShopOrders: vi.fn(), fetchMyOrders: vi.fn(async () => []),
  fetchShopOrderBuyerNames: vi.fn(async () => ({}) as Record<string, string>),
  fetchCancelPolicy: vi.fn(async () => "until_accept"), fetchReadyTapCancel: vi.fn(async () => "never_shortens"),
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
const requests = vi.hoisted(() => ({ fetchMyCustomRequests: vi.fn(async () => []) }));
vi.mock("@/lib/shops/customRequests", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/customRequests")>()), ...requests }));
const handover = vi.hoisted(() => ({
  fetchHandoverMode: vi.fn(async () => "in_person"), fetchHandovers: vi.fn(async () => new Map()),
  fetchMyShopPayouts: vi.fn(async () => []), markReady: vi.fn(), confirmPickup: vi.fn(), reportNotReceived: vi.fn(),
}));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), fetchOrderServiceAddress: vi.fn() }));

import ShopDashboardPage from "@/test/helpers/ShopDashboardHarness";
import ShopsPage from "@/pages/shops/ShopsPage";

const accepted = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: "acc1", buyer_id: "u1", seller_id: "u2", shop_id: "s1", status: "accepted", close_reason: null, ready_date: "2026-10-23",
  cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", note: "", decline_reason: null, items_cents: 2000, premium_cents: 170,
  tax_cents: 0, total_cents: 2170, created_at: "2026-10-19T10:00:00Z", held_at: "2026-10-19T10:00:00Z", accept_by: null,
  accepted_at: "2026-10-19T11:00:00Z", captured_at: "2026-10-19T11:00:00Z", closed_at: null, handover_mode: "in_person", handed_over_at: null,
  shop_order_lines: [{ id: "l1", item_id: "i1", title: "Candle", kind: "made", unit_cents: 1000, quantity: 2, line_cents: 2000 }],
  shops: { name: "Bayou Bakes" }, ...over,
} as ShopOrder);

function renderAt(path: string, route: string, el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path={route} element={el} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchMyShopId.mockRejectedValue(Object.assign(new Error("feature_disabled"), { code: "42501" }));
  api.fetchOwnShopIdWhilePaused.mockResolvedValue("s1");
  orders.fetchShopOrders.mockResolvedValue([accepted()]);
});

describe("fix queue 12-03 Q1-04 SHO-004, the shop's side", () => {
  it("SHO-004 /shops/dashboard with Shops off and an accepted order: the dashboard under the paused notice, Mark ready offered", async () => {
    orders.fetchHasOpenShopOrder.mockResolvedValue(true);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("Shops is paused for now")).toBeTruthy();
    expect(await screen.findAllByTestId("shop-order-card")).toHaveLength(1);
    expect(await screen.findByRole("button", { name: /Mark ready/ })).toBeTruthy();
    expect(screen.queryByText("Coming soon")).toBeNull();
    expect(orders.fetchHasOpenShopOrder).toHaveBeenCalledWith("u2");
    // The shop id comes from its own row; the RPC that refuses while Shops is off is never asked.
    expect(api.fetchOwnShopIdWhilePaused).toHaveBeenCalledWith("u2");
    expect(api.fetchMyShopId).not.toHaveBeenCalled();
    // Products, settings and custom requests need Shops on: not drawn, not read.
    expect(screen.queryByTestId("shop-settings")).toBeNull();
    expect(screen.queryByTestId("shop-settings-jump")).toBeNull();
    expect(requests.fetchMyCustomRequests).not.toHaveBeenCalled();
  });

  it("SHO-004 review: with Shops off, a new order waiting on the shop offers Decline and one line instead of Accept (Accept needs Shops on)", async () => {
    orders.fetchHasOpenShopOrder.mockResolvedValue(true);
    orders.fetchShopOrders.mockResolvedValue([accepted({ id: "held1", status: "held", accepted_at: null, captured_at: null,
      accept_by: new Date(Date.now() + 6 * 3600_000).toISOString() })]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("Shops is paused for now")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Decline" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.getByTestId("shop-paused-held-order").textContent).toBe("New orders are off while Shops is paused. You can still decline it.");
  });

  it("SHO-004 /shops/dashboard with Shops off and no open order still says Coming soon", async () => {
    orders.fetchHasOpenShopOrder.mockResolvedValue(false);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    expect(await screen.findByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText("Shops is paused for now")).toBeNull();
    expect(orders.fetchShopOrders).not.toHaveBeenCalled();
  });

  it("SHO-004 /shops?tab=shop opens the dashboard for an open order; Browse stays Coming soon", async () => {
    orders.fetchHasOpenShopOrder.mockResolvedValue(true);
    const shop = renderAt("/shops?tab=shop", "/shops", <ShopsPage />);
    expect(await screen.findByText("Shops is paused for now")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Mark ready/ })).toBeTruthy();
    shop.unmount();
    renderAt("/shops", "/shops", <ShopsPage />);
    expect(await screen.findByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText("Shops is paused for now")).toBeNull();
  });
});
