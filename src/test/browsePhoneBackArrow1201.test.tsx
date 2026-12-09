/**
 * Owner 11-21 on the public /browse page: "needs a back button to the left of browse jobs". Q2836 (11-29, "One look for
 * both") moved phone web onto the app's guest screen (PageScaffold + AppTopBar), and that bar was drawn with no back,
 * so phone web lost the arrow (audit 11-30 round 2, lead queue "phone web /browse lost the back arrow"). Now the bar
 * carries AppTopBar's `backHome` (the shared BackButton, "Go to Home", always to "/") first on the row wherever there
 * is a landing page to go back to: phone web. The app has none (Index.tsx's NativeRedirect sends a native guest from
 * "/" back to /browse), so the app draws no arrow. Mounts the real page with every read answering a fixed list.
 *
 * @mutate src/pages/home/DashboardGuest.tsx | desktopGap={false} backHome={guestHasLandingPage()} | desktopGap={false}
 * @mutate src/lib/guestHasLandingPage.ts | export const guestHasLandingPage = (): boolean => !isNativePlatform; | export const guestHasLandingPage = (): boolean => true;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
vi.mock("@/pages/home/fetchGuestJobs", () => ({ fetchGuestJobs: async () => ({ jobs, rowsRead: jobs.length }), useBrowseShellHandoff: () => {} }));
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

describe("phone /browse: the back arrow to Home (owner 11-21, restored 12-01)", () => {
  it("phone web: 'Go to Home' leads the top bar, before the search, and goes to / (not history back)", async () => {
    await mount();
    const bar = screen.getByTestId("app-top-bar");
    const back = screen.getByRole("button", { name: "Go to Home" });
    expect(bar.contains(back)).toBe(true);
    // First thing on the row: the back's own box is the bar's first child.
    expect(bar.firstElementChild!.contains(back)).toBe(true);
    const search = bar.querySelector('[data-testid="app-top-bar-search"]')!;
    expect(search).not.toBeNull();
    expect(back.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(back);
    expect(screen.getByText("landing page")).toBeTruthy();
    expect(screen.queryByText("legal page")).toBeNull();
  });

  it("the app (no landing page; / sends a guest back to /browse): no arrow", async () => {
    env.native = true;
    await mount();
    expect(screen.getByTestId("app-top-bar")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Go to Home" })).toBeNull();
  });
});
