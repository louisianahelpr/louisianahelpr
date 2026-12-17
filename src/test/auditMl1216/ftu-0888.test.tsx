/**
 * FTU-0888: on a shared /shops/:id link, a signed-in member without Shops can open an item (photos, price,
 * description) just like a signed-out guest can. Signing in never shows less. The sheet's footer says ordering opens
 * soon (no "Sign up to order" for a member).
 *
 * @mutate src/components/shops/PublicShopView.tsx | onOpen={setOpenId} /> | onOpen={signedIn ? undefined : setOpenId} />
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const who = vi.hoisted(() => ({ user: { id: "member" } as null | { id: string } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: who.user, isReady: true }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/shops/ShopFaqs", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPolicies", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportShop: () => null, ShopReportItem: () => null }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
const ID = "9b0b9b0c-0000-4000-8000-000000000001";
vi.mock("@/lib/shops/publicShop", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/publicShop")>()),
  fetchPublicShop: async () => ({
    id: ID, name: "Bayou Bakes", about: "Kolaches.", category: "bakery", category_label: "Bakery", group_label: null,
    parishes_served: [], area_label: "Broussard", storefront: false, offers_selling: true, offers_quotes: false, badges: {},
    hours: [], photos: [], links: null,
    items: [{ id: "it-1", title: "Sausage kolache", description: "Fresh every morning.", price_cents: 300, subtype: "baked_goods",
      kind: "physical", home_kitchen: false, stock_count: null, lead_time_days: 1, photos: [] }],
  }),
}));

import PublicShopView from "@/components/shops/PublicShopView";

afterEach(() => { cleanup(); who.user = { id: "member" }; });

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/shops/${ID}`]}><Routes><Route path="/shops/:id" element={<PublicShopView />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("FTU-0888: a signed-in member can open an item on a shared shop page", () => {
  it("member: the item opens its read-only sheet, with the opens-soon note and no sign-up button", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Sausage kolache/ }));
    const sheet = await waitFor(() => { const el = document.querySelector("[data-public-item-sheet]"); expect(el).not.toBeNull(); return el!; });
    expect(sheet.textContent).toContain("Fresh every morning.");
    expect(sheet.querySelector("[data-public-item-soon]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Sign up to order/ })).toBeNull();
  });

  it("guest: the item opens too", async () => {
    who.user = null;
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Sausage kolache/ }));
    await waitFor(() => expect(document.querySelector("[data-public-item-sheet]")).not.toBeNull());
  });
});
