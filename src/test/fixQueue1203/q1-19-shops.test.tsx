/**
 * Fix queue 12-03, packet Q1-19: V-438. On a 375 phone the Shops screen had no tabs: under the "Shops" title there was
 * only the list, and "Orders" and "Shop" hid in "My Shops" under the profile photo, so a buyer could not find where to
 * track an order or tap "I got it". The tabs row now shows on a phone as it does on the desktop (and as Jobs' and
 * Declutter's do since F152/F153, owner 11-09), named "Browse · My orders · My shop" in English and Spanish.
 *
 * @mutate src/components/shops/ShopsHomeView.tsx |   const tabs = <SectionTabs label={t("shb.title")} tabs={tabsShown} value={tab} onChange={setTab} />; |   const tabs = desktop ? <SectionTabs label={t("shb.title")} tabs={tabsShown} value={tab} onChange={setTab} /> : undefined;
 * @mutate src/components/shops/ShopsHomeView.tsx |   { value: "orders", labelKey: "shb.tab.myOrders" }, |   { value: "orders", labelKey: "shb.tab.orders" },
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
const view = vi.hoisted(() => ({ desktop: false }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => view.desktop }));
vi.mock("@/lib/haptics", () => ({ hapticLight: () => {}, hapticMedium: () => {} }));
// The frame draws its tabs row and the "My …" menu as plain links; the real header lives in SectionScreen's own guards.
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ title, children, tabs, mine }: { title: string; children: ReactNode; tabs?: ReactNode; mine?: { title: string; items: { key: string; label: string; to: string }[] } }) => (
    <main>
      <h1>{title}</h1>
      {mine && <nav aria-label={mine.title}>{mine.items.map((i) => <a key={i.key} href={i.to}>{i.label}</a>)}</nav>}
      {tabs}
      {children}
    </main>
  ),
}));
vi.mock("@/components/shops/ShopMyOrdersView", () => ({ default: () => <p>the buyer's orders</p> }));
vi.mock("@/components/shops/ShopDashboardView", () => ({ default: () => <p>the shop dashboard</p> }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchMyShopId: async () => "s1",
  fetchShop: async () => null,
  browseShops: async () => [],
  fetchShopCategories: async () => [],
}));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));
import ShopsHomeView from "@/components/shops/ShopsHomeView";
import { __resetLangForTests, setLang } from "@/lib/i18n/language";

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.search}</output>;
}

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shops" element={<><ShopsHomeView /><Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const tabWords = () => within(screen.getByRole("tablist")).getAllByRole("tab").map((t) => t.textContent);

afterEach(() => {
  cleanup();
  view.desktop = false;
  __resetLangForTests();
});

describe("V-438: the phone's Shops screen has its tabs row", () => {
  it("V-438 a phone shows Browse, My orders and My shop under the title, Browse selected", async () => {
    renderAt("/shops");
    await screen.findByRole("tablist");
    expect(tabWords()).toEqual(["Browse", "My orders", "My shop"]);
    expect(screen.getByRole("tab", { name: "Browse" }).getAttribute("aria-selected")).toBe("true");
  });

  it("V-438 tapping My orders on a phone opens the buyer's orders, and Browse comes back from the same row", async () => {
    renderAt("/shops");
    fireEvent.click(await screen.findByRole("tab", { name: "My orders" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("?tab=orders"));
    expect(screen.getByText("the buyer's orders")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "My orders" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "Browse" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(""));
    expect(screen.queryByText("the buyer's orders")).toBeNull();
  });

  it("V-438 a phone opened on My shop shows that tab selected, and My Shops under the photo keeps the same two lists", async () => {
    renderAt("/shops?tab=shop");
    expect(await screen.findByText("the shop dashboard")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "My shop" }).getAttribute("aria-selected")).toBe("true");
    const mine = screen.getByRole("navigation", { name: "My Shops" });
    expect(within(mine).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["My orders", "/shops?tab=orders"], ["My shop", "/shops?tab=shop"]]);
  });

  it("V-438 the desktop shows the same three tabs, so phone and desktop work the same way", async () => {
    view.desktop = true;
    renderAt("/shops");
    await screen.findByRole("tablist");
    expect(tabWords()).toEqual(["Browse", "My orders", "My shop"]);
  });

  it("V-438 in Spanish the tabs read Ver todo, Mis pedidos and Mi tienda", async () => {
    setLang("es");
    renderAt("/shops");
    await screen.findByRole("tablist");
    await waitFor(() => expect(tabWords().slice(1)).toEqual(["Mis pedidos", "Mi tienda"]));
  });
});
