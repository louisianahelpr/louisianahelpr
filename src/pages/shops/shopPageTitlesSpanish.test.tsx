/**
 * Audit 12-01 #190 (Low, Shops; slice): in Español, /shops/orders was titled "My orders" and /shops/dashboard "Shop",
 * in English, over Spanish content: both pages hard-coded the title on ShopsGate and AppPage. They read it from the
 * dictionary now (shb.ord.myOrders, shb.tab.shop). Renders the real route pages with Shops on and the language set to
 * Spanish; the lists inside are stubbed (shopOrderScreens.test.tsx covers them).
 *
 * @mutate src/pages/shops/ShopOrdersPage.tsx | <AppPage title={t("shb.ord.myOrders")} backTo="/shops"> | <AppPage title="My orders" backTo="/shops">
 * @mutate src/pages/shops/ShopDashboardPage.tsx | <AppPage title={t("shb.dash.pageTitle")} backTo="/shops"> | <AppPage title="My shop" backTo="/shops">
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));
vi.mock("@/components/shops/ShopMyOrdersView", () => ({ default: () => <p>orders list</p> }));
vi.mock("@/components/shops/ShopDashboardView", () => ({ default: () => <p>shop dashboard</p> }));

const { default: ShopOrdersPage } = await import("@/pages/shops/ShopOrdersPage");
const { default: ShopDashboardPage } = await import("@/pages/shops/ShopDashboardPage");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

function draw(el: ReactNode) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{el}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("audit 12-01 #190: the Shops page titles follow the member's language", () => {
  for (const [name, Page, en, es] of [
    ["/shops/orders", ShopOrdersPage, "My orders", "Mis pedidos"],
    ["/shops/dashboard", ShopDashboardPage, "My shop", "Mi tienda"],
  ] as const) {
    it(`${name}: "${es}" in Spanish, "${en}" in English`, async () => {
      __resetLangForTests();
      draw(<Page />);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(en);
      cleanup();
      await act(async () => {
        setLang("es");
        await ensureLangLoaded();
      });
      draw(<Page />);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(es);
    });
  }
});
