/**
 * Audit 2026-10-28 P5-5: on a phone (375) the owner's "Dashboard" and "Edit
 * shop" buttons took the shop page's title row and cut the shop's name to
 * "B…". On a phone they now sit in the shop card's actions and the title row
 * holds only the name; on the desktop website (title row inside the global top
 * bar, room to spare) they stay beside the title. A visitor's Follow is
 * unchanged on both.
 *
 * @mutate src/components/shops/ShopView.tsx |           titleInDesktopBar ? <div className="flex gap-2">{ownerButtons("sm", "")}</div> : undefined | <div className="flex gap-2">{ownerButtons("sm", "")}</div>
 * @mutate src/components/shops/ShopView.tsx |               {s.mine && !titleInDesktopBar && ownerButtons("default", " rounded-full")} | {null}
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
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
const bar = vi.hoisted(() => ({ desktop: false }));
vi.mock("@/components/header/PageTitleBar", async (orig) => ({
  ...(await orig<typeof import("@/components/header/PageTitleBar")>()),
  useHeaderInDesktopBar: () => bar.desktop,
}));
// AppPage's title row, as PageHeader draws it: the h1 and titleActions on one row.
vi.mock("@/components/AppPage", () => ({
  default: ({ title, titleActions, children }: { title: string; titleActions?: ReactNode; children: ReactNode }) => (
    <main>
      <div data-testid="title-row">
        <h1>{title}</h1>
        {titleActions}
      </div>
      {children}
    </main>
  ),
}));
vi.mock("./ShopItemsList", () => ({ default: () => null }));
vi.mock("./ShopOrderSheet", () => ({ default: () => null }));
vi.mock("./ShopFaqs", () => ({ default: () => null }));
vi.mock("./ShopPolicies", () => ({ default: () => null }));

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), setShopPaused: vi.fn(async (p: boolean) => p) }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchShop: api.fetchShop,
  setShopPaused: api.setShopPaused,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
vi.mock("@/lib/shops/items", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/items")>()),
  fetchShopItems: async () => [{ id: "i1", status: "live", title: "Mug" }],
}));

import ShopPage from "@/pages/shops/ShopPage";
import "@/components/shops/ShopView"; // ShopPage loads it on demand (SHO-156): warm, so the first case is not timing its import

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Bayou Pottery DD4-AUDIT-1028", about: "", category: "bakery", parishes_served: [],
  area_label: "Mid City", storefront: false, pin_lat: 30.45, pin_lng: -91.15, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-28", ...over,
});

function renderShop() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shops/s1"]}>
        <Routes>
          <Route path="/shops/:id" element={<ShopPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const OWNER = ["Dashboard", "Edit shop"];

beforeEach(() => api.fetchShop.mockReset());

describe("the shop page's title row on a phone holds the name, not the owner's buttons", () => {
  it("phone: Dashboard and Edit shop sit with Share and Print, never in the title row", async () => {
    bar.desktop = false;
    api.fetchShop.mockResolvedValue(page());
    renderShop();
    const share = await screen.findByRole("button", { name: "Share my shop" });
    const row = screen.getByTestId("title-row");
    expect(within(row).queryAllByRole("button")).toHaveLength(0);
    const actions = share.parentElement as HTMLElement;
    for (const name of OWNER) expect(within(actions).getByRole("button", { name })).toBeTruthy();
  });

  it("desktop website: they stay beside the title, once", async () => {
    bar.desktop = true;
    api.fetchShop.mockResolvedValue(page());
    renderShop();
    await screen.findByRole("button", { name: "Share my shop" });
    const row = screen.getByTestId("title-row");
    for (const name of OWNER) {
      expect(within(row).getByRole("button", { name })).toBeTruthy();
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    }
  });

  it("a visitor keeps Follow on the title row", async () => {
    bar.desktop = false;
    api.fetchShop.mockResolvedValue(page({ mine: false, owner_id: "u2" }));
    renderShop();
    await screen.findByRole("button", { name: "Share" });
    const row = screen.getByTestId("title-row");
    expect(within(row).getByRole("button", { name: "Follow" })).toBeTruthy();
    for (const name of OWNER) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  // S029 (Shops audit 11-12): a visitor's page named the shop twice (title row, wrapping to 4 lines beside Follow
  // at 375, and the card right under it). The title row says "Shop"; the card names it once.
  // @mutate src/components/shops/ShopView.tsx |       title={s.mine ? t("shv.myShop") : t("shv.title")} |       title={s.mine ? t("shv.myShop") : s.name}
  it("a visitor's page names the shop once, in the card (S029)", async () => {
    bar.desktop = false;
    api.fetchShop.mockResolvedValue(page({ mine: false, owner_id: "u2" }));
    renderShop();
    await screen.findByRole("button", { name: "Share" });
    expect(within(screen.getByTestId("title-row")).getByRole("heading").textContent).toBe("Shop");
    expect(screen.getAllByText("Bayou Pottery DD4-AUDIT-1028")).toHaveLength(1);
    expect(screen.getByTestId("shop-hero-name").textContent).toBe("Bayou Pottery DD4-AUDIT-1028");
  });
});

// SHO-085 (Shops deep audit 12-03): the owner's pause at the foot of the shop page says what pausing does and asks
// before it pauses (Shop settings' "Take a break" row); one tap never pauses the shop.
describe("SHO-085: pausing from the shop page", () => {
  it("names what a pause does, and asks first", async () => {
    api.fetchShop.mockResolvedValue(page());
    api.setShopPaused.mockClear();
    renderShop();
    const row = await screen.findByTestId("shop-pause-row");
    expect(row.textContent).toContain("Take a break");
    expect(screen.queryByText("Pause my shop (vacation)")).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Pause my shop" }));
    expect(api.setShopPaused).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"));
    expect(dialog.textContent).toContain("New orders and custom requests stop until you open it again. Orders you already accepted still need to be made and handed over.");
  });
});
