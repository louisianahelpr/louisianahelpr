/**
 * Q2005 (NOT-LAUNCHED Shops; audit 11-05 M16): while Shops is switched off for a member, every Shops route shows
 * "Opens soon" in the shared Browse empty state, never the bare 404 (old links, shared links). /shops keeps its
 * section frame; a sub-screen keeps its own title. The not-found page also files a "non-existent route" error report,
 * which an old Shops link must never do.
 *
 * @mutate src/components/shops/shopsUi.tsx |   if (settled && !checking) return <ShopsOpensSoon title={title} backTo={backTo} sectionRoot={!!skeleton} />; |   if (settled && !checking) return null;
 * @mutate src/components/shops/shopsUi.tsx |       title={tr("soon.full")} |       title="Opens soon"
 * @mutate src/components/shops/shopsUi.tsx |   if (sectionRoot) { |   if (false) {
 * @mutate src/components/shops/shopsUi.tsx |             <Link to="/jobs">{tr("shb.soon.browseJobs")}</Link> |             <Link to="/">{tr("shb.soon.browseJobs")}</Link>
 * SHO-032: in the iPhone app nothing says "coming soon" (owner 10-31): a closed Shops link goes Home.
 * @mutate src/components/shops/shopsUi.tsx |   if (settled && !checking && hideUnopenedInApp()) return <Navigate to="/home" replace />; |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("@/components/sections/useSectionPrefs", async (orig) => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { ...(await orig<object>()), useSectionPrefs: () => ({ prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, visible: SECTIONS, setHidden: vi.fn(() => true), move: vi.fn(), putFirst: vi.fn() }) };
});
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/NotificationPanel", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/components/notificationPanel/NotificationBell", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null }) }));
// The switch answered OFF (settled): a signed-out answer is settled at once.
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false }) }));
vi.mock("@/hooks/useAuthReady", async (orig) => ({ ...(await orig<object>()), useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null, useSectionsOpen: () => ({ open: null, settled: true }) }));
const reported = vi.hoisted(() => ({ calls: 0 }));
const native = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/hideUnopenedInApp", async (orig) => ({ ...(await orig<object>()), hideUnopenedInApp: () => native.on }));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<object>()), report: () => { reported.calls += 1; } }));

import ShopsPage from "@/pages/shops/ShopsPage";
import ShopOrdersPage from "@/pages/shops/ShopOrdersPage";
import ShopEditPage from "@/pages/shops/ShopEditPage";
import ShopDashboardPage from "@/pages/shops/ShopDashboardPage";
import { SHOPS_OPENS_SOON_BODY } from "./shopsUi";

afterEach(cleanup);

function mount(node: ReactNode, path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const PAGES: Array<[string, () => ReactNode, string]> = [
  ["/shops", () => <ShopsPage />, "Shops"],
  ["/shops/orders", () => <ShopOrdersPage />, "My orders"],
  ["/shops/mine", () => <ShopEditPage />, "My shop"],
  ["/shops/dashboard", () => <ShopDashboardPage />, "My shop"],
];

describe("Shops switched off shows Coming soon, never the 404 (Q2005; F139: one word)", () => {
  it.each(PAGES)("%s", (path, page, title) => {
    reported.calls = 0;
    mount(page(), path);
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(screen.queryByText("Opens soon")).toBeNull();
    expect(screen.getByText(SHOPS_OPENS_SOON_BODY)).toBeTruthy();
    // FTU-0897 (fix queue 12-03): the same two ways on as Homes' Coming soon, never "Go to Home".
    expect(screen.getByRole("link", { name: "Browse Jobs" }).getAttribute("href")).toBe("/jobs");
    expect(screen.getByRole("link", { name: "Browse Declutter" }).getAttribute("href")).toBe("/declutter");
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    expect(screen.queryByText(/page not found|404/i)).toBeNull();
    expect(reported.calls).toBe(0);
  });

  it("/shops keeps its section frame (the Explore header), not a sub-screen's back arrow", () => {
    mount(<ShopsPage />, "/shops");
    expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /back/i })).toBeNull();
    expect(document.querySelector("[data-browse-empty]")).not.toBeNull();
  });

  it("a sub-screen keeps its own title and back link", () => {
    mount(<ShopOrdersPage />, "/shops/orders");
    expect(document.querySelector("[data-browse-empty]")).not.toBeNull();
    expect(screen.getAllByText("My orders").length).toBeGreaterThan(0);
  });
});

describe("SHO-032: in the iPhone app a closed Shops link goes Home, never 'Coming soon'", () => {
  it.each(PAGES)("%s", (path, page) => {
    native.on = true;
    try {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/home" element={<p>Home screen</p>} />
              <Route path="*" element={page()} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(screen.getByText("Home screen")).toBeTruthy();
      expect(screen.queryByText("Coming soon")).toBeNull();
      expect(screen.queryByText(SHOPS_OPENS_SOON_BODY)).toBeNull();
    } finally {
      native.on = false;
    }
  });
});

// SHO-032: a shared shop link opened in the app drops its "opens soon" line.
// @mutate src/components/shops/PublicShopGuestSoon.tsx |       {!hideUnopenedInApp() && <p | {true && <p
describe("SHO-032: the public shop page's 'opens soon' line is web-only", () => {
  it("web shows it; the app does not", async () => {
    const { PublicShopGuestSoon } = await import("./PublicShopGuestSoon");
    const { unmount } = render(<MemoryRouter><PublicShopGuestSoon back="%2Fs%2Fx" /></MemoryRouter>);
    const soon = document.querySelector("[data-public-shop-guest-soon] > p")?.textContent ?? "";
    expect(soon.length).toBeGreaterThan(10);
    unmount();
    native.on = true;
    try {
      render(<MemoryRouter><PublicShopGuestSoon back="%2Fs%2Fx" /></MemoryRouter>);
      expect(screen.queryByText(soon)).toBeNull();
    } finally {
      native.on = false;
    }
  });
});
