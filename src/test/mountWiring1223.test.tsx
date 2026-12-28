/**
 * Three pieces that had tests of their own, while nothing proved the app still mounts them (vacuity weekly #2894,
 * class b): the Meta Pixel's route listener, the on-the-way location watcher and the kids guides' theme covers in the
 * prerendered page. Each parent is rendered for real here; only the leaf's own work is replaced where it would reach
 * the network or the phone's location.
 *
 * @mutate src/components/VercelInsights.tsx | <MetaPixelRoutes /> | <></>
 * @mutate src/components/VercelInsights.tsx | pathname + search + hash; | pathname;
 * @mutate src/components/EnRouteWatchMount.tsx | if (!user \|\| !settled) return null; | return null;
 * @mutate src/components/EnRouteWatchMount.tsx | if (!user \|\| !settled) return null; | if (!user) return null;
 * @mutate src/prerender/guideShells.tsx | page.includes("data-gift-theme-row-wait") | page.includes("never-there")
 */
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { KIDS_THEME_GUIDES_1124 } from "@/content/giftGuideLive.mjs";

const st = vi.hoisted(() => ({ user: null as { id: string } | null, settled: true, routes: [] as string[] }));
// As scripts/prerender-static-pages.mjs does before its build render: the page's browser-only stores have no server
// snapshot, so each one's client value is read.
vi.mock("react", async (orig) => {
  const real = await orig<typeof import("react")>();
  const useSyncExternalStore: typeof real.useSyncExternalStore = (sub, get) => real.useSyncExternalStore(sub, get, get);
  return { ...real, useSyncExternalStore };
});
vi.mock("@/lib/metaPixel", () => ({ metaPixelRoute: (path: string, search: string) => { st.routes.push(path + search); } }));
vi.mock("@vercel/analytics/react", () => ({ Analytics: () => null }));
vi.mock("@vercel/speed-insights/react", () => ({ SpeedInsights: () => null }));
vi.mock("@/hooks/useCurrentUser", async (orig) => ({ ...(await orig<object>()), useCurrentUser: () => ({ user: st.user }) }));
vi.mock("@/hooks/usePageReadsSettled", async (orig) => ({ ...(await orig<object>()), usePageReadsSettled: () => st.settled }));
vi.mock("@/components/tracker/EnRouteWatcher", () => ({
  default: ({ userId }: { userId: string }) => <div data-testid="en-route-watcher">{userId}</div>,
}));

import VercelInsights from "@/components/VercelInsights";
import EnRouteWatchMount from "@/components/EnRouteWatchMount";

const at = (path: string, node: ReactNode) => render(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>);

beforeEach(() => { st.user = null; st.settled = true; st.routes = []; });
afterEach(cleanup);

describe("pieces the app mounts from a parent", () => {
  it("VercelInsights mounts the Meta Pixel's route listener", () => {
    at("/gift-guides?ref=x", <VercelInsights />);
    expect(st.routes).toEqual(["/gift-guides?ref=x"]);
  });

  it("SEQ-01: an address that holds a secret, in its path or its query, is announced so a running replay stops", () => {
    const heard = vi.fn();
    window.addEventListener("helpr:secret-address", heard);
    at("/login?redirect=%2Fdeclutter", <VercelInsights />);
    expect(heard).not.toHaveBeenCalled();
    at("/login?redirect=%2Frentals%2Finvite%2Ffake0token", <VercelInsights />);
    at("/rentals/invite/fake0token", <VercelInsights />);
    expect(heard).toHaveBeenCalledTimes(2);
    window.removeEventListener("helpr:secret-address", heard);
  });

  it("the on-the-way watcher is mounted for the signed-in member once the page's reads are in", async () => {
    st.user = { id: "helpr-1" };
    render(<EnRouteWatchMount />);
    await waitFor(() => expect(screen.getByTestId("en-route-watcher").textContent).toBe("helpr-1"));
  });

  it("the on-the-way watcher waits for a member, and for the page's reads", async () => {
    // Loaded once first, so a wrongly mounted watcher would show at once instead of still loading.
    st.user = { id: "helpr-1" };
    const { rerender } = render(<EnRouteWatchMount />);
    await screen.findByTestId("en-route-watcher");
    st.settled = false;
    rerender(<EnRouteWatchMount key="reads" />);
    expect(screen.queryByTestId("en-route-watcher")).toBeNull();
    st.settled = true;
    st.user = null;
    rerender(<EnRouteWatchMount key="signed-out" />);
    expect(screen.queryByTestId("en-route-watcher")).toBeNull();
  });

  it("the prerendered Kids guide carries the theme covers; a guide without them does not", async () => {
    const { renderGuidePage } = await import("@/prerender/guideShells");
    const kids = await renderGuidePage("kids");
    expect(KIDS_THEME_GUIDES_1124.length).toBeGreaterThan(3);
    for (const slug of KIDS_THEME_GUIDES_1124) expect(kids.themeRow ?? "").toContain(`/gift-guides/${slug}"`);
    expect((await renderGuidePage("her")).themeRow).toBeNull();
  }, 30_000);
});
