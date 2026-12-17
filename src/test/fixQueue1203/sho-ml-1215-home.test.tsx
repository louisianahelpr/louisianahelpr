/**
 * Shops deep audit 12-03, Medium/Low pass (12-15): /shops itself.
 * - SHO-035: the Orders and Shop tabs draw no always-open "Search all sections" field at 1440 (owner 11-21: search is
 *   an icon, at every width; Declutter already passes globalSearch={false}).
 * - SHO-029: the Shop tab wears the shop's to-do count on the desktop, as Declutter's tabs do.
 * - SHO-034: Browse's search says it finds items too ("Search shops or items").
 * - SHO-022: the phone's Browse bones are compact rows (the phone result is a row card), not 2:1 photo cards.
 * - SHO-023: the Orders/Shop tabs' search icon opens Browse with the field open and focused.
 *
 * @mutate src/components/shops/ShopsHomeView.tsx | globalSearch={false} | globalSearch={desktop && tab !== "browse"}
 * @mutate src/components/shops/ShopsHomeView.tsx | (x.value === "shop" ? { ...x, count: shopToDo } : x) | (x)
 * @mutate src/lib/i18n/enShopsBrowse.ts | "shb.search": "Search shops or items" | "shb.search": "Search shops"
 * @mutate src/components/shops/ShopsHomeView.tsx | <div data-shop-row-bone="" className="flex items-center gap-3 sm:hidden"> | <div className="hidden">
 * @mutate src/components/sections/SectionSearchRow.tsx | const [opened, setOpened] = useState(openOnArrive); | const [opened, setOpened] = useState(false);
 * - SHO-031: the phone's loading frame draws the icon row (magnifier + Filters), not a full-width search field.
 * - SHO-033: a failed category read says so inside the filter sheet, with Try again.
 * @mutate src/components/shops/ShopsHomeView.tsx |         footer={categories.isError ? ( |         footer={false ? (
 * @mutate src/components/sections/SectionGateFrame.tsx | search={desktop ? undefined : <SearchIconsBone />} | search={desktop ? undefined : <Skeleton className="h-11 w-full rounded-full" aria-hidden />}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ desktop: true, shopToDo: 0, holdRows: false, catsFail: false }));

vi.mock("@/components/sections/useSectionPrefs", async (orig) => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { ...(await orig<object>()), useSectionPrefs: () => ({ prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, visible: SECTIONS, setHidden: vi.fn(() => true), move: vi.fn(), putFirst: vi.fn() }) };
});
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => state.desktop }));
vi.mock("@/components/NotificationPanel", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/components/notificationPanel/NotificationBell", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { full_name: "Test Member" } }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", async (orig) => ({ ...(await orig<object>()), useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/lib/needsYouStore", async (orig) => ({ ...(await orig<object>()), useNeedsYouCounts: () => ({ shops: state.shopToDo }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<object>()), report: () => {} }));
vi.mock("@/components/shops/ShopDashboardView", () => ({ default: () => <p>Shop dashboard</p> }));
vi.mock("@/components/shops/ShopMyOrdersView", () => ({ default: () => <p>My orders list</p> }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyShopId: () => Promise.resolve("shop-1"),
  browseShops: () => (state.holdRows ? new Promise(() => {}) : Promise.resolve([])),
  fetchShopCategories: () => (state.catsFail ? Promise.reject(new Error("Failed to fetch")) : Promise.resolve([])),
  // SHO-180 (train): Browse lists the shops the member follows; none here.
  fetchMyFollowedShops: () => Promise.resolve([]),
}));
vi.mock("@/lib/shops/bootPrefetch", () => ({ takeShopsFirstPage: () => Promise.resolve(null) }));

import ShopsHomeView from "@/components/shops/ShopsHomeView";
import { SectionGateFrame } from "@/components/sections/SectionGateFrame";
import { SECTIONS_OPEN_QUERY_KEY } from "@/components/landing/useSectionsOpen";
import { registerDesktopTitleSlot } from "@/components/header/PageTitleBar";

const slot = document.createElement("div");
document.body.appendChild(slot);
registerDesktopTitleSlot(slot);

afterEach(() => {
  cleanup();
  state.desktop = true;
  state.shopToDo = 0;
  state.holdRows = false;
  state.catsFail = false;
});

function mount(at: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/shops" element={<ShopsHomeView />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SHO-035: no always-open 'Search all sections' field on any Shops tab", () => {
  it.each(["/shops?tab=shop", "/shops?tab=orders"])("desktop %s draws no Explore field", async (at) => {
    mount(at);
    await screen.findByText(at.endsWith("shop") ? "Shop dashboard" : "My orders list");
    expect(screen.queryByTestId("explore-search-entry")).toBeNull();
  });
});

describe("SHO-029: the desktop Shop tab shows the shop's to-do count", () => {
  it("3 orders waiting: the Shop tab carries 3", async () => {
    state.shopToDo = 3;
    mount("/shops?tab=shop");
    await screen.findByText("Shop dashboard");
    const counted = document.querySelector('[data-tab-count="3"]');
    expect(counted).not.toBeNull();
    expect(counted?.textContent).toContain("Shop");
  });
});

describe("SHO-034: Browse search says it finds items too", () => {
  it("the field's words name shops and items", async () => {
    state.desktop = false;
    mount("/shops");
    expect(await screen.findByRole("button", { name: "Search shops or items" })).toBeTruthy();
  });
});

describe("SHO-022: Browse's loading bones match the card each width draws", () => {
  it("a row bone (56px round logo) below sm, the 2:1 photo bone only from sm up", async () => {
    state.desktop = false;
    state.holdRows = true;
    mount("/shops");
    const list = await screen.findByRole("status", { name: /loading/i });
    const rows = list.querySelectorAll("[data-shop-row-bone]");
    expect(rows.length).toBe(3);
    for (const r of rows) {
      expect(r.className).toContain("sm:hidden");
      expect(r.querySelector(".h-14.w-14.rounded-full")).not.toBeNull();
    }
    for (const photo of list.querySelectorAll(".aspect-\\[2\\/1\\]")) expect(photo.closest("[data-shop-card-bone]")?.className).toContain("hidden sm:block");
  });
});

describe("SHO-023: the Orders tab's search icon opens Browse with the field open and focused", () => {
  it("phone: icon on Orders -> Browse's field is open and has focus", async () => {
    state.desktop = false;
    mount("/shops?tab=orders");
    await screen.findByText("My orders list");
    fireEvent.click(screen.getByRole("button", { name: /Search shops/ }));
    await waitFor(() => expect(document.activeElement?.tagName).toBe("INPUT"));
    expect((document.activeElement as HTMLInputElement).placeholder).toBe("Search shops or items");
  });
});

describe("SHO-031: the phone's loading frame draws the settled bar's icons", () => {
  it.each(["shops", "homes"] as const)("%s: a magnifier bone and a Filters bone, no full-width field bone", (section) => {
    state.desktop = false;
    // FTU-0893/0901: the open frame is drawn once the section is known open (here: open to everyone, as the app caches it).
    const qc = new QueryClient();
    qc.setQueryData(SECTIONS_OPEN_QUERY_KEY, ["shops", "rentals"]);
    const { container } = render(<QueryClientProvider client={qc}><MemoryRouter><SectionGateFrame section={section} label="Loading" /></MemoryRouter></QueryClientProvider>);
    const icons = container.querySelector("[data-search-icons-bone]");
    expect(icons).not.toBeNull();
    expect(icons?.children.length).toBe(2);
    expect(container.querySelector(".h-11.w-full.rounded-full")).toBeNull();
  });
});

describe("SHO-033: the filter sheet says the categories failed, with Try again", () => {
  it("categories read fails: the sheet shows the error and a retry", async () => {
    state.desktop = false;
    state.catsFail = true;
    mount("/shops");
    fireEvent.click(await screen.findByRole("button", { name: /^Filters/ }));
    expect(await screen.findByText("We couldn't load the categories.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
  });
});
