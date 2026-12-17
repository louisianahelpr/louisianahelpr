/**
 * SHO-435: a shop that switched off selling and custom orders still shows its reviews, so turning those off
 * is never a free way to bury bad reviews.
 *
 * @mutate src/components/shops/ShopView.tsx | (s.offers_selling \|\| takesCustom \|\| (s.review_count ?? 0) > 0) && <ShopReviewsCard | (s.offers_selling \|\| takesCustom) && <ShopReviewsCard
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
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
vi.mock("./ShopItemsList", () => ({ default: () => null }));
vi.mock("./ShopFaqs", () => ({ default: () => null }));
vi.mock("./ShopPolicies", () => ({ default: () => null }));
vi.mock("./ShopCustomRequestSheet", () => ({ default: () => null }));
vi.mock("./ShopOrderSheet", () => ({ default: () => null }));
vi.mock("./ShopReviews", () => ({ ShopReviewsCard: () => <section id="shop-reviews" data-testid="shop-reviews" /> }));

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchShop: api.fetchShop,
  fetchMyShopId: async () => null,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
vi.mock("@/lib/shops/items", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/items")>()),
  fetchShopItems: api.fetchShopItems,
}));
const orders = vi.hoisted(() => ({ mode: "off" as string, reads: 0 }));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchCustomOrders: async () => {
    orders.reads += 1;
    return orders.mode;
  },
}));

import ShopPage from "@/pages/shops/ShopPage";
import "@/components/shops/ShopView"; // ShopPage loads it on demand (SHO-156): warm, so the first case is not timing its import

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u2", name: "Bayou Cakes", about: "Cakes.", category: "bakery", parishes_served: [],
  area_label: "Mid City", storefront: false, pin_lat: 30.45, pin_lng: -91.15, offers_selling: true, offers_quotes: true,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: false, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-28", ...over,
});

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shops/:id" element={<ShopPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.fetchShop.mockReset();
  api.fetchShopItems.mockReset();
  api.fetchShopItems.mockResolvedValue([]);
  orders.mode = "off";
  orders.reads = 0;
});

describe("SHO-435: reviews stay on the page when the shop stops selling", () => {
  it("selling and custom orders off, 2 reviews: the reviews card still shows", async () => {
    api.fetchShop.mockResolvedValue(page({ offers_selling: false, review_count: 2 }));
    renderAt("/shops/s1");
    await screen.findByText("Bayou Cakes");
    await vi.waitFor(() => expect(orders.reads).toBeGreaterThan(0));
    expect(await screen.findByTestId("shop-reviews")).toBeTruthy();
  });

  it("selling and custom orders off, no reviews: nothing to show", async () => {
    api.fetchShop.mockResolvedValue(page({ offers_selling: false, review_count: 0 }));
    renderAt("/shops/s1");
    await screen.findByText("Bayou Cakes");
    await vi.waitFor(() => expect(orders.reads).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("shop-reviews")).toBeNull();
  });
});
