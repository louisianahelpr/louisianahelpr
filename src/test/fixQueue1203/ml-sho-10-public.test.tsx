/**
 * Deep audit Shops 12-03, SHO-411: a signed-out member who taps a shop chat notice (/shops/<id>?talk=<talk>) and signs
 * in lands back on the chat, not just the shop page: the sign-in and sign-up links keep the query.
 *
 * @mutate src/components/shops/PublicShopView.tsx |   const back = encodeURIComponent(`/shops/${shop.id}${search}`); |   const back = encodeURIComponent(`/shops/${shop.id}`);
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const ID = "00000000-0000-4000-8000-00000000a001";
const TALK = "00000000-0000-4000-8000-00000000b002";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({
  ...(await orig<typeof import("@/components/landing/useSectionsOpen")>()),
  useOpenToEveryoneAnswer: () => new Set(["shops"]),
}));
vi.mock("@/components/shops/ShopFaqs", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPolicies", () => ({ default: () => null }));
vi.mock("@/lib/shops/publicShop", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/publicShop")>()),
  fetchPublicShop: async () => ({
    id: ID, name: "TEST Mae's Bakery", about: "", category: "bakery", category_label: "Bakery and cakes", group_label: null,
    parishes_served: [], area_label: "Broussard", storefront: false, offers_selling: false, offers_quotes: false,
    badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false },
    rating: null, review_count: 0, hours: [], photos: [], items: [],
  }),
}));

import PublicShopView from "@/components/shops/PublicShopView";

describe("SHO-411: signing in from a shop chat link keeps the chat", () => {
  it("SHO-411 the sign-in and sign-up links carry ?talk= back", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/shops/${ID}?talk=${TALK}`]}>
          <Routes><Route path="/shops/:id" element={<PublicShopView />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const back = encodeURIComponent(`/shops/${ID}?talk=${TALK}`);
    expect((await screen.findByRole("link", { name: "Sign in" })).getAttribute("href")).toBe(`/login?redirect=${back}`);
    expect(screen.getByRole("link", { name: "Sign up to order or message" }).getAttribute("href")).toBe(`/signup?redirect=${back}`);
  });
});
