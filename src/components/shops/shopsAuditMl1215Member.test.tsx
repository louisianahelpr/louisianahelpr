/**
 * Shops deep audit 12-03, Medium/Low lane ml-sho-04 (owner 12-15): the member shop page (/shops/:id).
 *
 * SHO-157: only "no such shop" (PT404 shop_not_found, or a malformed id, 22P02) shows the dead-link card; a timeout or
 *          a 5xx shows "We couldn't load this shop." with Try again, which reads again.
 * SHO-165: each review row leads with the buyer's "First L." (reviewer_name), "A neighbor" when it is absent.
 * SHO-166: a home maker's hours card is "Order and pickup days" with "Orders are ready on these days."; a storefront's
 *          is "Store hours". The hero says where pickup is and when the address comes (no storefront).
 * SHO-168: from lg up the page has two columns; the facts (hours, policies, questions) sit in the side column.
 * SHO-174: a paused shop's hero pill says Paused, never "Open now".
 * SHO-162: review months follow the reader's language (es: "nov 2026").
 * SHO-163: no shop page image loads the original object (/object/public/): each asks the render endpoint for its size.
 *
 * @mutate src/components/shops/ShopView.tsx |   if (shop.isError && !isShopNotFound(shop.error)) { |   if (false) {
 * @mutate src/lib/shops/errors.ts |   if (e?.code === "PT404" \|\| e?.code === "22P02") return true; |   if (e?.code === "22P02") return true;
 * @mutate src/components/shops/ShopReviews.tsx | {formatName(r.reviewer_name, t("shb.rev.neighbor"))} | {null}
 * @mutate src/components/shops/ShopReviews.tsx | {monthYear(r.created_at, lang)} | {monthYear(r.created_at, "en")}
 * @mutate src/components/shops/ShopProfile.tsx |   const title = storefront === undefined ? t("shb.profile.hours") : storefront ? t("shb.profile.storeHours") : t("shb.profile.orderDays"); |   const title = t("shb.profile.hours");
 * @mutate src/components/shops/ShopProfile.tsx |         {props.pickupLine && !props.storefront && props.areaLabel ? ( |         {false ? (
 * @mutate src/components/shops/ShopProfile.tsx |   if (paused) { |   if (false) {
 * @mutate src/components/shops/ShopProfile.tsx |   return (p.kind === "cover" ? widePhotoUrl(original, width) : squarePhotoUrl(original, width)) ?? original; |   return original;
 * @mutate src/components/shops/ShopProfile.tsx |   return squarePhotoUrl(original, width) ?? original; |   return original;
 * @mutate src/components/shops/ShopView.tsx | <div className="min-w-0 space-y-4 lg:sticky lg:top-4" data-testid="shop-page-side"> | <div className="min-w-0 space-y-4" data-testid="shop-page-side">
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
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
vi.mock("./ShopFaqs", () => ({ default: () => <section data-testid="faqs-stub" /> }));
vi.mock("./ShopPolicies", () => ({ default: () => <section data-testid="policies-stub" /> }));
vi.mock("./ShopCustomRequestSheet", () => ({ default: () => null }));
vi.mock("./ShopOrderSheet", () => ({ default: () => null }));

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), reviews: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchShop: api.fetchShop,
  fetchMyShopId: async () => null,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://x.supabase.co/storage/v1/object/public/shop-photos/${p}`,
}));
vi.mock("@/lib/shops/items", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/items")>()),
  fetchShopItems: async () => [],
  itemPhotoUrl: (p: string) => `https://x.supabase.co/storage/v1/object/public/shop-item-photos/${p}`,
}));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchCustomOrders: async () => "off",
}));
vi.mock("@/lib/shops/reviews", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/reviews")>()),
  fetchShopReviews: api.reviews,
}));

import ShopPage from "@/pages/shops/ShopPage";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import "@/components/shops/ShopView";

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u2", name: "Bayou Cakes", about: "Cakes.", category: "bakery", category_label: "Bakery", parishes_served: [],
  area_label: "Mid City", storefront: false, pin_lat: 30.45, pin_lng: -91.15, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: false, sos_number: null, hidden: null, hidden_reason: null,
  // Open every day, all day: "Open now" unless the shop is paused.
  hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "00:00", closes: "23:59" })),
  photos: [
    { id: "c", kind: "cover", storage_path: "s1/cover.jpg" },
    { id: "l", kind: "logo", storage_path: "s1/logo.jpg" },
    { id: "g", kind: "gallery", storage_path: "s1/g1.jpg" },
  ],
  created_at: "2026-10-28", ...over,
} as ShopPageData);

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
  api.reviews.mockReset();
  api.reviews.mockResolvedValue({ rating: null, review_count: 2, reviews: [
    { id: "r1", stars: 5, comment: "Great cake.", created_at: "2026-11-02T12:00:00Z", reviewer_name: "Rita T." },
    { id: "r2", stars: 4, comment: "Good.", created_at: "2026-11-03T12:00:00Z" },
  ] });
});

describe("SHO-157: a failed read is not a dead link", () => {
  it("a network failure shows Try again (title Shop), and Try again reads again", async () => {
    api.fetchShop.mockRejectedValueOnce(Object.assign(new Error("Failed to fetch"), { code: "" }));
    api.fetchShop.mockResolvedValueOnce(page());
    renderAt("/shops/s1");
    expect(await screen.findByText("We couldn't load this shop.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Shop");
    expect(screen.queryByText("This shop link isn't working.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("shop-hero-name")).toBeTruthy();
    expect(api.fetchShop).toHaveBeenCalledTimes(2);
  });

  it.each([["shop_not_found", "PT404"], ["Not found", "PT404"], ["invalid input syntax for type uuid", "22P02"]])("%s (%s) is the dead-link card", async (message, code) => {
    api.fetchShop.mockRejectedValue(Object.assign(new Error(message), { code }));
    renderAt("/shops/s1");
    expect(await screen.findByRole("heading", { level: 1, name: "Shop not found" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("member shop page (SHO-163, SHO-165, SHO-166, SHO-168, SHO-174)", () => {
  it("SHO-165: a review row names its buyer, or A neighbor", async () => {
    api.fetchShop.mockResolvedValue(page());
    renderAt("/shops/s1");
    await vi.waitFor(() => expect(document.querySelectorAll("[data-shop-review-row]").length).toBe(2));
    const names = [...document.querySelectorAll("[data-shop-reviewer]")].map((n) => n.textContent);
    expect(names).toEqual(["Rita T.", "A neighbor"]);
  });

  it("SHO-162: in Spanish the review month is Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      api.fetchShop.mockResolvedValue(page());
      renderAt("/shops/s1");
      await vi.waitFor(() => expect(document.querySelectorAll("[data-shop-review-row]").length).toBe(2));
      const row = document.querySelector("[data-shop-review-row]") as HTMLElement;
      expect(row.textContent).toMatch(/nov 2026/);
      expect(row.textContent).not.toMatch(/Nov 2026/);
    } finally {
      __resetLangForTests();
    }
  });

  it("SHO-166: a home maker's days card and the hero's pickup line; a storefront's Store hours", async () => {
    api.fetchShop.mockResolvedValue(page());
    const { unmount } = renderAt("/shops/s1");
    expect(await screen.findByRole("heading", { name: "Order and pickup days" })).toBeTruthy();
    expect(screen.getByTestId("shop-hours-ready-line").textContent).toBe("Orders are ready on these days.");
    expect(screen.getByTestId("shop-hero-pickup").textContent).toBe("Pickup in Mid City. You get the exact address after the shop accepts your order.");
    unmount();
    api.fetchShop.mockResolvedValue(page({ storefront: true }));
    renderAt("/shops/s1");
    expect(await screen.findByRole("heading", { name: "Store hours" })).toBeTruthy();
    expect(screen.queryByTestId("shop-hero-pickup")).toBeNull();
  });

  it("SHO-168: hours, policies and questions sit in the lg side column (sticky), the story on the left", async () => {
    api.fetchShop.mockResolvedValue(page());
    renderAt("/shops/s1");
    const side = await screen.findByTestId("shop-page-side");
    expect(side.className).toContain("lg:sticky");
    expect(within(side).getByRole("heading", { name: "Order and pickup days" })).toBeTruthy();
    expect(within(side).getByTestId("policies-stub")).toBeTruthy();
    expect(within(side).getByTestId("faqs-stub")).toBeTruthy();
    expect(screen.getByTestId("shop-page-columns").className).toContain("lg:grid-cols-[minmax(0,1fr)_340px]");
  });

  it("SHO-174: open now unless paused; paused reads Paused", async () => {
    api.fetchShop.mockResolvedValue(page());
    const { unmount } = renderAt("/shops/s1");
    expect((await screen.findByTestId("shop-open-status")).textContent).toMatch(/^Open now/);
    unmount();
    api.fetchShop.mockResolvedValue(page({ paused: true }));
    renderAt("/shops/s1");
    expect((await screen.findByTestId("shop-open-status")).textContent).toBe("Paused");
  });

  it("SHO-163: no image on the page loads the original object; each asks the render endpoint", async () => {
    api.fetchShop.mockResolvedValue(page());
    renderAt("/shops/s1");
    await screen.findByTestId("shop-hero-name");
    const srcs = [...document.querySelectorAll("img")].map((i) => i.getAttribute("src") ?? "");
    expect(srcs.length).toBeGreaterThanOrEqual(3);
    for (const src of srcs) expect(src, src).not.toContain("/object/public/");
    expect(srcs.some((s) => s.includes("/render/image/public/shop-photos/s1/cover.jpg?width=1200&quality=60"))).toBe(true);
    expect(srcs.some((s) => s.includes("s1/logo.jpg?width=160&height=160"))).toBe(true);
    const cover = [...document.querySelectorAll("img")].find((i) => i.getAttribute("src")?.includes("cover.jpg"));
    expect(cover?.getAttribute("fetchpriority")).toBe("high");
  });

  it("SHO-163: an item photo asks the render endpoint for the card size (340) and the sheet size (640)", async () => {
    const { shopItemSrc } = await import("./ShopProfile");
    const photo = { id: "p1", position: 0, storage_path: "s1/i1/a.jpg" } as Parameters<typeof shopItemSrc>[0];
    expect(shopItemSrc(photo)).toContain("/render/image/public/shop-item-photos/s1/i1/a.jpg?width=340&height=340");
    expect(shopItemSrc(photo, 640)).toContain("?width=640&height=640");
  });
});
