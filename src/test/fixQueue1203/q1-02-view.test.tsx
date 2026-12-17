/**
 * Fix queue 12-03, packet Q1-02: the shop page and the custom-order settings (SHO-153, SHO-322). The server side is
 * proved in src/test/pglite/shopsCustomOnlyAndSetup.pglite.mjs (NEW_MIGRATION=skip -> 10 FAIL).
 *
 * @mutate src/components/shops/ShopView.tsx | {(s.offers_selling \|\| takesCustom \|\| (s.review_count ?? 0) > 0) && <ShopReviewsCard shopId={s.id} />} | {(s.offers_selling \|\| (s.review_count ?? 0) > 0) && <ShopReviewsCard shopId={s.id} />}
 * @mutate src/components/shops/ShopView.tsx |         {(s.offers_selling \|\| takesCustom) && <ShopPolicies shopId={s.id} />} |         {s.offers_selling && <ShopPolicies shopId={s.id} />}
 * @mutate src/components/shops/ShopView.tsx | customOrders.data !== "off" && s.takes_custom !== false; | customOrders.data !== "off";
 * @mutate src/components/shops/ShopCustomOrdersPicker.tsx |   const needsSetup = current === "full_hold" && page.data?.takes_custom === false; |   const needsSetup = false;
 * @mutate supabase/migrations/20261203154755_shops_custom_only_and_setup.sql |   IF NOT public.shop_takes_custom(s.id) OR public.shop_owner_sell_block_reason(s.owner_id) IS NOT NULL THEN | IF s.custom_orders = 'off' OR NOT s.offers_selling OR public.shop_owner_sell_block_reason(s.owner_id) IS NOT NULL THEN
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { join } from "node:path";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "buyer" }, isReady: true }) }));
const account = { user: { id: "buyer" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));
vi.mock("@/components/shops/ShopItemsList", () => ({ default: () => <p>Items list</p> }));
vi.mock("@/components/shops/ShopFaqs", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPolicies", () => ({ default: () => <p>Shop policies card</p> }));
vi.mock("@/components/shops/ShopReviews", () => ({ ShopReviewsCard: () => <p>Reviews card</p> }));
vi.mock("@/components/shops/ShopCustomRequestSheet", () => ({ default: () => <p>Custom request card</p> }));
vi.mock("@/components/shops/ShopTalk", () => ({ ShopMessageButton: () => null, ShopTalkFromLink: () => null, ShopTalksCard: () => null }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportShop: () => null, ShopReportItem: () => null }));
vi.mock("@/components/shops/ShopDigitalBuy", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopOrderSheet", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopReviewOrderBar", () => ({ default: () => null }));

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), fetchShopItems: vi.fn(), fetchCustomOrders: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchShop: api.fetchShop,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: api.fetchShopItems }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), fetchCustomOrders: api.fetchCustomOrders }));

import ShopPage from "@/pages/shops/ShopPage";
import "@/components/shops/ShopView"; // ShopPage loads it on demand (SHO-156): warm, so the first case is not timing its import
import CustomOrdersPicker from "@/components/shops/ShopCustomOrdersPicker";

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "maker", name: "Cedar Benches", about: "Benches made to order.", category: "bakery", parishes_served: [],
  area_label: "Mid City", storefront: false, pin_lat: 30.45, pin_lng: -91.15, offers_selling: false, offers_quotes: true,
  takes_custom: true, paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0,
  following: false, mine: false, sos_number: null, hidden: null, hidden_reason: null, hours: [{ weekday: 2, opens: "09:00", closes: "17:00" }],
  photos: [], created_at: "2026-10-28", ...over,
});

function renderUi(ui: ReactNode, path = "/shops/s1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shops/:id" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.fetchShop.mockReset();
  api.fetchShopItems.mockReset().mockResolvedValue([]);
  api.fetchCustomOrders.mockReset().mockResolvedValue("full_hold");
});

describe("SHO-153: a shop that only takes custom orders", () => {
  it("SHO-153: shows the request card, its reviews and its cancel rule, and the server takes the request", async () => {
    api.fetchShop.mockResolvedValue(page());
    renderUi(<ShopPage />);
    expect(await screen.findByText("Custom request card")).toBeTruthy();
    expect(screen.getByText("Reviews card")).toBeTruthy();
    expect(screen.getByText("Shop policies card")).toBeTruthy();
    expect(screen.queryByText("Items list")).toBeNull();
    // The live request and order checks no longer require offers_selling.
    const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
    const live = (n: string) => blankSqlComments(defs.get(n)?.stmt ?? "").replace(/\s+/g, " ");
    expect(live("shops_send_custom_request")).not.toContain("offers_selling");
    expect(live("shops_order_custom_quote")).not.toContain("offers_selling");
    expect(live("shops_order_custom_quote")).toContain("RAISE EXCEPTION 'shop_not_selling'");
  });
});

describe("SHO-322: custom orders only where a price can be paid", () => {
  it("SHO-322: a shop with no pickup address or open day offers no request, and its owner is told what to add", async () => {
    api.fetchShop.mockResolvedValue(page({ takes_custom: false }));
    renderUi(<ShopPage />);
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    await screen.findByText("Benches made to order.");
    expect(screen.queryByText("Custom request card")).toBeNull();
    expect(screen.queryByRole("button", { name: /Ask for a custom order/i })).toBeNull();

    renderUi(<CustomOrdersPicker shopId="s1" />);
    const note = await screen.findByTestId("custom-orders-need-setup");
    expect(note.textContent).toContain("Add your pickup address and the days you fill orders.");
    expect(screen.getByRole("link", { name: "Go to Edit shop" }).getAttribute("href")).toBe("/shops/mine");
    // The server: a request needs shop_takes_custom; a price says what to add.
    const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
    const live = (n: string) => blankSqlComments(defs.get(n)?.stmt ?? "").replace(/\s+/g, " ");
    expect(live("shops_send_custom_request")).toContain("IF NOT public.shop_takes_custom(s.id)");
    expect(live("shops_quote_custom_request")).toContain("RAISE EXCEPTION 'custom_orders_need_setup'");
    expect(live("shops_get_shop")).toContain("'takes_custom', public.shop_takes_custom(v_s.id)");
  });

  it("SHO-322: a set-up shop with custom orders on shows no setup line", async () => {
    api.fetchShop.mockResolvedValue(page({ takes_custom: true }));
    renderUi(<CustomOrdersPicker shopId="s1" />);
    await screen.findByText("Custom orders, paid in full");
    expect(screen.queryByTestId("custom-orders-need-setup")).toBeNull();
  });
});
