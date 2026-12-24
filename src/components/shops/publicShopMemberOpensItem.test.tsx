/**
 * FTU-1599: on a public shop page a signed-out guest could tap an item to read its photos and description, but a
 * signed-in member Shops isn't open to got static cards. Everyone can open the item sheet now; a member's footer says
 * ordering opens soon, with no sign-up button.
 *
 * @mutate src/components/shops/PublicShopItemSheet.tsx | {t("shb.pub.opensSoon")} | {t("shb.pub.signUp")}
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const ID = "00000000-0000-4000-8000-00000000a001";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "member-1" }, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
// FTU-0884 (Q3-26): the sign-up wording shows once Shops is open to everyone; this file checks that open page.
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({
  ...(await orig<typeof import("@/components/landing/useSectionsOpen")>()),
  useOpenToEveryoneAnswer: () => new Set(["shops"]),
}));
vi.mock("./ShopFaqs", () => ({ default: () => null }));
vi.mock("./ShopPolicies", () => ({ default: () => null }));
const fx = vi.hoisted(() => ({ selling: true }));
const itemOf = (id: string, title: string, price: number, has_options: boolean) => ({
  id, shop_id: "x", kind: "made", subtype: "candles", status: "live", title, description: `About ${title}`, price_cents: price,
  lead_time_days: 2, stock_count: null, home_kitchen: false, photos: [], has_options,
});
vi.mock("@/lib/shops/publicShop", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/publicShop")>()),
  fetchPublicShop: async () => ({
    id: ID, name: "TEST Mae's Bakery", about: "", category: "bakery", category_label: "Bakery and cakes", group_label: null,
    parishes_served: [], area_label: "Broussard", storefront: false, offers_selling: fx.selling, offers_quotes: false,
    badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false },
    rating: null, review_count: 0, hours: [], photos: [],
    items: fx.selling ? [itemOf("i1", "Soy candle", 1800, true), itemOf("i2", "Pecan pie", 2500, false)] : [],
  }),
}));

import PublicShopView from "./PublicShopView";

describe("FTU-1599: a signed-in member can open a shop item too", () => {
  it("opens the read-only sheet, which says ordering opens soon and offers no sign-up", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/s/${ID}`]}>
          <Routes><Route path="/s/:id" element={<PublicShopView />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Soy candle" }));
    expect(await screen.findByText("About Soy candle")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign up to order" })).toBeNull();
    // The hero and the sheet footer both say it.
    expect(screen.getAllByText("Ordering from shops opens to everyone soon.").length).toBeGreaterThan(1);
  });
});
