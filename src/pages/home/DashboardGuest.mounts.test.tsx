/**
 * The guest Browse page really mounts its map (map view) and its title bar (the app).
 *
 * Q1816 #2894: once the vacuity mount scanner followed lazy() edges and the tests' dynamic imports
 * (2026-11-05), BrowseMap and DashboardTitleBar read as isolated mounts: each has its own tests, but no
 * test rendered DashboardGuest, the page that mounts them. Here it is rendered with only its data hooks
 * stubbed (no jobs, a known guest): the map view mounts BrowseMap, and the app (native) branch mounts
 * DashboardTitleBar as the title card.
 *
 * @mutate src/pages/home/DashboardGuest.tsx |       <BrowseMap\n |       <BrowseMapGone\n
 * @mutate src/pages/home/GuestAuthActions.tsx |         {wordInLang("g.joinOrLogIn", "Join / Log in")} |         Log in
 * @mutate src/components/sections/AppTopBar.tsx |       {guestBar && ( |       {false && (
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const view = vi.hoisted(() => ({ current: "list" as "list" | "map", native: false, desktop: false }));

vi.mock("@/lib/nativeInit", async (orig) => ({
  ...(await orig<typeof import("@/lib/nativeInit")>()),
  get isNativePlatform() {
    return view.native;
  },
}));
// Any other read on the page (the feed's count) answers empty, never prod.
vi.mock("@/integrations/supabase/client", () => {
  const done = { data: [], count: 0, error: null };
  const chain: Record<string, unknown> = new Proxy({}, {
    get: (_t, k) => (k === "then" ? (r: (v: typeof done) => unknown) => Promise.resolve(done).then(r) : () => chain),
  });
  return { supabase: { from: () => chain, rpc: () => chain, auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => chain, removeChannel: () => {} } };
});
vi.mock("./fetchGuestJobs", () => ({ fetchGuestJobs: async () => [], useBrowseShellHandoff: () => {} }));
vi.mock("./useGuestSessionCheck", () => ({ useGuestSessionCheck: () => true }));
vi.mock("./useGuestPosterEnrichment", () => ({ useGuestPosterEnrichment: (jobs: unknown[]) => ({ jobs, enrichmentSettled: true }) }));
vi.mock("@/hooks/usePersistedBrowseView", () => ({ usePersistedBrowseView: () => [view.current, () => {}] }));
vi.mock("@/components/BrowseMap", () => ({ BrowseMap: () => <div data-testid="browse-map-stub" /> }));
// JOB-021 (fix queue 1203): only the wide desktop browser has a guest map; the app look is always the list.
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => view.desktop }));

import DashboardGuest from "./DashboardGuest";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/browse"]}>
        <DashboardGuest />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardGuest mounts its children", () => {
  beforeEach(() => {
    view.current = "list";
    view.native = false;
    view.desktop = false;
  });

  it("the map view draws BrowseMap (desktop web, the only guest map: JOB-021)", async () => {
    view.current = "map";
    view.desktop = true;
    mount();
    expect(await screen.findByTestId("browse-map-stub")).toBeTruthy();
  });

  // M13 (owner 11-16, replacing 09-11's "no search in the guest bar"): the app draws the MEMBERS' header for a guest:
  // AppTopBar with the jobs search field, and (owner 11-25) the Filters icon, the gift guides and one Join / Log in
  // pill where a member's Inbox and photo sit.
  it("the app (native) draws the quiet header: Join / Log in alone, with search and Filter on the tab row (owner 12-21)", async () => {
    vi.resetModules();
    vi.doMock("@/lib/nativeInit", async (orig) => ({ ...(await orig<typeof import("@/lib/nativeInit")>()), isNativePlatform: true }));
    const { default: NativeGuest } = await import("./DashboardGuest");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/browse"]}>
          <NativeGuest />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // Owner 11-21: the bar's search is just the icon until tapped.
    await waitFor(() => expect(container.querySelector("[data-guest-tabs-end] button[data-search-icon]")).not.toBeNull());
    const guest = container.querySelector('.page-title-card [data-testid="top-bar-guest"]');
    expect(guest?.textContent).toBe("Join / Log in");
    expect(container.querySelector('.page-title-card a[href="/gift-guides"]')).toBeNull();
    expect(container.querySelector(".page-title-card button[data-search-icon]")).toBeNull();
    expect(container.querySelector('[data-guest-tabs-end] button[aria-label="Filter"]')).not.toBeNull();
    vi.doUnmock("@/lib/nativeInit");
  });

  it("the list view does not", async () => {
    mount();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("browse-map-stub")).toBeNull();
  });
});
