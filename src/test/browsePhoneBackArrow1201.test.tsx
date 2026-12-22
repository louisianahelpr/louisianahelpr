/**
 * The signed-out phone /browse header. 11-21 she asked for a back arrow, 12-01 it was restored for phone web; on 12-21 she
 * picked the quiet list: "Header right = Join / Log in only", the logo and its name at left, nothing else on the row.
 * So there is no arrow on phone web or in the app; the logo itself leads to the landing page where there is one (phone
 * web), and search and filter sit together on the tab row, search left of filter. Mounts the real page with every read
 * answering a fixed list.
 *
 * @mutate src/pages/home/DashboardGuest.tsx | desktopGap={false} backHome={guestHasLandingPage()} | desktopGap={false}
 * @mutate src/components/sections/AppTopBar.tsx |         ) : title && guestBar ? (\n          /* Owner |         ) : false ? (\n          /* Owner
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const env = vi.hoisted(() => ({ native: false }));
vi.mock("@/lib/nativeInit", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  get isNativePlatform() { return env.native; },
}));
vi.mock("@/integrations/supabase/client", () => {
  const done = { data: [], count: 0, error: null };
  const chain: Record<string, unknown> = new Proxy({}, {
    get: (_t, k) => (k === "then" ? (r: (v: typeof done) => unknown) => Promise.resolve(done).then(r) : () => chain),
  });
  return { supabase: { from: () => chain, rpc: () => chain, auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => chain, removeChannel: () => {} } };
});
const jobs = vi.hoisted(() => [1, 2].map((i) => ({
  id: `j${i}`, title: `SEED Mow lawn ${i}`, description: "x", category: "yard_work", budget: 50 + i,
  urgent_fee: 0, location: "Lafayette, LA", parish: "Lafayette", status: "open", created_at: new Date(Date.now() - i * 60_000).toISOString(),
  date_needed: null, start_time: null, is_flexible_schedule: true, is_group_job: false, helpers_needed: 1, customer_id: `p${i}`,
  expires_at: null, boost_expires_at: null, pricing_mode: "fixed", photos: [],
})));
vi.mock("@/pages/home/fetchGuestJobs", () => ({ fetchGuestJobs: async () => jobs, useBrowseShellHandoff: () => {} }));
vi.mock("@/pages/home/useGuestSessionCheck", () => ({ useGuestSessionCheck: () => true }));
vi.mock("@/pages/home/useGuestPosterEnrichment", () => ({ useGuestPosterEnrichment: (j: unknown[]) => ({ jobs: j, enrichmentSettled: true }) }));
vi.mock("@/components/BrowseMap", () => ({ BrowseMap: () => null }));
// The phone look (phone web and the app): Q2836.
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

const { default: DashboardGuest } = await import("@/pages/home/DashboardGuest");

afterEach(() => { cleanup(); env.native = false; });

async function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/legal", "/browse"]} initialIndex={1}>
        <Routes>
          <Route path="/" element={<p>landing page</p>} />
          <Route path="/legal" element={<p>legal page</p>} />
          <Route path="/browse" element={<DashboardGuest />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
}

/** What a person can tap in the header, by name, in order. */
const barNames = () => within(screen.getByTestId("app-top-bar")).getAllByRole("link").concat(within(screen.getByTestId("app-top-bar")).queryAllByRole("button"))
  .map((el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "");

describe("phone /browse: the header is the logo and Join / Log in, nothing else (owner 12-21)", () => {
  it("phone web: no arrow; the logo goes to / (not history back)", async () => {
    await mount();
    expect(screen.queryByRole("button", { name: "Go to Home" })).toBeNull();
    const names = barNames();
    expect(names).toHaveLength(2);
    expect(names[1]).toBe("Join / Log in");
    fireEvent.click(within(screen.getByTestId("app-top-bar")).getAllByRole("link")[0]);
    expect(screen.getByText("landing page")).toBeTruthy();
    expect(screen.queryByText("legal page")).toBeNull();
  });

  it("the app (no landing page; / sends a guest back to /browse): the same two things, and the logo stays off /", async () => {
    env.native = true;
    await mount();
    expect(barNames()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Go to Home" })).toBeNull();
    expect(within(screen.getByTestId("app-top-bar")).getAllByRole("link")[0].getAttribute("href")).not.toBe("/");
  });

  it("search then filter, together, on the tab row and not in the header", async () => {
    await mount();
    const search = screen.getByRole("button", { name: "Search" });
    const filter = screen.getByRole("button", { name: "Filter" });
    const bar = screen.getByTestId("app-top-bar");
    const end = document.querySelector("[data-guest-tabs-end]")!;
    for (const el of [search, filter]) {
      expect(end.contains(el)).toBe(true);
      expect(bar.contains(el)).toBe(false);
    }
    expect(search.compareDocumentPosition(filter) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Jobs \(2\)/ })).toBeTruthy();
  });
});
