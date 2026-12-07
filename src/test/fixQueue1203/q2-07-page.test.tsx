/**
 * Fix queue 12-03, packet Q2-07, SHO-156: the shop page's reads start together. They used to run one after another:
 * the Shops switch, then the shop and the category list, then the items, options, preorders and order terms.
 *
 * @mutate src/components/shops/ShopPageLoading.tsx |       {member && <ShopPageReads view="member" />} |       {null}
 * @mutate src/components/shops/ShopPageLoading.tsx |     askAhead({ qc, id, key: "items", queryFn: () => fetchShopItems(id) }); |
 * @mutate src/components/shops/ShopView.tsx |   if (shop.isPending \|\| (needsCategories && categories.isPending)) return <ShopSkeleton />; |   if (shop.isPending \|\| !categories.data) return <ShopSkeleton />;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import { newestFunction } from "@/test/helpers/parityReaders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const feature = vi.hoisted(() => ({ status: { on: false, settled: false, lastAnswer: null as boolean | null } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => feature.status }));
const auth = vi.hoisted(() => ({ value: { user: { id: "u1" } as { id: string } | null, isReady: true } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => auth.value }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main> }));
vi.mock("@/components/shops/ShopItemsList", () => ({ default: () => <p>Items list</p> }));
vi.mock("@/components/shops/ShopFaqs", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPolicies", () => ({ default: () => null }));
vi.mock("@/components/shops/PublicShopView", () => ({ default: () => <p>Public view</p> }));

const reads = vi.hoisted(() => ({
  fetchShop: vi.fn(), fetchShopCategories: vi.fn(), fetchShopItems: vi.fn(), fetchItemOptions: vi.fn(),
  fetchItemPreorders: vi.fn(), fetchOrderTerms: vi.fn(), fetchCustomOrders: vi.fn(), fetchPublicShop: vi.fn(),
}));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchShop: reads.fetchShop, fetchShopCategories: reads.fetchShopCategories }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: reads.fetchShopItems }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: reads.fetchItemOptions }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: reads.fetchItemPreorders }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchOrderTerms: reads.fetchOrderTerms, fetchCustomOrders: reads.fetchCustomOrders }));
vi.mock("@/lib/shops/publicShop", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/publicShop")>()), fetchPublicShop: reads.fetchPublicShop }));

import ShopPage from "@/pages/shops/ShopPage";
import "@/components/shops/ShopView"; // ShopPage loads it on demand (SHO-156): warm, so the first case is not timing its import

const ID = "9b0b9b0c-0000-4000-8000-000000000001";
const SHOP = {
  id: ID, owner_id: "u2", name: "Bayou Bakes", about: "Kolaches.", category: "bakery", category_label: "Bakery", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: null, pin_lng: null, offers_selling: true, offers_quotes: false,
  paused: false, badges: {}, rating: null, review_count: 0, follower_count: 0, following: false,
  mine: false, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-15",
} as unknown as ShopPageData;
const MEMBER_READS = ["fetchShop", "fetchShopItems", "fetchItemOptions", "fetchItemPreorders", "fetchOrderTerms", "fetchCustomOrders"] as const;

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const ui = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/shops/${ID}`]}><Routes><Route path="/shops/:id" element={<ShopPage />} /></Routes></MemoryRouter>
    </QueryClientProvider>
  );
  const r = render(ui());
  return { again: () => r.rerender(ui()) };
}

beforeEach(() => {
  for (const f of Object.values(reads)) f.mockReset().mockResolvedValue(new Map());
  reads.fetchShop.mockResolvedValue(SHOP);
  reads.fetchShopItems.mockResolvedValue([]);
  reads.fetchCustomOrders.mockResolvedValue("off");
  reads.fetchOrderTerms.mockResolvedValue({ cancel_policy: "until_accept", paused: false, open_weekdays: [1, 2, 3, 4, 5, 6],
    daily_order_cap: null, today: "2026-12-06", last_day: "2027-03-06", full_days: [] });
  reads.fetchShopCategories.mockReturnValue(new Promise(() => {}));
  feature.status = { on: false, settled: false, lastAnswer: null };
  auth.value = { user: { id: "u1" }, isReady: true };
});

describe("SHO-156 the shop page's reads start together", () => {
  it("SHO-156 a member's reads all start while the switch answer is on its way, and none runs twice", async () => {
    const page = show();
    await waitFor(() => MEMBER_READS.forEach((f) => expect(reads[f], f).toHaveBeenCalledTimes(1)));
    feature.status = { on: true, settled: true, lastAnswer: true };
    page.again();
    expect(await screen.findByTestId("shop-hero-name", undefined, { timeout: 10_000 })).toBeTruthy();
    MEMBER_READS.forEach((f) => expect(reads[f], f).toHaveBeenCalledTimes(1));
  });

  it("SHO-156 the shop paints from its own read, without the category list", async () => {
    feature.status = { on: true, settled: true, lastAnswer: true };
    show(); // the category list never answers
    expect(await screen.findByTestId("shop-hero-name", undefined, { timeout: 10_000 })).toBeTruthy();
    expect(reads.fetchShopCategories).not.toHaveBeenCalled();
    expect(newestFunction("shops_get_shop").body).toContain("'category_label', (SELECT c.label FROM public.shop_categories c WHERE c.slug = v_s.category)");
  });

  it("SHO-156 signed out, only the public read starts", async () => {
    auth.value = { user: null, isReady: true };
    feature.status = { on: false, settled: true, lastAnswer: null };
    show();
    await waitFor(() => expect(reads.fetchPublicShop).toHaveBeenCalledWith(ID));
    expect(await screen.findByText("Public view")).toBeTruthy();
    MEMBER_READS.forEach((f) => expect(reads[f], f).not.toHaveBeenCalled());
  });
});
