/**
 * Shops deep audit 12-03, the shop page (/shops/:id) as a visitor or its owner:
 * SHO-177 the owner's paused words describe today's shared link and what still needs them; Pause asks first.
 * SHO-181 the browser tab names the shop; the shop's name is a heading.
 * SHO-184 no "0 followers"; Follow says what it does; "Ask for a custom order" is a button beside Message.
 * SHO-188 the paused (visitor) and hidden (owner) notices give a next step.
 * SHO-189 gallery photos are named.
 *
 * @mutate src/components/shops/ShopPauseRow.tsx | disabled={pause.isPending} onClick={() => setAsking(true)}> | disabled={pause.isPending} onClick={() => pause.mutate(true)}>
 * @mutate src/components/shops/ShopView.tsx |     if (shopName) document.title = `${shopName} — Helpr`; |     void shopName;
 * @mutate src/components/shops/ShopView.tsx | const followersLine = s.follower_count > 0 ? (s.follower_count === 1 | const followersLine = true ? (s.follower_count === 1
 * @mutate src/components/shops/ShopView.tsx |       if (next && shop.data) { | if (false) {
 * @mutate src/components/shops/ShopView.tsx |             <p>{s.mine ? t("shv.pausedBody") : t("shv.pausedVisitorBody")}</p> |             {s.mine && <p>{t("shv.pausedBody")}</p>}
 * SHO-180: Follow flips at once and goes back if the server refuses.
 * @mutate src/components/shops/ShopView.tsx |           ...before, following: next, | ...before,
 * @mutate src/components/shops/ShopProfile.tsx | alt={t("shb.profile.galleryAlt", { n: i + 1, name })} | alt=""
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import { toast } from "sonner";
vi.mock("@/components/AppPage", () => ({
  default: ({ title, titleActions, children }: { title: string; titleActions?: ReactNode; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {titleActions}
      {children}
    </main>
  ),
}));
vi.mock("./ShopItemsList", () => ({ default: () => null }));
vi.mock("./ShopFaqs", () => ({ default: () => null }));
vi.mock("./ShopPolicies", () => ({ default: () => null }));
vi.mock("./ShopCustomRequestSheet", () => ({ default: () => null }));
vi.mock("./ShopOrderSheet", () => ({ default: () => null }));
vi.mock("./ShopReviews", () => ({ ShopReviewsCard: () => null }));

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), fetchShopItems: vi.fn(), setShopFollow: vi.fn(), setShopPaused: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchShop: api.fetchShop,
  setShopFollow: api.setShopFollow,
  setShopPaused: api.setShopPaused,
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
  api.setShopFollow.mockReset();
  api.setShopPaused.mockReset();
  vi.mocked(toast).mockClear();
  api.fetchShop.mockReset();
  api.fetchShopItems.mockReset();
  api.fetchShopItems.mockResolvedValue([]);
  orders.mode = "off";
  orders.reads = 0;
});


describe("SHO-177 / 181 / 184 / 188 / 189: the shop page", () => {
  it("SHO-181: the tab names the shop and the name is a heading", async () => {
    api.fetchShop.mockResolvedValue(page());
    renderAt("/shops/s1");
    expect(await screen.findByRole("heading", { level: 2, name: "Bayou Cakes" })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe("Bayou Cakes — Helpr"));
  });

  it("SHO-184: a new shop shows no '0 followers'; one follower still shows", async () => {
    api.fetchShop.mockResolvedValue(page({ follower_count: 0 }));
    const r = renderAt("/shops/s1");
    await screen.findByText("Bayou Cakes");
    await new Promise((res) => setTimeout(res, 20));
    expect(document.body.textContent).not.toMatch(/0 followers/);
    r.unmount();
    api.fetchShop.mockResolvedValue(page({ follower_count: 1 }));
    renderAt("/shops/s1");
    // V-453: the line names custom orders only, never a bare "Sells items.".
    expect((await screen.findByTestId("shop-offers")).textContent).toBe("1 follower");
  });

  it("SHO-184: following says what it brings", async () => {
    api.fetchShop.mockResolvedValue(page());
    api.setShopFollow.mockResolvedValue(undefined);
    renderAt("/shops/s1");
    fireEvent.click(await screen.findByRole("button", { name: "Follow" }));
    // SHO-497 (train): the one follow toast, with its Settings action.
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Following. We'll tell you when Bayou Cakes adds something new, at most once a day.", expect.objectContaining({ action: expect.objectContaining({ label: "Settings" }) })));
  });

  it("SHO-184: 'Ask for a custom order' is a hero button when the shop takes them", async () => {
    orders.mode = "full_hold";
    api.fetchShop.mockResolvedValue(page());
    renderAt("/shops/s1");
    const b = await screen.findByRole("button", { name: "Ask for a custom order" });
    expect(b.className).toContain("rounded-full");
  });

  it("SHO-188: a visitor of a paused shop is told what still works", async () => {
    api.fetchShop.mockResolvedValue(page({ paused: true }));
    renderAt("/shops/s1");
    expect(await screen.findByText("It isn't taking new orders right now. You can still message the shop or follow it.")).toBeTruthy();
  });

  it("SHO-188: the owner of a hidden shop gets a way to ask about it", async () => {
    api.fetchShop.mockResolvedValue(page({ mine: true, owner_id: "u1", hidden: true as never, hidden_reason: "Photos broke the rules." }));
    renderAt("/shops/s1");
    const link = await screen.findByRole("link", { name: "Questions? Contact support" });
    expect(link.getAttribute("href")).toBe("/support");
  });

  it("SHO-177: the paused owner reads today's link words; Pause asks first, opening again does not", async () => {
    api.fetchShop.mockResolvedValue(page({ mine: true, owner_id: "u1" }));
    api.setShopPaused.mockResolvedValue(true);
    renderAt("/shops/s1");
    // SHO-085 (fix/audit-ml-1216-sho-01): the pause switch is the shop page's ShopPauseRow, which asks first.
    fireEvent.click(await screen.findByRole("button", { name: "Pause my shop" }));
    expect(api.setShopPaused).not.toHaveBeenCalled();
    expect(await screen.findByText(/Orders you already accepted still need to be made and handed over/)).toBeTruthy();
    const pauseButtons = screen.getAllByRole("button", { name: "Pause my shop" });
    fireEvent.click(pauseButtons[pauseButtons.length - 1]);
    await waitFor(() => expect(api.setShopPaused).toHaveBeenCalledWith(true));
  });

  it("SHO-177: opening a paused shop again needs no confirm", async () => {
    api.fetchShop.mockResolvedValue(page({ mine: true, owner_id: "u1", paused: true }));
    api.setShopPaused.mockResolvedValue(false);
    renderAt("/shops/s1");
    expect(await screen.findByText(/your shared link says it's paused/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open my shop again" }));
    await waitFor(() => expect(api.setShopPaused).toHaveBeenCalledWith(false));
  });

  it("SHO-189: gallery photos are named", async () => {
    api.fetchShop.mockResolvedValue(page({ photos: [{ id: "g1", kind: "gallery", storage_path: "s1/g1.jpg" }, { id: "g2", kind: "gallery", storage_path: "s1/g2.jpg" }] as ShopPageData["photos"] }));
    renderAt("/shops/s1");
    expect(await screen.findByAltText("Photo 2 from Bayou Cakes")).toBeTruthy();
  });

  it("SHO-180: Follow flips before the server answers, and goes back if it refuses", async () => {
    api.fetchShop.mockResolvedValue(page());
    let refuse: (e: Error) => void = () => undefined;
    api.setShopFollow.mockReturnValue(new Promise((_res, rej) => { refuse = rej; }));
    renderAt("/shops/s1");
    fireEvent.click(await screen.findByRole("button", { name: "Follow" }));
    expect(await screen.findByRole("button", { name: "Following" })).toBeTruthy();
    refuse(new Error("boom"));
    expect(await screen.findByRole("button", { name: "Follow" })).toBeTruthy();
  });
});
