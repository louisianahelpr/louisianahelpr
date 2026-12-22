/**
 * Fix queue 1203, packet Q2-05 review, SHO-258: the Shop dashboard reads its payouts ONCE for every Done card. Each
 * card used to send its own shop_payouts request (up to 100 at once on open, all refetched on every refresh).
 *
 * @mutate src/components/shops/ShopDashboardView.tsx | payout={payoutByOrder.get(o.id) ?? null} |
 * @mutate src/components/shops/useShopPayouts.ts |   const ids = orders.filter(shopPayoutLineShows).map((o) => o.id); |   const ids = orders.map((o) => o.id);
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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
  fetchMyShopPayouts: vi.fn(async (_ids: string[]): Promise<unknown[]> => []), markReady: vi.fn(), confirmPickup: vi.fn(), reportNotReceived: vi.fn(),
}));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), fetchOrderServiceAddress: vi.fn() }));

import ShopDashboardPage from "@/test/helpers/ShopDashboardHarness";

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
  orders.fetchHasOpenShopOrder.mockResolvedValue(true);
});

const paid = (id: string, cents: number) => ({ id: `p-${id}`, order_id: id, items_cents: cents, debt_cents: 0, setup_fee_cents: 0, amount_cents: cents,
  status: "succeeded", attempts: 1, created_at: "2026-12-01T00:00:00Z", executed_at: "2026-12-01T00:05:00Z" });

describe("fix queue 12-03 Q2-05 review SHO-258: one payouts read for the whole dashboard", () => {
  it("SHO-258 three Done orders: shop_payouts is read once, for the three cards, and each card shows its own line", async () => {
    const done = (id: string, over: Partial<ShopOrder> = {}) => accepted({ id, status: "handed_over", handed_over_at: "2026-12-01T00:00:00Z", ...over });
    orders.fetchShopOrders.mockResolvedValue([
      done("o1"), done("o2"), done("o3", { status: "cancelled", close_reason: "buyer_no_show", handed_over_at: null }),
      // A plain cancel (the shop is not paid) asks for no payout row.
      done("o4", { status: "cancelled", close_reason: "buyer_cancelled", handed_over_at: null }),
    ]);
    handover.fetchMyShopPayouts.mockImplementation(async () => [paid("o1", 1000), paid("o2", 2000), paid("o3", 3000)]);
    renderAt("/shops/dashboard", "/shops/dashboard", <ShopDashboardPage />);
    await waitFor(() => expect(screen.getAllByTestId("shop-payout-line")).toHaveLength(3));
    expect(screen.getAllByTestId("shop-payout-line").map((p) => p.textContent)).toEqual([
      // SHO-266: each sent line names its day (executed_at, Louisiana time) and when banks show it.
      "$10.00 sent to your payout account on Mon, Nov 30. Most banks show it in 2 to 5 business days.", "$20.00 sent to your payout account on Mon, Nov 30. Most banks show it in 2 to 5 business days.", "$30.00 sent to your payout account on Mon, Nov 30. Most banks show it in 2 to 5 business days.",
    ]);
    expect(handover.fetchMyShopPayouts).toHaveBeenCalledTimes(1);
    expect(handover.fetchMyShopPayouts).toHaveBeenCalledWith(["o1", "o2", "o3"]);
  });
});
